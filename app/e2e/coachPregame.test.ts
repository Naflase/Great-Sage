import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ElectronApplication, Page } from "playwright";
import { describe, expect } from "vitest";
import type { BuildsFile } from "../core/coach/buildTable.js";
import type { CardView } from "../core/coach/card.js";
import { rawGame } from "../core/tests/coachFixture.js";
import { TEST_BUILDS_FILE } from "../core/tests/coachBuildFixture.js";
import { fullChampSelect, rawGameflow } from "../core/tests/coachLcuFixture.js";
import { scripted, startFakeLive, type FakeLive } from "./fakeLiveServer.js";
import { startFakeLcu, type FakeLcu, type FakeLcuState } from "./fakeLcuServer.js";
import { fakeEnv, it, type Resources } from "./resources.js";

// Claim under test: in the running app (fake mode, hidden windows), the League client is read only with the coach on,
// a ranked champion select shows the plan card and says one phrase, a spoken « oui » writes exactly the Sage's own page,
// the loading screen gives the first percentage with the personal level on, the live game hides the card, and a client
// that is absent, plays another mode or answers with another certificate shows and reads nothing.

const APP = join(import.meta.dirname, "..");
const ROOT_SETTINGS = join(APP, "..", "settings.json");
// Screenshots only when asked for: SAGE_E2E_SHOTS=<dir> (B-M9); without it nothing is written.
const SHOTS = process.env.SAGE_E2E_SHOTS || null;
async function shot(page: Page, name: string): Promise<void> {
  if (SHOTS === null) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, name) });
}
const SIX_ROWS = [
  "Face à Darius : 46 % sur 52 parties", "Départ : Lame de Doran ou Bouclier de Doran", "Fort avant 25 min · faible après 35 min",
  "Objectif : 7 sbires/min", "Runes : Conquérant · Poigne de l'immortel", "« oui » importe Conquérant",
];
const PLAN_READY = "告。作戦があります。";
const RUNES_IMPORTED = "了。ルーンを設定しました。";
const LIVE_AT = 1;   // the fake Live API serves a game only once the test moves its clock here

interface PregameHook { card(): CardView | null; said: string[]; notices: string[]; hear(text: string): void }

async function hidden(app: ElectronApplication): Promise<void> {
  const windows = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => ({ visible: w.isVisible(), focused: w.isFocused() })));
  for (const window of windows) expect(window).toEqual({ visible: false, focused: false });
}

const cardOf = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { __sageCoach: PregameHook }).__sageCoach.card());
const saidOf = (app: ElectronApplication) => app.evaluate(() => [...(globalThis as unknown as { __sageCoach: PregameHook }).__sageCoach.said]);
const noticesOf = (app: ElectronApplication) => app.evaluate(() => [...(globalThis as unknown as { __sageCoach: PregameHook }).__sageCoach.notices]);
const hear = (app: ElectronApplication, text: string) =>
  app.evaluate((_e, t) => (globalThis as unknown as { __sageCoach: PregameHook }).__sageCoach.hear(t), text);
const cardPage = (app: ElectronApplication): Page | undefined => app.windows().find((w) => w.url().endsWith("/coachCard.html"));
const planRows = (page: Page) => page.locator("#plan > div").allTextContents();

interface Rig { dir: string; ud: string; live: FakeLive; lcu: FakeLcu; certsDir: string }

/** One fake League client sharing its certificate with a fake Live API (one test CA, as the app reads one CA file). */
async function rig(resources: Resources, o: { state?: Partial<FakeLcuState>; foreignCa?: boolean } = {}): Promise<Rig> {
  const dir = resources.tempDir("sage-pregame-e2e-");
  const certsDir = resources.tempDir("sage-pregame-certs-");
  const live = await startFakeLive({ dir: certsDir, lines: scripted([{ t: LIVE_AT, raw: rawGame({ time: 5 }) }]) });
  const certs = o.foreignCa ? undefined
    : { ca: live.ca, cert: readFileSync(join(certsDir, "leaf.pem"), "utf8"), key: readFileSync(join(certsDir, "leaf.key"), "utf8") };
  // each answer 0-300 ms late: the app's polls never meet a perfectly regular client
  const lcu = await startFakeLcu({ dir: o.foreignCa ? resources.tempDir("sage-pregame-other-ca-") : certsDir, state: o.state, certs, latency: { seed: 17 } });
  return { dir, ud: join(dir, "ud"), live, lcu, certsDir };
}

async function launch(resources: Resources, r: Rig, o: { coach?: Record<string, unknown>; builds?: BuildsFile; lockfile?: string | null } = {}) {
  const settings = join(r.dir, "settings.json");
  const base = JSON.parse(readFileSync(ROOT_SETTINGS, "utf8")) as Record<string, unknown>;
  delete base.coach; // a developer's own coach section never leaks in
  writeFileSync(settings, JSON.stringify(o.coach ? { ...base, coach: o.coach } : base));
  const caFile = join(r.dir, "coach-ca.pem");
  writeFileSync(caFile, r.live.ca);
  const buildsFile = join(r.dir, "builds.json");
  writeFileSync(buildsFile, JSON.stringify(o.builds ?? TEST_BUILDS_FILE));
  const lockfile = o.lockfile === null ? join(r.dir, "no-lockfile-here") : o.lockfile ?? r.lcu.lockfile(r.dir);
  const app = await resources.launch({ args: [APP, `--user-data-dir=${r.ud}`],
    env: fakeEnv(r.dir, { SAGE_COACH_PORT: String(r.live.port), SAGE_COACH_CA_FILE: caFile, SAGE_COACH_LCU_LOCKFILE: lockfile,
      SAGE_COACH_BUILDS_FILE: buildsFile }) });
  const page = await app.firstWindow();
  await page.waitForSelector('#sage[data-phase="veille"]', { timeout: 15_000 });
  await app.evaluate(() => (globalThis as unknown as { __sageFakeFront(c: string): void }).__sageFakeFront("jeu"));
  return { app, settings };
}

const ON = { actif: true };
const PERSONAL = { actif: true, personnel: true, personnelAverti: true };

/** The plan card in the card window, its six rows painted. */
async function planShown(app: ElectronApplication): Promise<Page> {
  await expect.poll(() => cardPage(app) !== undefined, { timeout: 15_000, interval: 200 }).toBe(true);
  const page = cardPage(app)!;
  await expect.poll(() => planRows(page), { timeout: 15_000, interval: 200 }).toEqual(SIX_ROWS);
  return page;
}

describe.skipIf(!process.env.RUN_E2E)("League coach before the game (fake League client, hidden windows)", () => {
  it("coach off by default: the client is never called", async ({ resources }) => {
    const r = await rig(resources, { state: { phase: "ChampSelect" } });
    try {
      const { app } = await launch(resources, r);
      await new Promise((ok) => setTimeout(ok, 7_000));
      expect(r.lcu.hits).toBe(0);
      expect(cardPage(app)).toBeUndefined();
      await hidden(app);
      await resources.close(app);
    } finally { await r.lcu.close(); await r.live.close(); }
  }, 40_000);

  it("champion select shows the plan card", async ({ resources }) => {
    const r = await rig(resources, { state: { phase: "ChampSelect" } });
    try {
      const { app } = await launch(resources, r, { coach: ON });
      const page = await planShown(app);
      expect(await page.locator("#plan").isVisible()).toBe(true);
      expect(await page.locator("#loading").isHidden()).toBe(true);
      await new Promise((ok) => setTimeout(ok, 3_000));   // more polls: still one phrase
      expect(await saidOf(app)).toEqual([PLAN_READY]);
      expect(await cardOf(app)).toEqual({ kind: "plan", rows: SIX_ROWS, offer: 5 });
      expect(r.lcu.writes).toEqual([]);
      await shot(page, "plan-card.png");
      await hidden(app);
      await resources.close(app);
    } finally { await r.lcu.close(); await r.live.close(); }
  }, 60_000);

  it("« oui » imports into one page the Sage owns", async ({ resources }) => {
    const r = await rig(resources, { state: { phase: "ChampSelect" } });
    try {
      const first = await launch(resources, r, { coach: ON });
      const page = await planShown(first.app);
      await hear(first.app, "oui");
      await expect.poll(() => r.lcu.writes.length, { timeout: 10_000, interval: 100 }).toBe(1);
      expect(r.lcu.writes.map((w) => [w.method, w.path, w.status])).toEqual([["POST", "/lol-perks/v1/pages", 200]]);
      expect((r.lcu.writes[0].body as { name: string }).name).toBe("Grand Sage");
      await expect.poll(async () => (await planRows(page)).at(-1), { timeout: 10_000, interval: 100 }).toBe("Runes importées : Conquérant");
      await expect.poll(() => saidOf(first.app), { timeout: 5_000, interval: 100 }).toEqual([PLAN_READY, RUNES_IMPORTED]);
      await hear(first.app, "oui");
      await new Promise((ok) => setTimeout(ok, 3_000));
      expect(r.lcu.writes).toHaveLength(1);
      const owned = JSON.parse(readFileSync(join(r.ud, "coach-runes.json"), "utf8")) as { v: number; page: number };
      expect(owned).toEqual({ v: 1, page: 6 });   // the next id after the user's page 5
      await hidden(first.app);
      await resources.close(first.app);

      // A second launch on the same user data, with another first page for Garen: the Sage's page is replaced, not added.
      const garen = TEST_BUILDS_FILE.entries["garen:TOP"];
      const swapped: BuildsFile = { ...TEST_BUILDS_FILE, entries: { ...TEST_BUILDS_FILE.entries, "garen:TOP": { ...garen, runes: [garen.runes[1], garen.runes[0], garen.runes[2]] } } };
      const second = await launch(resources, r, { coach: ON, builds: swapped });
      await expect.poll(() => cardPage(second.app) !== undefined, { timeout: 15_000, interval: 200 }).toBe(true);
      const page2 = cardPage(second.app)!;
      await expect.poll(async () => (await planRows(page2)).at(-1), { timeout: 15_000, interval: 200 }).toBe("« oui » importe Poigne de l'immortel");
      await hear(second.app, "oui");
      await expect.poll(() => r.lcu.writes.length, { timeout: 10_000, interval: 100 }).toBe(2);
      expect(r.lcu.writes[1]).toMatchObject({ method: "PUT", path: `/lol-perks/v1/pages/${owned.page}`, status: 200 });
      expect((r.lcu.writes[1].body as { selectedPerkIds: number[] }).selectedPerkIds[0]).toBe(8437);
      await expect.poll(async () => (await planRows(page2)).at(-1), { timeout: 10_000, interval: 100 }).toBe("Runes importées : Poigne de l'immortel");
      expect(r.lcu.writes.some((w) => w.method === "DELETE")).toBe(false);
      expect(r.lcu.writes.some((w) => w.path === "/lol-perks/v1/pages/5")).toBe(false);   // the user's own page
      await hidden(second.app);
      await resources.close(second.app);
    } finally { await r.lcu.close(); await r.live.close(); }
  }, 120_000);

  it("a full rune book: nothing written", async ({ resources }) => {
    const r = await rig(resources, { state: { phase: "ChampSelect", ownedPageCount: 1 } });   // one editable page, the user's
    try {
      const { app } = await launch(resources, r, { coach: ON });
      const page = await planShown(app);
      await hear(app, "oui");
      await expect.poll(async () => (await planRows(page)).at(-1), { timeout: 10_000, interval: 100 })
        .toBe("Aucune page de runes libre : le Sage n'en supprime aucune");
      expect(r.lcu.writes).toEqual([]);
      await hidden(app);
      await resources.close(app);
    } finally { await r.lcu.close(); await r.live.close(); }
  }, 60_000);

  it("the loading screen gives the first percentage with the personal level on", async ({ resources }) => {
    const r = await rig(resources, { state: { phase: "ChampSelect", champSelect: fullChampSelect() } });
    try {
      const { app } = await launch(resources, r, { coach: PERSONAL });
      await expect.poll(() => cardOf(app), { timeout: 15_000, interval: 200 }).toMatchObject({ kind: "plan" });
      r.lcu.set({ phase: "InProgress" });
      await expect.poll(() => cardOf(app), { timeout: 10_000, interval: 200 })
        .toEqual({ kind: "loading", head: "Départ estimé : 51 %", allies: [], enemies: [] });
      const page = cardPage(app)!;
      await expect.poll(() => page.textContent("#head"), { timeout: 5_000, interval: 100 }).toBe("Départ estimé : 51 %");
      expect(await page.locator("#plan").isHidden()).toBe(true);
      await expect.poll(() => saidOf(app), { timeout: 5_000, interval: 100 }).toEqual([PLAN_READY, "告。予測勝率。"]);
      await shot(page, "loading-card.png");
      // the game clock runs: the in-game coach takes over, the card goes
      r.live.setTime(LIVE_AT);
      await expect.poll(() => cardOf(app), { timeout: 15_000, interval: 200 }).toBeNull();
      await expect.poll(() => page.locator("#loading").isHidden(), { timeout: 5_000, interval: 100 }).toBe(true);
      await hidden(app);
      await resources.close(app);
    } finally { await r.lcu.close(); await r.live.close(); }
  }, 60_000);

  it("with the personal level off, no head and no card at the loading screen", async ({ resources }) => {
    const r = await rig(resources, { state: { phase: "ChampSelect", champSelect: fullChampSelect() } });
    try {
      const { app } = await launch(resources, r, { coach: ON });
      await expect.poll(() => cardOf(app), { timeout: 15_000, interval: 200 }).toMatchObject({ kind: "plan" });
      r.lcu.set({ phase: "InProgress" });
      await expect.poll(() => cardOf(app), { timeout: 10_000, interval: 200 }).toBeNull();
      const page = cardPage(app)!;
      await expect.poll(() => page.locator("#plan").isHidden(), { timeout: 5_000, interval: 100 }).toBe(true);
      expect(await page.locator("#loading").isHidden()).toBe(true);
      await new Promise((ok) => setTimeout(ok, 4_000));
      expect(await cardOf(app)).toBeNull();
      expect(await saidOf(app)).toEqual([PLAN_READY]);
      await hidden(app);
      await resources.close(app);
    } finally { await r.lcu.close(); await r.live.close(); }
  }, 60_000);

  it("an ARAM champion select shows nothing", async ({ resources }) => {
    const r = await rig(resources, { state: { phase: "ChampSelect", gameflow: rawGameflow(450, 12) } });
    try {
      const { app } = await launch(resources, r, { coach: ON });
      await expect.poll(() => r.lcu.hits, { timeout: 15_000, interval: 200 }).toBeGreaterThan(0);
      await new Promise((ok) => setTimeout(ok, 6_000));
      expect(await cardOf(app)).toBeNull();
      expect(cardPage(app)).toBeUndefined();
      expect(await saidOf(app)).toEqual([]);
      await hidden(app);
      await resources.close(app);
    } finally { await r.lcu.close(); await r.live.close(); }
  }, 40_000);

  it("no lockfile: nothing shown, no note", async ({ resources }) => {
    const r = await rig(resources, { state: { phase: "ChampSelect" } });
    try {
      const { app } = await launch(resources, r, { coach: ON, lockfile: null });
      await new Promise((ok) => setTimeout(ok, 8_000));
      expect(r.lcu.hits).toBe(0);
      expect(cardPage(app)).toBeUndefined();
      expect(await noticesOf(app)).toEqual([]);
      expect(await saidOf(app)).toEqual([]);
      await hidden(app);
      await resources.close(app);
    } finally { await r.lcu.close(); await r.live.close(); }
  }, 40_000);

  it("a client whose certificate comes from another CA is never read", async ({ resources }) => {
    const r = await rig(resources, { state: { phase: "ChampSelect" }, foreignCa: true });
    try {
      const { app } = await launch(resources, r, { coach: ON });
      // three refused certificates, about three seconds apart: one notice, then nothing more is tried
      await expect.poll(() => noticesOf(app), { timeout: 20_000, interval: 200 })
        .toEqual(["Le coach n'a pas pu lire le client League : pas de plan d'avant-partie pour l'instant."]);
      await new Promise((ok) => setTimeout(ok, 4_000));
      expect(r.lcu.hits).toBe(0);   // its request handler never ran, the right password never sent to it
      expect(r.lcu.refusedAuth).toBe(0);
      expect(cardPage(app)).toBeUndefined();
      expect(existsSync(join(r.ud, "coach-runes.json"))).toBe(false);
      await hidden(app);
      await resources.close(app);
    } finally { await r.lcu.close(); await r.live.close(); }
  }, 50_000);
});
