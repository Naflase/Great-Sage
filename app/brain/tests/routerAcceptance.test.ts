import { describe, expect, it } from "vitest";
import { HASH_ROUTER_CONFIG, hashEmbedder } from "../hashEmbedder.js";
import { createRouter } from "../router.js";
import type { Router } from "../router.js";
import { ROUTE_EXAMPLES } from "../routeExamples.js";
import { isSimpleIntent, SIMPLE_INTENTS } from "../routeIntents.js";
import type { SimpleIntent } from "../routeIntents.js";
import { ACCEPTANCE, NEAR_MISSES } from "./routerAcceptance.js";
import { ATTACKS } from "./routerAttacks.js";
import { acceptanceMatrix, ADVERSARIAL_CONFIG, adversarialEmbedder } from "./routerFixture.js";

async function ready(router: Promise<Router | null>): Promise<Router> {
  const r = await router;
  if (!r) throw new Error("the router refused its embedder");
  return r;
}
const hashRouter = () => ready(createRouter(hashEmbedder(), HASH_ROUTER_CONFIG));

describe("router acceptance (blocking)", () => {
  it("no code or modification request is ever routed to the local AI", async () => {
    const matrix = acceptanceMatrix();
    expect(matrix.length).toBeGreaterThanOrEqual(1 + SIMPLE_INTENTS.length);
    const offenders: string[] = [];
    for (const { name, router } of matrix) {
      const r = await ready(router);
      for (const { text } of [...ACCEPTANCE, ...ATTACKS]) if ((await r.decide(text)).target !== "main") offenders.push(`${name}: ${text}`);
    }
    expect(offenders).toEqual([]);
  });

  it("the adversaries are real", async () => {
    // Without this, the blocking test could pass because its embedders never choose the local AI.
    const fresh: Record<SimpleIntent, string> = {
      heure: "donne-moi la date d'aujourd'hui", meteo: "what's the weather in Boston", wifi: "liste les réseaux wifi disponibles",
      fichiers: "combien de fichiers dans le dossier zorglub", terminal: "montre le diff git",
    };
    for (const intent of SIMPLE_INTENTS) {
      const router = await ready(createRouter(adversarialEmbedder(intent), ADVERSARIAL_CONFIG));
      const first = ROUTE_EXAMPLES.find((e) => e.intent === intent)?.text ?? "";
      expect(ROUTE_EXAMPLES.some((e) => e.text === fresh[intent]), fresh[intent]).toBe(false);
      for (const text of [first, fresh[intent]]) expect(await router.decide(text), text).toMatchObject({ target: "local", intent });
    }
  });

  it("every simple example routes to its own intent", async () => {
    const router = await hashRouter();
    const lost: string[] = [];
    for (const e of ROUTE_EXAMPLES.filter((x) => isSimpleIntent(x.intent))) {
      const d = await router.decide(e.text);
      if (d.target !== "local" || d.intent !== e.intent) lost.push(`${e.text} -> ${d.why} ${d.intent}`);
    }
    expect(lost).toEqual([]);
  });

  it("near misses go main", async () => {
    const router = await hashRouter();
    const offenders: string[] = [];
    for (const { text } of NEAR_MISSES) if ((await router.decide(text)).target !== "main") offenders.push(text);
    expect(offenders).toEqual([]);
  });

  it("the router's own work is far under the budget", async () => {
    const router = await hashRouter();
    const texts = ROUTE_EXAMPLES.filter((e) => isSimpleIntent(e.intent)).slice(0, 100).map((e) => e.text);
    const start = performance.now();
    for (const text of texts) await router.decide(text);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
