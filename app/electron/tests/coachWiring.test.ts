import type { MenuItemConstructorOptions } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Category } from "../../core/activity.js";
import { setLanguage, t } from "../../core/i18n.js";
import type { Line } from "../../core/lines.js";
import { LINE_MS, type Engine } from "../../core/coach/engine.js";
import type { CoachEvent, SessionPhase } from "../../core/coach/session.js";
import { COACH_DEFAULTS, listedFunctions, type CoachAvailable, type CoachSettings } from "../../core/coach/settings.js";
import { DEFAULT_POSITION } from "../../core/coach/placement.js";
import type { ChipView } from "../../core/coach/view.js";
import { snapshot } from "../../core/tests/coachFixture.js";
import type { CoachWindowPort } from "../coachWindow.js";
import type { Watcher } from "../coach/watcher.js";
import { at, goldModel, PLACEHOLDER_FILE, placeholderModel } from "../../core/tests/coachWinFixture.js";
import { loadWinModel, usableModel, type WinModel } from "../../core/coach/winModel.js";
import { WIN_WEIGHTS } from "../../core/coach/winWeights.js";
import { coachDefs, coachEndedHandler, coachMenuItem, feedChip, isCoachSpeechId, listedOnly, makeCoach, makePersonalGate, attachWinModel, placeholderAllowed, recordCurve, tlsNotice, winModelOf } from "../coachWiring.js";

const LINE: Line = { jp: "告。一分後、バロン。", fr: "Baron 0:59" };
const snap = snapshot({ time: 1141 });
const START: CoachEvent = { type: "start", snapshot: snap, resumed: true };
const TICK: CoachEvent = { type: "tick", snapshot: snap, fresh: [] };
const END: CoachEvent = { type: "end", result: "Win", last: snap };

function setup(over: { settings?: Partial<CoachSettings>; mode?: "exclusive" | "other" | null } = {}) {
  let settings: CoachSettings = { ...COACH_DEFAULTS, actif: true, ...over.settings };
  const listeners = new Set<(e: CoachEvent) => void>();
  const watcher = {
    start: vi.fn(), stop: vi.fn(), setFront: vi.fn<(c: Category) => void>(),
    subscribe: (l: (e: CoachEvent) => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
    phase: (): SessionPhase => "idle",
  } satisfies Watcher;
  let next: Line | null = null;
  const engine: Engine = { handle: vi.fn((e: CoachEvent) => (e.type === "tick" ? next : null)) };
  const win = { show: vi.fn(), hide: vi.fn(), place: vi.fn(), line: vi.fn(), chip: vi.fn(), destroy: vi.fn() } satisfies CoachWindowPort;
  const window = vi.fn(() => win);
  const speak = vi.fn<(jp: string) => void>();
  const announce = vi.fn<(l: Line) => void>();
  const windowMode = vi.fn(() => over.mode ?? null);
  const coach = makeCoach({ settings: () => settings, watcher, engine, window, speak, announce, windowMode, now: () => 1000 });
  const emit = (e: CoachEvent) => { for (const l of [...listeners]) l(e); };
  return {
    coach, watcher, engine, win, window, speak, announce, windowMode, emit, listeners,
    say(l: Line | null) { next = l; },
    set(s: Partial<CoachSettings>) { settings = { ...settings, ...s }; },
  };
}

/** A game in front: started, the front app is the game. */
function inGame(s: ReturnType<typeof setup>) {
  s.coach.onCategory("jeu");
  s.emit(START);
}

beforeEach(() => setLanguage("fr"));

describe("the coach in the app", () => {
  it("a line is shown for 4000 ms and spoken once", () => {
    const s = setup();
    inGame(s);
    expect(s.win.place).toHaveBeenCalledWith(DEFAULT_POSITION);
    expect(s.win.show).toHaveBeenCalledTimes(1);
    s.say(LINE);
    s.emit(TICK);
    expect(s.speak.mock.calls).toEqual([[LINE.jp]]);
    expect(s.win.line.mock.calls).toEqual([[{ text: LINE.fr, ms: LINE_MS }]]);
    expect(LINE_MS).toBe(4000);
  });

  it("hidden by voice: spoken, not shown", () => {
    const s = setup();
    inGame(s);
    expect(s.coach.active()).toBe(true);
    s.coach.setHidden(true);
    expect(s.win.hide).toHaveBeenCalled();
    s.say(LINE);
    s.emit(TICK);
    expect(s.speak.mock.calls).toEqual([[LINE.jp]]);
    expect(s.win.line.mock.calls.filter(([v]) => v !== null)).toEqual([]);
    s.coach.setHidden(false);
    expect(s.win.show).toHaveBeenCalledTimes(2);
  });

  it("front « autre » during a game hides the window, « jeu » shows it again", () => {
    const s = setup();
    inGame(s);
    expect(s.watcher.setFront).toHaveBeenCalledWith("jeu");
    s.coach.onCategory("autre");
    expect(s.watcher.setFront).toHaveBeenLastCalledWith("autre");
    expect(s.win.hide).toHaveBeenCalledTimes(1);
    s.say(LINE);
    s.emit(TICK);
    expect(s.speak).toHaveBeenCalledTimes(1);
    expect(s.win.line.mock.calls.filter(([v]) => v !== null)).toEqual([]);
    s.coach.onCategory("jeu");
    expect(s.win.show).toHaveBeenCalledTimes(2);
  });

  it("no game: the window is never created", () => {
    const s = setup();
    s.coach.onCategory("jeu");
    s.coach.setHidden(true);
    s.coach.setHidden(false);
    s.coach.settingsChanged();
    s.coach.chip({ text: "62 %", trend: "up" });
    s.emit(END);
    expect(s.window).not.toHaveBeenCalled();
    expect(s.coach.active()).toBe(false);
  });

  it("end clears the line and the chip and hides the window", () => {
    const s = setup();
    inGame(s);
    s.emit(END);
    expect(s.win.line).toHaveBeenLastCalledWith(null);
    expect(s.win.chip).toHaveBeenLastCalledWith(null);
    expect(s.win.hide).toHaveBeenCalledTimes(1);
    expect(s.coach.active()).toBe(false);
  });

  it("chip is ignored while the personal level is off", () => {
    const s = setup();
    inGame(s);
    s.coach.chip({ text: "62 %", trend: "up" });
    expect(s.win.chip.mock.calls.filter(([v]) => v !== null)).toEqual([]);
  });

  it("and shown once effective(« pourcentage »)", () => {
    const s = setup({ settings: { personnel: true } });
    inGame(s);
    const chip: ChipView = { text: "62 %", trend: "up" };
    s.coach.chip(chip);
    expect(s.win.chip).toHaveBeenLastCalledWith(chip);
  });

  it("exclusive at start: the notice is announced once, after end, and not after a second game", () => {
    const s = setup({ mode: "exclusive" });
    inGame(s);
    expect(s.windowMode).toHaveBeenCalledTimes(1);
    expect(s.announce).not.toHaveBeenCalled();
    s.emit(END);
    expect(s.announce.mock.calls).toEqual([[{ jp: expect.any(String), fr: t("coach.notice.fullscreen") }]]);
    s.emit(START);
    s.emit(END);
    expect(s.announce).toHaveBeenCalledTimes(1);
  });

  it("other or null: never", () => {
    for (const mode of ["other", null] as const) {
      const s = setup({ mode });
      inGame(s);
      s.emit(END);
      expect(s.announce).not.toHaveBeenCalled();
    }
  });

  it("a mode reader that throws counts as unknown", () => {
    const s = setup();
    s.windowMode.mockImplementation(() => { throw new Error("x"); });
    expect(() => inGame(s)).not.toThrow();
    s.emit(END);
    expect(s.announce).not.toHaveBeenCalled();
  });

  it("turning the coach off mid-game hides the window and stops the polling", () => {
    const s = setup();
    expect(s.watcher.start).toHaveBeenCalledTimes(1);
    inGame(s);
    s.set({ actif: false });
    s.coach.settingsChanged();
    expect(s.win.hide).toHaveBeenCalledTimes(1);
    expect(s.win.line).toHaveBeenLastCalledWith(null);
    expect(s.win.chip).toHaveBeenLastCalledWith(null);
    expect(s.watcher.stop).toHaveBeenCalled();
    expect(s.coach.active()).toBe(false);
    s.say(LINE);
    s.emit(TICK);
    expect(s.speak).not.toHaveBeenCalled();
  });

  it("off at launch: the watcher is not started; turned on it is, and the window is placed again on a move", () => {
    const s = setup({ settings: { actif: false } });
    expect(s.watcher.start).not.toHaveBeenCalled();
    s.set({ actif: true });
    s.coach.settingsChanged();
    expect(s.watcher.start).toHaveBeenCalledTimes(1);
    inGame(s);
    const moved = { droite: 0.1, haut: 0.2 };
    s.set({ position: moved });
    s.coach.settingsChanged();
    expect(s.win.place).toHaveBeenLastCalledWith(moved);
  });

  it("subscribers get every event; dispose unsubscribes, stops and destroys", () => {
    const s = setup();
    const seen: string[] = [];
    const off = s.coach.subscribe((e) => seen.push(e.type));
    inGame(s);
    s.emit(TICK);
    off();
    s.emit(END);
    expect(seen).toEqual(["start", "tick"]);
    s.coach.dispose();
    expect(s.listeners.size).toBe(0);
    expect(s.watcher.stop).toHaveBeenCalled();
    expect(s.win.destroy).toHaveBeenCalled();
  });
});

describe("the chip kept by the coach (plan 22, 5)", () => {
  const V: ChipView = { text: "62 %", trend: "up" };
  const shownValues = (s: ReturnType<typeof setup>) => s.win.chip.mock.calls.map(([v]) => v);

  it("turning the personal level on mid-game shows the last value at once", () => {
    const s = setup();
    inGame(s);
    s.coach.chip(V);
    expect(shownValues(s).filter((v) => v !== null)).toEqual([]);
    s.set({ personnel: true });
    s.coach.settingsChanged();
    expect(s.win.chip).toHaveBeenLastCalledWith(V);
  });

  it("turning it off mid-game clears the chip at once", () => {
    const s = setup({ settings: { personnel: true } });
    inGame(s);
    s.coach.chip(V);
    expect(s.win.chip).toHaveBeenLastCalledWith(V);
    s.set({ personnel: false });
    s.coach.settingsChanged();
    expect(s.win.chip).toHaveBeenLastCalledWith(null);
  });

  it("a second game never shows the first game's value", () => {
    const s = setup();
    inGame(s);
    s.coach.chip(V);
    s.emit(END);
    s.emit(START);
    s.set({ personnel: true });
    s.coach.settingsChanged();
    expect(shownValues(s).filter((v) => v !== null)).toEqual([]);
  });

  it("feedChip calls coach.chip once per change and unsubscribes", () => {
    const s = setup({ settings: { personnel: true } });
    const off = feedChip(s.coach, goldModel());
    s.coach.onCategory("jeu");
    s.emit({ type: "start", snapshot: at(58, 1000), resumed: true });
    s.emit({ type: "tick", snapshot: at(58, 1010), fresh: [] });
    s.emit({ type: "tick", snapshot: at(70, 1070), fresh: [] });
    s.emit({ type: "tick", snapshot: at(70, 1080), fresh: [] });
    expect(shownValues(s)).toEqual([{ text: "58 %", trend: "flat" }, { text: "70 %", trend: "up" }]);
    s.emit({ type: "end", result: "Win", last: at(70, 1100) });
    expect(s.win.chip).toHaveBeenLastCalledWith(null);
    off();
    s.emit({ type: "start", snapshot: at(40, 100), resumed: false });
    expect(shownValues(s).filter((v) => v !== null)).toHaveLength(2);
  });

  it("feedChip against a bare coach: one chip call per change, none when nothing changes, null at the end, none after unsubscribe", () => {
    const listeners = new Set<(e: CoachEvent) => void>();
    const fake = {
      subscribe: (l: (e: CoachEvent) => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
      chip: vi.fn<(v: ChipView | null) => void>(),
    };
    const emit = (e: CoachEvent) => { for (const l of [...listeners]) l(e); };
    const off = feedChip(fake, goldModel());
    expect(listeners.size).toBe(1);
    emit({ type: "start", snapshot: at(58, 1000), resumed: true });
    expect(fake.chip).toHaveBeenCalledTimes(1);
    emit({ type: "tick", snapshot: at(58, 1010), fresh: [] });   // same text, same trend
    emit({ type: "tick", snapshot: at(58, 1020), fresh: [] });
    expect(fake.chip).toHaveBeenCalledTimes(1);
    emit({ type: "tick", snapshot: at(70, 1070), fresh: [] });   // new text
    expect(fake.chip).toHaveBeenCalledTimes(2);
    emit({ type: "tick", snapshot: at(70, 1080), fresh: [] });
    expect(fake.chip).toHaveBeenCalledTimes(2);
    emit({ type: "end", result: "Win", last: at(70, 1100) });
    expect(fake.chip.mock.calls).toEqual([[{ text: "58 %", trend: "flat" }], [{ text: "70 %", trend: "up" }], [null]]);
    off();
    expect(listeners.size).toBe(0);
    emit({ type: "start", snapshot: at(40, 100), resumed: false });
    expect(fake.chip).toHaveBeenCalledTimes(3);
  });

  it("settingsChanged in a live game before any chip value sends null, never a stale value", () => {
    const s = setup({ settings: { personnel: true } });
    inGame(s);
    s.coach.settingsChanged();
    expect(s.win.chip).toHaveBeenCalledWith(null);
    expect(shownValues(s).filter((v) => v !== null)).toEqual([]);
    // a game that ended with a value, then a new one with none yet
    s.coach.chip(V);
    s.emit(END);
    s.emit(START);
    s.win.chip.mockClear();
    s.coach.settingsChanged();
    expect(s.win.chip.mock.calls).toEqual([[null]]);
    // a new game that starts without the old one having ended (a missed end)
    s.coach.chip(V);
    s.emit(START);
    s.win.chip.mockClear();
    s.coach.settingsChanged();
    expect(s.win.chip.mock.calls).toEqual([[null]]);
  });

  it("the coach turned off with the personal level on clears the chip at once", () => {
    const s = setup({ settings: { personnel: true } });
    inGame(s);
    s.coach.chip(V);
    expect(s.win.chip).toHaveBeenLastCalledWith(V);
    s.set({ actif: false });
    s.coach.settingsChanged();
    expect(s.win.chip).toHaveBeenLastCalledWith(null);
    s.coach.chip({ text: "70 %", trend: "up" });   // a value that arrives while off is kept, not shown
    expect(s.win.chip).toHaveBeenLastCalledWith(null);
    expect(shownValues(s).filter((v) => v !== null)).toEqual([V]);
  });

  it("a model that throws: logged once as chip-error, the chip cleared, the coach's lines still go out", () => {
    const s = setup({ settings: { personnel: true } });
    const log = vi.fn<(line: string) => void>();
    const broken = { ...placeholderModel(), rows: [] };
    feedChip(s.coach, broken, log);
    s.coach.onCategory("jeu");
    s.say(LINE);
    expect(() => s.emit(START)).not.toThrow();
    s.emit(TICK);
    s.emit(TICK);
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0][0])).toContain("chip-error");
    expect(shownValues(s).filter((v) => v !== null)).toEqual([]);
    expect(s.win.chip).toHaveBeenLastCalledWith(null);
    expect(s.speak.mock.calls).toEqual([[LINE.jp], [LINE.jp]]);
  });
});

describe("the win model in the app (plan 22, 8)", () => {
  it("placeholder weights are allowed only by the fake run of a development build, never by the installed app", () => {
    expect(placeholderAllowed(true, false)).toBe(true);
    expect(placeholderAllowed(true, true)).toBe(false);
    expect(placeholderAllowed(false, false)).toBe(false);
    expect(placeholderAllowed(false, true)).toBe(false);
  });

  it("no model: no message 2 or 3", () => {
    expect(coachDefs(null).map((d) => d.id)).toEqual([1, 5, 8, 6, 7, 4]);
    expect(coachDefs(placeholderModel()).map((d) => d.id)).toEqual([1, 5, 8, 6, 7, 4, 2, 3]);
  });

  it("the real app refuses the placeholder", () => {
    expect(loadWinModel(WIN_WEIGHTS)?.placeholder).toBe(true);
    const ids = coachDefs(usableModel(loadWinModel(WIN_WEIGHTS), { allowPlaceholder: false })).map((d) => d.id);
    expect(ids).not.toContain(2);
    expect(ids).not.toContain(3);
  });

  describe("the model wiring of main.ts", () => {
    const wire = (o: { fake: boolean; packaged: boolean }) => {
      const log = vi.fn<(line: string) => void>();
      const model = winModelOf({ weights: PLACEHOLDER_FILE, ...o, log });
      const s = setup({ settings: { personnel: true } });
      const { curve } = attachWinModel(s.coach, model, { curveOn: () => true, log });
      s.coach.onCategory("jeu");
      s.emit({ type: "start", snapshot: at(58, 1000), resumed: true });
      s.emit({ type: "tick", snapshot: at(58, 1060), fresh: [] });
      s.emit({ type: "end", result: "Win", last: at(58, 1100) });
      return { model, log, s, curve, chips: s.win.chip.mock.calls.filter(([v]) => v !== null) };
    };

    it("packaged with fake on: no model, nothing subscribed, model-refused logged once", () => {
      const r = wire({ fake: true, packaged: true });
      expect(r.model).toBeNull();
      expect(r.curve).toBeNull();
      expect(r.chips).toEqual([]);
      expect(r.log.mock.calls).toEqual([["model-refused"]]);
    });

    it("not fake (packaged or not): the same", () => {
      for (const packaged of [true, false]) {
        const r = wire({ fake: false, packaged });
        expect(r.model).toBeNull();
        expect(r.curve).toBeNull();
        expect(r.chips).toEqual([]);
        expect(r.log.mock.calls).toEqual([["model-refused"]]);
      }
    });

    it("fake and not packaged: the model is there, the chip is fed and the curve recorded, nothing logged", () => {
      const r = wire({ fake: true, packaged: false });
      expect(r.model?.placeholder).toBe(true);
      expect(r.chips).toHaveLength(1);
      expect(r.curve?.last()?.points.length).toBeGreaterThan(0);
      expect(r.log).not.toHaveBeenCalled();
      r.curve?.dispose();
      expect(r.curve?.last()).toBeNull();
    });

    it("weights that load to nothing: no model, in fake mode too, and nothing logged there (a development run)", () => {
      const log = vi.fn<(line: string) => void>();
      expect(winModelOf({ weights: { v: 2 }, fake: true, packaged: false, log })).toBeNull();
      expect(log).not.toHaveBeenCalled();
      expect(winModelOf({ weights: { v: 2 }, fake: false, packaged: true, log })).toBeNull();
      expect(log).toHaveBeenCalledTimes(1);
    });

    it("a null coach: nothing subscribed and no throw", () => {
      const log = vi.fn<(line: string) => void>();
      const model = winModelOf({ weights: PLACEHOLDER_FILE, fake: true, packaged: false, log });
      expect(model).not.toBeNull();
      expect(() => attachWinModel(null, model, { curveOn: () => true, log })).not.toThrow();
      expect(attachWinModel(null, model, { curveOn: () => true, log }).curve).toBeNull();
    });

    it("the curve follows curveOn at the end of the game", () => {
      const log = vi.fn<(line: string) => void>();
      const model = winModelOf({ weights: PLACEHOLDER_FILE, fake: true, packaged: false, log });
      const s = setup();
      const { curve } = attachWinModel(s.coach, model, { curveOn: () => false, log });
      s.emit({ type: "start", snapshot: at(58, 1000), resumed: true });
      s.emit({ type: "end", result: "Win", last: at(58, 1100) });
      expect(curve?.last()).toBeNull();
    });
  });

  /** A coach stand-in: only what recordCurve listens to. */
  const bus = () => {
    const ls = new Set<(e: CoachEvent) => void>();
    return {
      subscribe: (l: (e: CoachEvent) => void) => { ls.add(l); return () => { ls.delete(l); }; },
      emit: (e: CoachEvent) => { for (const l of [...ls]) l(e); },
      size: () => ls.size,
    };
  };
  const play = (b: ReturnType<typeof bus>, result: "Win" | "Lose", pcts: number[]) => {
    b.emit({ type: "start", snapshot: at(pcts[0], 0), resumed: false });
    pcts.slice(1).forEach((p, i) => b.emit({ type: "tick", snapshot: at(p, (i + 1) * 60), fresh: [] }));
    b.emit({ type: "end", result, last: at(pcts[pcts.length - 1], pcts.length * 60 - 30) });
  };

  it("recordCurve keeps the last game's curve", () => {
    const b = bus();
    const curve = recordCurve(b, goldModel(), () => true);
    expect(curve.last()).toBeNull();
    play(b, "Win", [50, 55, 60]);
    expect(curve.last()?.result).toBe("Win");
    expect(curve.last()?.points).toEqual([{ minute: 0, pct: 50 }, { minute: 1, pct: 55 }, { minute: 2, pct: 60 }]);
    play(b, "Lose", [40, 30]);
    expect(curve.last()?.result).toBe("Lose");
    expect(curve.last()?.points).toEqual([{ minute: 0, pct: 40 }, { minute: 1, pct: 30 }]);
    curve.dispose();
    expect(b.size()).toBe(0);
  });

  it("off at the end: no curve kept", () => {
    const b = bus();
    let on = true;
    const curve = recordCurve(b, goldModel(), () => on);
    play(b, "Win", [50, 55]);
    expect(curve.last()?.result).toBe("Win");
    on = false;
    play(b, "Lose", [40, 30]);
    expect(curve.last()).toBeNull();
  });

  it("a throwing model: curve-error logged once, last() null, the next game recorded", () => {
    const b = bus();
    const good = goldModel();
    const model: { -readonly [K in keyof WinModel]: WinModel[K] } = { ...good, rows: [] };
    const log = vi.fn<(line: string) => void>();
    const curve = recordCurve(b, model, () => true, log);
    expect(() => play(b, "Win", [50, 55, 60])).not.toThrow();
    expect(curve.last()).toBeNull();
    expect(() => play(b, "Win", [50, 55])).not.toThrow();
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0][0]).toBe("curve-error");
    model.rows = good.rows;
    play(b, "Lose", [45, 40]);
    expect(curve.last()?.points).toEqual([{ minute: 0, pct: 45 }, { minute: 1, pct: 40 }]);
    model.rows = [];
    play(b, "Win", [50, 55]);
    expect(curve.last()).toBeNull();
    expect(log).toHaveBeenCalledTimes(1);
  });

  it("a switch not listed right now writes nothing (a stale tray menu after the personal level went off)", () => {
    let listed: readonly CoachAvailable[] = ["objectifs", "duel", "objets", "bilans", "plan", "runes", "profils", "pourcentage", "surnombre"];
    const save = vi.fn<(f: CoachAvailable, on: boolean) => void>();
    const set = listedOnly({ listed: () => listed, save, current: (f) => f === "pourcentage" });
    expect(set("pourcentage", false)).toBe(true);
    expect(set("plan", false)).toBe(false);
    expect(save.mock.calls).toEqual([["pourcentage", false], ["plan", false]]);
    listed = ["objectifs", "duel", "objets", "bilans", "runes", "profils"];
    expect(set("pourcentage", false)).toBe(true);
    expect(set("surnombre", false)).toBe(false);
    expect(set("plan", false)).toBe(false);
    expect(set("apresPartie", false)).toBe(false);
    expect(set("duel", false)).toBe(false);
    expect(save.mock.calls).toEqual([["pourcentage", false], ["plan", false], ["duel", false]]);
    const broken = listedOnly({ listed: () => { throw new Error("x"); }, save, current: () => false });
    expect(() => broken("duel", true)).not.toThrow();
    expect(save).toHaveBeenCalledTimes(3);
  });
});

describe("TLS failure", () => {
  it("a TLS failure is announced once and its code logged, never the peer", () => {
    const announce = vi.fn();
    const log = vi.fn();
    const fail = tlsNotice({ announce, log });
    const peer = { subject: "CN=Joueur1", issuer: "CN=x", validTo: "", san: "", fingerprint256: "AA" };
    fail("UNABLE_TO_VERIFY_LEAF_SIGNATURE", peer);
    fail("UNABLE_TO_VERIFY_LEAF_SIGNATURE", null);
    expect(announce.mock.calls).toEqual([[{ jp: expect.any(String), fr: t("coach.notice.tls") }]]);
    expect(log.mock.calls.length).toBe(1);
    expect(String(log.mock.calls[0][0])).toContain("UNABLE_TO_VERIFY_LEAF_SIGNATURE");
    expect(String(log.mock.calls[0][0])).not.toContain("Joueur1");
  });
});

describe("the personal-use warning", () => {
  it("answer 1 saves and returns true", async () => {
    const save = vi.fn();
    const show = vi.fn(async () => 1);
    expect(await makePersonalGate({ show, save })(true)).toBe(true);
    expect(save.mock.calls).toEqual([[true]]);
  });

  it("answer 0, a rejected dialog, a throwing save: false and the level stays off", async () => {
    const save = vi.fn();
    expect(await makePersonalGate({ show: async () => 0, save })(true)).toBe(false);
    expect(await makePersonalGate({ show: () => Promise.reject(new Error("closed")), save })(true)).toBe(false);
    expect(save).not.toHaveBeenCalled();
    const failing = vi.fn(() => { throw new Error("EACCES"); });
    expect(await makePersonalGate({ show: async () => 1, save: failing })(true)).toBe(false);
    expect(failing.mock.calls).toEqual([[true]]);
  });

  it("a second request while the warning is open opens no second warning", async () => {
    const save = vi.fn();
    let answer: (n: number) => void = () => {};
    const show = vi.fn(() => new Promise<number>((r) => { answer = r; }));
    const gate = makePersonalGate({ show, save });
    const first = gate(true);
    const second = gate(true);
    const third = gate(false);
    answer(1);
    expect(await Promise.all([first, second, third])).toEqual([true, true, true]);
    expect(show).toHaveBeenCalledTimes(1);
    expect(save.mock.calls).toEqual([[true]]);
  });

  it("turning off never opens the dialog", async () => {
    const save = vi.fn();
    const show = vi.fn(async () => 1);
    expect(await makePersonalGate({ show, save })(false)).toBe(false);
    expect(show).not.toHaveBeenCalled();
    expect(save.mock.calls).toEqual([[false]]);
  });
});

type Item = MenuItemConstructorOptions;
const sub = (i: Item): Item[] => i.submenu as Item[];
const click = (i: Item, checked: boolean) => (i.click as (m: { checked: boolean }) => void)({ checked });

describe("the tray's coach item", () => {
  const acts = () => ({ setActif: vi.fn(), setFunction: vi.fn(), setPersonnel: vi.fn(), move: vi.fn() });
  const labels = (items: Item[]) => items.filter((i) => i.type !== "separator").map((i) => i.label);

  it("coach off: the function and personal items are disabled", () => {
    const menu = coachMenuItem(COACH_DEFAULTS, acts());
    expect(menu.label).toBe(t("tray.coach"));
    const items = sub(menu);
    const on = items.find((i) => i.label === t("tray.coach.on"))!;
    expect(on.checked).toBe(false);
    expect(on.enabled).not.toBe(false);
    for (const f of ["objectifs", "duel", "objets", "bilans", "plan", "runes", "profils"]) expect(items.find((i) => i.label === t(`tray.coach.fn.${f}` as "tray.coach.fn.duel"))!.enabled).toBe(false);
    expect(items.find((i) => i.label === t("tray.coach.personal"))!.enabled).toBe(false);
  });

  /** Coach on, personal level off: the « courant » functions (plan 21's four, then plan 23's three), the level, the position. */
  const COURANT = () => [t("tray.coach.on"), t("tray.coach.fn.objectifs"), t("tray.coach.fn.duel"), t("tray.coach.fn.objets"),
    t("tray.coach.fn.bilans"), t("tray.coach.fn.plan"), t("tray.coach.fn.runes"), t("tray.coach.fn.profils"),
    t("tray.coach.personal"), t("tray.coach.position")];

  it("the three pre-game labels come right after « Bilans à 10 et 20 minutes », and their clicks reach setFunction", () => {
    const a = acts();
    const now: CoachSettings = { ...COACH_DEFAULTS, actif: true };
    const items = sub(coachMenuItem(now, a, listedFunctions(now, { modelReady: true })));
    const l = labels(items);
    expect(l.slice(l.indexOf("Bilans à 10 et 20 minutes"), l.indexOf("Bilans à 10 et 20 minutes") + 4))
      .toEqual(["Bilans à 10 et 20 minutes", "Plan d'avant-partie", "Import des runes", "Profils des joueurs"]);
    for (const [label, f] of [["Plan d'avant-partie", "plan"], ["Import des runes", "runes"], ["Profils des joueurs", "profils"]] as const) {
      const entry = items.find((i) => i.label === label)!;
      expect(entry).toMatchObject({ type: "checkbox", checked: true, enabled: true });
      click(entry, false);
      expect(a.setFunction.mock.calls.at(-1)).toEqual([f, false]);
    }
    const withdrawn = labels(sub(coachMenuItem(now, a, listedFunctions(now, { modelReady: true, withdrawn: new Set(["runes"]) }))));
    expect(withdrawn).toEqual(COURANT().filter((x) => x !== "Import des runes"));
  });

  it("personal level off: no pourcentage, no surnombre", () => {
    const now: CoachSettings = { ...COACH_DEFAULTS, actif: true };
    expect(labels(sub(coachMenuItem(now, acts(), listedFunctions(now, { modelReady: true }))))).toEqual(COURANT());
    expect(labels(sub(coachMenuItem(now, acts())))).toEqual(COURANT());
  });

  it("personal level off and a listed that wrongly holds all nine: the « courant » labels only", () => {
    const now: CoachSettings = { ...COACH_DEFAULTS, actif: true };
    const all = ["objectifs", "duel", "objets", "bilans", "plan", "runes", "profils", "pourcentage", "surnombre"] as const;
    expect(labels(sub(coachMenuItem(now, acts(), all)))).toEqual(COURANT());
  });

  it("no listed: the « courant » functions only, even with the personal level on", () => {
    expect(labels(sub(coachMenuItem({ ...COACH_DEFAULTS, actif: true, personnel: true }, acts())))).toEqual(COURANT());
  });

  it("personal level on: « Pourcentage de victoire en direct » and « Surnombre » come right after « Usage personnel »", () => {
    const a = acts();
    const now: CoachSettings = { ...COACH_DEFAULTS, actif: true, personnel: true };
    const items = sub(coachMenuItem(now, a, listedFunctions(now, { modelReady: true })));
    const l = labels(items);
    expect(l.slice(l.indexOf("Usage personnel (zone grise)"), l.indexOf("Usage personnel (zone grise)") + 3))
      .toEqual(["Usage personnel (zone grise)", "Pourcentage de victoire en direct", "Surnombre"]);
    expect(l).toEqual([...COURANT().slice(0, -1), "Pourcentage de victoire en direct", "Surnombre", t("tray.coach.position")]);
    const pct = items.find((i) => i.label === "Pourcentage de victoire en direct")!;
    expect(pct).toMatchObject({ type: "checkbox", checked: true, enabled: true });
    click(pct, false);
    expect(a.setFunction.mock.calls).toEqual([["pourcentage", false]]);
    const notReady = labels(sub(coachMenuItem(now, a, listedFunctions(now, { modelReady: false }))));
    expect(notReady).not.toContain("Pourcentage de victoire en direct");
    expect(notReady).toContain("Surnombre");
  });

  it("coach off: the two personal functions are disabled", () => {
    const now: CoachSettings = { ...COACH_DEFAULTS, personnel: true };
    const items = sub(coachMenuItem(now, acts(), ["objectifs", "duel", "objets", "bilans", "plan", "runes", "profils", "pourcentage", "surnombre"]));
    expect(items.find((i) => i.label === "Pourcentage de victoire en direct")!.enabled).toBe(false);
    expect(items.find((i) => i.label === "Surnombre")!.enabled).toBe(false);
  });

  it("the position submenu", () => {
    const items = sub(coachMenuItem({ ...COACH_DEFAULTS, actif: true }, acts()));
    const position = sub(items.find((i) => i.label === t("tray.coach.position"))!);
    expect(labels(position)).toEqual(["up", "down", "left", "right", "reset"].map((d) => t(`tray.coach.position.${d}` as "tray.coach.position.up")));
  });

  it("checked states follow the settings and the clicks reach the actions", () => {
    const a = acts();
    const now: CoachSettings = { ...COACH_DEFAULTS, actif: true, personnel: true, fonctions: { ...COACH_DEFAULTS.fonctions, duel: false } };
    const items = sub(coachMenuItem(now, a));
    const by = (k: Parameters<typeof t>[0]) => items.find((i) => i.label === t(k))!;
    expect(by("tray.coach.on").checked).toBe(true);
    expect(by("tray.coach.fn.duel").checked).toBe(false);
    expect(by("tray.coach.fn.objectifs").checked).toBe(true);
    expect(by("tray.coach.fn.objectifs").enabled).toBe(true);
    expect(by("tray.coach.personal").checked).toBe(true);
    click(by("tray.coach.on"), false);
    click(by("tray.coach.fn.duel"), true);
    click(by("tray.coach.personal"), false);
    for (const p of sub(by("tray.coach.position")).filter((i) => i.type !== "separator")) (p.click as () => void)();
    expect(a.setActif.mock.calls).toEqual([[false]]);
    expect(a.setFunction.mock.calls).toEqual([["duel", true]]);
    expect(a.setPersonnel.mock.calls).toEqual([[false]]);
    expect(a.move.mock.calls).toEqual([["up"], ["down"], ["left"], ["right"], ["reset"]]);
  });

  const riotKey = (known: boolean) => ({ known, paste: vi.fn(), clear: vi.fn() });

  it("riotKey given: the submenu sits after the « courant » functions", () => {
    const k = riotKey(true);
    const now: CoachSettings = { ...COACH_DEFAULTS, actif: true };
    const items = sub(coachMenuItem(now, acts(), undefined, k));
    const l = labels(items);
    expect(l).toEqual([...COURANT().slice(0, 8), t("tray.coach.riotKey"), ...COURANT().slice(8)]);
    const at = items.findIndex((i) => i.label === t("tray.coach.riotKey"));
    expect(items[at - 1].label).toBe(t("tray.coach.fn.profils"));
    expect(items[at + 1].type).toBe("separator");
    const key = sub(items[at]);
    expect(labels(key)).toEqual([t("tray.coach.riotKey.paste"), t("tray.coach.riotKey.delete")]);
    expect(labels(key)).toEqual(["Coller depuis le presse-papiers", "Supprimer la clé"]);
    expect(key.map((i) => i.enabled)).toEqual([true, true]);
    (key[0].click as () => void)();
    expect(k.paste).toHaveBeenCalledTimes(1);
    expect(k.clear).not.toHaveBeenCalled();
    (key[1].click as () => void)();
    expect(k.clear).toHaveBeenCalledTimes(1);
    expect(k.paste).toHaveBeenCalledTimes(1);
  });

  it("riotKey given with the listed functions: still right after the last « courant » one", () => {
    const now: CoachSettings = { ...COACH_DEFAULTS, actif: true, personnel: true };
    const l = labels(sub(coachMenuItem(now, acts(), listedFunctions(now, { modelReady: true }), riotKey(false))));
    expect(l.indexOf(t("tray.coach.riotKey"))).toBe(l.indexOf(t("tray.coach.fn.profils")) + 1);
    expect(l.indexOf(t("tray.coach.riotKey"))).toBeLessThan(l.indexOf(t("tray.coach.personal")));
  });

  it("« Supprimer la clé » disabled when not known", () => {
    const key = sub(sub(coachMenuItem({ ...COACH_DEFAULTS, actif: true }, acts(), undefined, riotKey(false)))
      .find((i) => i.label === t("tray.coach.riotKey"))!);
    expect(key.map((i) => [i.label, i.enabled])).toEqual([[t("tray.coach.riotKey.paste"), true], [t("tray.coach.riotKey.delete"), false]]);
  });

  it("coach off: « Coller depuis le presse-papiers » disabled, « Supprimer la clé » follows known", () => {
    const key = sub(sub(coachMenuItem(COACH_DEFAULTS, acts(), undefined, riotKey(true)))
      .find((i) => i.label === t("tray.coach.riotKey"))!);
    expect(key.map((i) => i.enabled)).toEqual([false, true]);
  });

  it("absent: no submenu", () => {
    const now: CoachSettings = { ...COACH_DEFAULTS, actif: true };
    for (const items of [sub(coachMenuItem(now, acts())), sub(coachMenuItem(now, acts(), listedFunctions(now, { modelReady: true })))]) {
      expect(items.some((i) => i.label === t("tray.coach.riotKey"))).toBe(false);
    }
  });

  it("the submenu is in English too", () => {
    setLanguage("en");
    const items = sub(coachMenuItem({ ...COACH_DEFAULTS, actif: true }, acts(), undefined, riotKey(true)));
    const key = items.find((i) => i.label === "Riot key")!;
    expect(labels(sub(key))).toEqual(["Paste from the clipboard", "Delete the key"]);
  });
});

describe("coach-ended from the screen", () => {
  it("accepts only an id the orchestrator makes", () => {
    for (const ok of ["coach1", "coach42", `coach${"9".repeat(15)}`]) expect(isCoachSpeechId(ok), ok).toBe(true);
    for (const bad of ["", "coach", "coachx", "coach1 ", "say1", `coach${"1".repeat(16)}`, 1, null, undefined, { id: "coach1" }]) expect(isCoachSpeechId(bad), String(bad)).toBe(false);
  });

  it("from the overlay only", () => {
    const webContents = {};
    const w = { webContents, destroyed: false, isDestroyed() { return this.destroyed; } };
    const done = vi.fn();
    const on = coachEndedHandler(w, done);
    on({ sender: webContents }, "coach1");
    on({ sender: {} }, "coach2");
    on({ sender: webContents }, "<img>");
    w.destroyed = true;
    on({ sender: webContents }, "coach3");
    expect(done.mock.calls).toEqual([["coach1"]]);
    expect(() => coachEndedHandler({ webContents, isDestroyed: () => false }, () => { throw new Error("x"); })({ sender: webContents }, "coach1")).not.toThrow();
  });
});
