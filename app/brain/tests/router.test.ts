import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRouter, GUARD_INTENT, PREPARE_BATCH, ROUTE_BUDGET_MS, ROUTE_DIMS_MAX } from "../router.js";
import type { Embedder, Router, RouterConfig } from "../router.js";
import type { RouteExample } from "../routeExamples.js";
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

  it("an unanchored intent still competes", async () => {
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

  it("guard, anchors and length come before the model", async () => {
    const embedder = tableEmbedder(AXES, 5);
    const router = await routerOf(embedder);
    const before = embedder.calls.length;
    expect(await router.decide("éteins le wifi")).toEqual({ target: "main", difficulty: "complexe", intent: "code", score: null, why: "guard", guard: "systeme" });
    for (const text of ["raconte-moi une blague", "🙂"]) expect(await router.decide(text), text).toMatchObject({ target: "main", why: "noAnchor", score: null });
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
    const router = await routerOf(tableEmbedder(AXES, 5));
    for (const text of [`${HEURE}\nvire la date`, `${HEURE}\rrm docs`, `${HEURE} fix it`]) expect(await router.decide(text), text).toMatchObject({ why: "guard" });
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

  it("the budget holds", async () => {
    const embedder = controllable(tableEmbedder({ ...AXES, [HEURE]: [1] }, 5));
    const router = await routerOf(embedder);
    vi.useFakeTimers();
    embedder.delayMs = 500;
    const decision = router.decide(HEURE);
    await vi.advanceTimersByTimeAsync(200);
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

  it("createRouter refuses what it cannot trust", async () => {
    const good = tableEmbedder(AXES, 5);
    const returning = (vector: () => Float32Array): Embedder => ({ id: "x", dims: 5, embed: async (texts) => texts.map(vector) });
    const refused: Array<[string, Embedder, Partial<RouterConfig>]> = [
      ["length", returning(() => new Float32Array(4).fill(1)), {}],
      ["NaN", returning(() => new Float32Array(5).fill(NaN)), {}],
      ["zero", returning(() => new Float32Array(5)), {}],
      ["not a Float32Array", returning(() => [1, 0, 0, 0, 0] as unknown as Float32Array), {}],
      ["too few vectors", { id: "x", dims: 5, embed: async () => [new Float32Array(5).fill(1)] }, {}],
      ["rejects", { id: "x", dims: 5, embed: async () => { throw new Error("no model"); } }, {}],
      ["throws", { id: "x", dims: 5, embed: () => { throw new Error("no model"); } }, {}],
      ...[0, 1.5, 5000, NaN].map((dims): [string, Embedder, Partial<RouterConfig>] => [`dims ${dims}`, { ...good, dims }, {}]),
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
    for (const file of ["router.ts", "routeGuard.ts", "routeIntents.ts"]) {
      expect(readFileSync(new URL(`../${file}`, import.meta.url), "utf8"), file).not.toContain("console.");
    }
  });
});
