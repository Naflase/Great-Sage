import { describe, expect, it } from "vitest";
import { matchGrowthCommand } from "../memory.js";

describe("matchGrowthCommand in English", () => {
  it.each([
    ["Please remember that I work in TypeScript.", { kind: "retiens", texte: "I work in TypeScript" }],
    ["Memorize that I work in TypeScript", { kind: "retiens", texte: "I work in TypeScript" }],
    ["Remember: I work in TypeScript", { kind: "retiens", texte: "I work in TypeScript" }],
    ["please forget that I work in TypeScript", { kind: "oublie", texte: "I work in TypeScript" }],
    ["forget what I told you about my city", { kind: "oublie", texte: "my city" }],
    ["forget that", { kind: "oublieCa" }],
    ["what do you know about me?", { kind: "sais" }],
    ["what have you learned about this project", { kind: "projetSais" }],
    ["add Spotify to my shortcuts", { kind: "ajouteApp", name: "Spotify" }],
    ["add the site Netflix to my shortcuts.", { kind: "ajouteSite", name: "Netflix" }],
    ["show your growth", { kind: "croissance" }],
    ["where are you at with your growth?", { kind: "croissance" }],
    ["improve yourself", { kind: "ameliore" }],
    ["open the menu", { kind: "menu" }],
    ["evolve now", { kind: "evolution" }],
    ["what time is it?", { kind: "heure" }],
    ["reload yourself", { kind: "recharge" }],
    ["new conversation", { kind: "nouvelle" }],
    ["let's change the subject", { kind: "nouvelle" }],
    ["tell me about your week", { kind: "vecu", periode: "semaine" }],
    ["what did you experience yesterday", { kind: "vecu", periode: "hier" }],
  ])("%s", (phrase, expected) => {
    expect(matchGrowthCommand(phrase)).toEqual(expected);
  });

  it("leaves ordinary requests to the brain", () => {
    for (const p of ["remember the milk", "remember that bug in the parser", "remember that function we wrote yesterday? refactor it",
      "please remember that function we wrote yesterday? refactor it", "forget that file", "forget that I work in TypeScript"]) expect(matchGrowthCommand(p), p).toBeNull();
    expect(matchGrowthCommand("fix the failing tests")).toBeNull();
  });
});
