import { norm } from "../core/quick.js";
import { ROUTE_BUDGET_MS } from "./router.js";
import type { Embedder, RouterConfig } from "./router.js";

export const HASH_DIMS = 256;
export const HASH_ROUTER_CONFIG: RouterConfig = { threshold: 0.9, margin: 0.1, topK: 1, budgetMs: ROUTE_BUDGET_MS };

/** FNV-1a, 32 bits, over the UTF-16 code units. */
function fnv1a(token: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < token.length; i++) h = Math.imul(h ^ token.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** Each word, and each character trigram of the word between spaces. */
function* tokens(text: string): Generator<string> {
  for (const word of norm(text).split(" ").filter(Boolean)) {
    yield word;
    const padded = ` ${word} `;
    for (let i = 0; i + 3 <= padded.length; i++) yield padded.slice(i, i + 3);
  }
}

/** Deterministic lexical embedder for the tests and the fake mode: it knows spelling, not meaning. */
export function hashEmbedder(dims = HASH_DIMS): Embedder {
  return {
    id: `hash-${dims}`, dims,
    async embed(texts, signal) {
      signal.throwIfAborted();
      return texts.map((text) => {
        const vector = new Float32Array(dims);
        for (const token of tokens(text)) {
          const h = fnv1a(token);
          vector[h % dims] += h & 0x80000000 ? -1 : 1;
        }
        return vector;
      });
    },
  };
}
