import { describe, expect, it } from "vitest";
import { SCHEDULES_MAX, addSchedule, dueSchedules, findSchedule, parseSchedule, removeSchedule, type Schedule } from "../schedules.js";
import { isRoutineCommand, matchRitualCommand } from "../ritualWords.js";

const sched = (o: Partial<Schedule> = {}): Schedule =>
  ({ id: "a1", jours: [1], heure: 9, minute: 0, commande: "ouvre mon mail", execution: false, derniere: null, ...o });

describe("parseSchedule", () => {
  it.each([
    ["chaque lundi à 9 h, ouvre mon mail", [1], 9, 0, "ouvre mon mail"],
    ["Chaque Lundi a 9h30 ouvre mon mail", [1], 9, 30, "ouvre mon mail"],
    ["tous les jours à 18 h 30, lance Spotify", [0, 1, 2, 3, 4, 5, 6], 18, 30, "lance Spotify"],
    ["chaque jour à midi : fais le point", [0, 1, 2, 3, 4, 5, 6], 12, 0, "fais le point"],
    ["en semaine à 8h, lis les actus", [1, 2, 3, 4, 5], 8, 0, "lis les actus"],
    ["chaque mardi et jeudi à 7 h 05, réveille-moi", [2, 4], 7, 5, "réveille-moi"],
    ["every Monday at 9am, open my mail", [1], 9, 0, "open my mail"],
    ["every day at 6:30 pm open Spotify", [0, 1, 2, 3, 4, 5, 6], 18, 30, "open Spotify"],
    ["every Sunday at 12am, backup", [0], 0, 0, "backup"],
    ["weekdays at 18:30, summary", [1, 2, 3, 4, 5], 18, 30, "summary"],
    ["chaque lundi à 9 heures, ouvre mon mail", [1], 9, 0, "ouvre mon mail"],
    ["chaque lundi à 9 heures 15 ouvre mon mail", [1], 9, 15, "ouvre mon mail"],
    ["tous les jours à 21 heure, range", [0, 1, 2, 3, 4, 5, 6], 21, 0, "range"],
    ["every Monday at 9 o'clock, open my mail", [1], 9, 0, "open my mail"],
    ["every day at 7 o’clock open Spotify", [0, 1, 2, 3, 4, 5, 6], 7, 0, "open Spotify"],
  ])("%s", (text, jours, heure, minute, commande) => {
    expect(parseSchedule(text)).toEqual({ jours, heure, minute, commande });
  });
  it.each([
    "chaque lundi à 25 h, ouvre mon mail", "chaque lundi à 9h75 ouvre", "chaque lundi à 9 h", "chaque lundi ouvre mon mail",
    "ouvre mon mail", "every Monday at 13pm, x", "every Monday at 0am, x",
    "chaque lundi à 9 heuresx", "every Monday at 25 o'clock, x", "chaque lundi à 9 hours, x", `chaque lundi à 9 h, ${"a".repeat(121)}`,
  ])("rejects %s", (text) => { expect(parseSchedule(text)).toBeNull(); });
  it("strips tags from the command", () => {
    expect(parseSchedule("chaque lundi à 9 h, ouvre <b>mon</b> mail")?.commande).toBe("ouvre mon mail");
  });
});

describe("dueSchedules", () => {
  it("is due on its minute only, no catch-up", () => {
    expect(dueSchedules([sched()], new Date(2026, 10, 9, 9, 0, 30))).toHaveLength(1);
    expect(dueSchedules([sched()], new Date(2026, 10, 9, 9, 5))).toEqual([]);
    expect(dueSchedules([sched()], new Date(2026, 10, 10, 9, 0))).toEqual([]);
  });
  it("is not due twice in the same minute", () => {
    const now = new Date(2026, 10, 9, 9, 0, 5);
    const [s] = dueSchedules([sched()], now);
    const updated = { ...s, derniere: now.toISOString() };
    expect(dueSchedules([updated], new Date(2026, 10, 9, 9, 0, 50))).toEqual([]);
    expect(dueSchedules([updated], new Date(2026, 10, 16, 9, 0))).toHaveLength(1);
  });
  it("handles the spring clock change (02:30 does not exist, no catch-up)", () => {
    const s = sched({ jours: [0], heure: 2, minute: 30 });
    expect(dueSchedules([s], new Date("2026-03-29T01:30:00Z"))).toEqual([]); // 03:30 local
    expect(dueSchedules([sched({ jours: [0], heure: 3, minute: 30 })], new Date("2026-03-29T01:30:00Z"))).toHaveLength(1);
  });
  it("runs once on the repeated hour of the autumn clock change", () => {
    const s = sched({ jours: [0], heure: 2, minute: 30 });
    const first = new Date("2026-10-25T00:30:00Z"), second = new Date("2026-10-25T01:30:00Z");
    expect(dueSchedules([s], first)).toHaveLength(1);
    expect(dueSchedules([{ ...s, derniere: first.toISOString() }], second)).toEqual([]);
  });
});

describe("addSchedule / removeSchedule", () => {
  const parsed = { jours: [1], heure: 9, minute: 0, commande: "x" };
  it("adds with unique ids, execution false, then is full", () => {
    const now = new Date(2026, 10, 9);
    let list: Schedule[] = [];
    for (let i = 0; i < SCHEDULES_MAX; i++) {
      const next = addSchedule(list, parsed, now);
      if (next === "plein") throw new Error("full too early");
      list = next;
    }
    expect(new Set(list.map(s => s.id)).size).toBe(SCHEDULES_MAX);
    expect(list[0]).toMatchObject({ execution: false, derniere: null });
    expect(addSchedule(list, parsed, now)).toBe("plein");
    expect(removeSchedule(list, list[0].id)).toHaveLength(SCHEDULES_MAX - 1);
  });
});

describe("routine phrases", () => {
  it("parses schedule, list and delete", () => {
    expect(matchRitualCommand("planifie chaque lundi à 9 h, ouvre mon mail")).toEqual({
      kind: "planifie", texte: "chaque lundi à 9 h, ouvre mon mail", routine: { jours: [1], heure: 9, minute: 0, commande: "ouvre mon mail" } });
    expect(matchRitualCommand("schedule every day at 6:30 pm open Spotify")).toMatchObject({ kind: "planifie", routine: { heure: 18, minute: 30 } });
    expect(matchRitualCommand("planifie n'importe quoi")).toMatchObject({ kind: "planifie", routine: null });
    expect(matchRitualCommand("liste mes routines")).toEqual({ kind: "listeRoutines" });
    expect(matchRitualCommand("list my routines")).toEqual({ kind: "listeRoutines" });
    expect(matchRitualCommand("supprime la routine 2")).toEqual({ kind: "supprimeRoutine", ref: "2" });
    expect(matchRitualCommand("delete the routine Mail")).toEqual({ kind: "supprimeRoutine", ref: "Mail" });
  });
});

describe("findSchedule", () => {
  const list = [sched({ id: "a", commande: "ouvre mon mail" }), sched({ id: "b", commande: "Lance Spotify" })];
  it.each([["1", "a"], ["2", "b"], ["la première", "a"], ["deuxième", "b"], ["second", "b"], ["numéro 2", "b"],
    ["ouvre mon mail", "a"], ["spotify", "b"], ["SPOTIFY", "b"]])("%s", (ref, id) => {
    expect(findSchedule(list, ref)?.id).toBe(id);
  });
  it.each(["3", "zéro", "x", "mai", ""])("finds nothing for %s", (ref) => { expect(findSchedule(list, ref)).toBeNull(); });
});

describe("routine execution phrases", () => {
  it("turns a routine's edits on and off", () => {
    expect(matchRitualCommand("la routine 1 peut modifier")).toEqual({ kind: "routineExecution", ref: "1", on: true });
    expect(matchRitualCommand("la routine spotify reste en analyse")).toEqual({ kind: "routineExecution", ref: "spotify", on: false });
    expect(matchRitualCommand("routine 2 may edit")).toEqual({ kind: "routineExecution", ref: "2", on: true });
    expect(matchRitualCommand("the routine mail is read only")).toEqual({ kind: "routineExecution", ref: "mail", on: false });
  });
  it("tells the routine phrases apart", () => {
    expect(isRoutineCommand({ kind: "listeRoutines" })).toBe(true);
    expect(isRoutineCommand({ kind: "routineExecution", ref: "1", on: true })).toBe(true);
    expect(isRoutineCommand({ kind: "listeTaches" })).toBe(false);
  });
});
