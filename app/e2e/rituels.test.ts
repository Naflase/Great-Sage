import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ElectronApplication, Page } from "playwright";
import { describe, expect } from "vitest";
import { fakeEnv, it, type Resources } from "./resources.js";

const APP = join(import.meta.dirname, "..");
const TODO_TASK = "terminer la page des réglages";
const NEW_TASK = "écrire les tests";

type Seed = { competences?: string[]; muet?: boolean };

// Fake mode only: the fake brain, no network, no git, no macOS permission, windows never shown (SAGE_E2E_QUIET).
async function launch(resources: Resources, seed: Seed = {}) {
  const dir = resources.tempDir("sage-rituels-e2e-");
  const project = join(dir, "projet");
  mkdirSync(project);
  writeFileSync(join(project, "TODO.md"), `# Todo\n- [ ] ${TODO_TASK}\n`);
  if (seed.competences) {
    writeFileSync(join(dir, "croissance.json"), JSON.stringify({ version: 1, points: 0,
      competences: seed.competences.map((id) => ({ id, date: "2026-09-01T10:00:00.000Z" })) }));
  }
  // The same settings file the mute switch writes (app.muet): notes only, so every line can be read back from #notes.
  if (seed.muet) writeFileSync(join(dir, "settings.json"), JSON.stringify({ app: { muet: true } }));
  const app = await resources.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`], env: fakeEnv(dir, { SAGE_DEMO: "" }) });
  const page = await app.firstWindow();
  // With Aurore the habit question follows the greeting and holds the phase in "confirmation": answer it instead of waiting for veille.
  if (seed.competences?.includes("aurore")) await declineHabitQuestion(page);
  else await page.waitForSelector('#sage[data-phase="veille"]', { timeout: 15_000 });
  await hidden(app);
  return { app, page, project };
}

async function hidden(app: ElectronApplication): Promise<void> {
  const windows = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => ({
    visible: w.isVisible(), focused: w.isFocused(),
  })));
  expect(windows.length).toBeGreaterThan(0);
  for (const window of windows) expect(window).toEqual({ visible: false, focused: false });
}

async function typed(page: Page, text: string): Promise<void> {
  expect(await page.evaluate((value) => window.sage.typed(value), text)).toBe(true);
}

/**
 * With Aurore, the weather question of the day follows the greeting (R11). Typing is refused while a question is open,
 * so its written note is answered « non » by its own button; the Sage then says « C'est noté. » and rests.
 */
async function declineHabitQuestion(page: Page): Promise<void> {
  await page.click('#notes .note[data-id="habit:meteo"] button[data-key="no"]', { timeout: 15_000 });
  await expect.poll(() => page.getAttribute("#sage", "data-phase"), { timeout: 15_000, interval: 100 }).toBe("veille");
}

const notes = (page: Page) => page.locator("#notes .note .fr").allTextContents();
const count = async (page: Page, text: string) => (await notes(page)).filter((n) => n === text).length;
const front = (app: ElectronApplication, category: string) =>
  app.evaluate((_, c) => (globalThis as unknown as { __sageFakeFront(c: string): boolean }).__sageFakeFront(c), category);
const openProject = (app: ElectronApplication, project: string) =>
  app.evaluate((_, p) => (globalThis as unknown as { __sageProject(p: { project: string; editor: string }): void })
    .__sageProject({ project: p, editor: "Visual Studio Code" }), project);

describe.skipIf(!process.env.RUN_E2E)("rituals and the code resume (fake mode, hidden windows)", () => {
  it("the opening writes one greeting as a note when muted", async ({ resources }) => {
    const { app, page } = await launch(resources, { muet: true, competences: ["aurore"] });
    const moments = () => app.evaluate(() => (globalThis as { __sageMoments?: string[] }).__sageMoments);
    await expect.poll(moments, { timeout: 5_000 }).toContain("ouverture");
    await expect.poll(() => count(page, "[rituel] aurore"), { timeout: 10_000, interval: 100 }).toBe(1);
    await page.waitForTimeout(1_500);
    expect(await count(page, "[rituel] aurore")).toBe(1); // one opening, one greeting
    expect(await count(page, "[rituel] aurore")).toBe(1);
    await hidden(app);
    await resources.close(app);
  }, 45_000);

  it("without Aurore the opening gives the local phrase, once", async ({ resources }) => {
    const { app, page } = await launch(resources, { muet: true });
    await expect.poll(async () => (await notes(page)).length, { timeout: 10_000, interval: 100 }).toBe(1);
    await page.waitForTimeout(1_500);
    const lines = await notes(page);
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toMatch(/^\[rituel\]/);
    await hidden(app);
    await resources.close(app);
  }, 45_000);

  it("the resume waits for a video to end, shows once, and never repeats", async ({ resources }) => {
    const { app, page, project } = await launch(resources, { muet: true, competences: ["aurore", "lignes-force"] });
    await expect.poll(() => count(page, "[rituel] aurore"), { timeout: 10_000, interval: 100 }).toBe(1);
    expect(await front(app, "video")).toBe(true);
    await openProject(app, project);
    await page.waitForTimeout(1_500);
    expect(await count(page, "[rituel] reprise")).toBe(0); // held while the video is in front
    expect(await front(app, "code")).toBe(true);
    await expect.poll(() => count(page, "[rituel] reprise"), { timeout: 10_000, interval: 100 }).toBe(1);
    await openProject(app, project); // second signal the same day
    await page.waitForTimeout(1_500);
    expect(await count(page, "[rituel] reprise")).toBe(1);
    await hidden(app);
    await resources.close(app);
  }, 60_000);

  it("a task dictated by typing appears in the task list next to the TODO.md one", async ({ resources }) => {
    const { app, page, project } = await launch(resources, { muet: true });
    await front(app, "code");
    await openProject(app, project);
    await typed(page, `ajoute une tâche : ${NEW_TASK}`);
    await expect.poll(async () => (await notes(page)).some((n) => n.includes(NEW_TASK)), { timeout: 10_000, interval: 100 }).toBe(true);
    await typed(page, "mes tâches");
    await expect.poll(async () => (await notes(page)).some((n) => n.startsWith("Tâches en attente") && n.includes(NEW_TASK) && n.includes(TODO_TASK)),
      { timeout: 10_000, interval: 100 }).toBe(true);
    await hidden(app);
    await resources.close(app);
  }, 45_000);
});
