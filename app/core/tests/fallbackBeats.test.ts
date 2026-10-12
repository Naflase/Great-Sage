import { describe, expect, it } from "vitest";
import type { Beat } from "../beats.js";
import { EMPTY_WORK } from "../work.js";
import { FallbackGate, HookRecency, fallbackBeat, fallbackPath, watchable } from "../fallbackBeats.js";

const P = "/Users/u/proj";
const T = Date.parse("2026-10-12T10:00:00Z");
const hook = (time: number, editor = "claude-code"): Beat => ({ time, project: P, file: "src/a.ts", language: "typescript", branch: null, isWrite: true, editor, acteur: "agent" });

describe("fallback beats (fix batch)", () => {
  it("watchable deduplicates the list, keeping the first position", () => {
    const w = { ...EMPTY_WORK, battements: [hook(T), { ...hook(T), project: "/Users/u/b" }] };
    expect(watchable([P, "/Users/u/b", P, "/Users/u/b"], w)).toEqual([P, "/Users/u/b"]);
  });
});

describe("fallback beats", () => {
  it("ignores tool folders, protected files and unknown languages", () => {
    for (const rel of [".git/index", "node_modules/x/i.js", "dist/a.js", "a/__pycache__/b.py", ".env", "keys/id_rsa", "Makefile"]) expect(fallbackPath(rel), rel).toBe(false);
    expect(fallbackPath("src/a.ts")).toBe(true);
  });
  it("attributes to the hook's agent under 60 s, to the human from 60 s", () => {
    const r = new HookRecency();
    r.note([hook(T)]);
    expect(fallbackBeat(P, "src/b.ts", T + 59_999, r)).toMatchObject({ editor: "claude-code", acteur: "agent", isWrite: true, language: "typescript" });
    const human = fallbackBeat(P, "src/b.ts", T + 60_000, r)!;
    expect(human.editor).toBe("fichiers");
    expect(human.acteur).toBeUndefined();
  });
  it("the agent window runs from the hook beat, never from a fallback beat", () => {
    const r = new HookRecency();
    r.note([hook(T)]);
    expect(fallbackBeat(P, "src/b.ts", T + 50_000, r)!.editor).toBe("claude-code");
    // the watcher never notes its own beats (T14, « never feeds its own beats back »): 100 s after the hook, the human again
    expect(fallbackBeat(P, "src/c.ts", T + 100_000, r)!.editor).toBe("fichiers");
  });
  it("ignores human beats and other projects in the recency", () => {
    const r = new HookRecency();
    const { acteur: _a, ...humanBeat } = hook(T);
    r.note([{ ...humanBeat, editor: "vscode" }, { ...hook(T), project: "/Users/u/autre" }]);
    expect(fallbackBeat(P, "src/b.ts", T + 1_000, r)!.editor).toBe("fichiers");
  });
  it("caps a burst of 10 000 events at 30 per minute and one per file per 10 s", () => {
    const g = new FallbackGate();
    let kept = 0;
    for (let i = 0; i < 10_000; i++) if (g.accept(P, `src/f${i}.ts`, T + i / 10)) kept++;
    expect(kept).toBe(30);
    const h = new FallbackGate();
    expect([h.accept(P, "a.ts", T), h.accept(P, "a.ts", T + 9_999), h.accept(P, "a.ts", T + 10_000)]).toEqual([true, false, true]);
    expect(h.accept(P, "a.ts", T + 70_000)).toBe(true);
  });
  it("watches only projects already known from beats", () => {
    const w = { ...EMPTY_WORK, battements: [hook(T)], anciens: { "2026-09-01": { total: 1, langages: {}, projets: { "/Users/u/ancien": 1 } } } };
    expect(watchable([P, "/Users/u/ancien", "/Users/u/inconnu"], w)).toEqual([P, "/Users/u/ancien"]);
  });
});

describe("fallback beats, hardening", () => {
  it("ignores tool folders whatever their case", () => {
    expect(fallbackPath("Node_Modules/x/i.js")).toBe(false);
    expect(fallbackPath("DIST/a.js")).toBe(false);
  });
  it("clamps a future hook time to the reception time and prunes old entries", () => {
    const r = new HookRecency();
    r.note([hook(T + 120_000)], T);
    expect(r.get(P)!.time).toBe(T);
    expect(fallbackBeat(P, "src/b.ts", T + 60_000, r)!.editor).toBe("fichiers");
    r.note([], T + 61_000);
    expect(r.get(P)).toBeUndefined();
  });
  it("resets the gate window when the clock goes backwards", () => {
    const g = new FallbackGate(2);
    expect([g.accept(P, "a.ts", T), g.accept(P, "b.ts", T)]).toEqual([true, true]);
    expect(g.accept(P, "c.ts", T + 1)).toBe(false);
    expect(g.accept(P, "c.ts", T - 3_600_000)).toBe(true);
  });
});
