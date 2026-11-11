import { describe, expect, it } from "vitest";
import { coachWord } from "../coach/words.js";

describe("coachWord: « cache » / « montre » as whole phrases only", () => {
  it.each(["cache", "cache toi", "cache le coach", "masque le coach", "hide", "hide the coach"])("%s hides", (p) => {
    expect(coachWord(p)).toBe("hide");
  });
  it.each(["montre", "montre toi", "montre le coach", "affiche le coach", "show", "show the coach"])("%s shows", (p) => {
    expect(coachWord(p)).toBe("show");
  });
  it("normalised: case, accents, punctuation and hyphens", () => {
    expect(coachWord("Cache-toi !")).toBe("hide");
    expect(coachWord("  Show the coach. ")).toBe("show");
  });
  it.each(["cache cache", "montre moi le code", "", "cache le fichier secret", "montre ta croissance", "show your growth", "hide the file"])(
    "%j is not a coach word", (p) => { expect(coachWord(p)).toBeNull(); });
});
