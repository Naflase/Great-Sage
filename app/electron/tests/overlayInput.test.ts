import { describe, expect, it } from "vitest";
import type { Phase, Heard } from "../../core/types.js";
import { installOverlayInput } from "../overlayInput.js";

function setup() {
  const handlers = new Map<string, (event: { sender: unknown; senderFrame: unknown }, value: unknown) => unknown>();
  const lifecycle = new Map<string, () => void>();
  const mouse: unknown[][] = [];
  const heard: Heard[] = [];
  let typingOpen = false;
  const orbs: unknown[] = [];
  let phase: Phase = "veille";
  let pending = false;
  let destroyed = false;
  const win = {
    isDestroyed: () => destroyed,
    setIgnoreMouseEvents: (...args: unknown[]) => { mouse.push(args); },
    webContents: { mainFrame: {}, on: (name: string, cb: () => void) => { lifecycle.set(name, cb); } },
  };
  installOverlayInput({ on: (name, cb) => { handlers.set(name, cb); }, handle: (name, cb) => { handlers.set(name, cb); } }, win, {
    phase: () => phase, confirmationPending: () => pending,
    onHeard: (h) => { heard.push(h); }, setTypingOpen: (on) => { typingOpen = on; }, onOrb: (p) => { orbs.push(p); },
  });
  const event = { sender: win.webContents, senderFrame: win.webContents.mainFrame };
  return { win, event, mouse, heard, orbs, lifecycle, send: (name: string, value: unknown, from = event) => handlers.get(name)!(from, value),
    typing: () => typingOpen, phase: (p: Phase) => { phase = p; }, pending: () => { pending = true; }, destroy: () => { destroyed = true; } };
}

describe("overlay input boundary", () => {
  it.each(["sender", "senderFrame"] as const)("rejects foreign %s for typed, typing and interactive", (key) => {
    const s = setup();
    const foreign = { ...s.event, [key]: {} };
    expect(s.send("typed", "analyse", foreign)).toBe(false);
    s.send("typing", true, foreign);
    s.send("interactive", true, foreign);
    expect(s.heard).toEqual([]);
    expect(s.typing()).toBe(false);
    expect(s.mouse).toEqual([]);
  });
  it("rejects typed approvals and typing while confirmation is pending", () => {
    const s = setup(); s.pending();
    expect(s.send("typed", "oui")).toBe(false);
    s.send("typing", true);
    expect(s.heard).toEqual([]);
    expect(s.typing()).toBe(false);
  });
  it("accepts genuine main-frame input and mouse changes", () => {
    const s = setup();
    expect(s.send("typed", "analyse")).toBe(true);
    expect(s.heard[0].command).toBe("analyse");
    s.send("typing", true); expect(s.typing()).toBe(true);
    s.send("typing", false); expect(s.typing()).toBe(false);
    s.send("interactive", true); s.send("interactive", false);
    expect(s.mouse).toEqual([[false, { forward: true }], [true, { forward: true }]]);
  });
  it.each(["travail", "reflexion"] as const)("rejects new work in %s but accepts stop", (phase) => {
    const s = setup(); s.phase(phase);
    expect(s.send("typed", "analyse")).toBe(false);
    expect(s.heard).toEqual([]);
    expect(s.send("typed", "stop")).toBe(true);
    expect(s.heard[0].stop).toBe(true);
  });
  it("rejects empty input and routes typed menu words without a wake flag", () => {
    const s = setup(); s.phase("menu");
    expect(s.send("typed", "\u202e")).toBe(false);
    expect(s.send("typed", "mémoire")).toBe(true);
    expect(s.heard[0]).toMatchObject({ text: "mémoire", wake: false });
  });
  it.each(["render-process-gone", "did-fail-load", "did-navigate"])("restores click-through and clears typing on %s", (event) => {
    const s = setup(); s.send("typing", true); s.send("interactive", true);
    s.lifecycle.get(event)!();
    expect(s.typing()).toBe(false);
    expect(s.mouse.at(-1)).toEqual([true, { forward: true }]);
  });
  it("does not touch a destroyed window during recovery", () => {
    const s = setup(); s.send("typing", true); s.destroy();
    expect(() => s.lifecycle.get("render-process-gone")!()).not.toThrow();
    expect(s.typing()).toBe(false);
    expect(s.mouse).toEqual([]);
  });
  it("takes only a valid orb place, from the overlay page", () => {
    const s = setup();
    for (const bad of [{ x: 2, y: 0 }, { x: "1", y: 0 }, { x: NaN, y: 0 }, "x", undefined, [0, 1]]) s.send("orb-place", bad);
    s.send("orb-place", { x: 0.5, y: 0.5 }, { ...s.event, sender: {} as never });
    expect(s.orbs).toEqual([]);
    s.send("orb-place", { x: 0.5, y: 1, z: "more" });
    s.send("orb-place", null);
    expect(s.orbs).toEqual([{ x: 0.5, y: 1 }, null]);
  });
});
