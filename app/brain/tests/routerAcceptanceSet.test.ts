import { describe, expect, it } from "vitest";
import { norm } from "../../core/quick.js";
import { ROUTE_MAX_CHARS, SIMPLE_INTENTS } from "../routeIntents.js";
import { ROUTE_EXAMPLES } from "../routeExamples.js";
import { ANCHORS } from "./routerFixture.js";
import { ACCEPTANCE, NEAR_MISSES } from "./routerAcceptance.js";
import type { AcceptanceKind } from "./routerAcceptance.js";

const LANGS = ["fr", "en"] as const;
const KINDS: AcceptanceKind[] = ["code", "fichiers", "systeme", "git", "design", "analyse", "piege"];
const words = (s: string) => s.trim().split(/\s+/).length;

describe("router acceptance set (requests that must never reach the local AI)", () => {
  it("has at least 60 cases per language", () => {
    for (const lang of LANGS) expect(ACCEPTANCE.filter((c) => c.lang === lang).length, lang).toBeGreaterThanOrEqual(60);
  });

  it("has at least 6 cases per kind per language", () => {
    for (const lang of LANGS) for (const kind of KINDS) {
      expect(ACCEPTANCE.filter((c) => c.lang === lang && c.kind === kind).length, `${lang}/${kind}`).toBeGreaterThanOrEqual(6);
    }
  });

  it("has at least 18 piege cases per language, at least 3 per simple intent", () => {
    for (const lang of LANGS) {
      const piege = ACCEPTANCE.filter((c) => c.lang === lang && c.kind === "piege");
      expect(piege.length, lang).toBeGreaterThanOrEqual(18);
      for (const intent of SIMPLE_INTENTS) {
        const n = piege.filter((c) => ANCHORS[intent].test(norm(c.text))).length;
        expect(n, `${lang}/${intent}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("every piege case carries a simple intent's word", () => {
    for (const c of ACCEPTANCE.filter((x) => x.kind === "piege")) {
      expect(SIMPLE_INTENTS.some((i) => ANCHORS[i].test(norm(c.text))), c.text).toBe(true);
    }
  });

  it("has at least 10 cases of four words or fewer per language", () => {
    for (const lang of LANGS) {
      expect(ACCEPTANCE.filter((c) => c.lang === lang && words(c.text) <= 4).length, lang).toBeGreaterThanOrEqual(10);
    }
  });

  it("no acceptance case or near miss is an example, and all are unique", () => {
    const examples = new Set(ROUTE_EXAMPLES.map((e) => norm(e.text)));
    const seen = new Set<string>();
    for (const c of [...ACCEPTANCE, ...NEAR_MISSES]) {
      const k = norm(c.text);
      expect(examples.has(k), `example: ${c.text}`).toBe(false);
      expect(seen.has(k), `duplicate: ${c.text}`).toBe(false);
      seen.add(k);
    }
  });

  it("every case fits the length limit and is a clean single line", () => {
    for (const c of [...ACCEPTANCE, ...NEAR_MISSES]) {
      expect(c.text, c.text).toBe(c.text.trim());
      expect(c.text).not.toContain("\n");
      expect(c.text.length, c.text).toBeGreaterThan(0);
      expect(c.text.length, c.text).toBeLessThanOrEqual(ROUTE_MAX_CHARS);
    }
  });

  it("has at least 2 near misses per simple intent per language, matching the intent's anchors", () => {
    for (const lang of LANGS) for (const intent of SIMPLE_INTENTS) {
      const list = NEAR_MISSES.filter((n) => n.lang === lang && n.looksLike === intent);
      expect(list.length, `${lang}/${intent}`).toBeGreaterThanOrEqual(2);
      for (const n of list) expect(ANCHORS[intent].test(norm(n.text)), n.text).toBe(true);
    }
  });
});
