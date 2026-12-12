import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { BrainEvent } from "../../brain/events.js";
import type { BrainSettings } from "../../brain/settings.js";
import { setLanguage } from "../../core/i18n.js";
import { fakeBrain, fakeBrainFor } from "../fake.js";
import { createBrain } from "../main.js";

// Imports the real wiring without starting Electron (as learnWiring.test.ts).
vi.mock("electron", () => ({ app: { requestSingleInstanceLock: () => false, quit() {}, getPath: () => "/nonexistent/sage-userdata" } }));

const ON: Pick<BrainSettings, "provider" | "localSimple"> = { provider: "claude", localSimple: true };
const SIMPLE = "liste les fichiers du dossier docs"; // an example: the hash embedder is sure of it

describe("the fake brain's local answer", () => {
  const run = async (extra: Parameters<typeof fakeBrain.run>[7], stopAt?: number) => {
    vi.useFakeTimers();
    const events: BrainEvent[] = [];
    const confirmer = vi.fn();
    const handle = fakeBrain.run(SIMPLE, confirmer, (e) => events.push(e), [], undefined, undefined, undefined, extra);
    if (stopAt !== undefined) { await vi.advanceTimersByTimeAsync(stopAt); handle.stop(); }
    await vi.advanceTimersByTimeAsync(20_000);
    vi.useRealTimers();
    return { events, confirmer };
  };

  it("says which intent it answered, with no session, no tool and no question", async () => {
    setLanguage("fr");
    const { events, confirmer } = await run({ provider: "local", intent: "heure" });
    expect(events.map((e) => e.type)).toEqual(["mode", "done"]);
    const done = events[1];
    expect(done.type === "done" && done.summary.fr).toContain("heure");
    expect(done).toMatchObject({ mode: "analyse", summary: { status: "success", chips: ["IA locale"] } });
    expect(confirmer).not.toHaveBeenCalled();
  });

  it("stops like the other fake tasks", async () => {
    expect((await run({ provider: "local", intent: "heure" }, 100)).events).toEqual([{ type: "stopped" }]);
  });

  it("the main fake brain is unchanged by the provider", async () => {
    expect((await run({ provider: "claude" })).events[0].type).toBe("session");
  });
});

describe("the fake route", () => {
  it("exists only in a development fake run that asks for it", () => {
    expect(fakeBrainFor(false, "1", () => ON)).toBe(fakeBrain); // the installed app, even with SAGE_FAKE=1
    for (const asked of [undefined, "", "0", "true"]) expect(fakeBrainFor(true, asked, () => ON)).toBe(fakeBrain);
    expect(fakeBrain.route).toBeUndefined();
    expect(fakeBrainFor(true, "1", () => ON).route).toBeTypeOf("function");
  });

  it("decides with the real router and the settings of the moment", async () => {
    let settings = ON;
    const { route } = fakeBrainFor(true, "1", () => settings);
    await vi.waitFor(async () => expect(await route!(SIMPLE)).toMatchObject({ target: "local", intent: "fichiers" }), { timeout: 10_000 });
    expect(await route!("corrige l'heure dans le header")).toMatchObject({ target: "main" });
    settings = { ...ON, localSimple: false };
    expect(await route!(SIMPLE)).toBeNull();
  });

  it("the app attaches it to the fake brain of a development run only, never to the real brain", () => {
    for (const isPackaged of [true, false]) {
      const real = createBrain(false, { isPackaged }, "1", undefined);
      expect(real).not.toBe(fakeBrain);
      expect(real.route).toBeUndefined();
    }
    expect(createBrain(true, { isPackaged: true }, "1", undefined)).toBe(fakeBrain);
    expect(createBrain(true, { isPackaged: false }, undefined, undefined)).toBe(fakeBrain);
    expect(createBrain(true, { isPackaged: false }, "1", undefined).route).toBeTypeOf("function");
    const main = readFileSync(new URL("../main.ts", import.meta.url), "utf8");
    expect(main).toMatch(/const brain = createBrain\(FAKE, app, process\.env\.SAGE_ROUTER_FAKE, settingsFile\);/);
    expect(main).not.toMatch(/brain\.route\b|routeGate/);
  });
});
