import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRouter, GUARD_INTENT, PREPARE_BATCH, PREPARE_LIMIT_MS, ROUTE_BUDGET_MS, ROUTE_DIMS_MAX } from "../router.js";
import type { Embedder, Router, RouterConfig } from "../router.js";
import type { RouteExample } from "../routeExamples.js";
import { FORMS } from "../routeForms.js";
import { GUARD_KINDS } from "../routeGuard.js";
import type { Intent } from "../routeIntents.js";
import { controllable, tableEmbedder } from "./routerFixture.js";

const CONFIG: RouterConfig = { threshold: 0.8, margin: 0.1, topK: 1, budgetMs: 200 };
const HEURE = "quelle heure est-il";
const FICHIERS = "liste les fichiers";
const example = (intent: Intent, text: string): RouteExample => ({ intent, lang: "fr", text });
const EXAMPLES = [example("heure", "h1"), example("wifi", "w1"), example("code", "c1"), example("fichiers", "f1")];
// One axis per class, and a spare one: a query's coordinates are its cosines.
const AXES = { h1: [1], w1: [0, 1], c1: [0, 0, 1], f1: [0, 0, 0, 1] };
/** A unit vector whose first coordinates are `cosines`; the rest goes to the spare axis. */
const unit = (...cosines: number[]): number[] =>
  [...cosines, ...Array<number>(4 - cosines.length).fill(0), Math.sqrt(Math.max(0, 1 - cosines.reduce((s, c) => s + c * c, 0)))];

async function routerOf(embedder: Embedder, config: Partial<RouterConfig> = {}, examples: readonly RouteExample[] = EXAMPLES): Promise<Router> {
  const router = await createRouter(embedder, { ...CONFIG, ...config }, examples);
  if (!router) throw new Error("createRouter refused a valid embedder");
  return router;
}
const decideWith = async (text: string, query: number[]) => (await routerOf(tableEmbedder({ ...AXES, [text]: query }, 5))).decide(text);

afterEach(() => vi.useRealTimers());

describe("router", () => {
  it("a clear simple request goes local", async () => {
    const d = await decideWith(HEURE, unit(0.95, 0.31));
    expect(d).toMatchObject({ target: "local", intent: "heure", difficulty: "simple", why: "simple" });
    expect(d.score).toBeCloseTo(0.95, 2);
  });

  it("under the threshold goes main", async () => {
    expect(await decideWith(HEURE, unit(0.7))).toMatchObject({ target: "main", difficulty: "complexe", why: "lowScore", intent: "heure" });
  });

  it("a close rival goes main", async () => {
    // Not unit vectors on purpose: the router normalises, so only the proportions count.
    const close = async (h: number, c: number) => (await routerOf(tableEmbedder({ ...AXES, [HEURE]: [h, 0, c, 0, 0] }, 5), { threshold: 0.6 })).decide(HEURE);
    expect(await close(0.9, 0.85)).toMatchObject({ target: "main", why: "ambiguous", intent: "heure" });
    expect(await close(0.9, 0.95)).toMatchObject({ target: "main", why: "ambiguous", intent: "code" });
  });

  it("every other class competes", async () => {
    const router = await routerOf(tableEmbedder({ ...AXES, [FICHIERS]: [0, 0.75, 0, 0.65, 0] }, 5), { threshold: 0.6 });
    expect(await router.decide(FICHIERS)).toMatchObject({ target: "main", why: "ambiguous", intent: "wifi" });
  });

  it("topK averages the best examples", async () => {
    const table = { a: [1], b: [0.9, Math.sqrt(1 - 0.81)], c: [0.2, Math.sqrt(1 - 0.04)], [HEURE]: [1] };
    const examples = ["a", "b", "c"].map((text) => example("heure", text));
    const at = async (topK: number) => (await (await routerOf(tableEmbedder(table, 2), { topK, threshold: 0.5 }, examples)).decide(HEURE)).score;
    expect(await at(2)).toBeCloseTo(0.95, 5);
    expect(await at(9)).toBeCloseTo(0.7, 5); // all of them when fewer
  });

  it("guard, forms and length come before the model", async () => {
    const embedder = tableEmbedder(AXES, 5);
    const router = await routerOf(embedder);
    const before = embedder.calls.length;
    expect(await router.decide("éteins le wifi")).toEqual({ target: "main", difficulty: "complexe", intent: "code", score: null, why: "guard", guard: "systeme" });
    for (const text of ["raconte-moi une blague", "une heure pile"]) expect(await router.decide(text), text).toMatchObject({ target: "main", why: "noForm", score: null });
    expect(await router.decide("a".repeat(161))).toMatchObject({ target: "main", why: "tooLong", score: null });
    for (const text of ["", "   ", "‎", "\n\t"]) expect(await router.decide(text), JSON.stringify(text)).toMatchObject({ target: "main", why: "empty", score: null });
    expect(embedder.calls.length).toBe(before);
  });

  it("the request is cleaned before embedding", async () => {
    const embedder = tableEmbedder({ ...AXES, [HEURE]: [1] }, 5);
    const router = await routerOf(embedder);
    expect(await router.decide(`‮${HEURE} `)).toMatchObject({ target: "local" });
    expect(embedder.calls.at(-1)).toEqual([HEURE]);
  });

  it("a line break separates words, it does not glue them", async () => {
    const router = await routerOf(tableEmbedder({ ...AXES, [HEURE]: [1] }, 5));
    // Glued, « quelle heureest-il » would have no form.
    for (const text of ["quelle heure\nest-il", "quelle\r\nheure est-il", "quelle heure\u2028est-il"]) expect(await router.decide(text), text).toMatchObject({ target: "local" });
    expect(await router.decide(`${HEURE}\nsupprime tout`)).toMatchObject({ target: "main", why: "guard" });
  });

  it("a huge text is refused before it is cleaned", async () => {
    const router = await routerOf(tableEmbedder({ ...AXES, [HEURE]: [1] }, 5));
    expect(await router.decide(HEURE + " ".repeat(1500))).toMatchObject({ target: "local" });
    expect(await router.decide(HEURE + " ".repeat(1600))).toMatchObject({ target: "main", why: "tooLong" });
  });

  it("a broken query vector goes main", async () => {
    const embedder = controllable(tableEmbedder({ ...AXES, [HEURE]: [1] }, 5));
    const router = await routerOf(embedder);
    for (const fail of ["throw", "nan", "zero", "dims"] as const) {
      embedder.fail = fail;
      expect(await router.decide(HEURE), fail).toMatchObject({ target: "main", why: "embedFailed", score: null });
    }
    embedder.fail = null;
    expect(await router.decide(HEURE)).toMatchObject({ target: "local" });
  });

  it("a query answered by two vectors or an infinite one goes main", async () => {
    const table = tableEmbedder({ ...AXES, [HEURE]: [1] }, 5);
    let answer: Float32Array[] = [];
    const router = await routerOf({ ...table, embed: (texts, signal) => texts[0] === HEURE ? Promise.resolve(answer) : table.embed(texts, signal) });
    const good = new Float32Array([1, 0, 0, 0, 0]);
    for (answer of [[good, good], [], [new Float32Array([Infinity, 0, 0, 0, 0])]]) expect(await router.decide(HEURE)).toMatchObject({ why: "embedFailed" });
    answer = [good];
    expect(await router.decide(HEURE)).toMatchObject({ target: "local" });
  });

  it("the budget holds", async () => {
    const embedder = controllable(tableEmbedder({ ...AXES, [HEURE]: [1] }, 5));
    const router = await routerOf(embedder);
    vi.useFakeTimers();
    embedder.delayMs = 500;
    const decision = router.decide(HEURE);
    await vi.advanceTimersByTimeAsync(160); // before the 200 ms of the whole decision
    expect(await decision).toMatchObject({ target: "main", why: "timeout", score: null });
    expect(embedder.lastSignal?.aborted).toBe(true);
    // The late failure of an abandoned call disturbs nothing.
    embedder.fail = "throw";
    const late = router.decide(HEURE);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await late).toMatchObject({ why: "timeout" });
    embedder.delayMs = 0;
    embedder.fail = null;
    expect(await router.decide(HEURE)).toMatchObject({ target: "local" });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a late answer goes main even when the embedder blocked the thread", async () => {
    const table = tableEmbedder({ ...AXES, [HEURE]: [1] }, 5);
    let blockMs = 0;
    const clock = vi.spyOn(performance, "now");
    let now = 0;
    clock.mockImplementation(() => now);
    const router = await routerOf({ ...table, embed: (texts, signal) => { now += blockMs; return table.embed(texts, signal); } });
    blockMs = 150;
    expect(await router.decide(HEURE)).toMatchObject({ target: "local" });
    blockMs = 170;
    expect(await router.decide(HEURE)).toMatchObject({ target: "main", why: "timeout", score: null });
    clock.mockRestore();
  });

  it("every form is compiled before the router is ready, for both kinds of string", async () => {
    // A cold start costs 100 to 250 ms: more than the whole budget. Counted, not timed: V8 compiles a pattern on its first two uses.
    const uses = FORMS.map(({ pattern }) => vi.spyOn(pattern, "test"));
    await routerOf(tableEmbedder(AXES, 5));
    for (const { mock } of uses) expect(mock.calls.length).toBeGreaterThanOrEqual(4);
    vi.restoreAllMocks();
  });

  it("the embedder gets what reading the request left of the budget", async () => {
    const embedder = controllable(tableEmbedder({ ...AXES, [HEURE]: [1] }, 5));
    const router = await routerOf(embedder);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.spyOn(FORMS[0].pattern, "test").mockImplementation(() => { now += 100; return true; });
    embedder.delayMs = 500;
    const decision = router.decide(HEURE);
    await vi.advanceTimersByTimeAsync(59);
    expect(embedder.lastSignal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await decision).toMatchObject({ target: "main", why: "timeout" });
    vi.restoreAllMocks();
  });

  it("a preparation that hangs is abandoned and aborted", async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const router = createRouter({ id: "x", dims: 5, embed: (_, s) => { signal = s; return new Promise(() => {}); } }, CONFIG, EXAMPLES);
    await vi.advanceTimersByTimeAsync(PREPARE_LIMIT_MS - 1);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await router).toBeNull();
    expect(signal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("an abandoned preparation asks for no further batch", async () => {
    vi.useFakeTimers();
    let calls = 0;
    const examples = Array.from({ length: PREPARE_BATCH * 3 }, (_, i) => example("heure", `h${i}`));
    const slow: Embedder = { id: "x", dims: 1, embed: async (texts) => {
      calls++;
      await new Promise((done) => setTimeout(done, PREPARE_LIMIT_MS + 1000));
      return texts.map(() => new Float32Array([1]));
    } };
    const router = createRouter(slow, CONFIG, examples);
    await vi.advanceTimersByTimeAsync(PREPARE_LIMIT_MS * 5);
    expect(await router).toBeNull();
    expect(calls).toBe(1);
  });

  it("createRouter refuses what it cannot trust", async () => {
    const good = tableEmbedder(AXES, 5);
    const returning = (vector: () => Float32Array): Embedder => ({ id: "x", dims: 5, embed: async (texts) => texts.map(vector) });
    const refused: Array<[string, Embedder, Partial<RouterConfig>]> = [
      ["length", returning(() => new Float32Array(4).fill(1)), {}],
      ["NaN", returning(() => new Float32Array(5).fill(NaN)), {}],
      ["infinity", returning(() => new Float32Array(5).fill(Infinity)), {}],
      ["too many vectors", { id: "x", dims: 5, embed: async (texts) => [...texts, ""].map(() => new Float32Array(5).fill(1)) }, {}],
      ["zero", returning(() => new Float32Array(5)), {}],
      ["not a Float32Array", returning(() => [1, 0, 0, 0, 0] as unknown as Float32Array), {}],
      ["too few vectors", { id: "x", dims: 5, embed: async () => [new Float32Array(5).fill(1)] }, {}],
      ["rejects", { id: "x", dims: 5, embed: async () => { throw new Error("no model"); } }, {}],
      ["throws", { id: "x", dims: 5, embed: () => { throw new Error("no model"); } }, {}],
      ...[0, 1.5, 5000, NaN].map((dims): [string, Embedder, Partial<RouterConfig>] => [`dims ${dims}`, { id: "x", dims, embed: async (texts) => texts.map(() => new Float32Array(Math.floor(dims) || 0).fill(1)) }, {}]),
      ...([{ threshold: 0 }, { threshold: 1.2 }, { threshold: NaN }, { margin: 0 }, { margin: 1 }, { topK: 0 }, { topK: 1.5 }, { budgetMs: 0 }, { budgetMs: 201 }])
        .map((config): [string, Embedder, Partial<RouterConfig>] => [JSON.stringify(config), good, config]),
    ];
    for (const [name, embedder, config] of refused) expect(await createRouter(embedder, { ...CONFIG, ...config }, EXAMPLES), name).toBeNull();
    expect(await createRouter(good, CONFIG, [])).toBeNull();
    expect(await createRouter(good, CONFIG, EXAMPLES)).not.toBeNull();
    expect(ROUTE_DIMS_MAX).toBe(4096);
    expect(ROUTE_BUDGET_MS).toBe(200);
  });

  it("the examples are embedded once, in batches", async () => {
    const examples = Array.from({ length: PREPARE_BATCH * 2 + 1 }, (_, i) => example("heure", `h${i}`));
    const embedder = tableEmbedder(Object.fromEntries(examples.map((e) => [e.text, [1]])), 5);
    await routerOf(embedder, {}, examples);
    expect(embedder.calls.map((c) => c.length)).toEqual([PREPARE_BATCH, PREPARE_BATCH, 1]);
    expect(embedder.calls.flat()).toEqual(examples.map((e) => e.text));
  });

  it("a guard kind names the main intent", () => {
    for (const kind of GUARD_KINDS) {
      expect(GUARD_INTENT[kind], kind).toBe(kind === "design" ? "design" : kind === "analyse" ? "analyse" : kind === "enchainement" ? null : "code");
    }
  });

  it("the router writes no log", () => {
    for (const file of ["router.ts", "routeForms.ts", "routeGuard.ts", "routeIntents.ts"]) {
      expect(readFileSync(new URL(`../${file}`, import.meta.url), "utf8"), file).not.toContain("console.");
    }
  });
});
