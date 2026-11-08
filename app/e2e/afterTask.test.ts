import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ElectronApplication, Page } from "playwright";
import { describe, expect } from "vitest";
import { fakeEnv, it, type Resources } from "./resources.js";

const APP = join(import.meta.dirname, "..");
const SUITE = "lancer les tests du module date"; // fake.suite (fr): the fake brain's next step when one is asked

// Fake mode only: the fake brain, no network, windows never shown (SAGE_E2E_QUIET). Muted: the offer is a written note.
async function launch(resources: Resources, competences: string[]) {
  const dir = resources.tempDir("sage-apres-e2e-");
  writeFileSync(join(dir, "croissance.json"), JSON.stringify({ version: 1, points: 0,
    competences: competences.map((id) => ({ id, date: "2026-09-01T10:00:00.000Z" })) }));
  writeFileSync(join(dir, "settings.json"), JSON.stringify({ app: { muet: true } }));
  const app = await resources.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`], env: fakeEnv(dir, { SAGE_DEMO: "" }) });
  const page = await app.firstWindow();
  await page.waitForSelector('#sage[data-phase="veille"]', { timeout: 15_000 });
  await hidden(app);
  return { app, page };
}

async function hidden(app: ElectronApplication): Promise<void> {
  const windows = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => ({ visible: w.isVisible(), focused: w.isFocused() })));
  for (const window of windows) expect(window).toEqual({ visible: false, focused: false });
}

async function typed(page: Page, text: string): Promise<void> {
  expect(await page.evaluate((value) => window.sage.typed(value), text)).toBe(true);
}

const offer = (page: Page) => page.locator("#notes .note", { hasText: SUITE });

describe.skipIf(!process.env.RUN_E2E)("after a task: the next step offer (fake mode, hidden windows)", () => {
  it("with Anticipation, the offer is shown after the report; « non » starts nothing", async ({ resources }) => {
    const { app, page } = await launch(resources, ["anticipation"]);
    await typed(page, "combien de fichiers dans le projet");
    await expect.poll(() => offer(page).count(), { timeout: 20_000, interval: 100 }).toBe(1);
    await offer(page).locator('button[data-key="no"]').click();
    await expect.poll(() => page.getAttribute("#sage", "data-phase"), { timeout: 15_000, interval: 100 }).toBe("veille");
    await page.waitForTimeout(1_500);
    expect(await page.getAttribute("#sage", "data-phase")).toBe("veille"); // no task started
    expect(await offer(page).count()).toBe(0);
    await hidden(app);
    await resources.close(app);
  }, 60_000);

  it("without the skill, no offer", async ({ resources }) => {
    const { app, page } = await launch(resources, []);
    await typed(page, "combien de fichiers dans le projet");
    await expect.poll(() => page.locator("#notes .note", { hasText: "42" }).count(), { timeout: 20_000, interval: 100 }).toBeGreaterThan(0);
    await page.waitForTimeout(2_000);
    expect(await offer(page).count()).toBe(0);
    await hidden(app);
    await resources.close(app);
  }, 60_000);
});
