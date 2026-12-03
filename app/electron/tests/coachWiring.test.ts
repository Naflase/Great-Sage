import type { MenuItemConstructorOptions } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Category } from "../../core/activity.js";
import { setLanguage, t } from "../../core/i18n.js";
import type { Line } from "../../core/lines.js";
import { LINE_MS, type Engine } from "../../core/coach/engine.js";
import { END_AFTER_MS, INITIAL_SESSION, POLL_IDLE_MS, stepSession, type CoachEvent, type SessionPhase, type SessionState } from "../../core/coach/session.js";
import { COACH_AVAILABLE, COACH_DEFAULTS, WITHDRAWN, effective, listedFunctions, type CoachAvailable, type CoachFunction, type CoachSettings } from "../../core/coach/settings.js";
import { DEFAULT_POSITION } from "../../core/coach/placement.js";
import type { ChipView } from "../../core/coach/view.js";
import { snapshot } from "../../core/tests/coachFixture.js";
import type { CoachWindowPort } from "../coachWindow.js";
import type { Watcher } from "../coach/watcher.js";
import { at, goldModel, PLACEHOLDER_FILE, placeholderModel } from "../../core/tests/coachWinFixture.js";
import { loadWinModel, usableModel, type WinModel } from "../../core/coach/winModel.js";
import { WIN_WEIGHTS } from "../../core/coach/winWeights.js";
import { coachDefs, coachEndedHandler, coachMenuItem, feedChip, isCoachSpeechId, listedOnly, makeCoach, makePersonalGate, attachWinModel, placeholderAllowed, tlsNotice, winModelOf,
  LCU_NOTICE_JP, LOADING_CARD_MAX_MS, RIOT_KEY_NOTICE_JP, devFakeRun, lcuNotice, makePregame, riotKeyActions, riotKeyNotice,
  EOG_SLACK_S, REPORT_MAX_MS, makeReport, coachVoice } from "../coachWiring.js";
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
import { createProfiles } from "../coach/profiles.js";
import { allowProfils, withProfilsWithdrawn } from "../../core/tests/coachProfilsHelper.js";
import { createRuneWriter, ownedPageFile, type OfferReport } from "../coach/runeWriter.js";
import type { EogStats } from "../../core/coach/lcuData.js";
import type { MatchPlan } from "../../core/coach/messages.js";
import type { GameSnapshot, LiveEvent, Parsed } from "../../core/coach/liveData.js";
import type { LessonKind } from "../../core/coach/postgame.js";
import { lessonsFor, NO_LESSONS, withLessons, type LessonsFile } from "../../core/coach/lessons.js";
import { reportView, type ReportView } from "../../core/coach/report.js";

// reportView is the real one, wrapped so that a test can make it give no view (no row survives).
vi.mock("../../core/coach/report.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../core/coach/report.js")>();
  return { ...real, reportView: vi.fn(real.reportView) };
});
import type { CoachReportPort } from "../coachReport.js";
import type { LessonStore } from "../coach/lessonFile.js";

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

// « profils » is in the shipped WITHDRAWN set; the tests of the profiles code paths run with it allowed. The tests of the
// withdrawal itself (« as shipped ») put it back with withProfilsWithdrawn.
allowProfils();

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
    // plan 24: attachWinModel feeds the chip only; the curve is the post-game report's own (makeReport)
    const wire = (o: { fake: boolean; packaged: boolean }) => {
      const log = vi.fn<(line: string) => void>();
      const model = winModelOf({ weights: PLACEHOLDER_FILE, ...o, log });
      const s = setup({ settings: { personnel: true } });
      const subscribe = vi.spyOn(s.coach, "subscribe");
      const attached = attachWinModel(s.coach, model, { log });
      s.coach.onCategory("jeu");
      s.emit({ type: "start", snapshot: at(58, 1000), resumed: true });
      s.emit({ type: "tick", snapshot: at(58, 1060), fresh: [] });
      s.emit({ type: "end", result: "Win", last: at(58, 1100) });
      return { model, log, s, attached, subscribed: subscribe.mock.calls.length, chips: s.win.chip.mock.calls.filter(([v]) => v !== null) };
    };

    it("packaged with fake on: no model, nothing subscribed, model-refused logged once", () => {
      const r = wire({ fake: true, packaged: true });
      expect(r.model).toBeNull();
      expect(r.subscribed).toBe(0);
      expect(r.chips).toEqual([]);
      expect(r.log.mock.calls).toEqual([["model-refused"]]);
    });

    it("not fake (packaged or not): the same", () => {
      for (const packaged of [true, false]) {
        const r = wire({ fake: false, packaged });
        expect(r.model).toBeNull();
        expect(r.subscribed).toBe(0);
        expect(r.chips).toEqual([]);
        expect(r.log.mock.calls).toEqual([["model-refused"]]);
      }
    });

    it("fake and not packaged: the model is there, the chip is fed through one subscription, nothing returned, nothing logged", () => {
      const r = wire({ fake: true, packaged: false });
      expect(r.model?.placeholder).toBe(true);
      expect(r.subscribed).toBe(1);
      expect(r.chips).toHaveLength(1);
      expect(r.attached).toBeUndefined();
      expect(r.log).not.toHaveBeenCalled();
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
      expect(() => attachWinModel(null, model, { log })).not.toThrow();
      expect(log).not.toHaveBeenCalled();
    });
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

  it("profils as shipped (in WITHDRAWN): the tray never offers « paste » nor lists « Profils des joueurs », with every setting on", async () => {
    await withProfilsWithdrawn(() => {
      const now: CoachSettings = { ...COACH_DEFAULTS, actif: true, personnel: true };
      const items = sub(coachMenuItem(now, acts(), listedFunctions(now, { modelReady: true }), riotKey(false)));
      expect(labels(items)).not.toContain(t("tray.coach.fn.profils"));
      const key = sub(items.find((i) => i.label === t("tray.coach.riotKey"))!);
      expect(labels(key)).toEqual([t("tray.coach.riotKey.delete")]);
      // even a caller that wrongly lists every function: the menu itself filters a withdrawn one
      const forged = sub(coachMenuItem(now, acts(), [...COACH_AVAILABLE], riotKey(false)));
      expect(labels(forged)).not.toContain(t("tray.coach.fn.profils"));
      expect(labels(sub(forged.find((i) => i.label === t("tray.coach.riotKey"))!))).toEqual([t("tray.coach.riotKey.delete")]);
    });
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
  lessons?: (champion: string) => readonly LessonKind[];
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
    ...(over.lessons ? { lessons: over.lessons } : {}),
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

    it("profils as shipped (in WITHDRAWN): the whole game fetches nothing, never asks Riot, shows no profile row", async () => {
      await withProfilsWithdrawn(async () => {
        const webGet = vi.fn(async () => ({ kind: "ok" as const, body: {} }));
        const real = createProfiles({ web: { get: webGet }, now: Date.now, sleep: async () => {}, log: () => {},
          wanted: () => effective({ ...COACH_DEFAULTS, actif: true }, "profils") });
        const fetchSpy = vi.spyOn(real, "fetch");
        const s = pregame({ profiles: real, known: true });   // a key is known and profils is on in the settings: still nothing
        inSelect(s);
        s.emit({ type: "loading" });
        await flush();
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(webGet).not.toHaveBeenCalled();
        expect(s.announce).not.toHaveBeenCalled();
        const v = s.last();
        expect(v === null || (v.kind === "loading" && v.allies.length === 0 && v.enemies.length === 0)).toBe(true);
        // and a fetch asked for anyway (a stale caller) reaches Riot never: wanted() is false
        expect(await real.fetch({ platform: "euw1", me: SECRET_PUUID, champions: new Map() })).toBeNull();
        expect(webGet).not.toHaveBeenCalled();
      });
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

  it("profils as shipped (in WITHDRAWN): the Keychain is never read, whatever the settings say", async () => {
    await withProfilsWithdrawn(async () => {
      const real = createRiotKeyStore({ memory: true });
      const get = vi.spyOn(real, "get");
      const a = riotKeyActions({ store: real, clipboard: { read: () => "", clear: () => {} }, profiles: null, announce: vi.fn(), changed: vi.fn(),
        wanted: () => effective({ ...COACH_DEFAULTS, actif: true }, "profils") });
      a.readOnce();
      a.readOnce();
      await flush();
      expect(get).not.toHaveBeenCalled();
    });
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

// ---- Plan 24: the post-game report in the app --------------------------------------------------------------------
// Claim under test: makeReport follows each game from the coach's events; at the end of a game with a result and at least
// REPORT_MIN_S, with the coach and « Bilan d'après-partie » on (re-checked there), it writes the game's points to work on
// and opens the report: shown only with the front app a game and not hidden, reportReady said once and only when shown at
// that moment; the matching end-of-game stats add the damage silently; it goes at the next select, game start or lobby,
// after REPORT_MAX_MS, or with a switch off. It records the curve with a usable model only (plan 22's curve recorder, now its own).

/** Seeded generator, deterministic across runs. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = a;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
const pollRand = seeded(24);
/** Game times of the polls after `from`, ending exactly at `to`, each 1.0 to 1.3 s after the previous one (never regular). */
function walk(from: number, to: number): number[] {
  const out: number[] = [];
  let x = from;
  while (to - x > 5.63) { x += 1 + 0.3 * pollRand(); out.push(x); }
  const rest = to - x, n = Math.ceil(rest / 1.3);
  for (let i = 1; i <= n; i++) out.push(i === n ? to : x + (rest * i) / n);
  return out;
}

const GAME = snapshot();
const gameAt = (time: number): GameSnapshot => ({ ...GAME, time });
/** The fixture with an item lead that goldModel reads as pcts[i] during the i-th minute from `from`'s. */
function byMinute(from: number, pcts: readonly number[]): (time: number) => GameSnapshot {
  const made = new Map<number, GameSnapshot>();
  return (time) => {
    const pct = pcts[Math.min(pcts.length - 1, Math.floor(time / 60) - Math.floor(from / 60))];
    if (!made.has(pct)) made.set(pct, at(pct, 0));
    return { ...made.get(pct)!, time };
  };
}
/**
 * One game as the coach emits it: its start at `from` (18:50 by default, joined late), a poll every 1.0-1.3 s of game
 * time, then its end at `end` (20:01) with `result`; `before` runs between the last tick and the end. Returns the count
 * of events emitted.
 */
function playGame(c: { emit(e: CoachEvent): void }, o: {
  from?: number; end?: number; result?: "Win" | "Lose" | null; before?: () => void; at?: (time: number) => GameSnapshot;
} = {}): number {
  const from = o.from ?? 1130, end = o.end ?? 1201, snap = o.at ?? gameAt;
  c.emit({ type: "start", snapshot: snap(from), resumed: from >= 90 });
  const ticks = walk(from, end).slice(0, -1);
  for (const time of ticks) c.emit({ type: "tick", snapshot: snap(time), fresh: [] });
  o.before?.();
  c.emit({ type: "end", result: o.result === undefined ? "Win" : o.result, last: snap(end) });
  return ticks.length + 2;
}

const TODAY = "2026-11-25";
/** The fixture game's end-of-game stats: Garen (86 in the client's list), 20:01, 30 % of the team's damage. */
const EOG: EogStats = { champion: 86, seconds: 1201, damage: 12000, teamDamage: 40000 };
/** T5's « without a plan » rows of FACTS_2001, the facts the fixture game gives. */
const WITHOUT_PLAN = ["À retenir : vision 0,4/min", "Sbires 4,0/min", "Vision 8 · participation 83 %"];
const WITH_DAMAGE = "Vision 8 · participation 83 % · 30 % des dégâts";
const GAREN_PLAN: MatchPlan = (() => {
  const items = pgLists().items;
  return { items: [3078, 6631, 3053].map((id) => ({ id, name: items.get(id)!.name, price: items.get(id)!.price, components: [] })), csPerMin: 7, champion: "Garen" };
})();
const reportFn = (on: boolean): Partial<CoachSettings> => ({ fonctions: { ...COACH_DEFAULTS.fonctions, apresPartie: on } });

/** A lessons store in memory, with the file's own rules. */
function memoryLessons() {
  let file: LessonsFile = NO_LESSONS;
  return {
    write: vi.fn((champion: string, points: readonly LessonKind[], day: string, keep?: readonly LessonKind[]): boolean => {
      const next = withLessons(file, champion, points, day, keep);
      if (next === file) return false;
      file = next;
      return true;
    }),
    read: vi.fn((champion: string, day: string): LessonKind[] => lessonsFor(file, champion, day)),
    file: () => file,
  };
}

function reportRig(over: {
  settings?: Partial<CoachSettings>; model?: WinModel | null; plan?: () => MatchPlan | null; noLcu?: boolean;
  lessons?: Pick<LessonStore, "write">; front?: Category;
} = {}) {
  let settings: CoachSettings = { ...COACH_DEFAULTS, actif: true, ...over.settings };
  const coachLs = new Set<(e: CoachEvent) => void>();
  const coach = { subscribe: (l: (e: CoachEvent) => void) => { coachLs.add(l); return () => { coachLs.delete(l); }; } };
  const inputs = new Set<(i: PregameInput) => void>();
  const eogLs = new Set<(s: EogStats) => void>();
  let lists: () => ClientLists | null = pgLists;
  const lcu = {
    subscribe: (l: (i: PregameInput) => void) => { inputs.add(l); return () => { inputs.delete(l); }; },
    subscribeEog: (l: (s: EogStats) => void) => { eogLs.add(l); return () => { eogLs.delete(l); }; },
    lists: () => lists(),
  } satisfies Pick<LcuWatcher, "subscribe" | "subscribeEog" | "lists">;
  const views: Array<ReportView | null> = [];
  let visible = false;
  const win = {
    show: vi.fn(() => { visible = true; }), hide: vi.fn(() => { visible = false; }),
    report: vi.fn((v: ReportView | null) => { views.push(v); }), destroy: vi.fn(),
  } satisfies CoachReportPort;
  const windowFn = vi.fn(() => win);
  const store = memoryLessons();
  const speak = vi.fn<(jp: string) => void>();
  const log = vi.fn<(line: string) => void>();
  const r = makeReport({
    settings: () => settings, coach, model: over.model === undefined ? null : over.model, plan: over.plan ?? (() => null),
    lcu: over.noLcu ? null : lcu, window: windowFn, lessons: over.lessons ?? store, speak, today: () => TODAY, log,
  });
  r.onCategory(over.front ?? "jeu");
  return {
    r, win, windowFn, store, speak, log, views, coachLs, inputs, eogLs,
    emit: (e: CoachEvent) => { for (const l of [...coachLs]) l(e); },
    input: (i: PregameInput) => { for (const l of [...inputs]) l(i); },
    eog: (s: EogStats) => { for (const l of [...eogLs]) l(s); },
    visible: () => visible,
    last: () => views.at(-1) ?? null,
    rowsNow: () => views.at(-1)?.rows ?? null,
    setLists(f: () => ClientLists | null) { lists = f; },
    set(s: Partial<CoachSettings>) { settings = { ...settings, ...s }; r.settingsChanged(); },
    /** The settings as read now, before the app's settingsChanged reaches the report. */
    setQuiet(s: Partial<CoachSettings>) { settings = { ...settings, ...s }; },
  };
}
type Rp = ReturnType<typeof reportRig>;

describe("the post-game report in the app (plan 24, T10)", () => {
  it("holds the plan's starting values", () => {
    expect({ REPORT_MAX_MS, EOG_SLACK_S }).toEqual({ REPORT_MAX_MS: 300_000, EOG_SLACK_S: 30 });
  });

  it("a won game shows the report and says reportReady once", () => {
    const s = reportRig();
    playGame(s);
    expect(s.views).toEqual([{ kind: "report", curve: null, rows: WITHOUT_PLAN }]);
    expect(s.visible()).toBe(true);
    expect(s.r.active()).toBe(true);
    expect(s.speak.mock.calls).toEqual([[COACH_JP.reportReady]]);
    expect(s.store.write.mock.calls).toEqual([["Garen", ["vision"], TODAY, ["deaths", "cs", "kp"]]]);
    expect(s.store.file()).toEqual({ v: 1, champions: { garen: { day: TODAY, points: ["vision"] } } });
    // « cache » and « montre », the front app away and back, a switch, the damage: the window changes, nothing more is said
    s.r.setHidden(true);
    s.r.setHidden(false);
    s.r.onCategory("code");
    s.r.onCategory("jeu");
    s.r.settingsChanged();
    s.eog(EOG);
    expect(s.visible()).toBe(true);
    expect(s.speak).toHaveBeenCalledTimes(1);
    expect(s.log).not.toHaveBeenCalled();
  });

  it("apresPartie off: no report, no lessons write", () => {
    for (const off of [reportFn(false), { actif: false }]) {
      const s = reportRig({ settings: off });
      playGame(s);
      s.eog(EOG);
      s.r.setHidden(false);
      s.r.onCategory("jeu");
      expect(s.windowFn).not.toHaveBeenCalled();
      expect(s.store.write).not.toHaveBeenCalled();
      expect(s.speak).not.toHaveBeenCalled();
      expect(s.r.active()).toBe(false);
    }
  });

  it("turned off between the last tick and the end: nothing written, nothing shown", () => {
    for (const off of [reportFn(false), { actif: false }]) {
      const s = reportRig();
      playGame(s, { before: () => s.setQuiet(off) });   // read at the end, before the app's settingsChanged arrives
      expect(s.windowFn).not.toHaveBeenCalled();
      expect(s.store.write).not.toHaveBeenCalled();
      expect(s.speak).not.toHaveBeenCalled();
      expect(s.r.active()).toBe(false);
    }
  });

  it("a remake (4:10) or an abandoned game: nothing shown, nothing written", () => {
    const remake = reportRig();
    playGame(remake, { from: 5, end: 250 });
    const abandoned = reportRig();
    playGame(abandoned, { result: null });
    for (const s of [remake, abandoned]) {
      expect(s.windowFn).not.toHaveBeenCalled();
      expect(s.store.write).not.toHaveBeenCalled();
      expect(s.speak).not.toHaveBeenCalled();
      expect(s.r.active()).toBe(false);
    }
  });

  it("the next champion select closes it", () => {
    const s = reportRig();
    playGame(s);
    s.input(SELECT);
    expect(s.views).toEqual([{ kind: "report", curve: null, rows: WITHOUT_PLAN }, null]);
    expect(s.visible()).toBe(false);
    expect(s.r.active()).toBe(false);
    s.input(SELECT);
    s.r.setHidden(false);
    s.r.onCategory("jeu");
    expect(s.views).toHaveLength(2);   // null sent once
    expect(s.visible()).toBe(false);
  });

  it("the next game's start closes it", () => {
    const s = reportRig();
    playGame(s);
    s.emit({ type: "start", snapshot: gameAt(5), resumed: false });
    expect(s.last()).toBeNull();
    expect(s.visible()).toBe(false);
    expect(s.r.active()).toBe(false);
  });

  it("an ignored select or a lobby after the end closes it (R6), and so does a game's loading", () => {
    for (const i of [{ type: "gone" }, { type: "loading" }] satisfies PregameInput[]) {
      const s = reportRig();
      playGame(s);
      s.input(i);
      expect(s.last(), i.type).toBeNull();
      expect(s.visible(), i.type).toBe(false);
      expect(s.r.active(), i.type).toBe(false);
    }
  });

  it("the coach or « Bilan d'après-partie » turned off closes it; turned on again, it stays closed", () => {
    for (const off of [{ actif: false }, reportFn(false)]) {
      const s = reportRig();
      playGame(s);
      s.set(off);
      expect(s.last()).toBeNull();
      expect(s.visible()).toBe(false);
      expect(s.r.active()).toBe(false);
      s.set({ actif: true, ...reportFn(true) });
      expect(s.views).toHaveLength(2);
      expect(s.visible()).toBe(false);
    }
  });

  it("the window reads « Bilan d'après-partie » again before it shows, even before the app's settingsChanged", () => {
    const s = reportRig();
    playGame(s);
    s.r.onCategory("code");
    s.setQuiet(reportFn(false));
    s.r.onCategory("jeu");
    s.r.setHidden(false);
    expect(s.visible()).toBe(false);
  });

  it("no row survives: nothing shown, nothing said; a rebuilt view that has none closes the report", () => {
    vi.mocked(reportView).mockReturnValueOnce(null);
    const s = reportRig();
    playGame(s);
    expect(s.windowFn).not.toHaveBeenCalled();
    expect(s.speak).not.toHaveBeenCalled();
    expect(s.r.active()).toBe(false);
    expect(s.store.write).toHaveBeenCalledTimes(1);   // the points to work on come from the facts, not from the view
    playGame(s);
    expect(s.visible()).toBe(true);
    vi.mocked(reportView).mockReturnValueOnce(null);
    s.r.settingsChanged();
    expect(s.last()).toBeNull();
    expect(s.visible()).toBe(false);
    expect(s.r.active()).toBe(false);
  });

  it("a switch with both on rebuilds the view from the kept facts, sent only when it differs, silently", () => {
    const s = reportRig();
    playGame(s);
    s.r.settingsChanged();
    expect(s.views).toHaveLength(1);
    setLanguage("en");
    s.r.settingsChanged();
    expect(s.views).toHaveLength(2);
    expect(s.rowsNow()).toEqual(["To work on: vision 0.4/min", "CS 4.0/min", "Vision 8 · kill participation 83%"]);
    s.r.settingsChanged();
    expect(s.views).toHaveLength(2);
    expect(s.visible()).toBe(true);
    expect(s.speak).toHaveBeenCalledTimes(1);
  });

  it("« cache » before the end: nothing shown and nothing said; « montre »: shown, still nothing said", () => {
    const s = reportRig();
    s.r.setHidden(true);
    playGame(s);
    expect(s.visible()).toBe(false);
    expect(s.speak).not.toHaveBeenCalled();
    expect(s.r.active()).toBe(true);   // R1: an open report, shown or hidden, so that « montre » reaches it
    expect(s.rowsNow()).toEqual(WITHOUT_PLAN);
    s.r.setHidden(false);
    expect(s.visible()).toBe(true);
    expect(s.speak).not.toHaveBeenCalled();
    s.r.setHidden(true);
    expect(s.visible()).toBe(false);
    expect(s.r.active()).toBe(true);
  });

  it("the front app not a game at the end: nothing said, and nothing when it comes back", () => {
    const s = reportRig({ front: "code" });
    playGame(s);
    expect(s.visible()).toBe(false);
    s.r.onCategory("jeu");
    expect(s.visible()).toBe(true);
    expect(s.speak).not.toHaveBeenCalled();
  });

  describe("its time bound", () => {
    beforeEach(() => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] }); });
    afterEach(() => { vi.useRealTimers(); });

    it("the report goes after REPORT_MAX_MS", () => {
      const s = reportRig();
      playGame(s);
      vi.advanceTimersByTime(REPORT_MAX_MS - 1);
      expect(s.visible()).toBe(true);
      vi.advanceTimersByTime(1);
      expect(s.visible()).toBe(false);
      expect(s.last()).toBeNull();
      expect(s.r.active()).toBe(false);
      s.r.setHidden(false);
      s.r.onCategory("jeu");
      s.r.settingsChanged();
      expect(s.visible()).toBe(false);   // nothing brings it back
      expect(s.speak).toHaveBeenCalledTimes(1);
    });

    it("the front app not a game: hidden; back within the bound: shown again", () => {
      const s = reportRig();
      playGame(s);
      s.r.onCategory("code");
      expect(s.visible()).toBe(false);
      expect(s.r.active()).toBe(true);
      vi.advanceTimersByTime(REPORT_MAX_MS / 2);
      s.r.onCategory("jeu");
      expect(s.visible()).toBe(true);
      expect(s.speak).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(REPORT_MAX_MS / 2);
      expect(s.visible()).toBe(false);   // the bound runs from the end of the game, not from the last show
    });

    it("the bound of a closed report never closes the next one early", () => {
      const s = reportRig();
      playGame(s);
      vi.advanceTimersByTime(REPORT_MAX_MS / 2);
      playGame(s);   // the next game: its start closes the first report
      vi.advanceTimersByTime(REPORT_MAX_MS / 2 + 1000);
      expect(s.visible()).toBe(true);
      vi.advanceTimersByTime(REPORT_MAX_MS / 2);
      expect(s.visible()).toBe(false);
    });

    it("dispose removes every subscription, clears the bound and destroys the window it made", () => {
      const s = reportRig();
      playGame(s);
      s.r.dispose();
      expect([s.coachLs.size, s.inputs.size, s.eogLs.size]).toEqual([0, 0, 0]);
      expect(s.win.destroy).toHaveBeenCalledTimes(1);
      const n = s.views.length;
      vi.advanceTimersByTime(REPORT_MAX_MS);
      expect(s.views).toHaveLength(n);
      const none = reportRig();
      none.r.dispose();
      expect(none.windowFn).not.toHaveBeenCalled();
    });
  });

  it("the end-of-game stats of the same game add the damage silently", () => {
    const s = reportRig();
    playGame(s);
    s.eog(EOG);
    expect(s.views).toHaveLength(2);
    expect(s.rowsNow()!.at(-1)).toBe(WITH_DAMAGE);
    expect(s.rowsNow()!.at(-1)!.endsWith("30 % des dégâts")).toBe(true);
    expect(s.speak).toHaveBeenCalledTimes(1);
    s.eog({ ...EOG, damage: 20000 });   // once per report: other stats of the same game later change nothing
    expect(s.views).toHaveLength(2);
    expect(s.rowsNow()!.at(-1)).toBe(WITH_DAMAGE);
  });

  it("stats of Darius, or 300 s off, are dropped", () => {
    const s = reportRig();
    playGame(s);
    s.eog({ ...EOG, champion: 122 });
    s.eog({ ...EOG, seconds: 1201 + 300 });
    s.eog({ ...EOG, seconds: 1201 + EOG_SLACK_S + 1 });
    s.eog({ ...EOG, champion: 999 });   // not in the client's list
    expect(s.views).toHaveLength(1);
    s.eog({ ...EOG, seconds: 1201 - EOG_SLACK_S });   // within the slack: this game's, still taken after the dropped ones
    expect(s.views).toHaveLength(2);
    expect(s.rowsNow()!.at(-1)).toBe(WITH_DAMAGE);
    // without the client's lists the champion cannot be matched: dropped
    const blind = reportRig();
    blind.setLists(() => null);
    playGame(blind);
    blind.eog(EOG);
    expect(blind.views).toHaveLength(1);
  });

  it("stats arriving after the next select are dropped", () => {
    const s = reportRig();
    playGame(s);
    s.input(SELECT);
    s.eog(EOG);
    expect(s.views).toEqual([{ kind: "report", curve: null, rows: WITHOUT_PLAN }, null]);
    expect(s.visible()).toBe(false);
  });

  it("the switch is read again when stats arrive: off, even before the app's settingsChanged, they are dropped", () => {
    const s = reportRig();
    playGame(s);
    s.setQuiet(reportFn(false));
    s.eog(EOG);
    expect(s.views).toHaveLength(1);
    const p = reportRig();
    playGame(p, { before: () => { p.setQuiet(reportFn(false)); p.eog(EOG); p.setQuiet(reportFn(true)); } });
    expect(p.rowsNow()!.at(-1)).toBe(WITHOUT_PLAN[2]);   // not kept while off
  });

  it("stats before the end are used once the report opens (R5)", () => {
    const s = reportRig();
    playGame(s, { before: () => s.eog(EOG) });
    expect(s.views).toHaveLength(1);
    expect(s.rowsNow()!.at(-1)).toBe(WITH_DAMAGE);
    expect(s.speak).toHaveBeenCalledTimes(1);
  });

  it("stats kept before the end are that game's only: none from before its start, none of another champion", () => {
    const s = reportRig();
    s.eog(EOG);   // no game followed yet
    playGame(s);
    expect(s.rowsNow()!.at(-1)).toBe(WITHOUT_PLAN[2]);
    s.input(SELECT);
    s.eog(EOG);   // late, after the select
    playGame(s);   // the next game: same champion, same length
    expect(s.rowsNow()!.at(-1)).toBe(WITHOUT_PLAN[2]);
    const d = reportRig();
    playGame(d, { before: () => d.eog({ ...EOG, champion: 122 }) });
    expect(d.rowsNow()!.at(-1)).toBe(WITHOUT_PLAN[2]);
    d.eog(EOG);   // the right ones still come
    expect(d.rowsNow()!.at(-1)).toBe(WITH_DAMAGE);
  });

  it("wantsStats (R24): while a Rift game is followed and while the open report has no stats; never before, once given, nor without a report", () => {
    const s = reportRig();
    expect(s.r.wantsStats()).toBe(false);   // no game yet: an ARAM's or a TFT game's end-of-game screen reads nothing
    let during: boolean[] = [];
    playGame(s, { before: () => { during = [s.r.wantsStats()]; } });
    expect(during).toEqual([true]);
    expect(s.r.active()).toBe(true);
    expect(s.r.wantsStats()).toBe(true);   // the report open without its stats
    s.eog({ ...EOG, champion: 122 });   // another game's: dropped, still wanted
    expect(s.r.wantsStats()).toBe(true);
    s.eog(EOG);
    expect(s.r.wantsStats()).toBe(false);   // given: no more reads
    s.input(SELECT);
    expect(s.r.wantsStats()).toBe(false);
    playGame(s);
    s.input({ type: "gone" });   // closed before its stats came
    expect(s.r.wantsStats()).toBe(false);
    // a remake, an abandoned game, the report off at the end: no report, no read
    for (const o of [{ from: 5, end: 250 }, { result: null }] as const) {
      const r = reportRig();
      playGame(r, o);
      expect(r.r.wantsStats()).toBe(false);
    }
    const off = reportRig();
    playGame(off, { before: () => off.setQuiet(reportFn(false)) });
    expect(off.r.wantsStats()).toBe(false);
    off.r.dispose();
    expect(off.r.wantsStats()).toBe(false);
    const gone = reportRig();
    playGame(gone);
    gone.r.dispose();
    expect(gone.r.wantsStats()).toBe(false);
  });

  it("the plan of the champion played, read at its start", () => {
    let plan: MatchPlan | null = GAREN_PLAN;
    const s = reportRig({ plan: () => plan });
    playGame(s, { before: () => { plan = null; } });   // gone from the pre-game coach before the end: the start's is kept
    expect(s.rowsNow()).toEqual([
      "À retenir : sbires 4,0/min (objectif 7) · vision 0,4/min", "Sbires 4,0/min · plan : 7",
      "Plan : Trinité — · Briseur de foulées — · Gage de Sterak —", "Vision 8 · participation 83 %",
    ]);
    expect(s.store.write.mock.calls).toEqual([["Garen", ["cs", "vision"], TODAY, ["deaths", "kp"]]]);
  });

  it("a game that cannot judge a stored point keeps it for the next select (R27); its report shows this game's points only", () => {
    let plan: MatchPlan | null = GAREN_PLAN;
    const s = reportRig({ plan: () => plan });
    playGame(s);
    expect(s.store.file().champions.garen).toEqual({ day: TODAY, points: ["cs", "vision"] });
    plan = null;   // the next game has no CS target: its CS cannot be judged
    playGame(s);
    expect(s.rowsNow()![0]).toBe("À retenir : vision 0,4/min");
    expect(s.store.write.mock.calls.at(-1)).toEqual(["Garen", ["vision"], TODAY, ["deaths", "cs", "kp"]]);
    expect(s.store.file().champions.garen).toEqual({ day: TODAY, points: ["cs", "vision"] });
  });

  it("the plan of another champion is not compared", () => {
    const s = reportRig({ plan: () => ({ ...GAREN_PLAN, champion: "Darius" }) });
    playGame(s);
    expect(s.rowsNow()).toEqual(WITHOUT_PLAN);
    expect(s.store.write.mock.calls).toEqual([["Garen", ["vision"], TODAY, ["deaths", "cs", "kp"]]]);
  });

  it("a lessons write that fails: logged once, the report still shown", () => {
    let how: "refused" | "throws" = "refused";
    const write = vi.fn((): boolean => { if (how === "throws") throw new Error("disk"); return false; });
    const s = reportRig({ lessons: { write } });
    playGame(s);
    expect(s.visible()).toBe(true);
    expect(s.rowsNow()).toEqual(WITHOUT_PLAN);
    expect(s.log.mock.calls).toEqual([["lessons-write-failed"]]);
    how = "throws";
    playGame(s);
    expect(s.visible()).toBe(true);
    expect(write).toHaveBeenCalledTimes(2);
    expect(s.log.mock.calls).toEqual([["lessons-write-failed"]]);
    expect(s.speak).toHaveBeenCalledTimes(2);
  });

  it("a handler that throws: report-error logged once, the report closed, the in-game coach's other listeners still called", () => {
    let broken = false;
    const s = reportRig({ plan: () => { if (broken) throw new Error("plan"); return null; } });
    const after = vi.fn();
    s.coachLs.add(after);   // the in-game coach's next listener
    playGame(s);
    expect(s.visible()).toBe(true);
    s.setLists(() => { throw new Error("lists"); });
    expect(() => s.eog(EOG)).not.toThrow();
    expect(s.log.mock.calls).toEqual([["report-error"]]);
    expect(s.last()).toBeNull();
    expect(s.visible()).toBe(false);
    expect(s.r.active()).toBe(false);
    s.setLists(pgLists);
    broken = true;
    const before = after.mock.calls.length;
    let emitted = 0;
    expect(() => { emitted = playGame(s); }).not.toThrow();   // its start throws: that game gives no report
    expect(after.mock.calls.length - before).toBe(emitted);
    expect(s.r.active()).toBe(false);
    expect(s.views.at(-1)).toBeNull();
    expect(s.log.mock.calls).toEqual([["report-error"]]);
    broken = false;
    playGame(s);
    expect(s.visible()).toBe(true);   // the next game works again
    expect(s.rowsNow()).toEqual(WITHOUT_PLAN);
    expect(s.log.mock.calls).toEqual([["report-error"]]);
  });

  it("no League client watcher: the report without the damage", () => {
    const s = reportRig({ noLcu: true });
    playGame(s);
    expect(s.rowsNow()).toEqual(WITHOUT_PLAN);
    expect(s.inputs.size + s.eogLs.size).toBe(0);
  });

  describe("the curve (plan 22's curve recorder, now the report's own)", () => {
    const curveGame = (s: Rp, result: "Win" | "Lose", pcts: number[], before?: () => void) =>
      playGame(s, { from: 1080, end: 1080 + pcts.length * 60 - 30, result, at: byMinute(1080, pcts), before });

    it("curve() keeps the last game's curve", () => {
      const s = reportRig({ model: goldModel() });
      expect(s.r.curve()).toBeNull();
      curveGame(s, "Win", [50, 55, 60]);
      expect(s.r.curve()?.result).toBe("Win");
      expect(s.r.curve()?.points).toEqual([{ minute: 18, pct: 50 }, { minute: 19, pct: 55 }, { minute: 20, pct: 60 }]);
      s.input(SELECT);   // the report closed: the curve stays
      expect(s.r.curve()?.result).toBe("Win");
      curveGame(s, "Lose", [40, 30]);
      expect(s.r.curve()?.result).toBe("Lose");
      expect(s.r.curve()?.points).toEqual([{ minute: 18, pct: 40 }, { minute: 19, pct: 30 }]);
      s.r.dispose();
      expect(s.r.curve()).toBeNull();
    });

    it("apresPartie off at the end: curve() null", () => {
      const s = reportRig({ model: goldModel() });
      curveGame(s, "Win", [50, 55]);
      expect(s.r.curve()?.result).toBe("Win");
      curveGame(s, "Lose", [40, 30], () => s.setQuiet(reportFn(false)));
      expect(s.r.curve()).toBeNull();
    });

    it("a throwing model: curve-error logged once, curve() null, the report still shown without a curve, the next game recorded", () => {
      const good = goldModel();
      const model: { -readonly [K in keyof WinModel]: WinModel[K] } = { ...good, rows: [] };
      const s = reportRig({ model });
      expect(() => curveGame(s, "Win", [50, 55, 60])).not.toThrow();
      expect(s.r.curve()).toBeNull();
      expect(s.last()?.curve).toBeNull();
      expect(s.last()?.rows.length).toBeGreaterThan(0);
      expect(s.visible()).toBe(true);
      expect(s.speak).toHaveBeenCalledTimes(1);
      expect(() => curveGame(s, "Win", [50, 55])).not.toThrow();
      expect(s.log.mock.calls).toEqual([["curve-error"]]);
      model.rows = good.rows;
      curveGame(s, "Lose", [45, 40]);
      expect(s.r.curve()?.points).toEqual([{ minute: 18, pct: 45 }, { minute: 19, pct: 40 }]);
      expect(s.last()?.curve?.points).toEqual([{ minute: 18, pct: 45 }, { minute: 19, pct: 40 }]);
      model.rows = [];
      curveGame(s, "Win", [50, 55]);
      expect(s.r.curve()).toBeNull();
      expect(s.log.mock.calls).toEqual([["curve-error"]]);
    });

    it("the curve needs a usable model, not the personal level", () => {
      const s = reportRig({ model: goldModel() });   // the personal level off (the default)
      curveGame(s, "Win", [50, 55, 80, 82]);
      expect(s.last()?.curve).toEqual({
        points: [{ minute: 18, pct: 50 }, { minute: 19, pct: 55 }, { minute: 20, pct: 80 }, { minute: 21, pct: 82 }],
        tips: [{ minute: 20, row: "20 min · 55 → 80 %" }],
      });
      // model: null, the installed app's answer to the placeholder weights: no curve, the other rows, nothing stepped
      const none = reportRig({ model: null });
      curveGame(none, "Win", [50, 55, 80, 82]);
      expect(none.last()?.curve).toBeNull();
      expect(none.last()?.rows).toEqual(s.last()?.rows);
      expect(none.r.curve()).toBeNull();
      expect(none.visible()).toBe(true);
      expect(none.log).not.toHaveBeenCalled();
    });

    it("apresPartie in WITHDRAWN: no report and no curve", () => {
      const withdrawn = WITHDRAWN as Set<CoachFunction>;
      withdrawn.add("apresPartie");
      try {
        const s = reportRig({ model: goldModel() });
        curveGame(s, "Win", [50, 55, 60]);
        s.eog(EOG);
        expect(s.windowFn).not.toHaveBeenCalled();
        expect(s.store.write).not.toHaveBeenCalled();
        expect(s.speak).not.toHaveBeenCalled();
        expect(s.r.curve()).toBeNull();
      } finally {
        withdrawn.delete("apresPartie");
      }
      expect(WITHDRAWN.size).toBe(0);
    });
  });
});

describe("the reminder on the pre-game card (plan 24, T10)", () => {
  /** The lessons store as main.ts reads it: keyed by the lower-case champion key. */
  const store = (kinds: readonly LessonKind[]) => vi.fn((c: string): readonly LessonKind[] => (c === "garen" ? kinds : []));
  /** Plan 23's card of this draft (the opponent not sure yet), and with the reminder (its strong / weak row gives way). */
  const PLAN_23 = [
    "Face à Darius (probable) : 46 % sur 52 parties", "Départ : Lame de Doran ou Bouclier de Doran", "Fort avant 25 min · faible après 35 min",
    "Objectif : 7 sbires/min", "Runes : Conquérant · Poigne de l'immortel", "« oui » importe Conquérant",
  ];
  const REMINDED = [
    "Face à Darius (probable) : 46 % sur 52 parties", "Départ : Lame de Doran ou Bouclier de Doran", "Objectif : 7 sbires/min",
    "À retenir : sbires · vision", "Runes : Conquérant · Poigne de l'immortel", "« oui » importe Conquérant",
  ];
  const reminded = (s: Pg) => s.views.some((v) => rows(v).some((r) => r.startsWith("À retenir")));

  it("with apresPartie off the store's read is never called", () => {
    const lessons = store(["cs", "vision"]);
    const s = pregame({ settings: reportFn(false), lessons });
    inSelect(s, FULL);
    for (let i = 0; i < 5; i++) s.emit(FULL);
    s.set(reportFn(false));   // a switch step
    s.emit({ type: "loading" });
    s.coachEmit(startOf("Garen"));
    s.coachEmit({ type: "end", result: "Win", last: snapshot() });
    s.emit({ type: "gone" });
    inSelect(s, FULL);
    expect(lessons).not.toHaveBeenCalled();
    expect(reminded(s)).toBe(false);
    expect(s.visible()).toBe(true);   // the plan card itself
  });

  it("on: the reminder row reaches the card, asked with the store's key; turned off, it goes silently", () => {
    const lessons = store(["cs", "vision"]);
    const s = pregame({ lessons });
    inSelect(s, FULL);
    expect(rows(s.last())).toEqual(REMINDED);
    expect(new Set(lessons.mock.calls.map(([c]) => c))).toEqual(new Set(["garen"]));
    expect(s.speak.mock.calls).toEqual([[COACH_JP.planReady]]);
    const asked = lessons.mock.calls.length;
    s.set(reportFn(false));
    expect(rows(s.last())).toEqual(PLAN_23);
    expect(lessons).toHaveBeenCalledTimes(asked);
    expect(s.speak).toHaveBeenCalledTimes(1);
  });

  it("a store that throws: no reminder, the card shown", () => {
    const s = pregame({ lessons: () => { throw new Error("disk"); } });
    inSelect(s, FULL);
    expect(s.visible()).toBe(true);
    expect(reminded(s)).toBe(false);
    expect(s.log).not.toHaveBeenCalled();
  });

  it("lessons absent: no reminder", () => {
    const s = pregame();
    inSelect(s, FULL);
    expect(rows(s.last())).toEqual(PLAN_23);
  });
});

describe("a failed Live API poll after the end of a game (k)", () => {
  const GAME_END: LiveEvent = { id: 9, at: 1201, kind: "GameEnd", result: "Win" };
  /** The Live API's answer at `time`: the fixture game, its GameEnd among its events once it is over. */
  const liveAt = (time: number, over = false): Parsed => ({ kind: "snapshot", snapshot: { ...gameAt(time), events: over ? [...GAME.events, GAME_END] : GAME.events }, dropped: 0 });

  /** Plan 21's session stepped on each poll, its events sent to the report and the pre-game coach, as the watcher does. */
  function session(...to: Array<(e: CoachEvent) => void>) {
    let state: SessionState = INITIAL_SESSION;
    let now = 0;
    const events: CoachEvent[] = [];
    return {
      events,
      poll(input: Parsed | { kind: "down" }, gap: number) {
        now += gap + Math.round(300 * pollRand());   // each answer 0-300 ms late
        const r = stepSession(state, input, now);
        state = r.state;
        for (const e of r.events) { events.push(e); for (const l of to) l(e); }
      },
    };
  }

  it("the same ended game polled again starts no run: the report stays open, no second phrase, the next select untouched", () => {
    const s = reportRig();
    const p = pregame();
    const live = session(s.emit, p.coachEmit);
    live.poll(liveAt(1130), 1000);
    for (const time of walk(1130, 1201).slice(0, -1)) live.poll(liveAt(time), 1000);
    live.poll(liveAt(1201, true), 1000);
    expect(live.events.at(-1)).toMatchObject({ type: "end", result: "Win" });
    expect(s.visible()).toBe(true);
    expect(s.speak.mock.calls).toEqual([[COACH_JP.reportReady]]);
    const mark = live.events.length;

    live.poll({ kind: "down" }, POLL_IDLE_MS);   // one Live API timeout on the victory screen
    for (const time of [1206, 1211, 1216]) live.poll(liveAt(time, true), POLL_IDLE_MS);   // the victory screen still answers
    expect(live.events.slice(mark)).toEqual([]);   // no start reaches the coach's listeners: the in-game coach stays hidden
    expect(s.r.active()).toBe(true);
    expect(s.visible()).toBe(true);
    expect(s.rowsNow()).toEqual(WITHOUT_PLAN);
    expect(s.speak).toHaveBeenCalledTimes(1);

    // « Continue », the queue, the next select: the card and its phrase; the game process gone for longer than END_AFTER_MS
    inSelect(p);
    s.input(SELECT);
    expect(p.visible()).toBe(true);
    expect(p.speak.mock.calls).toEqual([[COACH_JP.planReady]]);
    const card = p.last();
    for (let i = 0; i < 8; i++) live.poll({ kind: "down" }, END_AFTER_MS / 4);
    p.emit(SELECT);
    expect(live.events.slice(mark)).toEqual([]);
    expect(p.visible()).toBe(true);
    expect(p.last()).toEqual(card);
    expect(p.speak.mock.calls).toEqual([[COACH_JP.planReady]]);
  });
});

describe("« cache » and « montre » across the coach's three parts (plan 24 R22)", () => {
  /** The in-game coach, the pre-game coach and the report, fed the same coach events, behind the orchestrator's one port. */
  function three() {
    const c = setup(), p = pregame(), s = reportRig();
    const voice = coachVoice({ coach: () => c.coach, pregame: () => p.p, report: () => s.r });
    c.coach.onCategory("jeu");
    p.p.onCategory("jeu");
    const all = { emit: (e: CoachEvent) => { c.emit(e); p.coachEmit(e); s.emit(e); } };
    return { c, p, s, voice, all };
  }

  it("with only the report up, « cache » hides that report only: « montre » brings it back; the next select shows its card and says its phrase", () => {
    const { c, p, s, voice, all } = three();
    playGame(all);
    expect(s.visible()).toBe(true);
    expect([c.coach.active(), p.p.active(), s.r.active()]).toEqual([false, false, true]);
    expect(voice.active()).toBe(true);
    voice.setHidden(true);   // « cache »
    expect(s.visible()).toBe(false);
    expect(voice.active()).toBe(true);   // the report is still open: « montre » reaches it
    voice.setHidden(false);   // « montre »
    expect(s.visible()).toBe(true);
    expect(s.speak).toHaveBeenCalledTimes(1);
    voice.setHidden(true);
    expect(s.visible()).toBe(false);
    inSelect(p);
    s.input(SELECT);   // the same select closes the report
    expect(s.r.active()).toBe(false);
    expect(p.visible()).toBe(true);
    expect(p.speak.mock.calls).toEqual([[COACH_JP.planReady]]);
    expect(p.p.offered()).toBe(true);
    // the next game: the in-game coach shows, and its report shows and says its phrase
    c.win.show.mockClear();
    playGame(all);
    expect(c.win.show).toHaveBeenCalledTimes(1);
    expect(s.visible()).toBe(true);
    expect(s.speak).toHaveBeenCalledTimes(2);
  });

  it("the hidden report of one game does not hide the next game's report", () => {
    const { s, voice, all } = three();
    playGame(all);
    voice.setHidden(true);
    playGame(all);   // no select in between: the next start closes the hidden report
    expect(s.visible()).toBe(true);
    expect(s.speak).toHaveBeenCalledTimes(2);
  });

  it("said while another part is up, « cache » hides every part until « montre », from one game to the next, as before", () => {
    const { c, p, s, voice, all } = three();
    all.emit({ type: "start", snapshot: gameAt(1130), resumed: true });
    expect(c.coach.active()).toBe(true);
    voice.setHidden(true);   // in game
    for (const time of walk(1130, 1201).slice(0, -1)) all.emit({ type: "tick", snapshot: gameAt(time), fresh: [] });
    all.emit({ type: "end", result: "Win", last: gameAt(1201) });
    expect(s.r.active()).toBe(true);
    expect(s.visible()).toBe(false);
    expect(s.speak).not.toHaveBeenCalled();
    inSelect(p);
    expect(p.visible()).toBe(false);
    expect(p.speak).not.toHaveBeenCalled();
    voice.setHidden(false);
    expect(p.visible()).toBe(true);
  });

  it("no part active: « cache » is not caught (active false); a part that throws counts as not active", () => {
    const { voice } = three();
    expect(voice.active()).toBe(false);
    const broken = coachVoice({ coach: () => { throw new Error("gone"); }, pregame: () => null, report: () => null });
    expect(broken.active()).toBe(false);
    expect(() => broken.setHidden(true)).not.toThrow();
  });
});
