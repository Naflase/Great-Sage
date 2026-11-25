import type { MenuItemConstructorOptions } from "electron";
import type { Category } from "../core/activity.js";
import { t, type MessageKey } from "../core/i18n.js";
import type { Line } from "../core/lines.js";
import { LINE_MS, type Engine } from "../core/coach/engine.js";
import { CHIP_START, stepChip } from "../core/coach/chip.js";
import { CURVE_START, stepCurve, type Curve, type CurveState } from "../core/coach/curve.js";
import type { MessageDef } from "../core/coach/messages.js";
import { duelMessage } from "../core/coach/msgDuel.js";
import { objectivesMessage } from "../core/coach/msgObjectives.js";
import { outnumberMessage } from "../core/coach/msgOutnumber.js";
import { checkMessage, itemMessage } from "../core/coach/msgPlan.js";
import { threatMessage } from "../core/coach/msgThreat.js";
import { deathMessage, swingMessage } from "../core/coach/msgWin.js";
import { shouldShow, shouldShowCard, shouldShowReport } from "../core/coach/placement.js";
import type { CoachEvent } from "../core/coach/session.js";
import { COACH_FUNCTIONS, effective, listedFunctions, type CoachAvailable, type CoachFunction, type CoachSettings } from "../core/coach/settings.js";
import type { ChipView } from "../core/coach/view.js";
import { loadWinModel, usableModel, type WinModel } from "../core/coach/winModel.js";
import { buildKey, type Builds } from "../core/coach/buildTable.js";
import type { CardView } from "../core/coach/card.js";
import type { EogStats } from "../core/coach/lcuData.js";
import { COACH_JP } from "../core/coach/lines.js";
import type { MatchPlan as PlanForEngine } from "../core/coach/messages.js";
import { PREGAME_START, matchPlanFrom, offerOpen, stepPregame, type PregameCtx, type PregameInput, type PregameState } from "../core/coach/pregame.js";
import { lessonsOf, planFor, stepFollow, unjudgedOf, type Follow, type GameFacts, type LessonKind } from "../core/coach/postgame.js";
import { reportView, type ReportView } from "../core/coach/report.js";
import { profileRows } from "../core/coach/riotWebData.js";
import type { PeerInfo } from "./coach/liveClient.js";
import type { LcuNotice, LcuWatcher } from "./coach/lcuWatcher.js";
import type { LessonStore } from "./coach/lessonFile.js";
import type { ProfilesFetch } from "./coach/profiles.js";
import { keyFromClipboard, type RiotKeyStore } from "./coach/riotKey.js";
import type { OfferReport, RuneWriter } from "./coach/runeWriter.js";
import type { Watcher } from "./coach/watcher.js";
import type { CoachCardPort } from "./coachCard.js";
import type { CoachReportPort } from "./coachReport.js";
import type { CoachWindowPort } from "./coachWindow.js";

/**
 * The League coach in the app (plan 21, T14): the watcher's events go through the engine to the voice and the coach
 * window, the tray item and the personal-use warning. Kept apart from main.ts so it can be tested without Electron.
 * No player name ever crosses here: the engine's lines are already clean, logs carry codes only.
 */

export const FULLSCREEN_NOTICE_JP = "告。全画面では表示できません。";
export const TLS_NOTICE_JP = "告。証明書を確認できません。";
export const LCU_NOTICE_JP = "告。クライアントを読めません。"; export const RIOT_KEY_NOTICE_JP = "告。ライアットキーが無効です。";

/**
 * A fake (e2e) run of a development build, never the installed app: the one test for the coach's fake mode (its CA file,
 * lockfile, builds file, notices hook, memory key store) and for the placeholder win weights. SAGE_FAKE keeps its meaning
 * for the rest of the app.
 */
export const devFakeRun = (fake: boolean, packaged: boolean): boolean => fake && !packaged;
/** Placeholder win weights are accepted only by the fake (e2e) run of a development build, never by the installed app. */
export const placeholderAllowed = devFakeRun;

/**
 * Plan 22: the win model of this run. Null for no model: broken weights, or the placeholder outside a development fake run
 * (the installed app never accepts it, whatever the environment says). A refusal that matters, outside fake mode or in a
 * packaged app, is logged once as model-refused.
 */
export function winModelOf(o: { weights: unknown; fake: boolean; packaged: boolean; log(line: string): void }): WinModel | null {
  const model = usableModel(loadWinModel(o.weights), { allowPlaceholder: placeholderAllowed(o.fake, o.packaged) });
  if (model === null && (!o.fake || o.packaged)) o.log("model-refused");
  return model;
}

/**
 * Plan 22: the chip feed, attached only when both a coach and a model exist; coach.dispose() unsubscribes it. The curve
 * of the game is the post-game report's own (makeReport, plan 24).
 */
export function attachWinModel(coach: Coach | null, model: WinModel | null, o: { log(line: string): void }): void {
  if (!coach || !model) return;
  feedChip(coach, model, o.log);
}

export interface Coach {
  onCategory(c: Category): void;
  setHidden(on: boolean): void;
  active(): boolean;
  /** Reads the settings again: polling, window, position. */
  settingsChanged(): void;
  /** Plan 22; ignored unless effective(settings, "pourcentage"). */
  chip(v: ChipView | null): void;
  /** Plans 22 and 24. */
  subscribe(l: (e: CoachEvent) => void): () => void;
  dispose(): void;
}

type WindowMode = "exclusive" | "other" | null;

export function makeCoach(d: {
  settings(): CoachSettings; watcher: Watcher; engine: Engine; window(): CoachWindowPort;
  speak(jp: string): void; announce(line: Line): void; windowMode(): WindowMode; now(): number;
}): Coach {
  let live = false;        // a game is followed (from its start to its end)
  let shown = false;       // the window is on screen
  let hidden = false;      // « cache » by voice
  let front: Category = "autre";
  let mode: WindowMode = null;
  let noticed = false;     // the fullscreen notice: once per launch
  let polling = false;
  let lastChip: ChipView | null = null;   // the last chip value of this game, shown or not: the level can go on mid-game
  const listeners = new Set<(e: CoachEvent) => void>();

  /** Shows or hides the window as the game, the front app, the voice and the switch say; nothing before a game. */
  const apply = (): void => {
    if (!live) return;
    const want = d.settings().actif && shouldShow({ live, hidden, front });
    if (want === shown) return;
    shown = want;
    const w = d.window();
    if (want) w.show();
    else { w.line(null); w.hide(); }
  };

  const poll = (): void => {
    const on = d.settings().actif;
    if (on === polling) return;
    polling = on;
    if (on) d.watcher.start(); else d.watcher.stop();
  };

  const readMode = (): WindowMode => { try { return d.windowMode(); } catch { return null; } };

  const onEvent = (e: CoachEvent): void => {
    if (e.type === "start") {
      live = true;
      shown = false;
      lastChip = null;
      mode = readMode();
      d.window().place(d.settings().position);
      apply();
    }
    const line = d.engine.handle(e, d.now());
    if (line && d.settings().actif) {
      d.speak(line.jp);
      if (shown) d.window().line({ text: line.fr, ms: LINE_MS });
    }
    if (e.type === "end") {
      if (live) {
        const w = d.window();
        w.line(null);
        w.chip(null);
        w.hide();
      }
      live = false;
      shown = false;
      lastChip = null;
      // after the game: during it nothing could be shown, and the voice is the only thing that worked
      if (mode === "exclusive" && !noticed) {
        noticed = true;
        d.announce({ jp: FULLSCREEN_NOTICE_JP, fr: t("coach.notice.fullscreen") });
      }
      mode = null;
    }
    for (const l of [...listeners]) l(e);
  };

  const unsubscribe = d.watcher.subscribe(onEvent);
  poll();

  return {
    onCategory(c) {
      front = c;
      d.watcher.setFront(c);
      apply();
    },
    setHidden(on) {
      hidden = on;
      apply();
    },
    active: () => live && d.settings().actif,
    settingsChanged() {
      poll();
      if (!live) return;
      const s = d.settings();
      const w = d.window();
      w.place(s.position);
      w.chip(effective(s, "pourcentage") ? lastChip : null);
      apply();
    },
    chip(v) {
      if (!live) return;
      lastChip = v;
      if (v === null) d.window().chip(null);
      else if (effective(d.settings(), "pourcentage")) d.window().chip(v);
    },
    subscribe(l) {
      listeners.add(l);
      return () => { listeners.delete(l); };
    },
    dispose() {
      unsubscribe();
      listeners.clear();
      d.watcher.stop();
      polling = false;
      d.window().destroy();
    },
  };
}

/**
 * Plan 22: each coach event steps the chip, and every change goes to coach.chip (which keeps it and shows it only
 * while the personal level is on). A model that throws is logged once as chip-error and the chip is cleared; the
 * coach's other listeners are untouched. Returns the unsubscribe.
 */
export function feedChip(coach: Pick<Coach, "subscribe" | "chip">, model: WinModel, log?: (line: string) => void): () => void {
  let state = CHIP_START;
  let logged = false;
  return coach.subscribe((e) => {
    try {
      const r = stepChip(state, e, model);
      state = r.state;
      if ("chip" in r) coach.chip(r.chip ?? null);
    } catch {
      const clear = !logged || state.shown !== null;   // not again on every event once cleared
      state = CHIP_START;
      if (!logged) {
        logged = true;
        try { log?.("chip-error"); } catch { /* a logger must not break the coach */ }
      }
      if (clear) { try { coach.chip(null); } catch { /* nothing more to do */ } }
    }
  });
}

/**
 * Plan 22: the engine's messages. Plan 21's five, then n° 4 (numbers advantage); n° 2 (the percentage moves) and n° 3
 * (the player's death) only with a usable model: the real app passes null for the placeholder weights.
 */
export function coachDefs(model: WinModel | null): MessageDef<any>[] {
  const defs: MessageDef<any>[] = [objectivesMessage, itemMessage, checkMessage, duelMessage, threatMessage, outnumberMessage];
  return model ? [...defs, swingMessage(model), deathMessage(model)] : defs;
}

/**
 * The one door of the tray's and the ring menu's switch clicks: a function absent from `listed()` right now (a stale
 * open menu after the personal level went off, no usable model, withdrawn) writes nothing and throws nothing.
 * Returns the function's state now saved.
 */
export function listedOnly(o: { listed(): readonly CoachAvailable[]; save(f: CoachAvailable, on: boolean): void; current(f: CoachFunction): boolean }):
  (f: CoachFunction, on: boolean) => boolean {
  return (f, on) => {
    let listed: readonly CoachFunction[] = [];
    try { listed = o.listed(); } catch { /* nothing listed: nothing written */ }
    if (listed.includes(f)) o.save(f as CoachAvailable, on);
    return o.current(f);
  };
}

interface NoticePorts { announce(line: Line): void; log(line: string): void }

/** The one « once per launch » of the coach's notices: the first call logs `logLine` and says `line`, every later one nothing. */
function oncePerLaunch<A extends unknown[]>(o: NoticePorts, say: (...a: A) => { log: string; line: Line }): (...a: A) => void {
  let told = false;
  return (...a) => {
    if (told) return;
    told = true;
    try {
      const { log, line } = say(...a);
      o.log(log);
      o.announce(line);
    } catch {
      // a notice never breaks what called it
    }
  };
}

/** The watcher's certificate failure: said once (the watcher stops for the session), its code logged, never the peer's names. */
export function tlsNotice(o: NoticePorts): (code: string, peer: PeerInfo | null) => void {
  return oncePerLaunch(o, (code: string, _peer: PeerInfo | null) => ({ log: `[coach] tls-refused ${code}\n`, line: { jp: TLS_NOTICE_JP, fr: t("coach.notice.tls") } }));
}

/** The League client refused its certificate or its password, or its answers changed shape: one notice per launch, whichever came first. */
export function lcuNotice(o: NoticePorts): (n: LcuNotice) => void {
  return oncePerLaunch(o, (n: LcuNotice) => ({ log: `[coach] lcu-${n}\n`, line: { jp: LCU_NOTICE_JP, fr: t("coach.notice.lcu") } }));
}

/** Riot refused the user's key (missing rights, expired): the profiles stay off, said once per launch. */
export function riotKeyNotice(o: NoticePorts): () => void {
  return oncePerLaunch(o, () => ({ log: "[coach] riot-key-refused\n", line: { jp: RIOT_KEY_NOTICE_JP, fr: t("coach.notice.riotKey") } }));
}

/** The Riot key submenu's state: « delete » enabled while a key may be in the Keychain. */
export interface RiotKeyMenu { deletable: boolean; paste(): void; clear(): void }

/**
 * The tray's « Clé Riot » actions. « paste » reads the clipboard only on its click; a key saved resets the profiles'
 * « off » (a development key expires every 24 h: a new one brings them back without a relaunch) and leaves the clipboard
 * empty when it still holds exactly the text pasted (A-M8). « clear » says deleted when no key is left (also when there was
 * none), saveFailed when the Keychain kept it. The key itself is never said, logged or returned.
 * `readOnce` (R2): the key read from the store once, the first time it is called with `wanted()` (the coach on and profils
 * effective, A-M2; no network), so a key saved before is known after a relaunch. `menu()`: the submenu's state; « delete »
 * follows `stored()` once the Keychain was read, and stays enabled while it was not (B-M3), so a stored key can always go.
 */
export function riotKeyActions(o: {
  store: Pick<RiotKeyStore, "get" | "set" | "clear" | "stored">; clipboard: { read(): unknown; clear(): void };
  profiles: Pick<ProfilesFetch, "reset"> | null; announce(line: Line): void; changed(): void; wanted(): boolean;
}): { readOnce(): void; menu(): RiotKeyMenu } {
  let read = false;
  const say = (ok: boolean, key: MessageKey): void => {
    try { o.announce({ jp: ok ? "了。" : "告。", fr: t(key) }); } catch { /* nothing more to say */ }
  };
  const after = (): void => { try { o.changed(); } catch { /* the menu is rebuilt at the next open */ } };
  const wanted = (): boolean => { try { return o.wanted() === true; } catch { return false; } };
  const actions = {
    paste() {
      let text: unknown = null;
      try { text = o.clipboard.read(); } catch { text = null; }
      const key = keyFromClipboard(text);
      let pasted: unknown = key === null ? null : text;   // kept in memory only until the save ends, to compare
      text = null;
      if (key === null) { say(false, "coach.riotKey.notFound"); return; }
      void Promise.resolve().then(() => o.store.set(key)).then((ok) => ok === true, () => false).then((ok) => {
        if (ok) {
          try { o.profiles?.reset(); } catch { /* the profiles stay as they were */ }
          // The key leaves the clipboard, unless the user copied something else meanwhile.
          try { if (o.clipboard.read() === pasted) o.clipboard.clear(); } catch { /* the clipboard stays as it is */ }
        }
        pasted = null;
        say(ok, ok ? "coach.riotKey.saved" : "coach.riotKey.saveFailed");
        after();
      });
    },
    clear() {
      void Promise.resolve().then(() => o.store.clear()).then((ok) => ok === true, () => false).then((ok) => {
        say(ok, ok ? "coach.riotKey.deleted" : "coach.riotKey.saveFailed");
        after();
      });
    },
  };
  return {
    readOnce() {
      if (read || !wanted()) return;
      read = true;
      void Promise.resolve().then(() => o.store.get()).catch(() => null).then(() => after());
    },
    menu() {
      let stored = false;
      try { stored = o.store.stored() === true; } catch { stored = false; }
      return { deletable: stored || !read, paste: actions.paste, clear: actions.clear };
    },
  };
}

/**
 * The loading card's bound: the in-game coach normally takes over within a minute or two; if the Live API never answers
 * (or the client's phase is lost), the card leaves the screen after this long, silently, the plan kept for n° 5 and 8.
 */
export const LOADING_CARD_MAX_MS = 240_000;

export interface Pregame {
  active(): boolean; setHidden(on: boolean): void; onCategory(c: Category): void; offered(): boolean; accept(): void;
  matchPlan(): PlanForEngine | null; settingsChanged(): void; dispose(): void;
}

/**
 * Plan 23: the pre-game coach. Steps the pure session on the client's inputs and the in-game coach's start and end,
 * sends its card to the card window, shown only in a select or a loading screen with the front app a game, not hidden by
 * « cache » and the coach on; says its phrases only with the coach on. The rune page is written only through the
 * writer's `accept`, at a « oui » while the offer is on the visible card and the watcher holds a client; profiles are
 * fetched once per game, at the loading screen, with a key known. The loading card leaves after LOADING_CARD_MAX_MS if the
 * in-game coach never takes over. Everything that arrives late is tagged with its run and dropped once that run ended.
 * A throw in a step is logged once as pregame-error; the card is cleared and the session starts again, the in-game
 * coach untouched. Plan 24: `lessons` (the lessons store's read) is asked only while « Bilan d'après-partie » is on,
 * with the champion's lower-case key; absent, no reminder.
 */
export function makePregame(d: {
  settings(): CoachSettings; watcher: LcuWatcher; coach: Pick<Coach, "subscribe"> | null; card(): CoachCardPort;
  builds: Builds; model: WinModel | null; speak(jp: string): void; writer: Pick<RuneWriter, "accept">;
  profiles: ProfilesFetch | null; riotKey: Pick<RiotKeyStore, "known">; announce(line: Line): void; log(line: string): void;
  lessons?(champion: string): readonly LessonKind[];
}): Pregame {
  let state: PregameState = PREGAME_START;
  let run = 0;                         // grows at each change of stage: a select, its loading screen, the game, the end
  let sent: CardView | null = null;    // the card last sent to the window
  let shown = false;
  let hidden = false;                  // « cache » by voice
  let front: Category = "autre";
  let polling = false;
  let made = false;                    // the card window's port was asked for
  let broke = false;                   // pregame-error logged: once per launch
  let disposed = false;
  let lastFetch: { p: Promise<unknown>; run: number } | null = null;
  let loadingTimer: ReturnType<typeof setTimeout> | null = null;   // the loading card's bound (B-I2)
  const reported = new WeakSet<object>();
  const log = (line: string): void => { try { d.log(line); } catch { /* a log never breaks the coach */ } };
  // d.log takes the coach's bare codes (main.ts adds « [coach] »): the notice's own line is not passed on as is.
  const keyNotice = riotKeyNotice({ announce: d.announce, log: () => log("riot-key-refused") });
  const actif = (): boolean => d.settings().actif === true;
  const on = (f: CoachFunction): boolean => effective(d.settings(), f);
  // The reminder: the session gives the client's alias (« Garen »), the store keys champions in lower case. Off: never read.
  const reminder = (champion: string): readonly LessonKind[] => {
    if (!on("apresPartie") || !d.lessons) return [];
    try {
      const kinds = d.lessons(buildKey(champion));
      return Array.isArray(kinds) ? kinds : [];
    } catch {
      return [];
    }
  };
  const ctx = (): PregameCtx => ({ lists: d.watcher.lists(), builds: d.builds, model: d.model, on, lessons: reminder });
  const port = (): CoachCardPort => { made = true; return d.card(); };
  const staged = (): boolean => state.stage === "select" || state.stage === "loading";

  const apply = (): void => {
    const want = sent !== null && actif() && shouldShowCard({ staged: staged(), hidden, front });
    if (want === shown) return;
    shown = want;
    if (want) port().show(); else port().hide();
  };
  const send = (v: CardView | null): void => {
    if (v === null && sent === null) return;   // nothing on the window: none made for nothing
    sent = v;
    port().card(v);
  };
  const speak = (jp: string): void => { try { d.speak(jp); } catch { /* the card says it all the same */ } };

  const unbound = (): void => {
    if (loadingTimer !== null) clearTimeout(loadingTimer);
    loadingTimer = null;
  };
  /** The loading screen of run `at` lasts LOADING_CARD_MAX_MS at most; any later stage or run clears it first. */
  const bound = (at: number): void => {
    unbound();
    loadingTimer = setTimeout(() => {
      loadingTimer = null;
      if (at === run && state.stage === "loading") step({ type: "loadingOver" });
    }, LOADING_CARD_MAX_MS);
  };

  function fail(): void {
    if (!broke) { broke = true; log("pregame-error"); }
    unbound();
    state = PREGAME_START;
    run++;
    try { send(null); } catch { /* the window is gone */ }
    try { apply(); } catch { /* the window is gone */ }
  }

  function step(i: PregameInput): void {
    if (disposed) return;
    try {
      // A champion-select poll that arrives once the loading screen or the game began is late: dropped, never a new run.
      if (i.type === "select" && (state.stage === "loading" || state.stage === "game")) return;
      const before = state.stage;
      const r = stepPregame(state, i, ctx());
      state = r.state;
      if (state.stage !== before || i.type === "gone" || i.type === "ended") run++;
      if (state.stage !== "loading") unbound();
      else if (before !== "loading") bound(run);
      if ("card" in r) send(r.card ?? null);
      apply();
      // A phrase only with its card in view (R32): hidden by « cache » or behind another app, the coach is silent, and the
      // session counts the moment as passed (« montre » shows the card without it).
      if (r.say && shown) speak(COACH_JP[r.say]);
      if (before === "select" && state.stage === "loading") fetchProfiles(run);
    } catch {
      fail();
    }
  }

  /** At the loading screen only (ranked anonymity: no web call during champion select), once per game, with a key known. */
  function fetchProfiles(at: number): void {
    const p = d.profiles;
    if (p === null || !on("profils") || d.riotKey.known() !== true) return;
    const platform = d.watcher.platform(), me = d.watcher.me(), lists = d.watcher.lists();
    if (platform === null || me === null || lists === null) return;
    let pending: Promise<Awaited<ReturnType<ProfilesFetch["fetch"]>>>;
    try { pending = p.fetch({ platform, me, champions: lists.champions }); } catch { return; }
    // A fetch still running for an earlier game is shared with this call: its answer stays that earlier game's.
    const tag = lastFetch !== null && lastFetch.p === pending ? lastFetch.run : at;
    lastFetch = { p: pending, run: tag };
    void Promise.resolve(pending).then((profiles) => {
      if (profiles === null) {
        let off = false;
        try { off = p.off() === true; } catch { off = false; }
        if (off) keyNotice();
        return;
      }
      if (tag !== run || disposed) return;   // another game by now: never shown for it
      let rows;
      try { rows = profileRows(profiles); } catch { return; }
      step({ type: "profiles", rows });
    }, () => {});
  }

  const offered = (): boolean => {
    try {
      // A client held now (B-M1): a « oui » during a reconnect gap is not an import, it goes to the Sage as before.
      return actif() && on("runes") && d.watcher.phase() === "champSelect" && d.watcher.client() !== null && shown && offerOpen(state);
    } catch {
      return false;
    }
  };

  /** Starts or stops the client's watcher with the coach's own switch; the watcher's `wanted` is the finer gate. */
  const poll = (): void => {
    const want = actif();
    if (want === polling) return;
    polling = want;
    if (want) d.watcher.start(); else d.watcher.stop();
  };

  const unWatch = d.watcher.subscribe(step);
  const unCoach = d.coach?.subscribe((e) => {
    try {
      if (e.type === "start") step({ type: "live", champion: e.snapshot.players[e.snapshot.me]?.champion ?? "" });
      else if (e.type === "end") step({ type: "ended" });
    } catch {
      fail();   // the in-game coach's other listeners still run
    }
  }) ?? (() => {});
  poll();

  return {
    active: () => { try { return actif() && staged() && (sent !== null || offerOpen(state)); } catch { return false; } },
    setHidden(v) { hidden = v; try { apply(); } catch { /* the window is gone */ } },
    onCategory(c) { front = c; try { apply(); } catch { /* the window is gone */ } },
    offered,
    accept() {
      if (!offered()) return;
      const at = run;
      let pending: Promise<OfferReport | null>;
      try { pending = d.writer.accept(state); } catch { return; }
      // Never awaited here: the orchestrator's dispatch goes on at once; the report comes back as an input of its run.
      void Promise.resolve(pending).then((r) => {
        if (r === null || typeof r !== "object" || at !== run || reported.has(r)) return;
        reported.add(r);
        step(r);
      }, () => {});
    },
    matchPlan: () => { try { return matchPlanFrom(state, on); } catch { return null; } },
    settingsChanged() {
      poll();
      if (!actif()) { step({ type: "gone" }); return; }   // the coach off: the run ends, the card goes
      step({ type: "settings" });   // synchronously: a « oui » right after sees the new switches
    },
    dispose() {
      disposed = true;
      unbound();
      unWatch();
      unCoach();
      d.watcher.stop();
      polling = false;
      if (made) { try { d.card().destroy(); } catch { /* already gone */ } }
    },
  };
}

/** Plan 24: the report leaves the screen after this long, whatever else happens. */
export const REPORT_MAX_MS = 300_000;
/** End-of-game stats are the followed game's only when their length is within this many seconds of its own. */
// to confirm (plan 24 T14): that the client's gameLength matches the Live API's last game time within this slack.
export const EOG_SLACK_S = 30;

export interface Report {
  /** An open report, shown or hidden, with the coach on: « cache » and « montre » reach it (R1). */
  active(): boolean;
  setHidden(on: boolean): void;
  /** « cache » meant for the open report alone (R22): it hides until « montre » or until it closes, never the next one. */
  hideThis(): void;
  /** The end-of-game stats are of use now (R24): a Rift game is followed, or the open report has none yet. */
  wantsStats(): boolean;
  onCategory(c: Category): void;
  settingsChanged(): void;
  /** The last game's curve, kept only when « Bilan d'après-partie » was on at its end (plan 22's `__sageCoach.curve`). */
  curve(): Curve | null;
  dispose(): void;
}

/** What an open report is rebuilt from: stored facts, never translated text. */
interface OpenReport { facts: GameFacts; plan: PlanForEngine | null; curve: Curve | null; eog: EogStats | null }

/**
 * Plan 24: the post-game report. Follows each game on the coach's events (facts in memory only, no identity) and records
 * its curve when a usable model exists (plan 22's curve, stepped here). At the end of a game with a result and at least
 * REPORT_MIN_S, with the coach and « Bilan d'après-partie » on right then, it writes the game's points to work on and opens
 * the report: sent to its window, shown only while the front app is a game and « cache » is off, `reportReady` said once
 * and only when it shows at that moment. End-of-game stats of the same champion and length add the damage, silently, also
 * those received before the end (R5). It goes at the client's next select, game loading or lobby (R6), at the coach's
 * next start, after REPORT_MAX_MS, or when the coach or the function goes off. A throw is logged once per launch as
 * report-error, closes the report and drops the game followed; the coach's other listeners are untouched.
 */
export function makeReport(d: {
  settings(): CoachSettings; coach: Pick<Coach, "subscribe">; model: WinModel | null; plan(): PlanForEngine | null;
  lcu: Pick<LcuWatcher, "subscribe" | "subscribeEog" | "lists"> | null; window(): CoachReportPort; lessons: Pick<LessonStore, "write">;
  speak(jp: string): void; today(): string; log(line: string): void;
}): Report {
  let follow: Follow | null = null;        // the game followed, from its start to its end
  let plan: PlanForEngine | null = null;   // its plan, read once at its start
  let pending: EogStats | null = null;     // end-of-game stats received while it was followed (R5)
  let open: OpenReport | null = null;
  let sent: ReportView | null = null;      // the view last sent to the window
  let shown = false;
  let hidden = false;                      // « cache » by voice, for every coach part
  let hiddenNow = false;                   // « cache » for the open report only (R22): cleared when it closes
  let front: Category = "autre";
  let made = false;                        // the window's port was asked for
  let disposed = false;
  let broke = false;                       // report-error: once per launch
  let writeFailed = false;                 // lessons-write-failed: once per launch
  let run = 0;                             // grows at each open and close: tags the bound
  let timer: ReturnType<typeof setTimeout> | null = null;
  let curveState: CurveState = CURVE_START;
  let curveBroken = false;                 // the model threw in this game: no curve until the next start
  let curveLogged = false;                 // curve-error: once per launch
  let kept: Curve | null = null;

  const log = (line: string): void => { try { d.log(line); } catch { /* a log never breaks the coach */ } };
  const on = (): boolean => effective(d.settings(), "apresPartie");   // the coach on, the function on and not withdrawn
  const port = (): CoachReportPort => { made = true; return d.window(); };
  const speak = (jp: string): void => { try { d.speak(jp); } catch { /* the window says it all the same */ } };

  const apply = (): void => {
    const want = open !== null && on() && shouldShowReport({ open: true, hidden: hidden || hiddenNow, front });
    if (want === shown) return;
    shown = want;
    if (want) port().show(); else port().hide();
  };
  const send = (v: ReportView | null): void => {
    if (v === null && sent === null) return;   // nothing on the window: none made for nothing
    sent = v;
    port().report(v);
  };
  const unbound = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  /** The report goes, and with it what was kept for it: its stats, its bound, its view on the window. */
  const close = (): void => {
    unbound();
    run++;
    open = null;
    pending = null;
    hiddenNow = false;
    try { send(null); } finally { apply(); }
  };
  const fail = (): void => {
    if (!broke) { broke = true; log("report-error"); }
    follow = null;   // this game gives no report: what was followed may be half stepped
    plan = null;
    try { close(); } catch { /* the window is gone */ }
  };
  const guard = (f: () => void): void => {
    if (disposed) return;
    try { f(); } catch { fail(); }
  };

  const itemName = (id: number): string | null => d.lcu?.lists()?.items.get(id)?.name ?? null;
  const viewOf = (r: OpenReport): ReportView | null => reportView({ ...r, itemName }, { curve: d.model !== null });
  /** Stats of this game: the same champion, through the client's own list, and the same length within EOG_SLACK_S. */
  const sameGame = (s: EogStats, f: GameFacts): boolean =>
    d.lcu !== null && buildKey(d.lcu.lists()?.champions.get(s.champion)?.key ?? "") === buildKey(f.champion)
    && Math.abs(s.seconds - f.seconds) <= EOG_SLACK_S;
  /** The open report's view built again from its facts, sent only when it changed; silently. */
  const refresh = (): void => {
    if (open === null) return;
    const v = viewOf(open);
    if (v === null) { close(); return; }
    if (JSON.stringify(v) !== JSON.stringify(sent)) send(v);
  };

  /** Plan 22's curve, in its own try: a model that throws drops this game's curve only, logged once per launch. */
  const stepTheCurve = (e: CoachEvent): Curve | null => {
    if (d.model === null) return null;
    if (e.type === "start") { curveState = CURVE_START; curveBroken = false; }
    if (curveBroken) return null;
    try {
      const r = stepCurve(curveState, e, d.model);
      curveState = r.state;
      if (e.type === "end") kept = r.done && on() ? r.done : null;
      return r.done ?? null;
    } catch {
      curveState = CURVE_START;
      kept = null;
      curveBroken = e.type !== "end";
      if (!curveLogged) { curveLogged = true; log("curve-error"); }
      return null;
    }
  };

  const ended = (e: Extract<CoachEvent, { type: "end" }>, curve: Curve | null): void => {
    const facts = follow === null ? null : stepFollow(follow, e).facts ?? null;
    const gamePlan = plan, stats = pending;
    follow = null;
    plan = null;
    pending = null;
    // Read here, right before the lessons are written and the window used: off at the end, nothing at all.
    if (facts === null || !on()) return;
    let wrote = false;
    // The stored points this game could not judge stay (R27): no CS target, the early deaths not seen, …
    try { wrote = d.lessons.write(facts.champion, lessonsOf(facts, gamePlan), d.today(), unjudgedOf(facts, gamePlan)) === true; } catch { wrote = false; }
    if (!wrote && !writeFailed) { writeFailed = true; log("lessons-write-failed"); }
    const r: OpenReport = { facts, plan: gamePlan, curve, eog: stats !== null && sameGame(stats, facts) ? stats : null };
    const v = viewOf(r);
    if (v === null) return;
    open = r;
    const at = ++run;
    send(v);
    timer = setTimeout(() => { timer = null; if (at === run) guard(close); }, REPORT_MAX_MS);
    apply();
    if (shown) speak(COACH_JP.reportReady);   // only when it shows now: a report first shown later says nothing
  };

  const unCoach = d.coach.subscribe((e) => {
    if (disposed) return;
    const curve = stepTheCurve(e);
    guard(() => {
      switch (e.type) {
        case "start":
          close();   // the last game's report goes at the next one's start
          follow = stepFollow(null, e).state;
          plan = follow === null ? null : planFor(d.plan(), follow.champion);
          break;
        case "tick":
          follow = stepFollow(follow, e).state;
          break;
        case "end":
          ended(e, curve);
          break;
      }
    });
  });
  // The client's next select, a game's loading, or its end-of-game screen left for the lobby (R6): the report goes.
  const unInputs = d.lcu?.subscribe((i) => {
    if (i.type === "select" || i.type === "loading" || i.type === "gone") guard(close);
  }) ?? (() => {});
  const unEog = d.lcu?.subscribeEog((s) => guard(() => {
    if (!on()) return;
    if (open !== null) {
      if (open.eog !== null || !sameGame(s, open.facts)) return;   // already given, or another game's: dropped
      open = { ...open, eog: s };
      refresh();
    } else if (follow !== null) {
      pending = s;   // before the end (R5): matched when the report opens
    }
  })) ?? (() => {});

  return {
    active: () => { try { return open !== null && d.settings().actif === true; } catch { return false; } },
    setHidden(v) { hidden = v; if (!v) hiddenNow = false; guard(apply); },
    hideThis() { if (open !== null) { hiddenNow = true; guard(apply); } },
    wantsStats: () => !disposed && (follow !== null || (open !== null && open.eog === null)),
    onCategory(c) { front = c; guard(apply); },
    settingsChanged() {
      guard(() => {
        if (!on()) { close(); return; }   // the coach or the function off (or withdrawn): the report goes
        refresh();
        apply();
      });
    },
    curve: () => kept,
    dispose() {
      disposed = true;
      unbound();
      unCoach();
      unInputs();
      unEog();
      open = null;
      follow = null;
      plan = null;
      pending = null;
      kept = null;
      if (made) { try { d.window().destroy(); } catch { /* already gone */ } }
    },
  };
}

type VoicePart = Pick<Coach, "active" | "setHidden">;

/**
 * The orchestrator's one door for « cache » and « montre » over the coach's three parts: caught while one of them is
 * active. With the post-game report the only one up, « cache » is meant for it (R22): that report hides, and the next
 * select and game are untouched. Otherwise « cache » hides every part, from one game to the next, until « montre »,
 * which shows every part again. A part that throws counts as not active and never stops the others.
 */
export function coachVoice(p: { coach(): VoicePart | null; pregame(): VoicePart | null; report(): (VoicePart & Pick<Report, "hideThis">) | null }):
  { active(): boolean; setHidden(on: boolean): void } {
  const up = (part: () => VoicePart | null): boolean => { try { return part()?.active() === true; } catch { return false; } };
  return {
    active: () => up(p.coach) || up(p.pregame) || up(p.report),
    setHidden(on) {
      if (on && up(p.report) && !up(p.coach) && !up(p.pregame)) {
        try { p.report()?.hideThis(); } catch { /* the report stays as it was */ }
        return;
      }
      for (const part of [p.coach, p.pregame, p.report]) {
        try { part()?.setHidden(on); } catch { /* the other parts still hear it */ }
      }
    },
  };
}

/**
 * The personal level goes on only through the warning: answer 1 (« Activer à mes risques ») and a save that worked.
 * A closed dialog, a rejection or a failed save leave it off. Turning it off asks nothing. Resolves to the level now on.
 */
export function makePersonalGate(o: { show(): Promise<number>; save(on: boolean): void }): (on: boolean) => Promise<boolean> {
  let open: Promise<boolean> | null = null; // one warning at a time: a double click or the tray meanwhile gets its answer
  const gate = async (on: boolean): Promise<boolean> => {
    if (!on) {
      try { o.save(false); return false; } catch { return true; }
    }
    let answer: number;
    try { answer = await o.show(); } catch { return false; }
    if (answer !== 1) return false;
    try { o.save(true); return true; } catch { return false; }
  };
  return (on) => open ?? (open = gate(on).finally(() => { open = null; }));
}

type Move = "up" | "down" | "left" | "right" | "reset";
const MOVES: readonly Move[] = ["up", "down", "left", "right"];

/**
 * The tray's coach submenu. `listed` (listedFunctions) says which functions show; absent, the « courant » ones only.
 * Never more than the settings allow: a « personnel » function only while the level is on, a withdrawn one never.
 */
export function coachMenuItem(now: CoachSettings, act: {
  setActif(on: boolean): void; setFunction(f: CoachFunction, on: boolean): void;
  setPersonnel(on: boolean): void; move(dir: Move): void;
}, listed?: readonly CoachAvailable[], riotKey?: RiotKeyMenu): MenuItemConstructorOptions {
  const allowed = listedFunctions(now, { modelReady: true });
  const shown = allowed.filter((f) => (listed ? listed.includes(f) : COACH_FUNCTIONS[f] === "courant"));
  const fn = (f: CoachAvailable): MenuItemConstructorOptions => ({
    label: t(`tray.coach.fn.${f}` as MessageKey), type: "checkbox", checked: now.fonctions[f], enabled: now.actif,
    click: (item) => act.setFunction(f, item.checked),
  });
  return { label: t("tray.coach"), submenu: [
    { label: t("tray.coach.on"), type: "checkbox", checked: now.actif, click: (item) => act.setActif(item.checked) },
    { type: "separator" },
    ...shown.filter((f) => COACH_FUNCTIONS[f] === "courant").map(fn),
    // The user's Riot key (profiles): main.ts reads the clipboard only on the « paste » click, offered only while profils
    // is listed (A-M2); « delete » always, enabled while the Keychain may hold a key, also after a refused delete.
    ...(riotKey ? [{ label: t("tray.coach.riotKey"), submenu: [
      ...(shown.includes("profils") ? [{ label: t("tray.coach.riotKey.paste"), enabled: now.actif, click: () => riotKey.paste() }] : []),
      { label: t("tray.coach.riotKey.delete"), enabled: riotKey.deletable, click: () => riotKey.clear() },
    ] } satisfies MenuItemConstructorOptions] : []),
    { type: "separator" },
    { label: t("tray.coach.personal"), type: "checkbox", checked: now.personnel, enabled: now.actif, click: (item) => act.setPersonnel(item.checked) },
    ...shown.filter((f) => COACH_FUNCTIONS[f] === "personnel").map(fn),
    { label: t("tray.coach.position"), submenu: [
      ...MOVES.map((dir): MenuItemConstructorOptions => ({ label: t(`tray.coach.position.${dir}`), click: () => act.move(dir) })),
      { type: "separator" },
      { label: t("tray.coach.position.reset"), click: () => act.move("reset") },
    ] },
  ] };
}

/** A coach phrase id as Orchestrator.coachSpeak makes them (« coach » + a counter). */
export const isCoachSpeechId = (id: unknown): id is string => typeof id === "string" && /^coach\d{1,15}$/.test(id);

interface OverlayWindow { isDestroyed(): boolean; webContents: unknown }

/** « coach-ended »: only from the overlay, only a valid id; anything else is ignored. */
export function coachEndedHandler(win: OverlayWindow, done: (id: string) => void): (event: { sender: unknown }, id: unknown) => void {
  return (event, id) => {
    if (win.isDestroyed() || event.sender !== win.webContents || !isCoachSpeechId(id)) return;
    try {
      done(id);
    } catch {
      // the end of a coach phrase must never break the IPC
    }
  };
}
