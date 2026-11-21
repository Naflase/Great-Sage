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
import { shouldShow } from "../core/coach/placement.js";
import type { CoachEvent } from "../core/coach/session.js";
import { COACH_FUNCTIONS, effective, listedFunctions, type CoachAvailable, type CoachFunction, type CoachSettings } from "../core/coach/settings.js";
import type { ChipView } from "../core/coach/view.js";
import { loadWinModel, usableModel, type WinModel } from "../core/coach/winModel.js";
import type { PeerInfo } from "./coach/liveClient.js";
import type { Watcher } from "./coach/watcher.js";
import type { CoachWindowPort } from "./coachWindow.js";

/**
 * The League coach in the app (plan 21, T14): the watcher's events go through the engine to the voice and the coach
 * window, the tray item and the personal-use warning. Kept apart from main.ts so it can be tested without Electron.
 * No player name ever crosses here: the engine's lines are already clean, logs carry codes only.
 */

export const FULLSCREEN_NOTICE_JP = "告。全画面では表示できません。";
export const TLS_NOTICE_JP = "告。証明書を確認できません。";

/** Placeholder win weights are accepted only by the fake (e2e) run of a development build, never by the installed app. */
export const placeholderAllowed = (fake: boolean, packaged: boolean): boolean => fake && !packaged;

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

/** The watcher's certificate failure: said once (the watcher stops for the session), its code logged, never the peer's names. */
export function tlsNotice(o: { announce(line: Line): void; log(line: string): void }): (code: string, peer: PeerInfo | null) => void {
  let told = false;
  return (code) => {
    if (told) return;
    told = true;
    o.log(`[coach] tls-refused ${code}\n`);
    o.announce({ jp: TLS_NOTICE_JP, fr: t("coach.notice.tls") });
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
}, listed?: readonly CoachAvailable[], riotKey?: { known: boolean; paste(): void; clear(): void }): MenuItemConstructorOptions {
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
    // The user's Riot key (profiles): main.ts reads the clipboard only on the « paste » click.
    ...(riotKey ? [{ label: t("tray.coach.riotKey"), submenu: [
      { label: t("tray.coach.riotKey.paste"), enabled: now.actif, click: () => riotKey.paste() },
      { label: t("tray.coach.riotKey.delete"), enabled: riotKey.known, click: () => riotKey.clear() },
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
