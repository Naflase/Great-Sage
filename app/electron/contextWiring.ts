import type { MenuItemConstructorOptions } from "electron";
import { type Category, type ContextRules, DEFAULT_RULES, isCategory, mergeRules } from "../core/activity.js";
import { loadAppSettings } from "../core/appSettings.js";
import { t } from "../core/i18n.js";
import type { ModeWord } from "../core/modeWords.js";
import type { Moment, MomentGate } from "../core/moments.js";
import type { RunExtra } from "../core/orchestrator.js";
import type { AideCode } from "../core/outputMode.js";
import type { TitleAccess } from "./frontApp.js";

/**
 * The pieces of main.ts that carry the activity context, the moments and the written notes (plan 16, T18),
 * kept apart so they can be tested without Electron. Only a category ever crosses here, never an app name or a title.
 */

/** A note id from the screen: short, plain characters only (ids are made by the orchestrator). */
export const isNoteId = (id: unknown): id is string => typeof id === "string" && /^[\w:.-]{1,64}$/.test(id);

interface NoteWindow { isDestroyed(): boolean; webContents: unknown }

/** « note-close »: only the main window, only a valid id; anything else is ignored. */
export function noteCloseHandler(win: NoteWindow, close: (id: string) => void): (event: { sender: unknown }, id: unknown) => void {
  return (event, id) => {
    if (win.isDestroyed() || event.sender !== win.webContents || !isNoteId(id)) return;
    try {
      close(id);
    } catch {
      // a closed note must never break the IPC
    }
  };
}

/** Opening and return moments: each moment the gate lets through goes to `deliver`, which may not break a power event. */
export function makeMoments(gate: MomentGate, deliver: (m: Moment) => void, now: () => number = Date.now): { open(): void; wake(): void; sleep(): void } {
  const send = (m: Moment | null) => {
    if (!m) return;
    try {
      deliver(m);
    } catch {
      // a power event must never throw
    }
  };
  return {
    open: () => send(gate.open(now())),
    wake: () => send(gate.wake(now())),
    sleep: () => { try { gate.sleep(now()); } catch { /* a power event must never throw */ } },
  };
}

/**
 * The browser title permission (D5): asked once with the native dialog, the answer kept for the session and saved in
 * settings.json. Any failure (dialog, save) counts as the answer given, or « non »; it never throws.
 */
export function makeTitleAccess(o: { initial: "oui" | "non" | null; show(): Promise<number>; save(v: "oui" | "non"): void }): TitleAccess {
  let state = o.initial;
  return {
    state: () => state,
    ask: async () => {
      let answer: "oui" | "non" = "non";
      try {
        answer = (await o.show()) === 0 ? "oui" : "non";
      } catch {
        answer = "non";
      }
      state = answer;
      try {
        o.save(answer);
      } catch {
        // kept in memory for this session: the question is not asked again before the next start
      }
      return answer;
    },
  };
}

/** e2e only: the category a test puts in front, as the watcher would (never a name or a title). */
export function fakeFrontEntry(set: (c: Category) => void): (category: unknown) => boolean {
  return (category) => {
    if (!isCategory(category)) return false;
    set(category);
    return true;
  };
}

/**
 * What a run passes to the brain besides the request: mode, « tout accepter », pause gate, coding help, the skills' aptitudes
 * and the effective trust grants (computed by the orchestrator from the switches AND the skills owned; Codex ignores them).
 */
export function taskModes(extra: RunExtra | undefined): Pick<RunExtra, "mode" | "acceptAll" | "pause" | "aide" | "aptitudes" | "grants"> {
  return { mode: extra?.mode, acceptAll: extra?.acceptAll, pause: extra?.pause, aide: extra?.aide, aptitudes: extra?.aptitudes,
    ...(extra?.grants ? { grants: extra.grants } : {}) };
}

/** Tray: « Mode muet » and « Aide au code »; a click takes the same path as the mode words (saved and announced). */
export function modeMenuItems(now: { muet: boolean; aide: AideCode }, set: (mode: ModeWord) => void): [MenuItemConstructorOptions, MenuItemConstructorOptions] {
  return [
    { label: t("tray.mute"), type: "checkbox", checked: now.muet, click: (item) => set(item.checked ? "mute" : "unmute") },
    { label: t("tray.aide"), submenu: [
      { label: t("tray.aide.direct"), type: "radio", checked: now.aide === "direct", click: () => set("direct") },
      { label: t("tray.aide.apprendre"), type: "radio", checked: now.aide === "apprendre", click: () => set("learn") },
    ] },
  ];
}

/**
 * A setting the orchestrator keeps for the session even when settings.json cannot be written: the value changes first,
 * then the save runs and may throw (the orchestrator then says it was not saved). The tray reads `get`.
 */
export function sessionSetting<T>(initial: T, save: (v: T) => void): { get(): T; set(v: T): void } {
  let value = initial;
  return { get: () => value, set: (v) => { value = v; save(v); } };
}

/**
 * The activity rules, read again only when settings.json changed on disk (`stamp`: its modification time, null when it
 * cannot be read). A failed read keeps the last good rules (the defaults at first) and is tried again next time.
 */
export function makeRulesSource(stamp: () => number | null, load: () => ContextRules): () => ContextRules {
  let rules: ContextRules = DEFAULT_RULES;
  let seen: number | null | undefined;
  return () => {
    let now: number | null = null;
    try {
      now = stamp();
    } catch {
      now = null;
    }
    if (now === null || now === seen) return rules;
    try {
      rules = load();
      seen = now; // only after a good read: a failed one is tried again at the next poll
    } catch {
      // unreadable or damaged settings.json: the last good rules stay
    }
    return rules;
  };
}

/** settings.json contexte merged with the defaults; throws when the file cannot be read or is damaged (see makeRulesSource). */
export function readContextRules(path?: string): ContextRules {
  return mergeRules(loadAppSettings(path, { strict: true }).contexte);
}

/**
 * The overlay page's load, registered right after loadFile(): a did-finish-load fired during the start-up awaits is not
 * missed. `whenLoaded` runs now when the page has loaded, otherwise at the event; each callback runs exactly once.
 */
export function loadLatch(contents: { once(event: "did-finish-load", cb: () => void): unknown }): { readonly loaded: boolean; whenLoaded(run: () => void): void } {
  let loaded = false;
  const waiting: Array<() => void> = [];
  contents.once("did-finish-load", () => {
    if (loaded) return;
    loaded = true;
    for (const run of waiting.splice(0)) run();
  });
  return {
    get loaded() { return loaded; },
    whenLoaded(run) { if (loaded) run(); else waiting.push(run); },
  };
}
