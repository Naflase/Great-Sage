import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron } from "playwright";
import { describe, expect, it } from "vitest";

const APP = join(import.meta.dirname, "..");
const OUT = join(import.meta.dirname, "out");

// Fake mode (no voice, no Claude). `npm run build` first; the real app must be closed (single instance).
describe.skipIf(!process.env.RUN_E2E)("growth (fake mode)", () => {
  function growthFile(seed: object) {
    const p = join(mkdtempSync(join(tmpdir(), "sage-growth-")), "croissance.json");
    writeFileSync(p, JSON.stringify({ version: 1, points: 0, ...seed }));
    return p;
  }
  async function launch(file: string, objectif: number) {
    mkdirSync(OUT, { recursive: true });
    const app = await electron.launch({ args: [APP, `--user-data-dir=${mkdtempSync(join(tmpdir(), "sage-e2e-"))}`], env: { ...process.env, SAGE_FAKE: "1", SAGE_DEMO: "analyse ce projet",
      SAGE_GROWTH_FILE: file, SAGE_OBJECTIF: String(objectif) } });
    return { app, page: await app.firstWindow() };
  }

  it("unlocks Analyste after the 10th successful analysis", async () => {
    const file = growthFile({ compteurs: { analyses: 9, executions: 0, confirmations: 0, taches: 9 } });
    const { app, page } = await launch(file, 100_000);
    await page.waitForSelector('#sage[data-celebration="skill"]', { timeout: 20_000 });
    expect(await page.textContent("#emblem-jp")).toBe("解析者");
    await page.screenshot({ path: join(OUT, "5-competence.png") });
    await app.close();
    expect(JSON.parse(readFileSync(file, "utf8")).competences.map((c: { id: string }) => c.id)).toEqual(["analyste"]);
  }, 60_000);

  it("evolves into Raphael and stays gold", async () => {
    const file = growthFile({});
    const { app, page } = await launch(file, 10);
    await page.waitForSelector('#sage[data-celebration="evolution"]', { timeout: 20_000 });
    await page.waitForTimeout(1500); // middle of the sequence: the white flash between the two worlds
    await page.screenshot({ path: join(OUT, "6-evolution.png") });
    await page.waitForSelector('#sage[data-phase="veille"][data-theme="raphael"]', { timeout: 20_000 });
    await page.screenshot({ path: join(OUT, "7-raphael-veille.png") });
    await app.close();
    expect(JSON.parse(readFileSync(file, "utf8")).evolution).not.toBeNull();
  }, 60_000);
});
