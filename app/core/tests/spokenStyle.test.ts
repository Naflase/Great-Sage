import { describe, expect, it } from "vitest";
import { matchGrowthCommand } from "../memory.js";
import { AFFICHAGES, isScene, nextAffichage } from "../outputMode.js";

describe("the style of the big scene", () => {
  it.each([["style cinéma", "cinema"], ["Style classique.", "scene"], ["mets le style plaque", "plaque"], ["affichage discret", "discret"], ["passe en style cinéma", "cinema"], ["cinema style", "cinema"],
    ["use the classic style", "scene"], ["display plate", "plaque"]])("%s", (said, style) => { expect(matchGrowthCommand(said)).toEqual({ kind: "style", style }); });
  it.each(["style", "corrige le style du bouton", "style css", "affichage de la page", "un film au style cinéma", "ajoute un style classique à la carte"])("%s stays a request", (said) => {
    expect(matchGrowthCommand(said)?.kind).not.toBe("style");
  });
  it("the menu goes round them all; only the card is not the scene", () => {
    let v = AFFICHAGES[0] as (typeof AFFICHAGES)[number];
    const seen = AFFICHAGES.map(() => (v = nextAffichage(v)));
    expect(new Set(seen).size).toBe(AFFICHAGES.length);
    expect(AFFICHAGES.filter((a) => !isScene(a))).toEqual(["discret"]);
    expect(isScene(undefined)).toBe(false);
  });
});
