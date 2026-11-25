import type { MenuItemConstructorOptions } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
import { coachDefs, coachEndedHandler, coachMenuItem, feedChip, isCoachSpeechId, listedOnly, makeCoach, makePersonalGate, attachWinModel, placeholderAllowed, recordCurve, tlsNotice, winModelOf,
  LCU_NOTICE_JP, LOADING_CARD_MAX_MS, RIOT_KEY_NOTICE_JP, devFakeRun, lcuNotice, makePregame, riotKeyActions, riotKeyNotice } from "../coachWiring.js";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseChampions, parseChampSelect, parseItems, parsePerks, parseStyles, type ChampSelectView, type ClientPhase } from "../../core/coach/lcuData.js";
import type { ClientLists, RunePick } from "../../core/coach/matchPlan.js";
import type { CardView } from "../../core/coach/card.js";
import { COACH_JP } from "../../core/coach/lines.js";
import { offerOpen, stepPregame, type PregameInput, type PregameState } from "../../core/coach/pregame.js";

// stepPregame is the real one, wrapped so that a test can count the reports the wiring steps.
vi.mock("../../core/coach/pregame.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../core/coach/pregame.js")>();
  return { ...real, stepPregame: vi.fn(real.stepPregame) };
});
import type { Profile } from "../../core/coach/riotWebData.js";
import { fullChampSelect, rawChampSelect, rawStatics, SECRET_PUUID } from "../../core/tests/coachLcuFixture.js";
import { TEST_BUILDS_FILE, testBuilds } from "../../core/tests/coachBuildFixture.js";
import { loadBuilds, type Builds } from "../../core/coach/buildTable.js";
import { startFakeLcu, type FakeLcu } from "../../e2e/fakeLcuServer.js";
import type { CoachCardPort } from "../coachCard.js";
import { createLcuClient, SAGE_PAGE_NAME, type LcuClient } from "../coach/lcuClient.js";
import type { LcuWatcher } from "../coach/lcuWatcher.js";
import type { ProfilesFetch } from "../coach/profiles.js";
import { createRiotKeyStore } from "../coach/riotKey.js";
import { createRuneWriter, ownedPageFile, type OfferReport } from "../coach/runeWriter.js";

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

  it("the coach's fake mode (its CA, lockfile, builds file, notices hook, memory key store) only in a development fake run (A-M4)", () => {
    expect([devFakeRun(true, false), devFakeRun(true, true), devFakeRun(false, false), devFakeRun(false, true)]).toEqual([true, false, false, false]);
    expect(placeholderAllowed).toBe(devFakeRun);   // one helper
    const main = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../main.ts"), "utf8");
    expect(main).toMatch(/const COACH_FAKE = devFakeRun\(FAKE, app\.isPackaged\);/);
    const lines = main.split("\n");
    for (const name of ["SAGE_COACH_PORT", "SAGE_COACH_CA_FILE", "SAGE_COACH_LCU_LOCKFILE", "SAGE_COACH_BUILDS_FILE", "SAGE_COACH_WARN"]) {
      const at = lines.filter((l) => l.includes(name));
      expect(at.length, name).toBeGreaterThan(0);
      for (const l of at) expect(l, name).toMatch(/COACH_FAKE/);
    }
    for (const marker of ["createRiotKeyStore(", "fakeNotices.push", "__sageCoach = "]) {
      const l = lines.find((x) => x.includes(marker));
      expect(l, marker).toMatch(/COACH_FAKE/);
    }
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
    let listed: readonly CoachAvailable[] = ["objectifs", "duel", "objets", "bilans", "plan", "runes", "profils", "apresPartie",
      "pourcentage", "surnombre"];
    const save = vi.fn<(f: CoachAvailable, on: boolean) => void>();
    const set = listedOnly({ listed: () => listed, save, current: (f) => f === "pourcentage" });
    expect(set("pourcentage", false)).toBe(true);
    expect(set("plan", false)).toBe(false);
    expect(set("apresPartie", false)).toBe(false);
    expect(save.mock.calls).toEqual([["pourcentage", false], ["plan", false], ["apresPartie", false]]);
    listed = ["objectifs", "duel", "objets", "bilans", "runes", "profils"];
    expect(set("pourcentage", false)).toBe(true);
    expect(set("surnombre", false)).toBe(false);
    expect(set("plan", false)).toBe(false);
    expect(set("apresPartie", false)).toBe(false);
    expect(set("duel", false)).toBe(false);
    expect(save.mock.calls).toEqual([["pourcentage", false], ["plan", false], ["apresPartie", false], ["duel", false]]);
    const broken = listedOnly({ listed: () => { throw new Error("x"); }, save, current: () => false });
    expect(() => broken("duel", true)).not.toThrow();
    expect(save).toHaveBeenCalledTimes(4);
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
    for (const f of ["objectifs", "duel", "objets", "bilans", "plan", "runes", "profils", "apresPartie"]) expect(items.find((i) => i.label === t(`tray.coach.fn.${f}` as "tray.coach.fn.duel"))!.enabled).toBe(false);
    expect(items.find((i) => i.label === t("tray.coach.personal"))!.enabled).toBe(false);
  });

  /** Coach on, personal level off: the « courant » functions (plan 21's four, plan 23's three, plan 24's one), the level, the position. */
  const COURANT = () => [t("tray.coach.on"), t("tray.coach.fn.objectifs"), t("tray.coach.fn.duel"), t("tray.coach.fn.objets"),
    t("tray.coach.fn.bilans"), t("tray.coach.fn.plan"), t("tray.coach.fn.runes"), t("tray.coach.fn.profils"),
    t("tray.coach.fn.apresPartie"), t("tray.coach.personal"), t("tray.coach.position")];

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

  it("« Bilan d'après-partie » comes right after « Profils des joueurs », before the « Clé Riot » submenu, and its click reaches setFunction", () => {
    const a = acts();
    const now: CoachSettings = { ...COACH_DEFAULTS, actif: true };
    const items = sub(coachMenuItem(now, a, listedFunctions(now, { modelReady: false }), riotKey(true)));
    const l = labels(items);
    expect(l.slice(l.indexOf("Profils des joueurs"), l.indexOf("Profils des joueurs") + 3))
      .toEqual(["Profils des joueurs", "Bilan d'après-partie", t("tray.coach.riotKey")]);
    const entry = items.find((i) => i.label === "Bilan d'après-partie")!;
    expect(entry).toMatchObject({ type: "checkbox", checked: true, enabled: true });
    click(entry, false);
    expect(a.setFunction.mock.calls).toEqual([["apresPartie", false]]);
    const withdrawn = labels(sub(coachMenuItem(now, a, listedFunctions(now, { modelReady: true, withdrawn: new Set(["apresPartie"]) }))));
    expect(withdrawn).toEqual(COURANT().filter((x) => x !== "Bilan d'après-partie"));
  });

  it("personal level off: no pourcentage, no surnombre", () => {
    const now: CoachSettings = { ...COACH_DEFAULTS, actif: true };
    expect(labels(sub(coachMenuItem(now, acts(), listedFunctions(now, { modelReady: true }))))).toEqual(COURANT());
    expect(labels(sub(coachMenuItem(now, acts())))).toEqual(COURANT());
  });

  it("personal level off and a listed that wrongly holds all ten: the « courant » labels only", () => {
    const now: CoachSettings = { ...COACH_DEFAULTS, actif: true };
    const all = ["objectifs", "duel", "objets", "bilans", "plan", "runes", "profils", "apresPartie", "pourcentage", "surnombre"] as const;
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

  const riotKey = (deletable: boolean) => ({ deletable, paste: vi.fn(), clear: vi.fn() });

  it("riotKey given: the submenu sits after the « courant » functions", () => {
    const k = riotKey(true);
    const now: CoachSettings = { ...COACH_DEFAULTS, actif: true };
    const items = sub(coachMenuItem(now, acts(), undefined, k));
    const l = labels(items);
    expect(l).toEqual([...COURANT().slice(0, 9), t("tray.coach.riotKey"), ...COURANT().slice(9)]);
    const at = items.findIndex((i) => i.label === t("tray.coach.riotKey"));
    expect(items[at - 1].label).toBe(t("tray.coach.fn.apresPartie"));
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
    expect(l.indexOf(t("tray.coach.riotKey"))).toBe(l.indexOf(t("tray.coach.fn.apresPartie")) + 1);
    expect(l.indexOf(t("tray.coach.riotKey"))).toBeLessThan(l.indexOf(t("tray.coach.personal")));
  });

  it("profils withdrawn or not listed: no « paste » entry, « delete » kept so a stored key can always go (A-M2)", () => {
    const now: CoachSettings = { ...COACH_DEFAULTS, actif: true };
    const listed = listedFunctions(now, { modelReady: true, withdrawn: new Set(["profils"]) });
    const items = sub(coachMenuItem(now, acts(), listed, riotKey(true)));
    const key = sub(items.find((i) => i.label === t("tray.coach.riotKey"))!);
    expect(labels(key)).toEqual([t("tray.coach.riotKey.delete")]);
    expect(key[0].enabled).toBe(true);
    expect(labels(items)).not.toContain(t("tray.coach.fn.profils"));
    const listedWith = sub(sub(coachMenuItem(now, acts(), listedFunctions(now, { modelReady: true }), riotKey(true)))
      .find((i) => i.label === t("tray.coach.riotKey"))!);
    expect(labels(listedWith)).toEqual([t("tray.coach.riotKey.paste"), t("tray.coach.riotKey.delete")]);
  });

  it("« Supprimer la clé » disabled when no key is stored", () => {
    const key = sub(sub(coachMenuItem({ ...COACH_DEFAULTS, actif: true }, acts(), undefined, riotKey(false)))
      .find((i) => i.label === t("tray.coach.riotKey"))!);
    expect(key.map((i) => [i.label, i.enabled])).toEqual([[t("tray.coach.riotKey.paste"), true], [t("tray.coach.riotKey.delete"), false]]);
  });

  it("coach off: « Coller depuis le presse-papiers » disabled, « Supprimer la clé » follows deletable", () => {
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

// ---- Plan 23: the pre-game coach in the app ----------------------------------------------------------------------
// Claim under test: makePregame steps the pre-game session on the client's inputs and the coach's events, shows the
// card only in a select or a loading screen with the front app a game and the coach on, says one phrase per moment,
// writes the rune page only through the writer's accept while the offer is on the visible card, fetches profiles only
// at the loading screen with a key known, and drops whatever arrives for a run that ended.

const J = JSON.stringify;
const pgStatics = rawStatics();
const pgLists = (): ClientLists => ({
  champions: parseChampions(J(pgStatics.champions)), items: parseItems(J(pgStatics.items)),
  perks: parsePerks(J(pgStatics.perks)), styles: parseStyles(J(pgStatics.styles)),
});
const viewOf = (raw: unknown): ChampSelectView => parseChampSelect(J(raw))!;
const SELECT: PregameInput = { type: "select", view: viewOf(rawChampSelect()) };
const FULL: PregameInput = { type: "select", view: viewOf(fullChampSelect()) };
/** The same draft with Darius locked for me and Garen across. */
const DARIUS_SELECT: PregameInput = (() => {
  const raw = rawChampSelect();
  raw.myTeam = raw.myTeam.map((c: any) => (c.cellId === 2 ? { ...c, championId: 122 } : c));
  raw.theirTeam = raw.theirTeam.map((c: any) => (c.cellId === 5 ? { ...c, championId: 86 } : c));
  raw.actions = raw.actions.map((turn: any[]) => turn.map((a) => (a.type === "pick" && a.actorCellId === 2 ? { ...a, championId: 122 }
    : a.type === "pick" && a.actorCellId === 5 ? { ...a, championId: 86 } : a)));
  return { type: "select", view: viewOf(raw) };
})();
const PROFILES: Profile[] = [
  { ally: true, champion: "Lee Sin", rank: { tier: "GOLD", division: "II", wins: 30, losses: 20 }, favourites: ["Lee Sin", "Ahri"] },
  { ally: false, champion: "Darius", rank: "unranked", favourites: [] },
];

/** A connected League client as the watcher holds it; the wiring only asks whether there is one. */
const CONNECTED: LcuClient = {
  get: () => Promise.resolve({ kind: "down", code: "unused" }), createPage: () => Promise.resolve({ kind: "down", code: "unused" }),
  updatePage: () => Promise.resolve({ kind: "down", code: "unused" }), peer: () => null, close: () => {},
};

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

function pregame(over: {
  settings?: Partial<CoachSettings>; model?: WinModel | null; profiles?: ProfilesFetch | null; known?: boolean; noCoach?: boolean;
  writer?: { accept(s: PregameState): Promise<OfferReport | null> }; lists?: () => ClientLists | null; builds?: Builds;
} = {}) {
  let settings: CoachSettings = { ...COACH_DEFAULTS, actif: true, ...over.settings };
  const listeners = new Set<(i: PregameInput) => void>();
  let phase: ClientPhase | null = "champSelect";
  let lcu: LcuClient | null = CONNECTED;
  const watcher = {
    start: vi.fn(), stop: vi.fn(), setFront: vi.fn(),
    subscribe: (l: (i: PregameInput) => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
    subscribeEog: () => () => {},
    lists: vi.fn(over.lists ?? pgLists), client: (): LcuClient | null => lcu, platform: () => "euw1" as const, me: () => SECRET_PUUID,
    phase: () => phase,
  } satisfies LcuWatcher;
  const coachListeners = new Set<(e: CoachEvent) => void>();
  const coach = { subscribe: (l: (e: CoachEvent) => void) => { coachListeners.add(l); return () => { coachListeners.delete(l); }; } };
  const views: Array<CardView | null> = [];
  let visible = false;
  const card = {
    show: vi.fn(() => { visible = true; }), hide: vi.fn(() => { visible = false; }),
    card: vi.fn((v: CardView | null) => { views.push(v); }), destroy: vi.fn(),
  } satisfies CoachCardPort;
  const cardFn = vi.fn(() => card);
  const speak = vi.fn<(jp: string) => void>();
  const announce = vi.fn<(l: Line) => void>();
  const log = vi.fn<(l: string) => void>();
  const accepted: PregameState[] = [];
  const writes: Array<ReturnType<typeof deferred<OfferReport | null>>> = [];
  const writer = over.writer ?? {
    accept: vi.fn((s: PregameState) => {
      accepted.push(s);
      const d = deferred<OfferReport | null>();
      writes.push(d);
      return d.promise;
    }),
  };
  const fetched: Array<{ platform: string; me: string }> = [];
  const p = makePregame({
    settings: () => settings, watcher, coach: over.noCoach ? null : coach, card: cardFn, builds: over.builds ?? testBuilds(),
    model: over.model === undefined ? placeholderModel() : over.model, speak, writer,
    profiles: over.profiles === undefined ? null : over.profiles, riotKey: { known: () => over.known ?? true }, announce, log,
  });
  const emit = (i: PregameInput) => { for (const l of [...listeners]) l(i); };
  const coachEmit = (e: CoachEvent) => { for (const l of [...coachListeners]) l(e); };
  return {
    p, watcher, card, cardFn, speak, announce, log, writer, accepted, writes, fetched, emit, coachEmit, views, listeners, coachListeners,
    visible: () => visible,
    last: () => views.at(-1) ?? null,
    set(s: Partial<CoachSettings>) { settings = { ...settings, ...s }; p.settingsChanged(); },
    /** The settings as read now, before the app's settingsChanged reaches the wiring. */
    setQuiet(s: Partial<CoachSettings>) { settings = { ...settings, ...s }; },
    setPhase(ph: ClientPhase | null) { phase = ph; },
    /** The watcher's client: null while it reconnects. */
    setClient(c: LcuClient | null) { lcu = c; },
  };
}
type Pg = ReturnType<typeof pregame>;
const rows = (v: CardView | null): string[] => (v?.kind === "plan" ? v.rows : []);
/** A ranked select with the front app a game: the plan card is up with its offer row. */
function inSelect(s: Pg, i: PregameInput = SELECT): void {
  s.p.onCategory("jeu");
  s.emit({ type: "gone" });
  s.emit(i);
}
const report = (result: OfferReport["result"], pick: RunePick): OfferReport => ({ type: "offer", result, pick });
const GAREN_PICK: RunePick = { keystone: "Conquérant", primary: 8000, sub: 8400, perks: [8010, 9111, 9104, 8014, 8444, 8242, 5005, 5008, 5001] };
const startOf = (champion: string): CoachEvent => {
  const s = snapshot({ time: 5 });
  return { type: "start", snapshot: { ...s, players: s.players.map((pl, i) => (i === s.me ? { ...pl, champion } : pl)) }, resumed: false };
};

describe("the pre-game coach in the app (plan 23, T16)", () => {
  it("the card shows in a select only while the front is a game and the coach is on", () => {
    const s = pregame();
    s.emit(SELECT);
    expect(rows(s.last())).toContain("« oui » importe Conquérant");
    expect(s.visible()).toBe(false);   // front not a game yet
    s.p.onCategory("jeu");
    expect(s.visible()).toBe(true);
    expect(s.card.show).toHaveBeenCalledTimes(1);
    s.p.onCategory("code");
    expect(s.visible()).toBe(false);
    s.p.onCategory("jeu");
    expect(s.visible()).toBe(true);
    s.emit({ type: "gone" });
    expect(s.visible()).toBe(false);
    expect(s.last()).toBeNull();
    // the coach off: nothing at all, no window made
    const off = pregame({ settings: { actif: false } });
    inSelect(off);
    expect(off.cardFn).not.toHaveBeenCalled();
    expect(off.speak).not.toHaveBeenCalled();
    expect(off.p.active()).toBe(false);
  });

  it("no plan (empty builds or no lists): no window is ever made", () => {
    const s = pregame({ lists: () => null });
    inSelect(s);
    s.emit({ type: "loading" });
    s.emit({ type: "gone" });
    expect(s.cardFn).not.toHaveBeenCalled();
    expect(s.p.active()).toBe(false);
  });

  it("« cache » hides it, « montre » shows it, the coach staying active for « montre »", () => {
    const s = pregame();
    inSelect(s);
    expect(s.p.active()).toBe(true);
    s.p.setHidden(true);
    expect(s.visible()).toBe(false);
    expect(s.p.active()).toBe(true);
    expect(s.p.offered()).toBe(false);
    s.p.setHidden(false);
    expect(s.visible()).toBe(true);
    expect(s.p.offered()).toBe(true);
  });

  it("the coach turned off mid-select hides the card and stops polling", () => {
    const s = pregame();
    expect(s.watcher.start).toHaveBeenCalledTimes(1);
    inSelect(s);
    expect(s.visible()).toBe(true);
    s.set({ actif: false });
    expect(s.visible()).toBe(false);
    expect(s.last()).toBeNull();
    expect(s.watcher.stop).toHaveBeenCalledTimes(1);
    expect(s.p.active()).toBe(false);
    expect(s.p.offered()).toBe(false);
    s.set({ actif: true });
    expect(s.watcher.start).toHaveBeenCalledTimes(2);
  });

  it("planReady is spoken once per select", () => {
    const s = pregame();
    inSelect(s);
    for (let i = 0; i < 5; i++) s.emit(SELECT);
    expect(s.speak.mock.calls).toEqual([[COACH_JP.planReady]]);
    expect(COACH_JP.planReady).toBe("告。作戦があります。");
    s.emit({ type: "gone" });   // a dodge
    s.emit(SELECT);
    expect(s.speak.mock.calls).toEqual([[COACH_JP.planReady], [COACH_JP.planReady]]);
  });

  it("nothing is said with the coach off, even when a card would be ready", () => {
    const s = pregame();
    s.set({ actif: false });
    inSelect(s);
    expect(s.speak).not.toHaveBeenCalled();
  });

  it("R32: after « cache », a new select says nothing and shows nothing; « montre » shows the current card without a phrase", () => {
    const s = pregame();
    inSelect(s);
    expect(s.speak.mock.calls).toEqual([[COACH_JP.planReady]]);
    s.p.setHidden(true);
    s.emit({ type: "gone" });
    s.emit(SELECT);   // a new run, still hidden
    expect(s.visible()).toBe(false);
    expect(s.speak.mock.calls).toEqual([[COACH_JP.planReady]]);
    s.p.setHidden(false);
    expect(s.visible()).toBe(true);
    expect(rows(s.last())).toEqual(rows(s.views.at(-1)!));
    expect(rows(s.last())).toContain("« oui » importe Conquérant");
    s.emit(SELECT);
    expect(s.speak.mock.calls).toEqual([[COACH_JP.planReady]]);   // the run's phrase stays unsaid
  });

  it("R32: a plan ready while the front app is not a game says nothing, and nothing when it comes back", () => {
    const s = pregame();
    s.emit({ type: "gone" });
    s.emit(SELECT);
    expect(s.speak).not.toHaveBeenCalled();
    s.p.onCategory("jeu");
    s.emit(SELECT);
    expect(s.visible()).toBe(true);
    expect(s.speak).not.toHaveBeenCalled();
  });

  it("R32: the first percentage is not said while the card is hidden", () => {
    const s = pregame({ settings: { personnel: true } });
    inSelect(s, FULL);
    s.p.setHidden(true);
    s.emit({ type: "loading" });
    expect(s.last()?.kind).toBe("loading");
    expect(s.speak.mock.calls).toEqual([[COACH_JP.planReady]]);
  });

  it("a dodge reaches the session as gone: the card goes", () => {
    const s = pregame();
    inSelect(s);
    s.emit({ type: "gone" });
    expect(s.last()).toBeNull();
    expect(s.visible()).toBe(false);
    expect(s.p.lastPlan()).toBeNull();
  });

  it("a late champion-select poll after the loading phase is dropped, not a new run", () => {
    const s = pregame({ settings: { personnel: true } });
    inSelect(s, FULL);
    s.emit({ type: "loading" });
    expect(s.last()?.kind).toBe("loading");
    const said = s.speak.mock.calls.length;
    s.emit(FULL);
    expect(s.last()?.kind).toBe("loading");
    expect(s.speak.mock.calls).toHaveLength(said);
  });

  describe("offered()", () => {
    it("true only with the coach on, runes on, champion select, the card visible and the offer open", () => {
      const s = pregame();
      expect(s.p.offered()).toBe(false);   // nothing yet
      inSelect(s);
      expect(s.p.offered()).toBe(true);
      s.setPhase("inProgress");
      expect(s.p.offered()).toBe(false);
      s.setPhase("champSelect");
      s.p.onCategory("autre");
      expect(s.p.offered()).toBe(false);
      s.p.onCategory("jeu");
      s.set({ fonctions: { ...COACH_DEFAULTS.fonctions, runes: false } });
      expect(s.p.offered()).toBe(false);   // the settings change reached the session at once
      s.set({ fonctions: { ...COACH_DEFAULTS.fonctions } });
      expect(s.p.offered()).toBe(true);
      s.set({ actif: false });
      expect(s.p.offered()).toBe(false);
    });

    it("reads the switches live: runes off before the app's settingsChanged is already false", () => {
      const s = pregame();
      inSelect(s);
      s.setQuiet({ fonctions: { ...COACH_DEFAULTS.fonctions, runes: false } });
      expect(s.p.offered()).toBe(false);
    });

    it("a settings change reaches the session synchronously", () => {
      const s = pregame();
      inSelect(s);
      s.set({ fonctions: { ...COACH_DEFAULTS.fonctions, plan: false } });
      expect(rows(s.last())).toEqual(["Runes : Conquérant · Poigne de l'immortel", "« oui » importe Conquérant"]);
      expect(s.p.offered()).toBe(true);
    });

    it("false while the watcher holds no client (a reconnect gap): a « oui » then is no import (B-M1)", () => {
      const s = pregame();
      inSelect(s);
      expect(s.p.offered()).toBe(true);
      s.setClient(null);
      expect(s.p.offered()).toBe(false);
      s.p.accept();
      expect(s.accepted).toEqual([]);
      s.setClient(CONNECTED);
      expect(s.p.offered()).toBe(true);
    });

    it("an exception counts as false", () => {
      const s = pregame();
      inSelect(s);
      s.setPhase("champSelect");
      (s.watcher as { phase: () => ClientPhase | null }).phase = () => { throw new Error("x"); };
      expect(s.p.offered()).toBe(false);
    });

    it("false while the offer row is not on the card (runes shown but the offer cut or closed)", () => {
      const s = pregame();
      inSelect(s);
      s.p.accept();
      s.writes[0].resolve(report("imported", GAREN_PICK));
      return flush().then(() => {
        expect(rows(s.last()).at(-1)).toBe("Runes importées : Conquérant");
        expect(s.p.offered()).toBe(false);
      });
    });
  });

  describe("accept()", () => {
    it("accept() with no open offer writes nothing", () => {
      const s = pregame();
      s.p.accept();
      s.p.onCategory("jeu");
      s.emit({ type: "gone" });
      s.p.accept();
      expect(s.accepted).toEqual([]);
      const hidden = pregame();
      inSelect(hidden);
      hidden.p.setHidden(true);
      hidden.p.accept();
      const off = pregame();
      inSelect(off);
      off.set({ fonctions: { ...COACH_DEFAULTS.fonctions, runes: false } });
      off.p.accept();
      expect([...hidden.accepted, ...off.accepted]).toEqual([]);
    });

    it("accept() during the loading screen writes nothing", () => {
      const s = pregame();
      inSelect(s);
      s.emit({ type: "loading" });
      s.setPhase("inProgress");
      s.p.accept();
      expect(s.accepted).toEqual([]);
    });

    it("calls the writer with the session at that instant and never waits for it", async () => {
      const s = pregame();
      inSelect(s);
      expect(s.p.accept()).toBeUndefined();
      expect(s.accepted).toHaveLength(1);
      expect(offerOpen(s.accepted[0])).toBe(true);
      expect(s.accepted[0].offered).toEqual(GAREN_PICK);
      expect(s.speak.mock.calls).toEqual([[COACH_JP.planReady]]);   // nothing more until the write ends
      s.writes[0].resolve(report("imported", GAREN_PICK));
      await flush();
      expect(rows(s.last()).at(-1)).toBe("Runes importées : Conquérant");
      expect(s.speak.mock.calls).toEqual([[COACH_JP.planReady], [COACH_JP.runesImported]]);
    });

    it("a null report sends nothing to the session", async () => {
      const s = pregame();
      inSelect(s);
      const before = s.views.length;
      s.p.accept();
      s.writes[0].resolve(null);
      await flush();
      expect(s.views).toHaveLength(before);
      expect(s.p.offered()).toBe(true);
    });

    it("a dodge during the write: the result is dropped, no phrase", async () => {
      const s = pregame();
      inSelect(s);
      s.p.accept();
      s.emit({ type: "gone" });
      s.emit(SELECT);   // a second champion select, same champion
      const said = s.speak.mock.calls.length;
      s.writes[0].resolve(report("imported", GAREN_PICK));
      await flush();
      expect(s.speak.mock.calls).toHaveLength(said);
      expect(rows(s.last()).at(-1)).toBe("« oui » importe Conquérant");
    });

    it("a second « oui » during the write joins it: the report is sent once", async () => {
      const d = deferred<OfferReport | null>();
      const accept = vi.fn((_s: PregameState) => d.promise);   // the writer serialises: the same report for both
      const s = pregame({ writer: { accept } });
      inSelect(s);
      s.p.accept();
      s.p.accept();
      d.resolve(report("imported", GAREN_PICK));
      await flush();
      expect(s.speak.mock.calls).toEqual([[COACH_JP.planReady], [COACH_JP.runesImported]]);
      const sent = s.views.filter((v) => rows(v).at(-1) === "Runes importées : Conquérant");
      expect(sent).toHaveLength(1);
      expect(vi.mocked(stepPregame).mock.calls.filter(([, i]) => i.type === "offer")).toHaveLength(1);
    });

    it("the coach turned off during the write, then on again: its result is dropped", async () => {
      const s = pregame();
      inSelect(s);
      s.p.accept();
      s.set({ actif: false });
      s.set({ actif: true });
      s.writes[0].resolve(report("imported", GAREN_PICK));
      await flush();
      expect(s.speak.mock.calls).toEqual([[COACH_JP.planReady]]);
      expect(s.views.some((v) => rows(v).includes("Runes importées : Conquérant"))).toBe(false);
    });

    it("the coach off when the result comes back, before the app said so: nothing said", async () => {
      const s = pregame();
      inSelect(s);
      s.p.accept();
      s.setQuiet({ actif: false });
      s.writes[0].resolve(report("imported", GAREN_PICK));
      await flush();
      expect(s.speak.mock.calls).toEqual([[COACH_JP.planReady]]);
    });

    it("a writer that throws or rejects breaks nothing", async () => {
      const s = pregame({ writer: { accept: () => { throw new Error("x"); } } });
      inSelect(s);
      expect(() => s.p.accept()).not.toThrow();
      const r = pregame({ writer: { accept: () => Promise.reject(new Error("x")) } });
      inSelect(r);
      r.p.accept();
      await flush();
      expect(r.p.offered()).toBe(true);
    });
  });

  describe("profiles", () => {
    function fetcher(answer: () => Promise<Profile[] | null>, off = () => false) {
      const calls: unknown[] = [];
      const f: ProfilesFetch & { calls: unknown[] } = {
        calls, fetch: vi.fn((o) => { calls.push(o); return answer(); }), off: vi.fn(off), reset: vi.fn(),
      };
      return f;
    }

    it("profiles are never fetched during champion select", async () => {
      const f = fetcher(async () => PROFILES);
      const s = pregame({ profiles: f });
      inSelect(s);
      for (let i = 0; i < 10; i++) s.emit(SELECT);
      s.emit(FULL);
      s.p.settingsChanged();
      s.p.accept();
      expect(f.calls).toHaveLength(0);
      s.emit({ type: "loading" });
      expect(f.calls).toEqual([{ platform: "euw1", me: SECRET_PUUID, champions: expect.any(Map) }]);
      await flush();
      const v = s.last();
      expect(v?.kind).toBe("loading");
      expect(v?.kind === "loading" && v.allies[0]).toMatch(/^Lee Sin/);
      expect(s.visible()).toBe(true);
    });

    it("a loading screen without a followed select fetches nothing", () => {
      const f = fetcher(async () => PROFILES);
      const s = pregame({ profiles: f });
      s.p.onCategory("jeu");
      s.emit({ type: "loading" });
      expect(f.calls).toHaveLength(0);
    });

    it("once per game: a second loading input fetches nothing more", () => {
      const f = fetcher(async () => PROFILES);
      const s = pregame({ profiles: f });
      inSelect(s);
      s.emit({ type: "loading" });
      s.emit({ type: "loading" });
      expect(f.calls).toHaveLength(1);
    });

    it("profiles off with a refused key: one note per launch over two games", async () => {
      const f = fetcher(async () => null, () => true);
      const s = pregame({ profiles: f });
      for (let game = 0; game < 2; game++) {
        inSelect(s);
        s.emit({ type: "loading" });
        await flush();
      }
      expect(s.announce.mock.calls).toEqual([[{ jp: RIOT_KEY_NOTICE_JP, fr: t("coach.notice.riotKey") }]]);
      expect(RIOT_KEY_NOTICE_JP).toBe("告。ライアットキーが無効です。");
      expect(s.log.mock.calls).toEqual([["riot-key-refused"]]);   // a bare code: main.ts adds the « [coach] » prefix
    });

    it("no profile and the key not refused: no note", async () => {
      const f = fetcher(async () => null, () => false);
      const s = pregame({ profiles: f });
      inSelect(s);
      s.emit({ type: "loading" });
      await flush();
      expect(s.announce).not.toHaveBeenCalled();
    });

    it("no key: no fetch, no note", async () => {
      const f = fetcher(async () => PROFILES);
      const s = pregame({ profiles: f, known: false });
      inSelect(s);
      s.emit({ type: "loading" });
      await flush();
      expect(f.calls).toHaveLength(0);
      expect(s.announce).not.toHaveBeenCalled();
    });

    it("profils off: no fetch", () => {
      const f = fetcher(async () => PROFILES);
      const s = pregame({ profiles: f, settings: { fonctions: { ...COACH_DEFAULTS.fonctions, profils: false } } });
      inSelect(s);
      s.emit({ type: "loading" });
      expect(f.calls).toHaveLength(0);
    });

    it("a result for a game that ended is dropped: never shown for the next game", async () => {
      const first = deferred<Profile[] | null>();
      let n = 0;
      const f = fetcher(() => (++n === 1 ? first.promise : Promise.resolve(null)));
      const s = pregame({ profiles: f });
      inSelect(s);
      s.emit({ type: "loading" });
      s.emit({ type: "gone" });           // that loading never became a game
      inSelect(s);
      s.emit({ type: "loading" });         // game B
      first.resolve(PROFILES);            // game A's answer, late
      await flush();
      expect(s.views.some((v) => v?.kind === "loading" && v.allies.length > 0)).toBe(false);
    });

    it("a fetch still running shared with the next game is dropped for that game", async () => {
      const shared = deferred<Profile[] | null>();
      const f = fetcher(() => shared.promise);   // the real fetcher hands a second caller the running fetch
      const s = pregame({ profiles: f });
      inSelect(s);
      s.emit({ type: "loading" });
      s.emit({ type: "gone" });
      inSelect(s);
      s.emit({ type: "loading" });
      shared.resolve(PROFILES);
      await flush();
      expect(f.calls).toHaveLength(2);
      expect(s.views.some((v) => v?.kind === "loading" && v.allies.length > 0)).toBe(false);
    });

    it("profiles arriving after the game started show nothing", async () => {
      const d = deferred<Profile[] | null>();
      const f = fetcher(() => d.promise);
      const s = pregame({ profiles: f });
      inSelect(s, FULL);
      s.emit({ type: "loading" });
      s.coachEmit(startOf("Garen"));
      d.resolve(PROFILES);
      await flush();
      expect(s.last()).toBeNull();
      expect(s.visible()).toBe(false);
    });
  });

  it("the live game's start hides the card", () => {
    const s = pregame({ settings: { personnel: true } });
    inSelect(s, FULL);
    s.emit({ type: "loading" });
    expect(s.visible()).toBe(true);
    s.coachEmit(startOf("Garen"));
    expect(s.visible()).toBe(false);
    expect(s.last()).toBeNull();
    expect(s.p.active()).toBe(false);
  });

  describe("the loading card's bound (B-I2)", () => {
    beforeEach(() => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] }); });
    afterEach(() => { vi.useRealTimers(); });

    it("the in-game coach never taking over: the loading card goes after four minutes, the plan kept for messages 5 and 8", () => {
      expect(LOADING_CARD_MAX_MS).toBe(240_000);
      const s = pregame({ settings: { personnel: true } });
      inSelect(s, FULL);
      s.emit({ type: "loading" });
      expect(s.last()?.kind).toBe("loading");
      const said = s.speak.mock.calls.length;
      vi.advanceTimersByTime(LOADING_CARD_MAX_MS - 1);
      expect(s.visible()).toBe(true);
      vi.advanceTimersByTime(1);
      expect(s.visible()).toBe(false);
      expect(s.last()).toBeNull();
      expect(s.p.active()).toBe(false);   // « cache » / « montre » no longer caught for it
      expect(s.speak.mock.calls).toHaveLength(said);   // silently
      s.coachEmit(startOf("Garen"));     // the Live API answers at last
      expect(s.p.matchPlan()).toMatchObject({ champion: "Garen", csPerMin: 7 });
    });

    it("a game that starts, or a dodge, before the bound: nothing happens at four minutes", () => {
      for (const how of ["live", "gone"] as const) {
        const s = pregame({ settings: { personnel: true } });
        inSelect(s, FULL);
        s.emit({ type: "loading" });
        if (how === "live") s.coachEmit(startOf("Garen")); else s.emit({ type: "gone" });
        inSelect(s, FULL);   // the next select, still within the four minutes
        const views = s.views.length;
        vi.advanceTimersByTime(LOADING_CARD_MAX_MS);
        expect(s.views, how).toHaveLength(views);
        expect(s.visible(), how).toBe(true);
      }
    });

    it("the bound of a dodged loading never ends the next run's loading early", () => {
      const s = pregame({ settings: { personnel: true } });
      inSelect(s, FULL);
      s.emit({ type: "loading" });
      vi.advanceTimersByTime(LOADING_CARD_MAX_MS / 2);
      s.emit({ type: "gone" });
      inSelect(s, FULL);
      s.emit({ type: "loading" });
      vi.advanceTimersByTime(LOADING_CARD_MAX_MS / 2 + 1000);
      expect(s.last()?.kind).toBe("loading");   // its own four minutes run from its own loading
      vi.advanceTimersByTime(LOADING_CARD_MAX_MS / 2);
      expect(s.last()).toBeNull();
    });

    it("dispose clears the bound", () => {
      const s = pregame({ settings: { personnel: true } });
      inSelect(s, FULL);
      s.emit({ type: "loading" });
      s.p.dispose();
      const views = s.views.length;
      vi.advanceTimersByTime(LOADING_CARD_MAX_MS);
      expect(s.views).toHaveLength(views);
    });
  });

  it("the plan reaches the engine for the champion played only", () => {
    const s = pregame();
    inSelect(s, FULL);
    s.emit({ type: "loading" });
    s.coachEmit(startOf("Garen"));
    expect(s.p.matchPlan()).toMatchObject({ champion: "Garen", csPerMin: 7 });
    expect(s.p.matchPlan()?.items.map((i) => i.id)).toEqual([3078, 6631, 3053]);
    s.coachEmit({ type: "end", result: "Win", last: snapshot() });
    expect(s.p.matchPlan()).toBeNull();
    // another champion played than the one planned (a dodge then a game on another): no plan
    const other = pregame();
    inSelect(other, FULL);
    other.emit({ type: "loading" });
    other.coachEmit(startOf("Darius"));
    expect(other.p.matchPlan()).toBeNull();
    // plan off: nothing reaches the engine
    const off = pregame({ settings: { fonctions: { ...COACH_DEFAULTS.fonctions, plan: false } } });
    inSelect(off, FULL);
    off.coachEmit(startOf("Garen"));
    expect(off.p.matchPlan()).toBeNull();
  });

  it("a pregame step that throws: logged once, card cleared, the in-game coach unaffected", () => {
    let broken = false;
    const s = pregame({ lists: () => { if (broken) throw new Error("x"); return pgLists(); } });
    const after = vi.fn();
    s.coachListeners.add(after);   // the in-game coach's next listener
    inSelect(s);
    expect(s.visible()).toBe(true);
    broken = true;
    expect(() => s.emit(SELECT)).not.toThrow();
    expect(s.last()).toBeNull();
    expect(s.visible()).toBe(false);
    expect(() => s.emit(SELECT)).not.toThrow();
    expect(() => s.coachEmit(startOf("Garen"))).not.toThrow();
    expect(after).toHaveBeenCalledTimes(1);
    expect(s.log.mock.calls).toEqual([["pregame-error"]]);
    broken = false;
    s.emit({ type: "gone" });
    s.emit(SELECT);
    expect(rows(s.last())).toContain("« oui » importe Conquérant");   // the next select works again
  });

  it("the first percentage at the loading screen, from the model winModelOf gives", () => {
    const dev = pregame({ settings: { personnel: true }, model: winModelOf({ weights: PLACEHOLDER_FILE, fake: true, packaged: false, log: () => {} }) });
    inSelect(dev, FULL);
    dev.emit({ type: "loading" });
    expect(dev.last()).toEqual({ kind: "loading", head: "Départ estimé : 51 %", allies: [], enemies: [] });
    expect(dev.speak.mock.calls.at(-1)).toEqual([COACH_JP.firstPercent]);
  });

  it("a placeholder model in the packaged configuration shows and says nothing", () => {
    const model = winModelOf({ weights: PLACEHOLDER_FILE, fake: true, packaged: true, log: () => {} });
    expect(model).toBeNull();
    const s = pregame({ settings: { personnel: true }, model });
    inSelect(s, FULL);
    const said = s.speak.mock.calls.length;
    s.emit({ type: "loading" });
    expect(s.last()).toBeNull();
    expect(s.visible()).toBe(false);
    expect(s.speak.mock.calls).toHaveLength(said);
  });

  it("with the personal level off: no head, no card at the loading screen", () => {
    const s = pregame({ model: placeholderModel() });
    inSelect(s, FULL);
    s.emit({ type: "loading" });
    expect(s.last()).toBeNull();
    expect(s.visible()).toBe(false);
  });

  it("dispose stops the watcher, leaves both event sources and destroys the card", () => {
    const s = pregame();
    inSelect(s);
    s.p.dispose();
    expect(s.watcher.stop).toHaveBeenCalled();
    expect(s.listeners.size).toBe(0);
    expect(s.coachListeners.size).toBe(0);
    expect(s.card.destroy).toHaveBeenCalledTimes(1);
    const none = pregame();
    none.p.dispose();
    expect(none.cardFn).not.toHaveBeenCalled();
  });
});

describe("the rune import end to end (real writer, fake League client)", () => {
  const open: Array<{ fake: FakeLcu; client: LcuClient }> = [];
  afterEach(async () => { while (open.length) { const o = open.pop()!; o.client.close(); await o.fake.close(); } });

  async function wired(state: Parameters<typeof startFakeLcu>[0]["state"] = {}) {
    const dir = mkdtempSync(join(tmpdir(), "sage-pregame-runes-"));
    const fake = await startFakeLcu({ dir, state });
    const client = createLcuClient({ ca: fake.ca, auth: { port: fake.port, password: fake.password } });
    open.push({ fake, client });
    let runes = true;
    const writer = createRuneWriter({ client: () => client, owned: ownedPageFile(join(dir, "coach-runes.json")), log: () => {}, runesOn: () => runes });
    // Darius's two pages swapped: his first page differs from Garen's, so a swap offers another page
    const darius = TEST_BUILDS_FILE.entries["darius:TOP"];
    const builds = loadBuilds({ ...TEST_BUILDS_FILE, entries: { ...TEST_BUILDS_FILE.entries, "darius:TOP": { ...darius, runes: [darius.runes[1], darius.runes[0]] } } })!;
    const s = pregame({ writer, builds });
    return { s, fake, dir, setRunes: (on: boolean) => { runes = on; } };
  }
  const settle = async (fake: FakeLcu, n: number) => {
    for (let i = 0; i < 200 && fake.writes.length < n; i++) await new Promise((r) => setTimeout(r, 10));
    await new Promise((r) => setTimeout(r, 30));
  };

  it("one « oui » gives exactly one POST of the Sage's page; a second « oui » after a swap a PUT of that same id", async () => {
    const { s, fake, dir } = await wired();
    inSelect(s);
    s.p.accept();
    s.p.accept();   // during the write: joins it
    await settle(fake, 1);
    expect(fake.writes.map((w) => [w.method, w.path, w.status])).toEqual([["POST", "/lol-perks/v1/pages", 200]]);
    expect((fake.writes[0].body as { name: string }).name).toBe(SAGE_PAGE_NAME);
    expect(rows(s.last()).at(-1)).toBe("Runes importées : Conquérant");
    s.p.accept();   // the offer is closed: nothing more
    await new Promise((r) => setTimeout(r, 50));
    expect(fake.writes).toHaveLength(1);
    const id = (JSON.parse(readFileSync(join(dir, "coach-runes.json"), "utf8")) as { page: number }).page;   // the page the Sage created
    expect(id).toBe(6);
    s.emit(DARIUS_SELECT);   // a swap: another first page is offered
    expect(s.p.offered()).toBe(true);
    s.p.accept();
    await settle(fake, 2);
    expect(fake.writes.map((w) => [w.method, w.path, w.status])).toEqual([["POST", "/lol-perks/v1/pages", 200], ["PUT", `/lol-perks/v1/pages/${id}`, 200]]);
    expect((fake.writes[1].body as { selectedPerkIds: number[] }).selectedPerkIds[0]).toBe(8437);   // Darius's first page now
    expect(rows(s.last()).at(-1)).toBe("Runes importées : Poigne de l'immortel");
    expect(fake.writes.some((w) => w.method === "DELETE" || w.path.endsWith("/5"))).toBe(false);
  });

  it("card hidden, coach off or runes off: no write", async () => {
    for (const how of ["hidden", "off", "runes"] as const) {
      const { s, fake, setRunes } = await wired();
      inSelect(s);
      if (how === "hidden") s.p.setHidden(true);
      if (how === "off") s.set({ actif: false });
      if (how === "runes") { setRunes(false); s.set({ fonctions: { ...COACH_DEFAULTS.fonctions, runes: false } }); }
      s.p.accept();
      await new Promise((r) => setTimeout(r, 100));
      expect(fake.writes, how).toEqual([]);
    }
  });

  it("a dodge during the write: the result is dropped, no phrase", async () => {
    const { s, fake } = await wired();
    inSelect(s);
    s.p.accept();
    s.emit({ type: "gone" });
    await settle(fake, 1);
    expect(s.speak.mock.calls).toEqual([[COACH_JP.planReady]]);
    expect(s.last()).toBeNull();
  });

  it("a full rune book: nothing written, the row says so", async () => {
    const { s, fake } = await wired({ ownedPageCount: 1 });
    inSelect(s);
    s.p.accept();
    for (let i = 0; i < 100 && rows(s.last()).at(-1) === "« oui » importe Conquérant"; i++) await new Promise((r) => setTimeout(r, 10));
    expect(fake.writes).toEqual([]);
    expect(rows(s.last()).at(-1)).toBe("Aucune page de runes libre : le Sage n'en supprime aucune");
    expect(s.speak.mock.calls.at(-1)).toEqual([COACH_JP.runesFailed]);
  });
});

describe("the notices said once per launch", () => {
  it("lcuNotice says the notice once per launch", () => {
    const announce = vi.fn();
    const log = vi.fn();
    const say = lcuNotice({ announce, log });
    say("tls");
    say("auth");
    say("shape");
    expect(announce.mock.calls).toEqual([[{ jp: LCU_NOTICE_JP, fr: t("coach.notice.lcu") }]]);
    expect(LCU_NOTICE_JP).toBe("告。クライアントを読めません。");
    expect(log.mock.calls).toEqual([["[coach] lcu-tls\n"]]);
  });

  it("riotKeyNotice says the notice once per launch", () => {
    const announce = vi.fn();
    const log = vi.fn();
    const say = riotKeyNotice({ announce, log });
    say();
    say();
    expect(announce.mock.calls).toEqual([[{ jp: RIOT_KEY_NOTICE_JP, fr: t("coach.notice.riotKey") }]]);
    expect(log).toHaveBeenCalledTimes(1);
  });

  it("each notice keeps its own once: one of each", () => {
    const announce = vi.fn();
    const o = { announce, log: vi.fn() };
    const tls = tlsNotice(o), lcu = lcuNotice(o), key = riotKeyNotice(o);
    tls("X", null); tls("X", null); lcu("auth"); lcu("shape"); key(); key();
    expect(announce).toHaveBeenCalledTimes(3);
  });

  it("an announce that throws does not break the caller", () => {
    const o = { announce: () => { throw new Error("x"); }, log: vi.fn() };
    expect(() => lcuNotice(o)("tls")).not.toThrow();
    expect(() => riotKeyNotice(o)()).not.toThrow();
  });
});

describe("the Riot key menu's actions", () => {
  const KEY = "RGAPI-01234567-89ab-cdef-0123-456789abcdef";
  function actions(over: { clipboard?: () => unknown; set?: (k: string) => Promise<boolean>; clear?: () => Promise<boolean>; noProfiles?: boolean;
    profils?: boolean; afterRead?: () => unknown } = {}) {
    let profils = over.profils ?? true;
    const cleared = { n: 0 };
    let held: unknown = null;   // what the clipboard holds after its first read (afterRead changes it, as another app would)
    const store = createRiotKeyStore({ memory: true });
    if (over.set) store.set = over.set;
    if (over.clear) store.clear = over.clear;
    const get = vi.spyOn(store, "get");
    const reads = { n: 0 };
    const profiles = { reset: vi.fn() };
    const announce = vi.fn<(l: Line) => void>();
    const changed = vi.fn();
    const clipboard = {
      read: () => {
        reads.n++;
        if (reads.n > 1) return held;
        const text = over.clipboard ? over.clipboard() : `  ${KEY}\n`;
        held = over.afterRead ? over.afterRead() : text;
        return text;
      },
      clear: () => { cleared.n++; held = ""; },
    };
    const a = riotKeyActions({ store, clipboard, profiles: over.noProfiles ? null : profiles, announce, changed, wanted: () => profils });
    return { a, m: a.menu(), store, reads, cleared, profiles, announce, changed, get, setProfils: (on: boolean) => { profils = on; } };
  }
  const deleteEnabled = (m: { deletable: boolean; paste(): void; clear(): void }) => {
    const acts = { setActif: vi.fn(), setFunction: vi.fn(), setPersonnel: vi.fn(), move: vi.fn() };
    return sub(sub(coachMenuItem({ ...COACH_DEFAULTS, actif: true }, acts, undefined, m)).find((i) => i.label === t("tray.coach.riotKey"))!)
      .find((i) => i.label === t("tray.coach.riotKey.delete"))!.enabled;
  };

  it("R2: the key is read once from the store at start with profils effective, never without it (A-M2)", async () => {
    const on = actions();
    on.a.readOnce();
    on.a.readOnce();
    await flush();
    expect(on.get).toHaveBeenCalledTimes(1);
    expect(on.changed).toHaveBeenCalledTimes(1);   // the menu redrawn with what was found
    const off = actions({ profils: false });   // the coach off, or profils off or withdrawn
    off.a.readOnce();
    await flush();
    expect(off.get).not.toHaveBeenCalled();
    off.setProfils(true);   // turned on later: read then, once
    off.a.readOnce();
    off.a.readOnce();
    await flush();
    expect(off.get).toHaveBeenCalledTimes(1);
  });

  it("the menu's state: with profils effective the delete entry follows the store's stored()", async () => {
    const s = actions();
    s.a.readOnce();   // main.ts at start: the Keychain read, nothing found
    await flush();
    expect(deleteEnabled(s.a.menu())).toBe(false);
    s.m.paste();
    await flush();
    expect(deleteEnabled(s.a.menu())).toBe(true);
    s.m.clear();
    await flush();
    expect(deleteEnabled(s.a.menu())).toBe(false);
    const refused = actions({ clear: async () => false });
    refused.a.readOnce();
    refused.m.paste();
    await flush();
    vi.spyOn(refused.store, "stored").mockReturnValue(true);   // the Keychain kept it: still stored
    refused.m.clear();
    await flush();
    expect(deleteEnabled(refused.a.menu())).toBe(true);
    // the menu's actions are the same ones each time
    expect(s.a.menu().paste).toBe(s.m.paste);
    expect(s.a.menu().clear).toBe(s.m.clear);
  });

  it("the Keychain not read (coach or profils off): delete enabled, and a delete with nothing stored says deleted (B-M3)", async () => {
    const s = actions({ profils: false });
    s.a.readOnce();
    await flush();
    expect(s.get).not.toHaveBeenCalled();   // R2 kept: no read at launch
    expect(s.store.stored()).toBe(false);
    expect(deleteEnabled(s.a.menu())).toBe(true);
    s.m.clear();
    await flush();
    expect(said(s)).toEqual([t("coach.riotKey.deleted")]);
  });

  it("a key saved from the clipboard is cleared from it when it still holds exactly that text (A-M8)", async () => {
    const s = actions();
    s.m.paste();
    await flush();
    expect(said(s)).toEqual([t("coach.riotKey.saved")]);
    expect(s.cleared.n).toBe(1);
    // the user copied something else meanwhile: theirs, left alone
    const changed = actions({ afterRead: () => "a note of mine" });
    changed.m.paste();
    await flush();
    expect(changed.cleared.n).toBe(0);
    // not saved: the clipboard is left as it is
    const failed = actions({ set: async () => false });
    failed.m.paste();
    await flush();
    expect(failed.cleared.n).toBe(0);
    const none = actions({ clipboard: () => "hello" });
    none.m.paste();
    await flush();
    expect(none.cleared.n).toBe(0);
  });
  const said = (s: { announce: { mock: { calls: Line[][] } } }) => s.announce.mock.calls.map(([l]) => l.fr);

  it("paste reads the clipboard once, saves the key, resets the profiles and says so", async () => {
    const s = actions();
    s.m.paste();
    await flush();
    expect(s.reads.n).toBe(2);   // once for the key, once after the save to see it is still the text pasted (A-M8)
    expect(await s.store.get()).toBe(KEY);
    expect(s.profiles.reset).toHaveBeenCalledTimes(1);
    expect(said(s)).toEqual([t("coach.riotKey.saved")]);
    expect(s.changed).toHaveBeenCalled();
    expect(JSON.stringify(s.announce.mock.calls)).not.toContain("RGAPI");
  });

  it("no key in the clipboard: notFound, nothing saved, nothing reset", async () => {
    const s = actions({ clipboard: () => "hello" });
    s.m.paste();
    await flush();
    expect(said(s)).toEqual([t("coach.riotKey.notFound")]);
    expect(s.store.known()).toBe(false);
    expect(s.profiles.reset).not.toHaveBeenCalled();
    const thrown = actions({ clipboard: () => { throw new Error("x"); } });
    expect(() => thrown.m.paste()).not.toThrow();
    expect(said(thrown)).toEqual([t("coach.riotKey.notFound")]);
  });

  it("the Keychain refusing the key: saveFailed, profiles not reset", async () => {
    const s = actions({ set: async () => false });
    s.m.paste();
    await flush();
    expect(said(s)).toEqual([t("coach.riotKey.saveFailed")]);
    expect(s.profiles.reset).not.toHaveBeenCalled();
    const rejected = actions({ set: () => Promise.reject(new Error("x")) });
    rejected.m.paste();
    await flush();
    expect(said(rejected)).toEqual([t("coach.riotKey.saveFailed")]);
  });

  it("delete: deleted when the Keychain gave it up, saveFailed when it refused", async () => {
    const s = actions();
    s.m.paste();
    await flush();
    s.m.clear();
    await flush();
    expect(said(s)).toEqual([t("coach.riotKey.saved"), t("coach.riotKey.deleted")]);
    const refused = actions({ clear: async () => false });
    refused.m.clear();
    await flush();
    expect(said(refused)).toEqual([t("coach.riotKey.saveFailed")]);
    expect(refused.changed).toHaveBeenCalled();
  });

  it("the delete entry follows stored(): still enabled after a refused delete", async () => {
    let gone = false;
    const store = {
      known: () => false, stored: () => !gone, get: async () => null, set: async () => true,
      clear: async () => { gone = false; return false; },
    };
    const acts = () => ({ setActif: vi.fn(), setFunction: vi.fn(), setPersonnel: vi.fn(), move: vi.fn() });
    const menu = (deletable: boolean) => sub(sub(coachMenuItem({ ...COACH_DEFAULTS, actif: true }, acts(), undefined, { deletable, paste: () => {}, clear: () => {} }))
      .find((i) => i.label === t("tray.coach.riotKey"))!);
    await store.clear();
    expect(menu(store.stored()).map((i) => i.enabled)).toEqual([true, true]);
    gone = true;
    expect(menu(store.stored()).map((i) => i.enabled)).toEqual([true, false]);
  });
});
