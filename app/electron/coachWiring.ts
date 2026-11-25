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
import { shouldShow, shouldShowCard } from "../core/coach/placement.js";
import type { CoachEvent } from "../core/coach/session.js";
import { COACH_FUNCTIONS, effective, listedFunctions, type CoachAvailable, type CoachFunction, type CoachSettings } from "../core/coach/settings.js";
import type { ChipView } from "../core/coach/view.js";
import { loadWinModel, usableModel, type WinModel } from "../core/coach/winModel.js";
import type { Builds } from "../core/coach/buildTable.js";
import type { CardView } from "../core/coach/card.js";
import { COACH_JP } from "../core/coach/lines.js";
import type { MatchPlan as PlanForEngine } from "../core/coach/messages.js";
import type { PreGamePlan } from "../core/coach/matchPlan.js";
import { PREGAME_START, lastPlan, matchPlanFrom, offerOpen, stepPregame, type PregameCtx, type PregameInput, type PregameState } from "../core/coach/pregame.js";
import { profileRows } from "../core/coach/riotWebData.js";
import type { PeerInfo } from "./coach/liveClient.js";
import type { LcuNotice, LcuWatcher } from "./coach/lcuWatcher.js";
import type { ProfilesFetch } from "./coach/profiles.js";
import { keyFromClipboard, type RiotKeyStore } from "./coach/riotKey.js";
import type { OfferReport, RuneWriter } from "./coach/runeWriter.js";
import type { Watcher } from "./coach/watcher.js";
import type { CoachCardPort } from "./coachCard.js";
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
 * Plan 22: the chip feed and the curve recorder, attached only when both a coach and a model exist. The chip feed is
 * unsubscribed by coach.dispose(); the curve's own dispose is the caller's (null when nothing was attached).
 */
export function attachWinModel(coach: Coach | null, model: WinModel | null, o: { curveOn(): boolean; log(line: string): void }):
  { curve: { last(): Curve | null; dispose(): void } | null } {
  if (!coach || !model) return { curve: null };
  feedChip(coach, model, o.log);
  return { curve: recordCurve(coach, model, o.curveOn, o.log) };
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
 * Plan 22: the curve of the game, minute by minute, for the post-game window (plan 24). Steps on every coach event;
 * at the end it keeps the curve only while `on()` (« apresPartie »). One curve, the last game's, in memory only.
 * A model that throws is logged once as curve-error and that game's curve is dropped; the next game starts afresh.
 */
export function recordCurve(coach: Pick<Coach, "subscribe">, model: WinModel, on: () => boolean, log?: (line: string) => void): { last(): Curve | null; dispose(): void } {
  let state: CurveState = CURVE_START;
  let broken = false;   // this game threw: nothing more until the next start
  let logged = false;
  let kept: Curve | null = null;
  const unsubscribe = coach.subscribe((e) => {
    if (e.type === "start") { state = CURVE_START; broken = false; }
    if (broken) {
      if (e.type === "end") broken = false;
      return;
    }
    try {
      const r = stepCurve(state, e, model);
      state = r.state;
      if (e.type === "end") kept = r.done && on() ? r.done : null;
    } catch {
      state = CURVE_START;
      kept = null;
      broken = e.type !== "end";
      if (!logged) {
        logged = true;
        try { log?.("curve-error"); } catch { /* a logger must not break the coach */ }
      }
    }
  });
  return {
    last: () => kept,
    dispose() { unsubscribe(); state = CURVE_START; kept = null; },
  };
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
  matchPlan(): PlanForEngine | null; lastPlan(): PreGamePlan | null; settingsChanged(): void; dispose(): void;
}

/**
 * Plan 23: the pre-game coach. Steps the pure session on the client's inputs and the in-game coach's start and end,
 * sends its card to the card window, shown only in a select or a loading screen with the front app a game, not hidden by
 * « cache » and the coach on; says its phrases only with the coach on. The rune page is written only through the
 * writer's `accept`, at a « oui » while the offer is on the visible card and the watcher holds a client; profiles are
 * fetched once per game, at the loading screen, with a key known. The loading card leaves after LOADING_CARD_MAX_MS if the
 * in-game coach never takes over. Everything that arrives late is tagged with its run and dropped once that run ended.
 * A throw in a step is logged once as pregame-error; the card is cleared and the session starts again, the in-game
 * coach untouched.
 */
export function makePregame(d: {
  settings(): CoachSettings; watcher: LcuWatcher; coach: Pick<Coach, "subscribe"> | null; card(): CoachCardPort;
  builds: Builds; model: WinModel | null; speak(jp: string): void; writer: Pick<RuneWriter, "accept">;
  profiles: ProfilesFetch | null; riotKey: Pick<RiotKeyStore, "known">; announce(line: Line): void; log(line: string): void;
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
  // lessons: none yet; T10 gives it the store gated by apresPartie.
  const ctx = (): PregameCtx => ({ lists: d.watcher.lists(), builds: d.builds, model: d.model, on, lessons: () => [] });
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
    lastPlan: () => lastPlan(state),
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
