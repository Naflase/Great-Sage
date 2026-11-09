import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EMPTY_SUGGESTIONS, syncBacklog, MAX_SUGGESTIONS, addSuggestion, markProposed, nextToPropose, observe, setEtat } from "../suggestions.js";
import { loadSuggestions, saveSuggestions } from "../suggestionsStore.js";

const at = (day: number, h = 10) => new Date(2026, 8, day, h);
const s = (cle: string, famille: "reglage" | "projet" | "code" = "reglage") =>
  ({ cle, famille, titre: `titre ${cle}`, detail: "d", action: { type: "confirmation" as const } });

describe("suggestions", () => {
  it("creates a suggestion once per key, and not again within 30 days of a refusal", () => {
    let d = addSuggestion(EMPTY_SUGGESTIONS, s("a"), at(1));
    d = addSuggestion(d, s("a"), at(2));
    expect(d.items).toHaveLength(1);
    expect(d.items[0]).toMatchObject({ cle: "a", etat: "nouvelle" });
    d = setEtat(d, d.items[0].id, "refusee", at(3));
    expect(addSuggestion(d, s("a"), at(20)).items).toHaveLength(1);
    expect(addSuggestion(d, s("a"), at(3 + 31)).items).toHaveLength(2);
  });

  it("proposes by voice at most once a day, and code at most once a week", () => {
    let d = addSuggestion(EMPTY_SUGGESTIONS, s("a"), at(1));
    d = addSuggestion(d, s("b"), at(1));
    d = addSuggestion(d, s("c", "code"), at(1));
    const first = nextToPropose(d, at(1))!;
    expect(first.cle).toBe("a");
    d = markProposed(d, first.id, at(1, 10));
    expect(nextToPropose(d, at(1, 20))).toBeNull(); // same day
    expect(nextToPropose(d, at(2, 11))?.cle).toBe("b");
    d = markProposed(d, nextToPropose(d, at(2, 11))!.id, at(2, 11));
    const code = nextToPropose(d, at(3, 12))!;
    expect(code.cle).toBe("c");
    d = markProposed(d, code.id, at(3, 12));
    d = addSuggestion(d, s("e", "code"), at(4));
    expect(nextToPropose(d, at(5, 12))).toBeNull(); // code: once a week
    expect(nextToPropose(d, at(10, 13))?.cle).toBe("e");
  });

  it("keeps observations for 14 days and at most 100 suggestions", () => {
    let d = observe(EMPTY_SUGGESTIONS, { variante: "de vansage", coupure: true, confirmation: true }, at(1));
    d = observe(d, { variante: "de vansage" }, at(20));
    expect(d.observations.variantes["de vansage"]).toHaveLength(1);
    expect(d.observations.coupures).toHaveLength(0);
    let many = EMPTY_SUGGESTIONS;
    for (let i = 0; i < MAX_SUGGESTIONS + 5; i++) many = addSuggestion(many, s(`k${i}`), at(1));
    expect(many.items).toHaveLength(MAX_SUGGESTIONS);
  });
});

describe("suggestions.json", () => {
  it("saves and loads back, puts an unreadable file aside", () => {
    const p = join(mkdtempSync(join(tmpdir(), "sage-sugg-")), "suggestions.json");
    const d = addSuggestion(EMPTY_SUGGESTIONS, s("a"), at(1));
    saveSuggestions(p, d);
    expect(loadSuggestions(p).data).toEqual(d);
    writeFileSync(p, "{ cassé");
    expect(loadSuggestions(p).warning).toContain("suggestions.json.corrompu-");
  });
  it("keeps the sites of the window by the clock it is given, not the machine's", () => {
    const p = join(mkdtempSync(join(tmpdir(), "sage-sugg-")), "suggestions.json");
    const d = observe(observe(EMPTY_SUGGESTIONS, { site: "old.com" }, at(1)), { site: "github.com" }, at(10));
    saveSuggestions(p, d);
    expect(Object.keys(loadSuggestions(p, at(11)).data.observations.sites ?? {})).toEqual(["old.com", "github.com"]);
    expect(Object.keys(loadSuggestions(p, at(20)).data.observations.sites ?? {})).toEqual(["github.com"]);
  });
});

describe("failed suggestions", () => {
  it("a failed suggestion is not recreated for 7 days, then it may come back", () => {
    const t0 = new Date("2026-09-27T10:00:00Z");
    const s = { cle: "code:backlog:x", famille: "code" as const, titre: "t", detail: "", action: { type: "code" as const, source: "backlog" as const, ligne: "x" } };
    let d = addSuggestion(EMPTY_SUGGESTIONS, s, t0);
    d = setEtat(d, d.items[0].id, "echouee", t0);
    expect(addSuggestion(d, s, new Date("2026-09-27T11:00:00Z")).items).toHaveLength(1);
    expect(addSuggestion(d, s, new Date("2026-10-04T11:00:00Z")).items).toHaveLength(2);
  });
});

describe("backlog sync", () => {
  it("a code suggestion whose line was ticked or removed becomes « faite »", () => {
    const t0 = new Date("2026-09-28T10:00:00Z");
    const code = (ligne: string) => ({ cle: `code:backlog:${ligne}`, famille: "code" as const, titre: `Améliorer mon code : ${ligne}`, detail: "",
      action: { type: "code" as const, source: "backlog" as const, ligne } });
    let d = addSuggestion(EMPTY_SUGGESTIONS, code("ligne a"), t0);
    d = addSuggestion(d, code("ligne b"), t0);
    d = addSuggestion(d, code("ligne c"), t0);
    const backlog = "# Améliorations\n- [x] ligne a\n- [ ] ligne c\n";
    const r = syncBacklog(d, backlog, t0);
    expect(r.items.map((x) => [x.action.type === "code" ? x.action.ligne : "", x.etat])).toEqual([["ligne a", "faite"], ["ligne b", "faite"], ["ligne c", "nouvelle"]]);
    expect(syncBacklog(r, backlog, t0)).toBe(r); // nothing changed: same object
    expect(syncBacklog(d, null, t0)).toBe(d);   // no backlog file: nothing is touched
  });
});
