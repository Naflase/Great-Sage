import { describe, expect, it } from "vitest";
import { afterPlusTard, canPropose, canVerify, mayExplain, onProjectOpen, silentAnnounce, testsPermission, type LearnCtx } from "../learnDecide.js";
import type { LearnProject } from "../learnStore.js";
import { dayKey } from "../journal.js";

const now = new Date(2026, 9, 23, 12).getTime();
const ctx = (patch: Partial<LearnCtx> = {}): LearnCtx => ({ now, output: "voix", auto: true, pauseJusqua: null, extensionVivante: true, fichiersFeuille: 0, ...patch });
const project = (patch: Partial<LearnProject> = {}): LearnProject => ({ mode: "apprendre", annonce: new Date(now).toISOString(), plusTard: 0, dernierPlusTard: null, objectifDemande: null, niveau: null, feuille: null, notions: {}, rayures: [], refusees: [], ...patch });

describe("project activation", () => {
  it("announces an unknown project once, then asks for the goal once with no file patterns", () => {
    expect(onProjectOpen(null, ctx())).toBe("annoncer");
    expect(onProjectOpen(project(), ctx())).toBe("demanderObjectif");
    expect(onProjectOpen(project({ objectifDemande: new Date(now).toISOString() }), ctx())).toBe("rien");
    expect(onProjectOpen(project(), ctx({ fichiersFeuille: 1 }))).toBe("rien");
    expect(onProjectOpen(project({ mode: null }), ctx())).toBe("rien");
  });
  it("respects modes, auto, pause and output without opening a panel in written mode", () => {
    for (const mode of ["direct", "non"] as const) expect(onProjectOpen(project({ mode }), ctx())).toBe("rien");
    expect(onProjectOpen(null, ctx({ auto: false }))).toBe("rien");
    expect(onProjectOpen(null, ctx({ pauseJusqua: now + 1 }))).toBe("rien");
    expect(onProjectOpen(null, ctx({ output: "silence" }))).toBe("attendre");
    expect(onProjectOpen(null, ctx({ output: "ecrit" }))).toBe("rien");
    expect(onProjectOpen(project(), ctx({ output: "ecrit" }))).toBe("rien");
  });
});

describe("deferral", () => {
  it("counts up to the third deferral immutably and records the local day", () => {
    const initial = project();
    let p = initial;
    for (let n = 1; n <= 4; n++) {
      const result = afterPlusTard(p, now);
      expect(result.proposerDesactiver).toBe(n >= 3);
      expect(result.projet.plusTard).toBe(Math.min(n, 3));
      expect(result.projet.dernierPlusTard).toBe(dayKey(new Date(now)));
      p = result.projet;
    }
    expect(initial.plusTard).toBe(0);
    expect(silentAnnounce(project({ mode: null, annonce: null }), now).annonce).toBe(new Date(now).toISOString());
    expect(silentAnnounce(initial, now)).toEqual(afterPlusTard(initial, now).projet);
    expect(canPropose(p, ctx())).toBe("non");
    expect(canPropose(p, ctx({ now: new Date(2026, 9, 24, 12).getTime() }))).toBe("oui");
  });
});

describe("permissions", () => {
  it("gates proposals and only returns a written note when muted", () => {
    for (const mode of [null, "direct", "non"] as const) expect(canPropose(project({ mode }), ctx())).toBe("non");
    expect(canPropose(project(), ctx({ auto: false }))).toBe("non");
    expect(canPropose(project(), ctx({ extensionVivante: false }))).toBe("non");
    expect(canPropose(project(), ctx({ pauseJusqua: now + 1 }))).toBe("non");
    expect(canPropose(project(), ctx({ pauseJusqua: now }))).toBe("oui");
    expect(canPropose(project(), ctx({ output: "ecrit" }))).toBe("note");
    expect(canPropose(project(), ctx({ output: "silence" }))).toBe("attendre");
  });
  it("allows explicit explanations through pause, auto and direct, but never silence or refusal", () => {
    const paused = ctx({ pauseJusqua: now + 1, auto: false });
    expect(mayExplain(project(), paused, false)).toBe(false);
    for (const p of [null, project(), project({ mode: "direct" })]) expect(mayExplain(p, paused, true)).toBe(true);
    expect(mayExplain(project({ mode: "non" }), ctx(), true)).toBe(false);
    expect(mayExplain(project(), ctx({ output: "silence" }), true)).toBe(false);
    expect(mayExplain(project(), ctx({ output: "ecrit" }), true)).toBe(true);
    expect(mayExplain(project(), ctx({ extensionVivante: false }), true)).toBe(false);
    expect(mayExplain(null, ctx(), false)).toBe(false);
    expect(mayExplain(project(), ctx(), false)).toBe(true);
  });
  it("verifies only when automatic learning can run", () => {
    expect(canVerify(project(), ctx())).toBe(true);
    expect(canVerify(project(), ctx({ output: "ecrit" }))).toBe(true);
    expect(canVerify(project(), ctx({ output: "silence" }))).toBe(false);
    expect(canVerify(project(), ctx({ pauseJusqua: now + 1 }))).toBe(false);
    expect(canVerify(project({ mode: "direct" }), ctx())).toBe(false);
    expect(canVerify(project({ mode: "non" }), ctx())).toBe(false);
    expect(canVerify(project(), ctx({ extensionVivante: false }))).toBe(false);
    expect(canVerify(project(), ctx({ auto: false }))).toBe(false);
  });
  it("requires exact project authorization to run tests", () => {
    expect(testsPermission("/p", [])).toBe("confirmer");
    expect(testsPermission("/p", ["/p"])).toBe("auto");
    expect(testsPermission("/p/sub", ["/p"])).toBe("confirmer");
  });
});
