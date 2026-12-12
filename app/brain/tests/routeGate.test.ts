import { describe, expect, it, vi } from "vitest";
import { routeGate } from "../routeGate.js";
import type { RouteGateDeps } from "../routeGate.js";
import type { RouteDecision } from "../router.js";

const LOCAL: RouteDecision = { target: "local", difficulty: "simple", intent: "heure", score: 0.95, why: "simple" };
const TEXT = "quelle heure est-il";

function setup(over: Partial<RouteGateDeps> = {}) {
  const decide = vi.fn(async (_text: string): Promise<RouteDecision> => LOCAL);
  const deps: RouteGateDeps = { router: () => ({ decide }), settings: () => ({ provider: "claude", localSimple: true }), localReady: () => true, ...over };
  return { decide, gate: routeGate(deps) };
}
const boom = (): never => { throw new Error("broken"); };

describe("route gate", () => {
  it("consults the router when the local AI can answer and the user wants it", async () => {
    const { decide, gate } = setup();
    expect(await gate(TEXT)).toEqual(LOCAL);
    expect(decide.mock.calls).toEqual([[TEXT]]);
  });

  it("does not route, and does not ask, in any other case", async () => {
    const cases: Array<[string, Partial<RouteGateDeps>]> = [
      ["local AI only", { settings: () => ({ provider: "local", localSimple: true }) }],
      ["turned off", { settings: () => ({ provider: "claude", localSimple: false }) }],
      ["local AI not ready", { localReady: () => false }],
      ["no model yet", { router: () => null }],
      ["settings throw", { settings: boom }],
      ["localReady throws", { localReady: boom }],
      ["router throws", { router: boom }],
    ];
    for (const [name, over] of cases) {
      const { decide, gate } = setup(over);
      expect(await gate(TEXT), name).toBeNull();
      expect(decide, name).not.toHaveBeenCalled();
    }
  });

  it("a router that fails does not route", async () => {
    expect(await setup({ router: () => ({ decide: () => Promise.reject(new Error("broken")) }) }).gate(TEXT)).toBeNull();
    expect(await setup({ router: () => ({ decide: boom }) }).gate(TEXT)).toBeNull();
  });

  it("is independent of the provider", async () => {
    let provider: "claude" | "codex" = "claude";
    const { decide, gate } = setup({ settings: () => ({ provider, localSimple: true }) });
    const first = await gate(TEXT);
    expect(decide).toHaveBeenCalledTimes(1);
    provider = "codex";
    expect(await gate(TEXT)).toEqual(first);
    expect(decide).toHaveBeenCalledTimes(2);
  });

  it("reads the settings at each request", async () => {
    let localSimple = true;
    const { gate } = setup({ settings: () => ({ provider: "claude", localSimple }) });
    expect(await gate(TEXT)).toEqual(LOCAL);
    localSimple = false;
    expect(await gate(TEXT)).toBeNull();
  });

  it("reads everything again after the decision: what changed meanwhile sends the request to the main provider", async () => {
    let settings: RouteGateDeps["settings"], ready: RouteGateDeps["localReady"];
    const cases: Array<[string, () => void]> = [
      ["turned off", () => { settings = () => ({ provider: "claude", localSimple: false }); }],
      ["local AI only", () => { settings = () => ({ provider: "local", localSimple: true }); }],
      ["settings unreadable", () => { settings = boom; }],
      ["local AI gone", () => { ready = () => false; }],
      ["localReady throws", () => { ready = boom; }],
    ];
    for (const [name, change] of cases) {
      settings = () => ({ provider: "claude", localSimple: true });
      ready = () => true;
      const decide = vi.fn(async () => { change(); return LOCAL; });
      expect(await setup({ router: () => ({ decide }), settings: () => settings(), localReady: () => ready() }).gate(TEXT), name).toBeNull();
      expect(decide, name).toHaveBeenCalledTimes(1);
    }
  });
});
