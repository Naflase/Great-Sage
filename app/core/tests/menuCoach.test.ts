import { describe, expect, it } from "vitest";
import { coachPageSpoken, menuKey, spokenCoach } from "../menu.js";

describe("the coach page words (ring menu)", () => {
  it.each(["coach", "Coach League", "league coach"])("the main page opens it: %s", (phrase) => {
    expect(menuKey("main", phrase)).toBe("coach");
  });

  it.each(["retour", "back"])("only « retour » is a menu key there: %s", (phrase) => {
    expect(menuKey("coach", phrase)).toBe("retour");
  });

  it.each(["activé", "objectifs", "désactivé", "off"])("a switch's name is never a toggle there: %s", (phrase) => {
    expect(menuKey("coach", phrase)).toBeNull();
  });

  // said on the page: a positive phrase always sets on, a negative one always sets off (only a click toggles)
  it.each([
    ["activé", "coachActif", true], ["on", "coachActif", true], ["active", "coachActif", true],
    ["désactivé", "coachActif", false], ["off", "coachActif", false],
    ["objectifs", "coach:objectifs", true], ["objective reminders", "coach:objectifs", true],
    ["désactive les objectifs", "coach:objectifs", false], ["pas les bilans", "coach:bilans", false],
    ["duel", "coach:duel", true], ["lane opponent", "coach:duel", true],
    ["objets", "coach:objets", true], ["item choices", "coach:objets", true],
    ["bilans", "coach:bilans", true], ["checks", "coach:bilans", true],
    ["désactive le plan", "coach:plan", false], ["plan", "coach:plan", true], ["pre-game plan", "coach:plan", true],
    ["active les runes", "coach:runes", true], ["rune", "coach:runes", true], ["pas d'import des runes", "coach:runes", false],
    ["coupe les profils", "coach:profils", false], ["profil", "coach:profils", true], ["player profiles", "coach:profils", true],
    ["profile", "coach:profils", true],
    ["désactive le bilan d'après-partie", "coach:apresPartie", false], ["active le post-game report", "coach:apresPartie", true],
    ["bilan d'après partie", "coach:apresPartie", true], ["désactive les bilans", "coach:bilans", false],
    ["pourcentage", "coach:pourcentage", true], ["désactive le pourcentage", "coach:pourcentage", false],
    ["win percentage", "coach:pourcentage", true],
    ["active le surnombre", "coach:surnombre", true], ["surnombre", "coach:surnombre", true], ["numbers advantage", "coach:surnombre", true],
    ["outnumbered", "coach:surnombre", true], ["pas le surnombre", "coach:surnombre", false],
    ["active personal advantage", "coachPersonnel", true], ["usage personnel, advantage", "coachPersonnel", true],
    ["usage personnel", "coachPersonnel", true], ["personal use", "coachPersonnel", true], ["no personal use", "coachPersonnel", false],
  ])("%s → %s %s", (phrase, key, on) => {
    expect(coachPageSpoken(phrase)).toEqual({ key, on });
  });

  it.each(["retour", "bonjour", "planning", "runesque", "profilage"])("not a coach switch: %s", (phrase) => {
    expect(coachPageSpoken(phrase)).toBeNull();
  });
});

describe("spoken coach switch (whole phrase only)", () => {
  it.each([
    ["active le coach", true], ["Active le coach.", true], ["allume le coach", true], ["active le coach league", true],
    ["turn on the coach", true], ["enable the coach", true], ["switch on the league coach", true],
    ["désactive le coach", false], ["coupe le coach", false],
    ["turn off the coach", false], ["disable the coach", false], ["switch off the coach", false],
  ])("%s → %s", (phrase, on) => {
    expect(spokenCoach(phrase)).toBe(on);
  });

  it.each(["active le coach vocal de mon jeu", "turn on the coach lights", "coach", "le coach", "cache", "montre",
    "active la recherche libre", "turn on the coach for my team", "parle-moi du coach",
    "arrête le coach", "arrete le coach", "stop the coach", "stop coach"])("not a switch: %s", (phrase) => {
    expect(spokenCoach(phrase)).toBeNull();
  });
});
