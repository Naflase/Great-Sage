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

  async function panelLaunch(resources: Resources, settings: object = {}) {
    const dir = resources.tempDir("sage-panel-");
    writeFileSync(join(dir, "settings.json"), JSON.stringify({ app: settings }));
    const file = growthFile(resources, { competences: [{ id: "analyste", date: "2026-10-01T10:00:00.000Z" }],
      compteurs: { analyses: 0, executions: 0, confirmations: 0, taches: 0 } });
    const app = await resources.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`],
      env: fakeEnv(dir, { SAGE_GROWTH_FILE: file, SAGE_OBJECTIF: "100000", SAGE_DEMO: "" }) });
    const page = await app.firstWindow();
    await page.waitForSelector('#sage[data-phase="veille"]');
    return { app, page, file };
  }

  it("Fermer restores native click-through after hovering the panel", async ({ resources }) => {
    const { app, page } = await panelLaunch(resources);
    // Record the actual native calls, preserving their behavior and the hidden window.
    await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      const original = win.setIgnoreMouseEvents.bind(win);
      const calls: boolean[] = [];
      (globalThis as unknown as { mouseCalls: boolean[] }).mouseCalls = calls;
      win.setIgnoreMouseEvents = (ignore, options) => { calls.push(ignore); original(ignore, options); };
    });
    await page.evaluate(() => window.sage.typed("montre ta croissance"));
    await page.waitForSelector('#growth[data-state="in"]');
    expect(await page.textContent("#growth-close")).toBe("Fermer");
    await page.locator("#growth-close").hover();
    const lastCall = () => app.evaluate(() => (globalThis as unknown as { mouseCalls: boolean[] }).mouseCalls.at(-1));
    await expect.poll(lastCall).toBe(false);
    await page.click("#growth-close");
    await page.waitForSelector('#growth[data-state=""]', { state: "attached" });
    expect(await page.evaluate(() => getComputedStyle(document.getElementById("growth")!).display)).toBe("none");
    await expect.poll(lastCall).toBe(true);
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().every(w => !w.isVisible()))).toBe(true);
  }, 60_000);

  it("Tab reaches a star; Enter opens its sheet; two Escapes close sheet then panel", async ({ resources }) => {
    const { page } = await panelLaunch(resources);
    await page.evaluate(() => window.sage.typed("montre ta croissance"));
    await page.waitForSelector('#growth[data-state="in"]');
    await page.locator("#growth-tab-vue").focus();
    let star = false;
    for (let i = 0; i < 30 && !star; i++) {
      await page.keyboard.press("Tab");
      star = await page.evaluate(() => !!document.activeElement?.matches("#growth-sky .g-node"));
    }
    expect(star).toBe(true);
    const skill = await page.evaluate(() => document.activeElement?.getAttribute("data-skill"));
    await page.keyboard.press("Enter");
    await page.waitForSelector("#growth-sheet:not([hidden])");
    await page.keyboard.press("Escape");
    await page.waitForSelector("#growth-sheet[hidden]", { state: "attached" });
    expect(await page.getAttribute("#growth", "data-state")).toBe("in");
    expect(await page.evaluate(() => document.activeElement?.getAttribute("data-skill"))).toBe(skill);
    await page.keyboard.press("Escape");
    await page.waitForSelector('#growth[data-state=""]', { state: "attached" });
  }, 60_000);

  it("ferme closes only a shown panel, otherwise runs the normal fake task", async ({ resources }) => {
    const { page, file } = await panelLaunch(resources);
    await page.evaluate(() => window.sage.typed("montre ta croissance"));
    await page.waitForSelector('#growth[data-state="in"]');
    expect(await page.evaluate(() => window.sage.typed("ferme"))).toBe(true);
    await page.waitForSelector('#growth[data-state=""]', { state: "attached" });
    expect(JSON.parse(readFileSync(file, "utf8")).compteurs.taches).toBe(0);
    await page.waitForSelector('#sage[data-phase="veille"]');
    await page.click("#mini");
    await page.fill("#typed-input", "ferme");
    await page.press("#typed-input", "Enter");
    await page.waitForSelector('#sage[data-phase="travail"]');
    await page.waitForSelector('#sage[data-phase="annonce"]', { timeout: 20_000 });
    expect(await page.textContent("#result-title")).toBe("解析完了。");
    await expect.poll(() => JSON.parse(readFileSync(file, "utf8")).compteurs.taches).toBe(1);
    expect(await page.evaluate(() => getComputedStyle(document.getElementById("growth")!).display)).toBe("none");
  }, 60_000);

  it("English shows Close and No bonus for a no-effect skill", async ({ resources }) => {
    const { page } = await panelLaunch(resources, { language: "en" });
    await page.evaluate(() => window.sage.typed("montre ta croissance"));
    await page.waitForSelector('#growth[data-state="in"]');
    expect(await page.textContent("#growth-close")).toBe("Close");
    await page.click('#growth-sky .g-node[data-skill="analyste"]');
    await page.waitForSelector("#growth-sheet:not([hidden])");
    expect(await page.textContent("#growth-sheet .g-nob")).toBe("No bonus");
  }, 60_000);

  it("reduced motion enters in the final state and closes without an exit state", async ({ resources }) => {
    const { page } = await panelLaunch(resources, { animations: "reduit" });
    await page.evaluate(() => {
      const panel = document.getElementById("growth")!;
      panel.setAttribute("data-e2e-states", "");
      new MutationObserver(records => {
        panel.setAttribute("data-e2e-states", panel.getAttribute("data-e2e-states") + records.map(r => r.oldValue ?? "").join(",") + ",");
      }).observe(panel, { attributes: true, attributeFilter: ["data-state"], attributeOldValue: true });
    });
    await page.evaluate(() => window.sage.typed("montre ta croissance"));
    await page.waitForSelector('#growth[data-state="in"]');
    expect(await page.getAttribute("#sage", "data-still")).toBe("on");
    expect(await page.evaluate(() => ["#growth", "#growth .g-stars", "#growth .g-sum"].map(selector => {
      const style = getComputedStyle(document.querySelector(selector)!);
      return { animation: style.animationName, opacity: style.opacity, transform: style.transform };
    }))).toEqual(Array(3).fill({ animation: "none", opacity: "1", transform: "none" }));
    await page.click("#growth-close");
    await page.waitForSelector('#growth[data-state=""]', { state: "attached" });
    expect(await page.getAttribute("#growth", "data-e2e-states")).not.toMatch(/wait|out/);
    expect(await page.evaluate(() => getComputedStyle(document.getElementById("growth")!).display)).toBe("none");
  }, 60_000);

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
    // the 8-step sequence (≈ 12 s): each capture lands inside its step (prog 1.4 s, tiles 2.75 s, veins 2.42 s, ring 1.2 s)
    for (const [step, name] of [["prog", "3-en-cours"], ["tiles", "5-tuiles"], ["veins", "6-veines"], ["ring", "7-successful"], ["emb", "8-raphael"]] as const) {
      await page.waitForSelector(`#evo[data-step="${step}"]`, { timeout: 30_000 });
      await page.waitForTimeout(step === "tiles" ? 2000 : step === "veins" ? 1600 : step === "ring" ? 500 : step === "prog" ? 600 : 800);
      await page.screenshot({ path: join(OUT, `evo-${name}.png`) });
    }
    await expect.poll(() => JSON.parse(readFileSync(file, "utf8")).evolution, { timeout: 15_000, interval: 100 }).not.toBeNull();
    await page.waitForSelector('#sage[data-phase="veille"][data-theme="raphael"]', { timeout: 30_000 });
    await page.screenshot({ path: join(OUT, "7-raphael-veille.png") });
    await resources.close(app);
  }, 180_000);
});
