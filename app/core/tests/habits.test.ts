import { describe, expect, it } from "vitest";
import { HABIT_DAYS, MAX_HABITS, type Habits, habitOfCommand, habitOfTarget, habitsView, recordHabit } from "../habits.js";

const at = (day: number, hour: number) => new Date(2026, 8, day, hour, 0); // September 2026, local time
const repeat = (h: Habits, key: string, libelle: string, dates: Date[]) => dates.reduce((acc, d) => recordHabit(acc, key, libelle, d), h);

describe("habit keys", () => {
  it("names apps, sites and task commands", () => {
    expect(habitOfTarget("app:Discord")).toEqual({ key: "app:Discord", libelle: "Discord" });
    expect(habitOfTarget("https://www.youtube.com/watch?v=1")).toEqual({ key: "site:youtube.com", libelle: "youtube.com" });
    expect(habitOfCommand("  Lance les tests. ")).toEqual({ key: "tache:lance les tests", libelle: "« Lance les tests. »" });
  });
});

describe("habitsView", () => {
  it("a thing done 3 times in 14 days is a habit, with its dominant moment", () => {
    // Mon 21, Tue 22, Wed 23 September 2026, mornings
    const h = repeat({}, "app:Discord", "Discord", [at(21, 9), at(22, 8), at(23, 10)]);
    expect(habitsView(h, at(23, 12))).toEqual([{ cle: "app:Discord", libelle: "Discord · le matin · en semaine", fois: 3 }]);
  });

  it("twice is not a habit, and old dates are forgotten", () => {
    const h = repeat({}, "app:Discord", "Discord", [at(1, 9), at(2, 9), at(21, 9), at(22, 9)]);
    expect(habitsView(h, at(22, 12))).toEqual([]);
    expect(h["app:Discord"].fois).toHaveLength(2); // the 1st and 2nd are more than 14 days before the 22nd
    expect(HABIT_DAYS).toBe(14);
  });

  it("no dominant moment: only the name, most frequent first", () => {
    let h = repeat({}, "tache:lance les tests", "« lance les tests »", [at(21, 9), at(22, 15), at(26, 21), at(27, 3)]);
    h = repeat(h, "app:Discord", "Discord", [at(24, 9), at(25, 9), at(26, 9)]);
    expect(habitsView(h, at(27, 12)).map((v) => [v.libelle, v.fois])).toEqual([["« lance les tests »", 4], ["Discord · le matin", 3]]);
  });

  it("keeps at most 200 keys, dropping the least recent", () => {
    let h: Habits = {};
    for (let i = 0; i <= MAX_HABITS; i++) h = recordHabit(h, `k${i}`, `k${i}`, new Date(2026, 8, 20, 0, i));
    expect(Object.keys(h)).toHaveLength(MAX_HABITS);
    expect(h.k0).toBeUndefined();
  });
});

describe("habits never keep secrets nor bare answers", () => {
  it("a command with a secret, or a single word like « oui », is not a habit", () => {
    expect(habitOfCommand("utilise le token sk-ant-abcdefghijklmnopqrstuvwxyz0123456789")).toBeNull();
    expect(habitOfCommand("mon mot de passe est hunter2")).toBeNull();
    for (const c of ["oui", "Non.", "ok", "stop", "d'accord"]) expect(habitOfCommand(c), c).toBeNull();
    expect(habitOfCommand("lance les tests")).not.toBeNull();
  });
});
