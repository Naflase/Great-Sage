import { describe, expect, it } from "vitest";
import { EMPTY_JOURNAL, addEntry } from "../journal.js";
import { MOOD_LABELS, moodOf, stageOf, toneLine } from "../persona.js";

const at = (h: number, m = 0) => new Date(2026, 8, 27, h, m);

describe("personality", () => {
  it("matures with growth", () => {
    expect(stageOf(null)).toBe("froid");
    expect(stageOf({ ratio: 0.49, evolved: false })).toBe("froid");
    expect(stageOf({ ratio: 0.5, evolved: false })).toBe("attentif");
    expect(stageOf({ ratio: 1, evolved: true })).toBe("raphael");
  });
  it("gives Claude a tone, never a rule", () => {
    for (const s of ["froid", "attentif", "raphael"] as const) {
      expect(toneLine(s)).toMatch(/^Ton : /);
      expect(toneLine(s)).toContain("ne change ni les faits ni les règles");
    }
  });
});

describe("inner state", () => {
  const task = (issue: "reussie" | "echouee", h: number, projet = "/p") => [{ type: "tache" as const, texte: "x", issue, projet }, at(h)] as const;
  const build = (...xs: Array<readonly [object, Date]>) => xs.reduce((j, [e, d]) => addEntry(j, e as never, d), EMPTY_JOURNAL);

  it("is worried after 2 failures in 2 hours, before anything else", () => {
    const j = build(task("echouee", 10), task("echouee", 11), [{ type: "projet", texte: "/q" }, at(11)]);
    expect(moodOf(j, [], at(11, 30))).toBe("preoccupe");
  });
  it("is curious on a new project or after many new files", () => {
    expect(moodOf(build([{ type: "projet", texte: "/q" }, at(11)]), [], at(11, 30))).toBe("curieux");
    expect(moodOf(EMPTY_JOURNAL, [{ date: at(11).toISOString(), source: "fichiers", points: 25 }], at(11, 30))).toBe("curieux");
  });
  it("is satisfied after 3 successes without failure, otherwise at rest", () => {
    expect(moodOf(build(task("reussie", 10), task("reussie", 10), task("reussie", 11)), [], at(11, 30))).toBe("satisfait");
    expect(moodOf(build(task("echouee", 8), task("echouee", 8)), [], at(11, 30))).toBe("repos"); // older than 2 hours
    expect(MOOD_LABELS.curieux).toBe("curieux");
  });
});
