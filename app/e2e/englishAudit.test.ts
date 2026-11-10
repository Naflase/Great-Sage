import { fakeEnv, it, type Resources } from "./resources.js";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ElectronApplication, Page } from "playwright";
import { describe, expect } from "vitest";
import { CATALOGUE } from "../core/catalogue.js";

const APP = join(import.meta.dirname, "..");
// Screenshots stay out of git (.superpowers/ is ignored) and out of the repo's e2e/out.
const SHOTS = join(APP, "..", ".superpowers", "sdd", "anglais", "shots");

// English audit (fake mode, hidden windows only): every window and state reachable without a real Sage, in English, must show no French.
// Nothing here takes the user's screen: resources.launch + SAGE_E2E_QUIET. `npm run build` first, then RUN_E2E=1.
const FRENCH_WORD = /\b(?:le|la|les|des|une|du|pour|avec|sans|dans|est|pas|vous|votre|tu|ton|mes|ce|cette|et|sur|rien|toujours|croissance|mémoire|compétence|compétences|fermer|terminer|retour|oui|non|aucun|aucune|jamais|projet|fiche|tâche|réglages|voix|écoute|lancer|ouvrir|choisir|suivant|continuer|rafraîchir|annuler)\b/i;
const FRENCH_ACCENT = /[àâçéèêëîïôùûüÿœ]/i;

/** Every text a window can show: its body (hidden parts included), the title, and the text-like attributes. */
const collect = (page: Page): Promise<string[]> => page.evaluate(() => {
  const out: string[] = [document.title];
  const body = document.body.cloneNode(true) as HTMLElement;
  body.querySelectorAll("script,style").forEach((n) => n.remove());
  out.push(...(body.textContent ?? "").split(/\n+/));
  document.querySelectorAll("*").forEach((e) => {
    for (const a of ["aria-label", "placeholder", "title", "alt", "value"]) { const v = e.getAttribute(a); if (v) out.push(v); }
  });
  return out.map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);
});

const findings: string[] = [];
const seen = new Set<string>();
function judge(label: string, lines: string[]): void {
  if (label.startsWith("onboarding-1-lang")) return; // the language step is bilingual by design: each language in its own words
  for (const line of lines) {
    if (label === "menu-page-langue" && /Français/.test(line)) continue; // a language is named in its own language
    if (/\[(?:rituel|ritual)\] \w+$/.test(line)) continue; // the fake ritual writer's stub, never in real mode
    if (/Grand Sage/.test(line) || ((FRENCH_ACCENT.test(line) || FRENCH_WORD.test(line)) && !/^[　-鿿\s·。、]+$/.test(line))) {
      const key = `${label}: ${line.slice(0, 160)}`;
      if (!seen.has(key)) { seen.add(key); findings.push(key); }
    }
  }
}

describe.skipIf(!process.env.RUN_E2E)("English audit (fake mode)", () => {
  mkdirSync(SHOTS, { recursive: true });

  function seedGrowth(dir: string): string {
    const file = join(dir, "croissance.json");
    const date = "2026-10-01T10:00:00.000Z";
    writeFileSync(file, JSON.stringify({
      version: 1, points: 40_000, compteurs: { analyses: 30, executions: 12, confirmations: 15, taches: 42, faits: 8 },
      competences: CATALOGUE.map((s) => ({ id: s.id, date })),
      preferences: [{ texte: "you work on a TypeScript project", date, origine: "auto" }, { texte: "you prefer short answers", date, origine: "voix" }],
      journal: [{ date, type: "competence", texte: "Skill acquired: Analyst" }],
      langages: [{ id: "typescript", points: 1200 }],
      raccourcis: { YouTube: "https://www.youtube.com" },
    }));
    return file;
  }

  async function launch(resources: Resources, extra: Record<string, string> = {}, opts: { seed?: boolean; settings?: object; files?: Record<string, object> } = {}) {
    const dir = resources.tempDir("sage-en-audit-");
    writeFileSync(join(dir, "settings.json"), JSON.stringify({ app: { language: "en" }, ...(opts.settings ?? {}) }));
    for (const [name, data] of Object.entries(opts.files ?? {})) writeFileSync(join(dir, name), JSON.stringify(data));
    const env = fakeEnv(dir, { SAGE_OBJECTIF: "100000", ...(opts.seed === false ? {} : { SAGE_GROWTH_FILE: seedGrowth(dir) }), ...extra });
    const app = await resources.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`], env });
    return { app, dir };
  }

  const windowOf = async (app: ElectronApplication, part: string): Promise<Page> => {
    for (let i = 0; i < 200; i++) {
      const w = app.windows().find((p) => p.url().split("?")[0]!.endsWith(part));
      if (w) return w;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`${part} never opened`);
  };

  async function shot(page: Page, label: string): Promise<void> {
    await page.screenshot({ path: join(SHOTS, `${label}.png`) });
    judge(label, await collect(page));
  }

  /** Past the opening greeting and the questions of a rich profile (habit, weather): each one is looked at, then answered « no ». */
  async function settle(page: Page, label: string): Promise<void> {
    const end = Date.now() + 60_000;
    let n = 0;
    while (Date.now() < end) {
      const phase = await page.getAttribute("#sage", "data-phase");
      if (phase === "veille") return;
      if (phase === "confirmation" && n < 4) { await page.waitForTimeout(700); await shot(page, `${label}-question-${++n}`); await page.click("#no").catch(() => undefined); }
      else if (phase === "annonce" && n < 4) { await page.waitForTimeout(900); await shot(page, `${label}-announce-${++n}`); }
      await page.waitForTimeout(500);
    }
  }

  it("the overlay through every phase of a task: listening, thinking, work, confirmation, announcement, failure, retry", async ({ resources }) => {
    const { app } = await launch(resources);
    const page = await app.firstWindow();
    await settle(page, "overlay-00-open");
    await shot(page, "overlay-00-rest");

    // Sample the phases of a read-only task, then an editing task with a confirmation, then a failing one and a retry.
    const run = async (name: string, phrase: string, until: string, click?: string) => {
      await page.evaluate((p) => window.sage.typed(p), phrase);
      const phases = new Set<string>();
      const end = Date.now() + 45_000;
      let n = 0;
      while (Date.now() < end) {
        const phase = await page.getAttribute("#sage", "data-phase");
        const extra = await page.evaluate(() => (document.getElementById("sage")!.dataset.celebration ?? "") + (document.getElementById("sage")!.dataset.outcome ?? ""));
        const key = `${phase}|${extra}`;
        if (phase && !phases.has(key) && n < 10) { phases.add(key); await shot(page, `overlay-${name}-${String(++n).padStart(2, "0")}-${phase}`); }
        if (phase === "confirmation" && click) await page.click(click).catch(() => undefined);
        if (phase === until && phases.size > 2) break;
        await page.waitForTimeout(350);
      }
      await page.waitForTimeout(1800); // the announcement settles
      await shot(page, `overlay-${name}-end`);
      await page.waitForSelector('#sage[data-phase="veille"]', { timeout: 60_000 }).catch(() => undefined);
    };
    await run("analyse", "analyze this project", "annonce");
    await run("fix", "fix the failing tests", "annonce", "#yes");
    await run("fail", "analyze this build and fail", "annonce");
    await run("retry", "retry analyzing the build", "annonce");
    await resources.close(app);
  }, 240_000);

  it("the typing box and its hint", async ({ resources }) => {
    const { app } = await launch(resources);
    const page = await app.firstWindow();
    await settle(page, "typed-00-open");
    await page.click("#mini");
    await page.waitForSelector("#typed-box:not([hidden])");
    await shot(page, "typed-1-open");
    await page.fill("#typed-input", "x".repeat(20));
    await page.press("#typed-input", "Enter");
    await page.waitForTimeout(800);
    await shot(page, "typed-2-sent");
    await resources.close(app);
  }, 90_000);

  it("the ring menu: main page and every submenu", async ({ resources }) => {
    const { app } = await launch(resources, { SAGE_DEMO: "menu" }, { settings: { brain: { grants: { rechercheLibre: false } } } });
    const page = await app.firstWindow();
    await page.waitForSelector('#ring-menu[data-page="main"] .node[data-key="confirmations"]', { timeout: 20_000 });
    await page.waitForTimeout(900);
    await shot(page, "menu-00-main");
    const keys = await page.$$eval("#ring-menu .node", (ns) => ns.map((n) => n.getAttribute("data-key") ?? ""));
    // Pages with a submenu of their own; the others act (toggle, open a window) and are visited elsewhere.
    for (const key of ["confirmations", "langue", "voix", "confiance", "agents"]) {
      if (!keys.includes(key)) { findings.push(`menu: no "${key}" entry (keys: ${keys.join(",")})`); continue; }
      await page.click(`#ring-menu .node[data-key="${key}"]`);
      await page.waitForSelector(`#ring-menu[data-page="${key}"]`, { timeout: 8_000 });
      await page.waitForTimeout(800);
      await shot(page, `menu-page-${key}`);
      await page.click('#ring-menu .node[data-key="retour"]');
      await page.waitForSelector('#ring-menu[data-page="main"]', { timeout: 8_000 });
      await page.waitForTimeout(500);
    }
    // Entries that act: the last one closes the menu, so each is picked in the same open menu only when it keeps it open.
    for (const key of ["aide", "muet", "theme", "fournisseur"]) {
      if (!keys.includes(key) || (await page.getAttribute("#ring-menu", "data-page")) !== "main") continue;
      await page.click(`#ring-menu .node[data-key="${key}"]`);
      await page.waitForTimeout(900);
      await shot(page, `menu-pick-${key}`);
    }
    await resources.close(app);
  }, 180_000);

  it("the Croissance panel: every tab, every skill sheet and its card", async ({ resources }) => {
    const { app } = await launch(resources, { SAGE_DEMO: "" });
    const page = await app.firstWindow();
    await settle(page, "growth-00-open");
    await page.evaluate(() => window.sage.typed("show your growth"));
    await page.waitForSelector('#growth[data-state="in"]', { timeout: 15_000 });
    await page.waitForTimeout(1200);
    await shot(page, "growth-1-view");
    for (const tab of ["comp", "code", "mem", "log", "vue"]) {
      await page.click(`#growth-tab-${tab}`);
      await page.waitForTimeout(500);
      await shot(page, `growth-tab-${tab}`);
    }
    // each skill's sheet (the card is inside it): all stars of the constellation, with the sheet text checked for French
    const skills = await page.$$eval("#growth-sky .g-node", (ns) => ns.map((n) => n.getAttribute("data-skill") ?? "").filter(Boolean));
    expect(skills.length).toBeGreaterThan(50);
    let k = 0;
    for (const id of skills) {
      await page.click(`#growth-sky .g-node[data-skill="${id}"]`);
      await page.waitForSelector("#growth-sheet:not([hidden])", { timeout: 5_000 });
      await page.waitForTimeout(80);
      const lines = await collect(page);
      judge(`sheet ${id}`, lines);
      if (k++ % 14 === 0) await shot(page, `growth-sheet-${id}`);
      await page.keyboard.press("Escape");
      await page.waitForSelector("#growth-sheet[hidden]", { state: "attached", timeout: 5_000 });
    }
    // the same list, through the cards of the Skills tab
    await page.click("#growth-tab-comp");
    judge("skills tab", await collect(page));
    await resources.close(app);
  }, 240_000);

  it("the Mémoire window, the Suggestions window and the voice log", async ({ resources }) => {
    const now = new Date().toISOString();
    const suggestion = (id: string, famille: string, etat: string, action: object) =>
      ({ id, cle: `k:${id}`, famille, titre: `Suggestion ${id}`, detail: "A detail.", etat, date: now, maj: now, action });
    const { app } = await launch(resources, { SAGE_MEMOIRE: "1", SAGE_SUGGESTIONS: "1", SAGE_VOICELOG: "1", SAGE_DEMO: "analyze this project" }, {
      files: { "suggestions.json": { version: 1, voix: { derniere: null, derniereCode: null }, observations: { variantes: {}, coupures: [], confirmations: [] },
        items: [suggestion("s1", "reglage", "nouvelle", { type: "confirmation" }), suggestion("s2", "reglage", "refusee", { type: "confirmation" })] } },
    });
    await app.firstWindow();
    const memoire = await windowOf(app, "memoire.html");
    await memoire.waitForSelector("#faits li.auto", { timeout: 40_000 });
    await shot(memoire, "memoire");
    const sugg = await windowOf(app, "suggestions.html");
    await sugg.waitForSelector("#liste li", { timeout: 20_000 });
    await shot(sugg, "suggestions");
    const log = await windowOf(app, "voicelog.html");
    await log.waitForTimeout(500);
    await shot(log, "voicelog");
    await sugg.click("#prochaine").catch(() => undefined);
    await sugg.waitForTimeout(1500);
    await shot(sugg, "suggestions-after-next");
    await resources.close(app);
  }, 120_000);

  it("the improvement window (opened by hand with a made-up change, hidden)", async ({ resources }) => {
    const { app } = await launch(resources, {}, { seed: false });
    await app.firstWindow();
    const view = { id: "i1", titre: "Shorter confirmations", resume: "Asks for confirmation only on risky actions.",
      diff: "diff --git a/app/core/menu.ts b/app/core/menu.ts\n--- a/app/core/menu.ts\n+++ b/app/core/menu.ts\n@@ -1 +1 @@\n-old\n+new\ndiff --git a/app/core/tests/menu.test.ts b/app/core/tests/menu.test.ts" };
    for (const state of ["pret", "applique", "publie", "nonpublie", "echec"]) {
      await app.evaluate(async ({ BrowserWindow }, a) => {
        const w = new BrowserWindow({ show: false, width: 960, height: 720, webPreferences: { preload: `${a.dist}/electron/ameliorationPreload.cjs`, contextIsolation: true, sandbox: true } });
        await w.loadFile(`${a.dist}/ui/amelioration.html`, { query: { lang: "en" } });
        w.webContents.send("amelioration-view", a.view, a.state);
      }, { dist: join(APP, "dist"), view, state });
      const w = await windowOf(app, "amelioration.html");
      await w.waitForTimeout(700);
      await shot(w, `amelioration-${state}`);
      await w.close().catch(() => undefined);
    }
    await resources.close(app);
  }, 90_000);

  it("the recovery window (opened by hand, hidden)", async ({ resources }) => {
    const { app } = await launch(resources, {}, { seed: false });
    await app.firstWindow();
    for (const cas of ["perdue", "differente"]) {
      await app.evaluate(async ({ BrowserWindow }, { dist, cas: c }) => {
        const w = new BrowserWindow({ show: false, width: 520, height: 420, webPreferences: { preload: `${dist}/electron/recuperationPreload.cjs`, contextIsolation: true, sandbox: true } });
        await w.loadFile(`${dist}/ui/recuperation.html`, { query: { cas: c, lang: "en" } });
      }, { dist: join(APP, "dist"), cas });
      const w = await windowOf(app, "recuperation.html");
      await w.waitForTimeout(500);
      await shot(w, `recuperation-${cas}`);
      await w.fill("#phrase", "wrong words").catch(() => undefined);
      await w.press("#phrase", "Enter").catch(() => undefined);
      await w.waitForTimeout(700);
      await shot(w, `recuperation-${cas}-error`);
      await w.close().catch(() => undefined);
    }
    await resources.close(app);
  }, 90_000);

  it("the onboarding, every step and its error states", async ({ resources }) => {
    const { app } = await launch(resources, { SAGE_ONBOARDING: "1" }, { seed: false, settings: {} });
    const ob = await windowOf(app, "onboarding.html");
    await ob.waitForSelector('#ob[data-step="lang"]');
    await shot(ob, "onboarding-1-lang");
    await ob.focus('.langs button[lang="en"]');
    await ob.keyboard.press("Enter");
    await ob.waitForSelector('#ob[data-step="intro"]');
    for (let i = 0; i < 8; i++) { await ob.waitForTimeout(1800); await shot(ob, `onboarding-2-intro-${i}`); if ((await ob.getAttribute("#ob", "data-step")) !== "intro") break; }
    await ob.keyboard.press("Escape").catch(() => undefined);
    await ob.waitForSelector('#ob[data-step="provider"]', { timeout: 20_000 });
    await ob.waitForTimeout(800);
    await shot(ob, "onboarding-3-provider");
    await ob.keyboard.press("Escape");
    await ob.waitForSelector('#ob[data-step="voice"]');
    await ob.waitForTimeout(600);
    await shot(ob, "onboarding-4-voice");
    await ob.click('button:has-text("REFRESH")').catch(() => undefined);
    await ob.waitForTimeout(800);
    await shot(ob, "onboarding-4-voice-found");
    await ob.click("button.yes").catch(() => undefined);
    await ob.waitForSelector('#ob[data-step="name"]', { timeout: 10_000 });
    await ob.waitForTimeout(500);
    await shot(ob, "onboarding-5-name");
    await ob.fill("#nom", "Aki");
    await ob.waitForTimeout(300);
    await shot(ob, "onboarding-5-name-typed");
    await ob.press("#nom", "Enter");
    await ob.waitForSelector('#ob[data-step="fin"]', { timeout: 20_000 });
    for (let i = 0; i < 10; i++) { await ob.waitForTimeout(2500); await shot(ob, `onboarding-6-fin-${i}`); }
    await ob.keyboard.press("Escape");
    await ob.waitForTimeout(1500);
    await shot(ob, "onboarding-6-fin-summary").catch(() => undefined);
    await resources.close(app);
  }, 180_000);

  it("reports the French found in English mode", () => {
    writeFileSync(join(SHOTS, "french-report.txt"), findings.join("\n") + "\n");
    expect(findings).toEqual([]);
  });
});
