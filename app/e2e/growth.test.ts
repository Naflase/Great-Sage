import { fakeEnv, it, type Resources } from "./resources.js";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect } from "vitest";

const APP = join(import.meta.dirname, "..");
const OUT = join(import.meta.dirname, "out");

// Fake mode (no voice, no Claude). `npm run build` first; the real app must be closed (single instance).
describe.skipIf(!process.env.RUN_E2E)("growth (fake mode)", () => {
  function growthFile(resources: Resources, seed: object) {
    const p = join(resources.tempDir("sage-growth-"), "croissance.json");
    writeFileSync(p, JSON.stringify({ version: 1, points: 0, ...seed }));
    return p;
  }
  async function launch(resources: Resources, file: string, objectif: number) {
    mkdirSync(OUT, { recursive: true });
    const app = await resources.launch({ args: [APP, `--user-data-dir=${resources.tempDir("sage-e2e-")}`], env: fakeEnv(resources.tempDir("sage-growth-env-"), { SAGE_DEMO: "analyse ce projet", SAGE_GROWTH_FILE: file, SAGE_OBJECTIF: String(objectif) }) });
    return { app, page: await app.firstWindow() };
  }

  it("unlocks Analyste after the 10th successful analysis", async ({ resources }) => {
    const file = growthFile(resources, { compteurs: { analyses: 9, executions: 0, confirmations: 0, taches: 9 } });
    const { app, page } = await launch(resources, file, 100_000);
    await page.waitForSelector('#sage[data-celebration="skill"]', { timeout: 30_000 });
    expect(await page.textContent("#herald .t")).toBe("解析者 · Analyste");
    await page.screenshot({ path: join(OUT, "5-competence.png") });
    await resources.close(app);
    expect(JSON.parse(readFileSync(file, "utf8")).competences.map((c: { id: string }) => c.id)).toEqual(["analyste"]);
  }, 60_000);

  it("the Croissance panel: a star opens its sheet, Échap closes it, the search finds a skill, « Fermer » really hides the panel", async ({ resources }) => {
    const file = growthFile(resources, { competences: [{ id: "analyste", date: "2026-10-01T10:00:00.000Z" }, { id: "naissance-eveil-eclair", date: "2026-10-01T10:00:00.000Z" }],
      compteurs: { analyses: 12, executions: 0, confirmations: 0, taches: 12 } });
    const app = await resources.launch({ args: [APP, `--user-data-dir=${resources.tempDir("sage-e2e-")}`], env: fakeEnv(resources.tempDir("sage-growth-env-"), { SAGE_DEMO: "montre ta croissance", SAGE_GROWTH_FILE: file, SAGE_OBJECTIF: "1000" }) });
    const page = await app.firstWindow();
    mkdirSync(OUT, { recursive: true });
    await page.waitForSelector('#growth[data-state="in"]', { timeout: 30_000 });
    expect(await page.locator("#growth-sky .g-node").count()).toBe(8); // 5 intrinsic, the Grand Sage, Analyste, Éveil éclair
    await page.click('#growth-sky .g-node[data-skill="analyste"]');
    await page.waitForSelector("#growth-sheet:not([hidden])", { timeout: 5_000 });
    expect(await page.textContent("#growth-sheet")).toContain("Sans bonus");
    expect(await page.textContent("#growth-sheet")).toContain("10 analyses réussies");
    await page.waitForTimeout(600);
    await page.screenshot({ path: join(OUT, "croissance-1-fiche.png") });
    await page.keyboard.press("Escape");
    await page.waitForSelector("#growth-stage:not(.open)", { state: "attached", timeout: 5_000 });
    await page.click("#growth-tab-comp");
    await page.fill("#growth-q", "eclair");
    expect(await page.locator("#growth-cards .g-cell:not([hidden])").count()).toBe(1);
    await page.screenshot({ path: join(OUT, "croissance-2-recherche.png") });
    expect(await page.getAttribute("#growth", "data-state")).toBe("in"); // the panel stays open until it is closed
    await page.click("#growth-close");
    await page.waitForSelector('#growth[data-state=""]', { state: "attached", timeout: 10_000 });
    expect(await page.evaluate(() => getComputedStyle(document.getElementById("growth")!).display)).toBe("none");
    await resources.close(app);
  }, 90_000);

  it("the Sage offers the evolution, « Oui » plays the sequence, then he stays gold", async ({ resources }) => {
    const file = growthFile(resources, {});
    const { app, page } = await launch(resources, file, 10);
    await page.waitForSelector('#evo[data-step="notice"]', { timeout: 30_000 });
    await page.waitForTimeout(900); // capture the notice mid-animation (its step is already reached)
    await page.screenshot({ path: join(OUT, "evo-1-notice.png") });
    await page.waitForSelector('#evo[data-step="world"]', { timeout: 20_000 });
    await page.waitForTimeout(700);
    await page.screenshot({ path: join(OUT, "evo-2-question.png") });
    await page.click("#evo-yes");
    for (const [step, name] of [["prog", "3-en-cours"], ["failed", "4-echec"], ["tiles", "5-tuiles"], ["veins", "6-veines"], ["ring", "7-successful"], ["emb", "8-raphael"]] as const) {
      await page.waitForSelector(`#evo[data-step="${step}"]`, { timeout: 30_000 });
      await page.waitForTimeout(step === "tiles" ? 3000 : step === "veins" ? 3500 : 800);
      await page.screenshot({ path: join(OUT, `evo-${name}.png`) });
    }
    await expect.poll(() => JSON.parse(readFileSync(file, "utf8")).evolution, { timeout: 15_000, interval: 100 }).not.toBeNull();
    await page.waitForSelector('#sage[data-phase="veille"][data-theme="raphael"]', { timeout: 30_000 });
    await page.screenshot({ path: join(OUT, "7-raphael-veille.png") });
    await resources.close(app);
  }, 180_000);
});
