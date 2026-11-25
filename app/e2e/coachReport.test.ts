import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ElectronApplication, Page } from "playwright";
import { describe, expect } from "vitest";
import type { CardView } from "../core/coach/card.js";
import { LCU_PATHS } from "../core/coach/lcuData.js";
import type { ReportView } from "../core/coach/report.js";
import { rawEvents, rawGame } from "../core/tests/coachFixture.js";
import { TEST_BUILDS_FILE } from "../core/tests/coachBuildFixture.js";
import { fullChampSelect, rawChampSelect, SECRET_GAME_ID, SECRET_PUUID } from "../core/tests/coachLcuFixture.js";
import { scripted, startFakeLive, type FakeLive } from "./fakeLiveServer.js";
import { startFakeLcu, type FakeLcu, type FakeLcuState } from "./fakeLcuServer.js";
import { fakeEnv, it, type Resources } from "./resources.js";

// Claim under test: in the running app (fake mode, hidden windows), a won Rift game of at least five minutes opens the
// post-game report once the game ends: its rows painted, one Japanese phrase said, its points to work on kept in a 0600
// file with no name and no number; the plan of the champion select and the client's end-of-game stats join it (in either
// order); « cache » and « montre » reach it, « cache » hiding that report alone (R22); the next champion select closes it
// and shows the points again, also after a relaunch. A curve is drawn only with a tipping point (R26). With « Bilan
// d'après-partie » off, or after a remake, nothing is shown, written or read.

const APP = join(import.meta.dirname, "..");
const ROOT_SETTINGS = join(APP, "..", "settings.json");
// Screenshots only when asked for: SAGE_E2E_SHOTS=<dir>; capturePage of the hidden window, never the screen.
const SHOTS = process.env.SAGE_E2E_SHOTS || null;

const REPORT_READY = "告。試合の分析があります。";
const PLAN_READY = "告。作戦があります。";
const WITHOUT_PLAN = ["À retenir : vision 0,4/min", "Sbires 4,0/min", "Vision 8 · participation 83 %"];
const FULL = [
  "À retenir : sbires 4,0/min (objectif 7) · vision 0,4/min", "Sbires 4,0/min · plan : 7",
  "Plan : Trinité — · Briseur de foulées — · Gage de Sterak —", "Vision 8 · participation 83 % · 30 % des dégâts",
];
const REMINDER = [
  "Face à Darius : 46 % sur 52 parties", "Départ : Lame de Doran ou Bouclier de Doran", "Objectif : 7 sbires/min",
  "À retenir : sbires · vision", "Runes : Conquérant · Poigne de l'immortel", "« oui » importe Conquérant",
];
// plan 22's curve of this game: the coach on, the personal level off, the placeholder weights of a development fake run.
// Flat, no tipping point: the report draws no curve (R26).
const CURVE = { points: [{ minute: 18, pct: 58 }, { minute: 19, pct: 58 }, { minute: 20, pct: 58 }], tips: [], result: "Win", joinedAt: 18 };
const LESSONS = "coach-lessons.json";

// The fake Live API's clock: nothing served at 0 (no game), then 18:50, 19:01 and the end.
const GAME_AT = 1;
const TICK_AT = 2;
const END_AT = 3;
const ended = (time: number) => rawGame({ time, events: [...rawEvents(), { EventID: 9, EventName: "GameEnd", EventTime: time, Result: "Win" }] });
const WON = [{ t: GAME_AT, raw: rawGame({ time: 1130 }) }, { t: TICK_AT, raw: rawGame({ time: 1141 }) }, { t: END_AT, raw: ended(1201) }];
// The same game with a Baron taken by the player's team at 19:45: the placeholder weights give 74 % at 20:00, a tipping point.
const BARON = { EventID: 9, EventName: "BaronKill", EventTime: 1185, Stolen: "False", KillerName: "Joueur2", Assisters: ["Joueur1"] };
const TIPPED = [WON[0], WON[1], { t: END_AT, raw: rawGame({ time: 1201, events: [...rawEvents(), BARON, { EventID: 10, EventName: "GameEnd", EventTime: 1201, Result: "Win" }] }) }];
const TIPPED_CURVE = {
  points: [{ minute: 18, pct: 58 }, { minute: 19, pct: 58 }, { minute: 20, pct: 74 }],
  tips: [{ minute: 20, from: 58, to: 74, causes: [{ kind: "baron", ours: true }] }], result: "Win", joinedAt: 18,
};
// A remake: the game ends at 4:10, before REPORT_MIN_S.
const early = rawEvents().filter((e) => (e as { EventTime: number }).EventTime <= 230);
const REMAKE = [
  { t: GAME_AT, raw: rawGame({ time: 230, events: early }) }, { t: TICK_AT, raw: rawGame({ time: 241, events: early }) },
  { t: END_AT, raw: rawGame({ time: 250, events: [...early, { EventID: 9, EventName: "GameEnd", EventTime: 250, Result: "Win" }] }) },
];

interface ReportHook {
  lines: string[]; phase(): string; curve(): unknown; card(): CardView | null; said: string[]; hear(text: string): void;
  report(): ReportView | null; reportShown(): boolean;
}
const hookOf = (app: ElectronApplication) => app.evaluate(() => {
  const h = (globalThis as unknown as { __sageCoach: ReportHook }).__sageCoach;
  return { lines: [...h.lines], phase: h.phase(), curve: h.curve(), card: h.card(), said: [...h.said], report: h.report(), shown: h.reportShown() };
});
const hear = (app: ElectronApplication, text: string) =>
  app.evaluate((_e, t) => (globalThis as unknown as { __sageCoach: ReportHook }).__sageCoach.hear(t), text);
const reportPage = (app: ElectronApplication): Page | undefined => app.windows().find((w) => w.url().endsWith("/coachReport.html"));
const cardPage = (app: ElectronApplication): Page | undefined => app.windows().find((w) => w.url().endsWith("/coachCard.html"));
const rowsOf = (page: Page) => page.locator("#rows > div").allTextContents();
const said = async (app: ElectronApplication, jp: string) => (await hookOf(app)).said.filter((p) => p === jp).length;
const eogReads = (r: Rig) => r.lcu.paths.filter((p) => p === LCU_PATHS.eog).length;
const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

async function hidden(app: ElectronApplication): Promise<void> {
  const windows = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => ({ visible: w.isVisible(), focused: w.isFocused() })));
  for (const window of windows) expect(window).toEqual({ visible: false, focused: false });
}

/** The report window as the hidden window paints it (capturePage, never the screen); only with SAGE_E2E_SHOTS. */
async function shot(app: ElectronApplication, name: string): Promise<void> {
  if (SHOTS === null) return;
  const png = await app.evaluate(async ({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().endsWith("/coachReport.html"));
    return w ? (await w.webContents.capturePage()).toPNG().toString("base64") : null;
  });
  expect(png).not.toBeNull();
  mkdirSync(SHOTS, { recursive: true });
  writeFileSync(join(SHOTS, name), Buffer.from(png!, "base64"));
}

interface Rig { dir: string; ud: string; live: FakeLive; lcu: FakeLcu }

/** One fake League client sharing its certificate with a fake Live API (one test CA, as the app reads one CA file). */
async function rig(resources: Resources, o: { state?: Partial<FakeLcuState>; game?: ReadonlyArray<{ t: number; raw: unknown }> } = {}): Promise<Rig> {
  const dir = resources.tempDir("sage-report-e2e-");
  const certsDir = resources.tempDir("sage-report-certs-");
  const live = await startFakeLive({ dir: certsDir, lines: scripted(o.game ?? WON) });
  const certs = { ca: live.ca, cert: readFileSync(join(certsDir, "leaf.pem"), "utf8"), key: readFileSync(join(certsDir, "leaf.key"), "utf8") };
  // each answer 0-300 ms late: the app's polls never meet a perfectly regular client
  const lcu = await startFakeLcu({ dir: certsDir, state: o.state, certs, latency: { seed: 29 } });
  return { dir, ud: join(dir, "ud"), live, lcu };
}

async function launch(resources: Resources, r: Rig, o: { coach?: Record<string, unknown>; lockfile?: null } = {}) {
  const settings = join(r.dir, "settings.json");
  const base = JSON.parse(readFileSync(ROOT_SETTINGS, "utf8")) as Record<string, unknown>;
  delete base.coach; // a developer's own coach section never leaks in
  writeFileSync(settings, JSON.stringify({ ...base, coach: o.coach ?? ON }));
  const caFile = join(r.dir, "coach-ca.pem");
  writeFileSync(caFile, r.live.ca);
  const buildsFile = join(r.dir, "builds.json");
  writeFileSync(buildsFile, JSON.stringify(TEST_BUILDS_FILE));
  const lockfile = o.lockfile === null ? join(r.dir, "no-lockfile-here") : r.lcu.lockfile(r.dir);
  const app = await resources.launch({ args: [APP, `--user-data-dir=${r.ud}`],
    env: fakeEnv(r.dir, { SAGE_COACH_PORT: String(r.live.port), SAGE_COACH_CA_FILE: caFile, SAGE_COACH_LCU_LOCKFILE: lockfile,
      SAGE_COACH_BUILDS_FILE: buildsFile }) });
  const page = await app.firstWindow();
  await page.waitForSelector('#sage[data-phase="veille"]', { timeout: 15_000 });
  await app.evaluate(() => (globalThis as unknown as { __sageFakeFront(c: string): void }).__sageFakeFront("jeu"));
  return app;
}

const ON = { actif: true };

/** The app has answered at least one poll of the fake Live API made after this call (one request at a time). */
async function polled(r: Rig): Promise<void> {
  const mark = r.live.hits;
  await expect.poll(() => r.live.hits, { timeout: 10_000, interval: 100 }).toBeGreaterThanOrEqual(mark + 2);
}

/** The Live API's game: started (18:50), its 19:01 poll seen, then its end; `beforeEnd` runs between the last two. */
async function playGame(app: ElectronApplication, r: Rig, beforeEnd?: () => Promise<void>): Promise<void> {
  r.live.setTime(GAME_AT);
  await expect.poll(async () => (await hookOf(app)).phase, { timeout: 15_000, interval: 200 }).toBe("live");
  r.live.setTime(TICK_AT);
  await polled(r);
  await beforeEnd?.();
  r.live.setTime(END_AT);
  await expect.poll(async () => (await hookOf(app)).phase, { timeout: 10_000, interval: 200 }).toBe("idle");
}

/** The report's window, its rows painted as `rows`. */
async function reportShown(app: ElectronApplication, rows: readonly string[]): Promise<Page> {
  await expect.poll(() => reportPage(app) !== undefined, { timeout: 10_000, interval: 200 }).toBe(true);
  const page = reportPage(app)!;
  await expect.poll(() => rowsOf(page), { timeout: 10_000, interval: 200 }).toEqual(rows);
  return page;
}

/** A ranked champion select with its plan card, its loading screen, the game, and the client's end-of-game screen. */
async function fullGame(app: ElectronApplication, r: Rig, order: "end first" | "stats first" = "end first"): Promise<Page> {
  await expect.poll(async () => (await hookOf(app)).card, { timeout: 15_000, interval: 200 }).toMatchObject({ kind: "plan" });
  r.lcu.set({ phase: "InProgress" });
  await expect.poll(async () => (await hookOf(app)).card, { timeout: 10_000, interval: 200 }).toBeNull();   // the personal level off: no loading card
  if (order === "end first") {
    await playGame(app, r);
    // The client's end-of-game screen comes once the game process is gone, after the report opened (R5).
    await expect.poll(async () => (await hookOf(app)).report, { timeout: 10_000, interval: 200 }).not.toBeNull();
    expect(eogReads(r)).toBe(0);
    r.lcu.set({ phase: "EndOfGame" });
  } else {
    // A late GameEnd poll: the client's stats are in before the game's end reaches the coach (R5).
    await playGame(app, r, async () => {
      r.lcu.set({ phase: "EndOfGame" });
      await expect.poll(() => eogReads(r), { timeout: 10_000, interval: 100 }).toBe(1);
      await pause(500);
      expect((await hookOf(app)).report).toBeNull();
    });
  }
  return reportShown(app, FULL);
}

/** The lessons file as written: its entries, its mode, and no name, tag or identifier in its text. */
function lessonsOnDisk(r: Rig): { champions: Record<string, { day: string; points: string[] }> } {
  const path = join(r.ud, LESSONS);
  const text = readFileSync(path, "utf8");
  expect(statSync(path).mode & 0o777).toBe(0o600);
  for (const bit of ["Joueur", "TEST", "#", "Pseudo", SECRET_PUUID, String(SECRET_GAME_ID)]) expect(text).not.toContain(bit);
  return JSON.parse(text) as { champions: Record<string, { day: string; points: string[] }> };
}

describe.skipIf(!process.env.RUN_E2E)("League coach after the game (fake Live API and League client, hidden windows)", () => {
  it("a won game shows the report", async ({ resources }) => {
    const r = await rig(resources);
    try {
      const app = await launch(resources, r, { lockfile: null });
      await playGame(app, r);
      const page = await reportShown(app, WITHOUT_PLAN);
      expect(await page.locator("#report").isHidden()).toBe(false);
      expect((await hookOf(app)).report?.rows).toEqual(WITHOUT_PLAN);
      // the curve of this game has no tipping point: no curve block (R26), the curve itself still kept
      expect((await hookOf(app)).report?.curve).toBeNull();
      expect(await page.locator("#curve").isHidden()).toBe(true);
      expect((await hookOf(app)).curve).toEqual(CURVE);
      await pause(3_000);   // more polls of the ended game: still one phrase, the same report
      expect(await said(app, REPORT_READY)).toBe(1);
      expect(await rowsOf(page)).toEqual(WITHOUT_PLAN);
      const kept = lessonsOnDisk(r);
      expect(Object.keys(kept.champions)).toEqual(["garen"]);
      expect(kept.champions.garen.points).toEqual(["vision"]);
      await hidden(app);
      await resources.close(app);
    } finally { await r.lcu.close(); await r.live.close(); }
  }, 60_000);

  it("« cache » after the end hides the report, « montre » shows it again, still painted (R1); the coach turned off closes it", async ({ resources }) => {
    const r = await rig(resources);
    try {
      const app = await launch(resources, r, { lockfile: null });
      await playGame(app, r);
      const page = await reportShown(app, WITHOUT_PLAN);
      expect((await hookOf(app)).shown).toBe(true);
      await hear(app, "cache");
      await expect.poll(async () => (await hookOf(app)).shown, { timeout: 5_000, interval: 100 }).toBe(false);
      expect((await hookOf(app)).report?.rows).toEqual(WITHOUT_PLAN);   // hidden, not closed
      await hear(app, "montre");
      await expect.poll(async () => (await hookOf(app)).shown, { timeout: 5_000, interval: 100 }).toBe(true);
      expect(await rowsOf(page)).toEqual(WITHOUT_PLAN);
      expect(await page.locator("#report").isHidden()).toBe(false);
      expect(await said(app, REPORT_READY)).toBe(1);   // « montre » says nothing more
      await hear(app, "désactive le coach");
      await expect.poll(async () => (await hookOf(app)).report, { timeout: 5_000, interval: 100 }).toBeNull();
      expect((await hookOf(app)).shown).toBe(false);
      await expect.poll(() => rowsOf(page), { timeout: 5_000, interval: 100 }).toEqual([]);
      await hidden(app);
      await resources.close(app);
    } finally { await r.lcu.close(); await r.live.close(); }
  }, 60_000);

  it("the full report with the plan and the end-of-game stats", async ({ resources }) => {
    const r = await rig(resources, { state: { phase: "ChampSelect", champSelect: fullChampSelect() } });
    try {
      const app = await launch(resources, r);
      await fullGame(app, r);
      expect((await hookOf(app)).report?.rows).toEqual(FULL);
      await pause(4_000);   // more idle polls of the end-of-game screen: no second read, no second phrase
      expect(eogReads(r)).toBe(1);
      expect(await said(app, REPORT_READY)).toBe(1);
      expect(await said(app, PLAN_READY)).toBe(1);
      expect(lessonsOnDisk(r).champions.garen.points).toEqual(["cs", "vision"]);
      await shot(app, "coach-report.png");
      await hidden(app);
      await resources.close(app);
    } finally { await r.lcu.close(); await r.live.close(); }
  }, 90_000);

  it("stats read before the game's end reaches the coach are in the report when it opens (R5)", async ({ resources }) => {
    const r = await rig(resources, { state: { phase: "ChampSelect", champSelect: fullChampSelect() } });
    try {
      const app = await launch(resources, r);
      await fullGame(app, r, "stats first");
      expect((await hookOf(app)).report?.rows).toEqual(FULL);
      expect(eogReads(r)).toBe(1);
      expect(await said(app, REPORT_READY)).toBe(1);
      await hidden(app);
      await resources.close(app);
    } finally { await r.lcu.close(); await r.live.close(); }
  }, 90_000);

  it("the next champion select shows the reminder, also after « cache » hid the report (R22)", async ({ resources }) => {
    const r = await rig(resources, { state: { phase: "ChampSelect", champSelect: fullChampSelect() } });
    try {
      const first = await launch(resources, r);
      await fullGame(first, r);
      expect(await said(first, PLAN_READY)).toBe(1);
      // « cache » with only the report up hides that report alone: the next select is untouched
      await hear(first, "cache");
      await expect.poll(async () => (await hookOf(first)).shown, { timeout: 5_000, interval: 100 }).toBe(false);
      r.live.setTime(0);   // the game process is gone
      // The next game's draft, Garen again, its top laner on the other side not inferred: Darius alone so far.
      r.lcu.set({ phase: "ChampSelect", champSelect: rawChampSelect() });
      await expect.poll(async () => (await hookOf(first)).report, { timeout: 10_000, interval: 200 }).toBeNull();
      const card = cardPage(first)!;
      await expect.poll(() => card.locator("#plan > div").allTextContents(), { timeout: 15_000, interval: 200 }).toEqual(REMINDER);
      expect(await rowsOf(reportPage(first)!)).toEqual([]);   // the report page cleared, not left painted
      // the card is not hidden: its phrase is said (a hidden card says nothing, R32)
      await expect.poll(() => said(first, PLAN_READY), { timeout: 5_000, interval: 100 }).toBe(2);
      await hidden(first);
      await resources.close(first);

      // A second launch on the same user data: the points come from the file.
      const second = await launch(resources, r);
      await expect.poll(() => cardPage(second) !== undefined, { timeout: 15_000, interval: 200 }).toBe(true);
      await expect.poll(() => cardPage(second)!.locator("#plan > div").allTextContents(), { timeout: 15_000, interval: 200 }).toEqual(REMINDER);
      expect(reportPage(second)).toBeUndefined();
      await hidden(second);
      await resources.close(second);
    } finally { await r.lcu.close(); await r.live.close(); }
  }, 150_000);

  it("with « Bilan d'après-partie » the only client function on, the client is still read for the end-of-game stats", async ({ resources }) => {
    const r = await rig(resources, { state: { phase: "ChampSelect", champSelect: fullChampSelect() } });
    try {
      const app = await launch(resources, r, { coach: { actif: true, fonctions: { plan: false, runes: false, profils: false } } });
      await expect.poll(() => r.lcu.paths.includes(LCU_PATHS.champSelect), { timeout: 15_000, interval: 200 }).toBe(true);   // the select followed
      r.lcu.set({ phase: "InProgress" });
      await playGame(app, r);
      await reportShown(app, WITHOUT_PLAN);   // no plan: the function is off
      r.lcu.set({ phase: "EndOfGame" });
      await reportShown(app, [...WITHOUT_PLAN.slice(0, 2), "Vision 8 · participation 83 % · 30 % des dégâts"]);
      expect(eogReads(r)).toBe(1);
      expect((await hookOf(app)).card).toBeNull();
      await hidden(app);
      await resources.close(app);
    } finally { await r.lcu.close(); await r.live.close(); }
  }, 90_000);

  it("the post-game report off: nothing shown, nothing written, no end-of-game read", async ({ resources }) => {
    const r = await rig(resources, { state: { phase: "ChampSelect", champSelect: fullChampSelect() } });
    try {
      const app = await launch(resources, r, { coach: { actif: true, fonctions: { apresPartie: false } } });
      await expect.poll(async () => (await hookOf(app)).card, { timeout: 15_000, interval: 200 }).toMatchObject({ kind: "plan" });
      r.lcu.set({ phase: "InProgress" });
      await expect.poll(async () => (await hookOf(app)).card, { timeout: 10_000, interval: 200 }).toBeNull();
      await playGame(app, r);
      await pause(2_000);
      expect((await hookOf(app)).report).toBeNull();
      r.lcu.set({ phase: "EndOfGame" });
      const mark = r.lcu.paths.length;
      // the end-of-game screen read twice: the stats would have been asked for by now
      await expect.poll(() => r.lcu.paths.slice(mark).filter((p) => p === LCU_PATHS.phase).length, { timeout: 15_000, interval: 200 })
        .toBeGreaterThanOrEqual(2);
      expect(eogReads(r)).toBe(0);
      const h = await hookOf(app);
      expect(h.report).toBeNull();
      expect(h.said.filter((p) => p === REPORT_READY)).toEqual([]);
      expect(reportPage(app)).toBeUndefined();
      expect(existsSync(join(r.ud, LESSONS))).toBe(false);
      await hidden(app);
      await resources.close(app);
    } finally { await r.lcu.close(); await r.live.close(); }
  }, 90_000);

  it("the curve is drawn with the coach on, personal level off, with its tipping point", async ({ resources }) => {
    const r = await rig(resources, { game: TIPPED });
    try {
      const app = await launch(resources, r, { lockfile: null });
      await playGame(app, r);
      const page = await reportShown(app, WITHOUT_PLAN);
      await expect.poll(() => page.locator("#curve").isHidden(), { timeout: 5_000, interval: 100 }).toBe(false);
      const points = (await page.locator("#curve polyline").getAttribute("points")) ?? "";
      expect(points.split(" ")).toHaveLength(3);
      for (const pair of points.split(" ")) expect(pair).toMatch(/^\d+(\.\d+)?,\d+(\.\d+)?$/);
      expect(await page.locator("#curve circle").count()).toBe(1);
      expect(await page.locator("#tips > div").allTextContents()).toEqual(["20 min · 58 → 74 % · Baron pris"]);
      expect((await hookOf(app)).curve).toEqual(TIPPED_CURVE);
      // a tip row of TIP_ROW_MAX (44) characters fits its column at the page's own size, never cut by an ellipsis
      const fits = await page.evaluate(() => {
        const row = document.createElement("div"), text = document.createElement("span");
        text.textContent = "240 min · 100 → 100 % · Inhibitor destroyed".padEnd(44, "s");
        row.append(text);
        document.querySelector("#tips")!.append(row);
        const r = { chars: [...(text.textContent ?? "")].length, text: text.getBoundingClientRect().width, column: row.clientWidth, scroll: row.scrollWidth };
        row.remove();
        return r;
      });
      expect(fits.chars).toBe(44);
      expect(fits.text).toBeLessThanOrEqual(fits.column);
      expect(fits.scroll).toBeLessThanOrEqual(fits.column);
      await shot(app, "coach-report-curve.png");
      await hidden(app);
      await resources.close(app);
    } finally { await r.lcu.close(); await r.live.close(); }
  }, 60_000);

  it("a remake shows nothing and reads no end-of-game stats (R24)", async ({ resources }) => {
    const r = await rig(resources, { game: REMAKE });
    try {
      const app = await launch(resources, r);
      await playGame(app, r);
      await pause(3_000);
      r.lcu.set({ phase: "EndOfGame" });
      const mark = r.lcu.paths.length;
      // the end-of-game screen read twice: the stats would have been asked for by now, had the report a use for them
      await expect.poll(() => r.lcu.paths.slice(mark).filter((p) => p === LCU_PATHS.phase).length, { timeout: 15_000, interval: 200 })
        .toBeGreaterThanOrEqual(2);
      expect(eogReads(r)).toBe(0);
      const h = await hookOf(app);
      expect(h.report).toBeNull();
      expect(h.said.filter((p) => p === REPORT_READY)).toEqual([]);
      expect(reportPage(app)).toBeUndefined();
      expect(existsSync(join(r.ud, LESSONS))).toBe(false);
      await hidden(app);
      await resources.close(app);
    } finally { await r.lcu.close(); await r.live.close(); }
  }, 60_000);
});
