import { UNSAFE_CHARS } from "../core/typed.js";
import { ROUTE_EXAMPLES } from "./routeExamples.js";
import type { RouteExample } from "./routeExamples.js";
import { simpleForm, warmForms } from "./routeForms.js";
import { guardHit } from "./routeGuard.js";
import type { GuardKind } from "./routeGuard.js";
import { ROUTE_MAX_CHARS } from "./routeIntents.js";
import type { Intent, SimpleIntent } from "./routeIntents.js";

export interface Embedder {
  /** Model and settings; the same id gives the same vectors. */
  readonly id: string;
  readonly dims: number;
  /** One vector per text, in order; may reject; stops when `signal` aborts. */
  embed(texts: readonly string[], signal: AbortSignal): Promise<Float32Array[]>;
}
export interface RouterConfig { threshold: number; margin: number; topK: number; budgetMs: number }

export const ROUTE_BUDGET_MS = 200;
/** Part of the budget the embedder may use: the rest covers a late timer and the scoring, so the whole decision fits. */
const EMBED_SHARE = 0.8;
/** Embedding every example takes seconds at most; past this, the router stays off. */
export const PREPARE_LIMIT_MS = 30_000;
export const ROUTE_DIMS_MAX = 4096;
export const PREPARE_BATCH = 32;

export type RouteWhy = "simple" | "empty" | "tooLong" | "guard" | "noForm" | "timeout" | "embedFailed" | "lowScore" | "ambiguous";
export type RouteDecision =
  | { target: "local"; difficulty: "simple"; intent: SimpleIntent; score: number; why: "simple" }
  | { target: "main"; difficulty: "complexe"; intent: Intent | null; score: number | null; why: Exclude<RouteWhy, "simple">; guard?: GuardKind };

/** The main intent a guard kind stands for. */
export const GUARD_INTENT: Readonly<Record<GuardKind, Intent | null>> = {
  forme: "code", modification: "code", systeme: "code", code: "code", probleme: "code", design: "design", analyse: "analyse", enchainement: null,
};

/** Decides whether the local AI may answer a request. Any doubt goes to the main provider; `decide` never rejects. */
export interface Router { decide(text: string): Promise<RouteDecision> }

const validConfig = (c: RouterConfig): boolean => c.threshold > 0 && c.threshold <= 1 && c.margin > 0 && c.margin < 1
  && Number.isInteger(c.topK) && c.topK >= 1 && c.budgetMs > 0 && c.budgetMs <= ROUTE_BUDGET_MS;

/** A unit copy of `vector`, or null when it cannot be trusted. */
function unitVector(vector: unknown, dims: number): Float32Array | null {
  if (!(vector instanceof Float32Array) || vector.length !== dims) return null;
  const length = Math.hypot(...vector);
  return Number.isFinite(length) && length > 1e-6 ? vector.map((v) => v / length) : null;
}

/** Mean of the `topK` best cosines between a unit query and the unit vectors laid end to end in `block`. */
function classScore(query: Float32Array, block: Float32Array, topK: number): number {
  const cosines: number[] = [];
  for (let at = 0; at < block.length; at += query.length) {
    let dot = 0;
    for (let i = 0; i < query.length; i++) dot += query[i] * block[at + i];
    cosines.push(dot);
  }
  const best = cosines.sort((a, b) => b - a).slice(0, topK);
  return best.reduce((sum, c) => sum + c, 0) / best.length;
}

const main = (why: Exclude<RouteWhy, "simple">, intent: Intent | null = null, score: number | null = null): RouteDecision =>
  ({ target: "main", difficulty: "complexe", intent, score, why });

/** `work`'s result, or "timeout" when it comes after `ms`, even from work that blocked the thread; its signal then aborts. */
async function within<T>(ms: number, work: (signal: AbortSignal) => Promise<T>): Promise<T | "timeout"> {
  const abort = new AbortController();
  const start = performance.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"timeout">((done) => { timer = setTimeout(() => { done("timeout"); abort.abort(); }, ms); });
  try {
    const result = await Promise.race([work(abort.signal), late]);
    return performance.now() - start > ms ? "timeout" : result;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Embeds every example once (batches of PREPARE_BATCH); null when the config, a vector or the embedder is invalid, or past
 * PREPARE_LIMIT_MS. Never rejects.
 */
export async function createRouter(embedder: Embedder, config: RouterConfig, examples: readonly RouteExample[] = ROUTE_EXAMPLES): Promise<Router | null> {
  const { dims } = embedder;
  const { threshold, margin, topK, budgetMs } = config;
  if (!validConfig(config) || !(dims <= ROUTE_DIMS_MAX) || examples.length === 0) return null;

  /** The unit vectors of each class, end to end; null when one cannot be trusted. */
  async function prepare(signal: AbortSignal): Promise<Map<Intent, Float32Array> | null> {
    const vectors = new Map<Intent, Float32Array[]>();
    for (let from = 0; from < examples.length; from += PREPARE_BATCH) {
      signal.throwIfAborted();
      const batch = examples.slice(from, from + PREPARE_BATCH);
      const embedded = await embedder.embed(batch.map((e) => e.text), signal);
      if (embedded.length !== batch.length) return null;
      for (const [i, { intent }] of batch.entries()) {
        const unit = unitVector(embedded[i], dims);
        if (!unit) return null;
        const list = vectors.get(intent);
        if (list) list.push(unit); else vectors.set(intent, [unit]);
      }
    }
    return new Map([...vectors].map(([intent, list]) => {
      const block = new Float32Array(list.length * dims);
      list.forEach((v, i) => block.set(v, i * dims));
      return [intent, block];
    }));
  }
  warmForms();
  const classes = await within(PREPARE_LIMIT_MS, prepare).catch(() => null);
  if (!classes || classes === "timeout") return null;

  /** The query's unit vector within the budget, or why there is none. */
  async function embedQuery(text: string, ms: number): Promise<Float32Array | "timeout" | "embedFailed"> {
    try {
      const embedded = await within(ms, (signal) => embedder.embed([text], signal));
      return embedded === "timeout" ? embedded : unitVector(embedded.length === 1 ? embedded[0] : null, dims) ?? "embedFailed";
    } catch {
      return "embedFailed";
    }
  }

  return {
    async decide(raw) {
      const start = performance.now();
      // typedHeard cuts at 500 characters: far longer is not a request, and cleaning it would take time.
      if (raw.length > 10 * ROUTE_MAX_CHARS) return main("tooLong");
      // Line breaks become spaces first: UNSAFE_CHARS alone would glue « heure\nest-il » into one word.
      const text = raw.replace(/\s+/g, " ").replace(UNSAFE_CHARS, "").trim();
      if (!text) return main("empty");
      if (text.length > ROUTE_MAX_CHARS) return main("tooLong");
      const guard = guardHit(text);
      if (guard) return { target: "main", difficulty: "complexe", intent: GUARD_INTENT[guard], score: null, why: "guard", guard };
      const simple = simpleForm(text);
      if (!simple) return main("noForm");

      const query = await embedQuery(text, budgetMs * EMBED_SHARE - (performance.now() - start));
      if (typeof query === "string") return main(query);
      const ranked = [...classes].map(([intent, block]) => ({ intent, score: classScore(query, block, topK) })).sort((a, b) => b.score - a.score);
      const score = ranked.find((c) => c.intent === simple)?.score ?? -1;
      const rival = ranked.find((c) => c.intent !== simple)?.score ?? -1;
      if (score < threshold) return main("lowScore", ranked[0].intent, ranked[0].score);
      if (score - rival < margin) return main("ambiguous", ranked[0].intent, ranked[0].score);
      return { target: "local", difficulty: "simple", intent: simple, score, why: "simple" };
    },
  };
}
