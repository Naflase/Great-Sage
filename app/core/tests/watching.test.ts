import { describe, expect, it } from "vitest";
import { matchGrowthCommand } from "../memory.js";
import { watchingLine } from "../watching.js";

describe("what am I watching", () => {
  it.each(["je regarde quoi sur youtube ?", "Je regarde quoi comme vidéo ?", "je regarde quoi comme vidéo sur YouTube", "Qu'est-ce que je regarde ?", "quelle vidéo je regarde", "c'est quoi cette vidéo ?",
    "c'est quoi le titre de la vidéo", "je regarde quoi là", "What am I watching on YouTube?", "what's this video?", "what video is this"])("%s", (s) => {
    expect(matchGrowthCommand(s)).toEqual({ kind: "video" });
  });
  it.each(["je regarde quoi ce soir", "quoi regarder sur youtube", "conseille-moi une vidéo", "je regarde quoi dans ce fichier", "what should I watch", "c'est quoi cette erreur"])("%s stays a request", (s) => {
    expect(matchGrowthCommand(s)?.kind).not.toBe("video");
  });
  it("says the title on screen and never in the spoken line", () => {
    const l = watchingLine({ kind: "video", titre: "Rust en 100 s", site: "YouTube" });
    expect(l.fr).toContain("Rust en 100 s");
    expect(l.jp).not.toContain("Rust");
  });
});
