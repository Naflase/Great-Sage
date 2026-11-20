import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ElectronApplication, Page } from "playwright";
import { describe, expect } from "vitest";
import { fakeEnv, it, type Resources } from "./resources.js";

const APP = join(import.meta.dirname, "..");
const SHOTS = join(APP, "..", ".superpowers", "sdd", "2026-11-11-plan-21-coach-lol-socle", "shots");

// Fake mode only (SAGE_FAKE, SAGE_E2E_QUIET): windows never shown. « Grand Sage, menu » opens the ring at start (SAGE_DEMO). `npm run build` first.
async function launch(resources: Resources, competences: string[]) {
  const dir = resources.tempDir("sage-confiance-e2e-");
  writeFileSync(join(dir, "croissance.json"), JSON.stringify({ version: 1, points: 0,
    competences: competences.map((id) => ({ id, date: "2026-09-01T10:00:00.000Z" })) }));
  const settings = join(dir, "settings.json");
  writeFileSync(settings, JSON.stringify({ brain: { confirmation: "toujours" } }));
  const app = await resources.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`], env: fakeEnv(dir, { SAGE_DEMO: "menu" }) });
  const page = await app.firstWindow();
  await page.waitForSelector('#ring-menu[data-page="main"] .node[data-key="confirmations"]', { timeout: 15_000 });
  await hidden(app);
  return { app, page, settings };
}

async function hidden(app: ElectronApplication): Promise<void> {
  const windows = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => ({ visible: w.isVisible(), focused: w.isFocused() })));
  for (const window of windows) expect(window).toEqual({ visible: false, focused: false });
}

async function typed(page: Page, text: string): Promise<void> {
  expect(await page.evaluate((value) => window.sage.typed(value), text)).toBe(true);
}

const grants = (settings: string) => { try { return JSON.parse(readFileSync(settings, "utf8")).brain.grants; } catch { return undefined; } };

describe.skipIf(!process.env.RUN_E2E)("the trust page (fake mode, hidden windows)", () => {
  it("with Œil céleste: only the free search switch, off; a click turns it on, « désactive … » turns it off", async ({ resources }) => {
    const { app, page, settings } = await launch(resources, ["oeil-celeste"]);
    await page.click('#ring-menu .node[data-key="confiance"]');
    await page.waitForSelector('#ring-menu[data-page="confiance"] .node[data-key="rechercheLibre"]', { timeout: 15_000 });
    expect(await page.locator("#ring-menu .node").evaluateAll((nodes) => nodes.map((n) => (n as HTMLElement).dataset.key)))
      .toEqual(["rechercheLibre", "retour"]);
    expect(await page.textContent('#ring-menu .node[data-key="rechercheLibre"] .v')).toBe("désactivé");
    await page.click('#ring-menu .node[data-key="rechercheLibre"]');
    await expect.poll(() => grants(settings)?.webSearch, { timeout: 15_000, interval: 100 }).toBe(true);
    await expect.poll(() => page.textContent('#ring-menu .node[data-key="rechercheLibre"] .v'), { timeout: 5_000, interval: 100 }).toBe("activé");
    expect(await page.getAttribute('#ring-menu .node[data-key="rechercheLibre"]', "class")).toBe("node on");
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: join(SHOTS, "ring-menu-confiance.png") }); // a switched-on card, checked by eye
    await typed(page, "désactive la recherche libre");
    await expect.poll(() => grants(settings)?.webSearch, { timeout: 15_000, interval: 100 }).toBe(false);
    expect(grants(settings)).toEqual({ webSearch: false }); // the other switches were never written
    await hidden(app);
    await resources.close(app);
  }, 60_000);

  it("without the skills: no « Confiance » entry, and the word opens nothing", async ({ resources }) => {
    const { app, page, settings } = await launch(resources, []);
    expect(await page.locator('#ring-menu .node[data-key="confiance"]').count()).toBe(0);
    await typed(page, "confiance");
    await page.waitForTimeout(1_000);
    expect(await page.getAttribute("#ring-menu", "data-page")).toBe("main");
    expect(grants(settings)).toBeUndefined();
    await hidden(app);
    await resources.close(app);
  }, 60_000);
});
