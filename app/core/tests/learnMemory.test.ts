import { describe, expect, it } from "vitest";
import type { LearnData, LearnProject, NotionState } from "../learnStore.js";
import { markSeen, markReview, markUnderstood, pickReview, reviewOffered, notionLabel, summary } from "../learnMemory.js";

const at = (day: number, hour = 10) => new Date(2026, 9, day, hour);
const project = (notions: Record<string, NotionState> = {}): LearnProject => ({
  mode: null, annonce: null, plusTard: 0, dernierPlusTard: null, objectifDemande: null,
  niveau: null, feuille: null, notions, rayures: [], refusees: [],
});
const data = (p: LearnProject): LearnData => ({ version: 1, projets: { demo: p }, revue: { jour: null } });

describe("learn memory", () => {
  it("tracks seen, review and understood without mutating the project", () => {
    const p = project({ loops: { etat: "pas_vue", vue: null, revoir: null } });
    const seen = markSeen(p, ["loops"], at(22));
    expect(seen.notions.loops).toEqual({ etat: "vue", vue: at(22).toISOString(), revoir: null });
    const review = markReview(seen, ["loops"], at(23));
    expect(review.notions.loops).toEqual({ etat: "a_revoir", vue: at(22).toISOString(), revoir: at(23).toISOString() });
    expect(markSeen(review, ["loops"], at(24)).notions.loops.etat).toBe("a_revoir");
    expect(markUnderstood(review, ["loops"], at(24)).notions.loops).toEqual({ etat: "vue", vue: at(24).toISOString(), revoir: null });
    expect(p.notions.loops.etat).toBe("pas_vue");
  });

  it("cleans ids, rejects hostile ids and stores only state and dates", () => {
    const p = markReview(project(), [" Codes HTTP ", "constructor", "<code>", "codes-http"], at(22));
    expect(p.notions).toEqual({ "codes-http": { etat: "a_revoir", vue: null, revoir: at(22).toISOString() } });
    expect(notionLabel("codes-http")).toBe("codes http");
    expect(notionLabel("<code>")).toBe("");
  });

  it("offers only cached reviews from an earlier ritual day, once a day", () => {
    const d = data(markReview(project(), ["loops"], at(22)));
    expect(pickReview(d, () => true, +at(22))).toBeNull();
    expect(pickReview(d, () => true, +at(23))).toEqual({ projet: "demo", notion: "loops" });
    expect(pickReview(d, () => false, +at(23))).toBeNull();
    const offered = reviewOffered(d, +at(23));
    expect(pickReview(offered, () => true, +at(23))).toBeNull();
    expect(d.revue.jour).toBeNull();
  });

  it("selects the oldest eligible review across projects", () => {
    const d = data(markReview(project(), ["newer"], at(22)));
    d.projets.other = markReview(project(), ["older"], at(21));
    expect(pickReview(d, () => true, +at(23))).toEqual({ projet: "other", notion: "older" });
  });

  it("starts a new review day at five in local time", () => {
    const d = data(markReview(project(), ["loops"], at(22, 6)));
    expect(pickReview(d, () => true, +at(23, 4))).toBeNull();
    expect(pickReview(d, () => true, +at(23, 5))).toEqual({ projet: "demo", notion: "loops" });
    expect(pickReview(reviewOffered(d, +at(23, 4)), () => true, +at(23, 5))).not.toBeNull();
  });

  it("evicts the oldest seen notion but never a review", () => {
    let p = markReview(project(), ["weak"], at(20));
    p = markSeen(p, ["oldest"], at(21));
    p = markSeen(p, Array.from({ length: 98 }, (_, i) => `n-${i}`), at(22));
    p = markSeen(p, ["new"], at(23));
    expect(Object.keys(p.notions)).toHaveLength(100);
    expect(p.notions.oldest).toBeUndefined();
    expect(p.notions.weak.etat).toBe("a_revoir");
  });

  it("keeps the bound when every notion needs review", () => {
    const p = markReview(project(), Array.from({ length: 101 }, (_, i) => `n-${i}`), at(22));
    expect(Object.keys(p.notions)).toHaveLength(100);
    expect(p.notions["n-0"].etat).toBe("a_revoir");
  });

  it("groups ids for the memory screen", () => {
    const p = project({ unseen: { etat: "pas_vue", vue: null, revoir: null } });
    const updated = markReview(markSeen(p, ["seen"], at(22)), ["weak"], at(22));
    expect(summary(updated)).toEqual({ vues: ["seen"], aRevoir: ["weak"], pasVues: ["unseen"] });
  });
});
