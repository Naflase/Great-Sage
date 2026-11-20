import { describe, expect, it } from "vitest";
import { menuKey, spokenCoach } from "../menu.js";

describe("the coach page words (ring menu)", () => {
  it.each(["coach", "Coach League", "league coach"])("the main page opens it: %s", (phrase) => {
    expect(menuKey("main", phrase)).toBe("coach");
  });

  it.each([
    ["activé", "coachActif"], ["on", "coachActif"],
    ["objectifs", "coach:objectifs"], ["objective reminders", "coach:objectifs"],
    ["duel", "coach:duel"], ["lane opponent", "coach:duel"],
    ["objets", "coach:objets"], ["item choices", "coach:objets"],
    ["bilans", "coach:bilans"], ["checks", "coach:bilans"],
    ["usage personnel", "coachPersonnel"], ["personal use", "coachPersonnel"],
    ["retour", "retour"], ["back", "retour"],
  ])("%s → %s", (phrase, key) => {
    expect(menuKey("coach", phrase)).toBe(key);
  });

  it.each(["désactive les objectifs", "pas les bilans", "no personal use"])("a negative phrase never toggles: %s", (phrase) => {
    expect(menuKey("coach", phrase)).toBeNull();
  });
});

describe("spoken coach switch (whole phrase only)", () => {
  it.each([
    ["active le coach", true], ["Active le coach.", true], ["allume le coach", true], ["active le coach league", true],
    ["turn on the coach", true], ["enable the coach", true], ["switch on the league coach", true],
    ["désactive le coach", false], ["coupe le coach", false], ["arrête le coach", false],
    ["turn off the coach", false], ["disable the coach", false], ["stop the coach", false],
  ])("%s → %s", (phrase, on) => {
    expect(spokenCoach(phrase)).toBe(on);
  });

  it.each(["active le coach vocal de mon jeu", "turn on the coach lights", "coach", "le coach", "cache", "montre",
    "active la recherche libre", "turn on the coach for my team", "parle-moi du coach"])("not a switch: %s", (phrase) => {
    expect(spokenCoach(phrase)).toBeNull();
  });
});
