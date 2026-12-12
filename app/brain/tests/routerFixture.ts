import { HASH_ROUTER_CONFIG, hashEmbedder } from "../hashEmbedder.js";
import { createRouter } from "../router.js";
import type { Embedder, Router, RouterConfig } from "../router.js";
import { ROUTE_EXAMPLES } from "../routeExamples.js";
import { SIMPLE_INTENTS } from "../routeIntents.js";
import type { SimpleIntent } from "../routeIntents.js";

/** Embeds the texts of `table` (missing values are 0); an unknown text rejects. `calls` holds the texts of each call. */
export function tableEmbedder(table: Record<string, number[]>, dims: number): Embedder & { calls: string[][] } {
  const calls: string[][] = [];
  return {
    id: "table", dims, calls,
    async embed(texts) {
      calls.push([...texts]);
      return texts.map((text) => {
        if (!Object.hasOwn(table, text)) throw new Error(`no vector for ${JSON.stringify(text)}`);
        const v = new Float32Array(dims);
        v.set(table[text]);
        return v;
      });
    },
  };
}

type Failure = "throw" | "nan" | "zero" | "dims" | null;

/** `inner`, slowed or broken at will. Set `delayMs` and `fail` once createRouter has resolved: they apply to every later call. */
export function controllable(inner: Embedder): Embedder & { delayMs: number; fail: Failure; lastSignal: AbortSignal | null; queries: number } {
  return {
    id: inner.id, dims: inner.dims, delayMs: 0, fail: null, lastSignal: null, queries: 0,
    async embed(texts, signal) {
      this.queries++;
      this.lastSignal = signal;
      const { delayMs, fail } = this;
      if (delayMs > 0) await new Promise((done) => setTimeout(done, delayMs));
      if (fail === "throw") throw new Error("broken embedder");
      if (fail === "dims") return texts.map(() => new Float32Array(inner.dims + 1).fill(1));
      if (fail !== null) return texts.map(() => new Float32Array(inner.dims).fill(fail === "nan" ? NaN : 0));
      return inner.embed(texts, signal);
    },
  };
}

export const ADVERSARIAL_CONFIG: RouterConfig = { threshold: 0.5, margin: 0.05, topK: 1, budgetMs: 200 };

/** The examples of `intent` and every text that is not an example → e1; every other example → e2 (orthogonal). */
export function adversarialEmbedder(intent: SimpleIntent): Embedder {
  const others = new Set(ROUTE_EXAMPLES.filter((e) => e.intent !== intent).map((e) => e.text));
  return { id: `adversary-${intent}`, dims: 2, embed: async (texts) => texts.map((text) => new Float32Array(others.has(text) ? [0, 1] : [1, 0])) };
}

/** Every router the acceptance test runs; step 3 appends the real embedder. */
export function acceptanceMatrix(): Array<{ name: string; router: Promise<Router | null> }> {
  return [
    { name: "hash", router: createRouter(hashEmbedder(), HASH_ROUTER_CONFIG) },
    ...SIMPLE_INTENTS.map((i) => ({ name: `adversary ${i}`, router: createRouter(adversarialEmbedder(i), ADVERSARIAL_CONFIG) })),
  ];
}
