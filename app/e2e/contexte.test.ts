import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ElectronApplication, Page } from "playwright";
import { describe, expect } from "vitest";
import { fakeEnv, it, writeAppSettings, type Resources } from "./resources.js";
import { measureFlashes } from "./flash/capture.js";
import { verdict } from "./flash/analysis.js";

const APP = join(import.meta.dirname, "..");
const OUT = join(import.meta.dirname, "out");
// F9: fakeBrain always answers an analysis ("analyse ce projet") with this summary.
const SUMMARY = "Le projet contient 42 fichiers.";

async function hidden(app: ElectronApplication): Promise<void> {
  const windows = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => ({
    visible: w.isVisible(), focused: w.isFocused(),
  })));
  expect(windows.length).toBeGreaterThan(0);
  for (const window of windows) expect(window).toEqual({ visible: false, focused: false });
}

async function launch(resources: Resources, settings: Record<string, unknown> = {}) {
  const dir = resources.tempDir("sage-contexte-e2e-");
  if (Object.keys(settings).length) writeAppSettings(dir, settings);
  const app = await resources.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`], env: fakeEnv(dir, { SAGE_DEMO: "" }) });
  const page = await app.firstWindow();
  await page.waitForSelector('#sage[data-phase="veille"]', { timeout: 15_000 });
  await hidden(app);
  return { app, page, settings: join(dir, "settings.json") };
}

async function typed(page: Page, text: string): Promise<void> {
  expect(await page.evaluate((value) => window.sage.typed(value), text)).toBe(true);
}

function settingsAt(path: string): { muet?: boolean; aideCode?: string } | undefined {
  try { return JSON.parse(readFileSync(path, "utf8")).app; }
  catch { return undefined; } // the first atomic settings write may not have happened yet
}

// "quelle heure est-il" is answered by the fake brain with the real time ("Il est 9h30."), not SUMMARY.
const TIME_ANSWER = /^Il est \d{1,2}h(\d{2})?\.$/;

async function answerNote(page: Page): Promise<void> {
  await expect.poll(async () => (await page.locator("#notes .note .fr").allTextContents()).some((text) => TIME_ANSWER.test(text)),
    { timeout: 15_000, interval: 100 }).toBe(true);
  expect(await page.textContent("#sub-fr")).toBe("");
}

describe.skipIf(!process.env.RUN_E2E)("activity context and written messages (fake mode, hidden windows)", () => {
  it("emits one opening at launch and merges a resume and an unlock that follow within 60 s", async ({ resources }) => {
    const { app } = await launch(resources);
    const moments = () => app.evaluate(() => (globalThis as { __sageMoments?: string[] }).__sageMoments);
    await expect.poll(moments, { timeout: 5_000 }).toEqual(["ouverture"]);
    await app.evaluate(({ powerMonitor }) => { powerMonitor.emit("resume"); powerMonitor.emit("unlock-screen"); });
    expect(await moments()).toEqual(["ouverture"]);
    // The return after 60 s is covered by T6's controlled clock, not a real e2e wait.
    await hidden(app);
    await resources.close(app);
  }, 30_000);

  it("mute by typing writes the answer as a note and shows the mute mark", async ({ resources }) => {
    const { app, page, settings } = await launch(resources);
    await typed(page, "mode muet");
    await page.waitForSelector("#mute-mark", { state: "visible", timeout: 5_000 });
    await typed(page, "quelle heure est-il");
    await answerNote(page);
    expect(await page.locator("#mute-mark").isVisible()).toBe(true);
    await expect.poll(() => settingsAt(settings)?.muet, { timeout: 5_000 }).toBe(true);
    await hidden(app);
    await resources.close(app);
  }, 30_000);

  it("video holds a confirmation, then shows it at the exit", async ({ resources }) => {
    const { app, page } = await launch(resources);
    await app.evaluate(() => (globalThis as unknown as { __sageFakeFront(c: string): void }).__sageFakeFront("video"));
    await typed(page, "corrige le test");
    await page.waitForTimeout(1_000);
    // The actual overlay root is #sage (the brief calls it #root).
    expect(await page.locator('#sage[data-confirm="on"]').count()).toBe(0);
    // fakeBrain reaches Edit only after ~3.75 s: keep video active past that point,
    // otherwise a missing hold would also pass the one-second assertion above.
    await page.waitForTimeout(4_000);
    expect(await page.locator('#sage[data-confirm="on"]').count()).toBe(0);
    await app.evaluate(() => (globalThis as unknown as { __sageFakeFront(c: string): void }).__sageFakeFront("code"));
    await page.waitForSelector('#sage[data-confirm="on"]', { timeout: 5_000 });
    expect(await page.textContent("#confirm-text")).toContain("Edit src/utils/date.ts");
    await hidden(app);
    await resources.close(app);
  }, 30_000);

  it("the ring menu toggles mute and coding help", async ({ resources }) => {
    const { app, page, settings } = await launch(resources, { aideCode: "direct" });
    for (const [key, expected] of [["muet", true], ["aide", "apprendre"], ["muet", false], ["aide", "direct"]] as const) {
      await typed(page, "menu");
      await page.waitForSelector('#ring-menu[data-page="main"] .node[data-key="muet"]', { timeout: 5_000 });
      expect(await page.locator('#ring-menu .node[data-key="aide"]').isVisible()).toBe(true);
      await page.click(`#ring-menu .node[data-key="${key}"]`);
      await expect.poll(() => settingsAt(settings)?.[key === "muet" ? "muet" : "aideCode"], { timeout: 5_000 }).toBe(expected);
      await page.waitForSelector('#ring-menu[data-page=""]', { state: "attached", timeout: 5_000 });
    }
    await hidden(app);
    await resources.close(app);
  }, 45_000);

  it("screenshot of the note stack for the user's review", async ({ resources }) => {
    mkdirSync(OUT, { recursive: true });
    const { app, page } = await launch(resources, { affichage: "scene" }); // with the big scene, the answer is a note too
    await typed(page, "mode muet");
    await page.waitForSelector("#mute-mark", { state: "visible" });
    await typed(page, "quelle heure est-il");
    await answerNote(page);
    await page.waitForSelector('#sage[data-phase="veille"]', { timeout: 10_000 });
    // F9 / T17: sample real hidden-window screenshots across the arrival of another
    // message. Reuse the existing flash meter, without launching its own browser.
    const clip = await page.evaluate(() => ({ x: Math.max(0, innerWidth - 536), y: 0, width: Math.min(536, innerWidth), height: innerHeight }));
    const [measure] = await Promise.all([
      measureFlashes(page, { durationMs: 8_500, clip }),
      typed(page, "analyse ce projet"),
    ]);
    await expect.poll(async () => (await page.locator("#notes .note .fr").allTextContents()).filter((text) => text === SUMMARY).length,
      { timeout: 10_000, interval: 100 }).toBe(1);
    const notes = page.locator("#notes .note");
    expect(await notes.count()).toBeGreaterThanOrEqual(2);
    expect(await notes.count()).toBeLessThanOrEqual(3);
    for (const note of await notes.all()) expect(await note.isVisible()).toBe(true);
    await page.screenshot({ path: join(OUT, "notes.png") });
    expect(measure.frames, JSON.stringify(measure)).toBeGreaterThan(10);
    expect(verdict(measure).reasons, JSON.stringify(measure)).toEqual([]);
    expect(await page.textContent("#sub-fr")).toBe("");
    await hidden(app);
    await resources.close(app);
  }, 60_000);
});
