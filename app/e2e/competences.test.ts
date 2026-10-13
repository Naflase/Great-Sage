import { fakeEnv, it, type Resources } from "./resources.js";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect } from "vitest";

const APP = join(import.meta.dirname, "..");
const OUT = join(import.meta.dirname, "out");
const PROJET = "/tmp/sage-e2e-projet";

// Fake mode (no voice, no Claude). `npm run build` first; the real app must be closed (single instance).
describe.skipIf(!process.env.RUN_E2E)("compétences (fake mode)", () => {
  async function launch(resources: Resources, dir: string, demo: string, growth?: object) {
    mkdirSync(OUT, { recursive: true });
    const file = join(dir, "croissance.json");
    if (growth) writeFileSync(file, JSON.stringify({ version: 1, points: 0, ...growth }));
    const app = await resources.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`], env: fakeEnv(dir, { SAGE_DEMO: demo, SAGE_PROJECT_DIR: PROJET, SAGE_OBJECTIF: "100000000" }) });
    return { app, page: await app.firstWindow(), file };
  }

  it("a catalogue skill evolves: Analyste → Analyse rapide, announced in blue with 進化", async ({ resources }) => {
    const dir = resources.tempDir("sage-comp-");
    const { app, page, file } = await launch(resources, dir, "analyse ce projet",
      { competences: [{ id: "analyste", date: "2026-09-01T10:00:00.000Z" }], compteurs: { analyses: 99 } });
    await page.waitForSelector('#herald[data-kind="skill"][data-rank="extraordinaire"]', { state: "attached", timeout: 30_000 });
    expect(await page.textContent("#herald .kl")).toBe("進");
    expect(await page.textContent("#herald .t")).toBe("高速解析 · Analyse rapide — effet à venir");
    await page.waitForTimeout(1800); // the name is readable at 1.6 s and the 3.0 s herald is still up: diamond, rays and name all shown
    expect(await page.getAttribute("#herald", "data-kind")).toBe("skill"); // asserted BEFORE the (slow) screenshot: the herald ends at 3.0 s
    await page.screenshot({ path: join(OUT, "competence-1-evolution.png") });
    await resources.close(app);
    const saved = JSON.parse(readFileSync(file, "utf8"));
    expect(saved.competences).toEqual([{ id: "analyste", date: "2026-09-01T10:00:00.000Z", remplacee: "analyse-rapide" },
      expect.objectContaining({ id: "analyse-rapide" })]);
  }, 90_000);

  it("an emergent skill is born from a repeated request, its phrase relaunches it, and Croissance shows it", async ({ resources }) => {
    const dir = resources.tempDir("sage-comp-");
    const day = (k: number) => new Date(Date.now() - k * 86_400_000).toISOString();
    const key = `action:${PROJET}:analyse projet`;
    const first = await launch(resources, dir, "analyse ce projet", { signatures: { [key]: { type: "action", projet: PROJET, dates: [day(4), day(3), day(2), day(1)],
      libelle: "« analyse ce projet »", commande: "analyse ce projet", motsCles: ["analyse", "projet"] } } });
    await first.page.waitForSelector('#herald[data-kind="skill"][data-rank="courante"]', { state: "attached", timeout: 30_000 });
    expect(await first.page.textContent("#herald .mid")).toBe("Compétence acquise · émergente");
    expect(await first.page.textContent("#herald .t")).toBe("開拓 · Éclaireur du projet");
    await first.page.waitForTimeout(1800); // the 3.0 s herald is still up
    expect(await first.page.getAttribute("#herald", "data-kind")).toBe("skill"); // asserted before the slow screenshot
    await first.page.screenshot({ path: join(OUT, "competence-2-emergente.png") });
    await resources.close(first.app);
    const saved = JSON.parse(readFileSync(first.file, "utf8"));
    expect(saved.emergentes[0]).toMatchObject({ phrase: "nouvelle route", commande: "analyse ce projet", effets: ["raccourci"] });

    const second = await launch(resources, dir, "nouvelle route");
    await second.page.waitForFunction(() => document.getElementById("command")?.textContent === "« analyse ce projet »", undefined, { timeout: 15_000 });
    await second.page.waitForTimeout(1200); // capture mid-animation, after the shortcut text (the state that starts it) is shown
    await second.page.screenshot({ path: join(OUT, "competence-3-raccourci.png") });
    await resources.close(second.app);

    const third = await launch(resources, dir, "montre ta croissance");
    await third.page.waitForSelector('#sage[data-celebration="croissance"] #skills section[data-rank="courante"] li.emergente', { state: "attached", timeout: 15_000 });
    expect(await third.page.textContent("#skills li.emergente .marque")).toBe("émergente"); // asserted as soon as the panel is up: it goes away with the (short) announcement
    await third.page.waitForTimeout(700); // capture mid-animation; the celebration selector that starts it is already attached
    await third.page.screenshot({ path: join(OUT, "competence-4-croissance.png") });
    await resources.close(third.app);
  }, 180_000);
});
