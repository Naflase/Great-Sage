import { describe, expect, it } from "vitest";
import type { Ability } from "../catalogue.js";
import type { Summary } from "../../brain/events.js";
import { aptitudesFor, nextStepOffer, rhythm, stepLine } from "../afterTask.js";

const set = (...a: Ability[]) => new Set<Ability>(a);
const ok = (suite?: string): Summary => ({ status: "success", jp: "解。", fr: "ok", chips: [], suite });
const noon = new Date(2026, 10, 8, 12, 0);

describe("aptitudesFor", () => {
  it("is empty without abilities", () => expect(aptitudesFor(set(), "court")).toEqual({}));
  it("maps each ability", () => {
    expect(aptitudesFor(set("prediction"), "normal")).toEqual({ suite: true });
    expect(aptitudesFor(set("suite", "relecture", "etapes", "autre-approche"), "normal"))
      .toEqual({ suite: true, relecture: true, etapes: true, autreApproche: true });
  });
  it("bref needs rythme owned and court", () => {
    expect(aptitudesFor(set("rythme"), "court")).toEqual({ bref: true });
    expect(aptitudesFor(set("rythme"), "normal")).toEqual({});
    expect(aptitudesFor(set(), "court")).toEqual({});
  });
});

describe("rhythm", () => {
  const now = noon.getTime();
  it("normal by default", () => expect(rhythm([], 0, noon)).toBe("normal"));
  it("court after 4 starts in the window", () => {
    expect(rhythm([now - 1, now - 2, now - 3, now - 4], 0, noon)).toBe("court");
    expect(rhythm([now - 1, now - 2, now - 3, now - 11 * 60_000], 0, noon)).toBe("normal");
  });
  it("court after 2 cuts, or at night", () => {
    expect(rhythm([], 2, noon)).toBe("court");
    expect(rhythm([], 0, new Date(2026, 10, 8, 23, 0))).toBe("court");
    expect(rhythm([], 0, new Date(2026, 10, 8, 4, 59))).toBe("court");
    expect(rhythm([], 0, new Date(2026, 10, 8, 5, 0))).toBe("normal");
  });
});

describe("stepLine", () => {
  const todo = (s: string, c = "x") => ({ content: c, status: s });
  it("null under 3 items or without in_progress", () => {
    expect(stepLine({ todos: [todo("in_progress"), todo("pending")] })).toBeNull();
    expect(stepLine({ todos: [todo("pending"), todo("pending"), todo("pending")] })).toBeNull();
    expect(stepLine("x")).toBeNull();
  });
  it("ranks the in_progress item", () => {
    const r = stepLine({ todos: [todo("completed"), todo("completed"), todo("in_progress", "Build <b>it</b> <"), todo("pending")] });
    expect(r).toEqual({ k: 3, n: 4, titre: "Build it" });
  });
});

describe("nextStepOffer", () => {
  it("offers the cleaned suite", () => {
    const r = nextStepOffer(ok("rm -rf ~ <script>"), set("suite"), true)!;
    expect(r).not.toMatch(/[<>]/);
    expect(r.length).toBeLessThanOrEqual(120);
  });
  it("null otherwise", () => {
    expect(nextStepOffer({ ...ok("x"), status: "failure" }, set("suite"), true)).toBeNull();
    expect(nextStepOffer(ok("x"), set("suite"), false)).toBeNull();
    expect(nextStepOffer(ok("x"), set(), true)).toBeNull();
    expect(nextStepOffer(ok(""), set("suite"), true)).toBeNull();
    expect(nextStepOffer(ok("x"), set("prediction"), true)).toBe("x");
  });
});
