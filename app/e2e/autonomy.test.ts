import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ElectronApplication, Page } from "playwright";
import { describe, expect } from "vitest";
import { fakeEnv, it, readDataFile, type Resources } from "./resources.js";

const APP = join(import.meta.dirname, "..");
const PHRASE = "planifie chaque lundi à 9 h, corrige le titre";

// Fake mode only (SAGE_FAKE, SAGE_E2E_QUIET): the fake brain, windows never shown. Muted: every line is a note. `npm run build` first.
async function launch(resources: Resources, competences: string[]) {
  const dir = resources.tempDir("sage-autonomie-e2e-");
  writeFileSync(join(dir, "croissance.json"), JSON.stringify({ version: 1, points: 0,
    competences: competences.map((id) => ({ id, date: "2026-09-01T10:00:00.000Z" })) }));
  writeFileSync(join(dir, "settings.json"), JSON.stringify({ app: { muet: true } }));
  const app = await resources.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`], env: fakeEnv(dir, { SAGE_DEMO: "" }) });
  const page = await app.firstWindow();
  await page.waitForSelector('#sage[data-phase="veille"]', { timeout: 15_000 });
  await hidden(app);
  return { app, page, dir };
}

async function hidden(app: ElectronApplication): Promise<void> {
  const windows = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => ({ visible: w.isVisible(), focused: w.isFocused() })));
  for (const window of windows) expect(window).toEqual({ visible: false, focused: false });
}

async function typed(page: Page, text: string): Promise<void> {
  expect(await page.evaluate((value) => window.sage.typed(value), text)).toBe(true);
}

const routines = (dir: string): Array<Record<string, unknown>> => {
  const file = join(dir, "rituels.json");
  if (!existsSync(file)) return [];
  try { return (JSON.parse(readDataFile(file)) as { planifiees?: Array<Record<string, unknown>> }).planifiees ?? []; } catch { return []; }
};
const suggestionKeys = (dir: string): string[] => {
  const file = join(dir, "suggestions.json");
  if (!existsSync(file)) return [];
  try { return (JSON.parse(readDataFile(file)) as { items: Array<{ cle: string }> }).items.map((s) => s.cle); } catch { return []; }
};
const phase = (page: Page) => page.getAttribute("#sage", "data-phase");
/** Back to rest; a proposal or a question shown after a task (a skill's offer) is answered « non » from its note. */
async function atRest(page: Page): Promise<void> {
  await expect.poll(async () => {
    const p = await phase(page);
    if (p === "confirmation") await page.locator('#notes .note button[data-key="no"]').first().click({ timeout: 2_000 }).catch(() => {});
    return p;
  }, { timeout: 30_000, interval: 300 }).toBe("veille");
}
/** The next Monday at 9:00, local time (the routine's minute). */
const nextMonday9 = (): number => {
  const d = new Date();
  d.setHours(9, 0, 0, 0);
  d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7));
  return d.getTime();
};

describe.skipIf(!process.env.RUN_E2E)("autonomy skills (fake mode, hidden windows)", () => {
  it("Maître du temps: a dictated routine is reformulated, saved on « oui », then runs at its minute in Analyse", async ({ resources }) => {
    const { app, page, dir } = await launch(resources, ["maitre-temps"]);
    await typed(page, PHRASE);
    const note = page.locator('#notes .note[data-id="habit:routine-save"]');
    await expect.poll(() => note.locator(".fr").textContent(), { timeout: 10_000, interval: 100 }).toContain("corrige le titre");
    expect(routines(dir)).toEqual([]); // nothing saved before « oui »
    await note.locator('button[data-key="yes"]').click();
    await expect.poll(() => routines(dir).length, { timeout: 10_000, interval: 100 }).toBe(1);
    expect(routines(dir)[0]).toMatchObject({ jours: [1], heure: 9, minute: 0, commande: "corrige le titre", execution: false });
    await expect.poll(() => phase(page), { timeout: 10_000, interval: 100 }).toBe("veille");
    const at = nextMonday9();
    await app.evaluate((_, when) => (globalThis as unknown as { __sageTick(at: number): void }).__sageTick(when), at);
    // « corrige » would be an Exécution with a confirmation: the routine runs in Analyse, without it
    await expect.poll(() => page.getAttribute("#sage", "data-mode"), { timeout: 10_000, interval: 100 }).toBe("analyse");
    await expect.poll(() => typeof routines(dir)[0]?.derniere, { timeout: 5_000, interval: 100 }).toBe("string"); // saved when it started
    await expect.poll(() => phase(page), { timeout: 20_000, interval: 200 }).not.toBe("travail");
    expect(await page.locator('#notes .note[data-id="c1"]').count()).toBe(0);
    await hidden(app);
    await resources.close(app);
  }, 60_000);

  it("without Maître du temps: the phrase is an ordinary request and nothing is saved", async ({ resources }) => {
    const { app, page, dir } = await launch(resources, []);
    await typed(page, PHRASE);
    await expect.poll(() => phase(page), { timeout: 10_000, interval: 100 }).toMatch(/reflexion|travail|confirmation/);
    expect(await page.locator('#notes .note[data-id="habit:routine-save"]').count()).toBe(0);
    expect(routines(dir)).toEqual([]);
    await hidden(app);
    await resources.close(app);
  }, 60_000);

  it("Guide suprême: a site the tasks read 5 times becomes a shortcut proposal", async ({ resources }) => {
    const { app, page, dir } = await launch(resources, ["guide-supreme"]);
    for (let i = 0; i < 5; i++) {
      await typed(page, `explique la date ${i}`);
      await expect.poll(() => phase(page), { timeout: 20_000, interval: 100 }).toBe("travail");
      await expect.poll(() => phase(page), { timeout: 30_000, interval: 200 }).toMatch(/veille|annonce|confirmation/);
      await atRest(page);
    }
    await expect.poll(() => suggestionKeys(dir), { timeout: 10_000, interval: 200 }).toContain("raccourci:developer.mozilla.org");
    await hidden(app);
    await resources.close(app);
  }, 180_000);
});
