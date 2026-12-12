import { norm } from "../core/quick.js";
import { UNSAFE_CHARS } from "../core/typed.js";
import { ROUTE_EXAMPLES } from "./routeExamples.js";
import type { RouteExample } from "./routeExamples.js";
import { guardHit } from "./routeGuard.js";
import type { GuardKind } from "./routeGuard.js";
import { ANCHORS, ROUTE_MAX_CHARS, SIMPLE_INTENTS } from "./routeIntents.js";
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
export const ROUTE_DIMS_MAX = 4096;
export const PREPARE_BATCH = 32;

export type RouteWhy = "simple" | "empty" | "tooLong" | "guard" | "noAnchor" | "timeout" | "embedFailed" | "lowScore" | "ambiguous";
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

/** Embeds every example once (batches of PREPARE_BATCH); null when the config, a vector or the embedder is invalid. Never rejects. */
export async function createRouter(embedder: Embedder, config: RouterConfig, examples: readonly RouteExample[] = ROUTE_EXAMPLES): Promise<Router | null> {
  const { dims } = embedder;
  const { threshold, margin, topK, budgetMs } = config;
  if (!validConfig(config) || !Number.isInteger(dims) || dims < 1 || dims > ROUTE_DIMS_MAX || examples.length === 0) return null;

  const classes = new Map<Intent, Float32Array>();
  try {
    const vectors = new Map<Intent, Float32Array[]>();
    const { signal } = new AbortController();
    for (let from = 0; from < examples.length; from += PREPARE_BATCH) {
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
    for (const [intent, list] of vectors) {
      const block = new Float32Array(list.length * dims);
      list.forEach((v, i) => block.set(v, i * dims));
      classes.set(intent, block);
    }
  } catch {
    return null;
  }

  /** The query's unit vector within the budget, or why there is none. */
  async function embedQuery(text: string): Promise<Float32Array | "timeout" | "embedFailed"> {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<"timeout">((done) => { timer = setTimeout(() => { done("timeout"); abort.abort(); }, budgetMs); });
    try {
      const embedded = await Promise.race([embedder.embed([text], abort.signal), late]);
      return embedded === "timeout" ? embedded : unitVector(embedded.length === 1 ? embedded[0] : null, dims) ?? "embedFailed";
    } catch {
      return "embedFailed";
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    async decide(raw) {
      // Line breaks become spaces first: UNSAFE_CHARS alone would glue « est-il\nsupprime » into one unknown word.
      const text = raw.replace(/\s+/g, " ").replace(UNSAFE_CHARS, "").trim();
      if (!text) return main("empty");
      if (text.length > ROUTE_MAX_CHARS) return main("tooLong");
      const guard = guardHit(text);
      if (guard) return { target: "main", difficulty: "complexe", intent: GUARD_INTENT[guard], score: null, why: "guard", guard };
      const normalized = norm(text);
      const anchored = SIMPLE_INTENTS.filter((intent) => ANCHORS[intent].test(normalized));
      if (anchored.length === 0) return main("noAnchor");

      const query = await embedQuery(text);
      if (typeof query === "string") return main(query);
      const ranked = [...classes].map(([intent, block]) => ({ intent, score: classScore(query, block, topK) })).sort((a, b) => b.score - a.score);
      const best = ranked.find((c): c is { intent: SimpleIntent; score: number } => (anchored as Intent[]).includes(c.intent));
      const rival = ranked.find((c) => c !== best)?.score ?? -1;
      if (!best || best.score < threshold) return main("lowScore", ranked[0].intent, ranked[0].score);
      if (best.score - rival < margin) return main("ambiguous", ranked[0].intent, ranked[0].score);
      return { target: "local", difficulty: "simple", intent: best.intent, score: best.score, why: "simple" };
    },
  };
}
