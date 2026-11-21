import { describe, expect, it } from "vitest";
import { cardBounds } from "../../core/coach/placement.js";
import { createCoachCard } from "../coachCard.js";

type Call = [string, ...unknown[]];
function harness(late = false) {
  let loadDone: () => void = () => {};
  const calls: Call[] = [];
  const sent: Array<[string, unknown]> = [];
  const opts: Array<Record<string, unknown>> = [];
  const handlers: Array<() => { action: string }> = [];
  const listeners: Array<[string, (ev: { preventDefault(): void }) => void]> = [];
  class FakeWindow {
    webContents = {
      setWindowOpenHandler: (h: unknown) => { handlers.push(h as () => { action: string }); },
      on: (e: string, cb: (ev: { preventDefault(): void }) => void) => { listeners.push([e, cb]); },
      send: (ch: string, v: unknown) => { sent.push([ch, v]); },
      once: (_e: string, cb: () => void) => { if (late) loadDone = cb; else cb(); },
    };
    constructor(o: Record<string, unknown>) { opts.push(o); }
    isDestroyed() { return this.gone; }
    private gone = false;
    setAlwaysOnTop(...a: unknown[]) { calls.push(["setAlwaysOnTop", ...a]); }
    setVisibleOnAllWorkspaces(...a: unknown[]) { calls.push(["setVisibleOnAllWorkspaces", ...a]); }
    setIgnoreMouseEvents(...a: unknown[]) { calls.push(["setIgnoreMouseEvents", ...a]); }
    setBounds(...a: unknown[]) { calls.push(["setBounds", ...a]); }
    loadFile(...a: unknown[]) { calls.push(["loadFile", ...a]); }
    showInactive() { calls.push(["showInactive"]); }
    show() { calls.push(["show"]); }
    focus() { calls.push(["focus"]); }
    hide() { calls.push(["hide"]); }
    destroy() { this.gone = true; calls.push(["destroy"]); }
  }
  const display = { x: 0, y: 0, width: 1920, height: 1080 };
  const port = createCoachCard({ BrowserWindow: FakeWindow, display: () => display, preload: "/p.js", page: "/coachCard.html" });
  return { calls, sent, opts, handlers, listeners, port, display, finishLoad: () => loadDone() };
}

describe("coach card window", () => {
  it("is created lazily, at the first card or the first show", () => {
    const h = harness();
    expect(h.opts).toHaveLength(0);
    h.port.hide();
    expect(h.opts).toHaveLength(0);
    h.port.card({ kind: "plan", rows: ["a"], offer: null });
    h.port.show();
    expect(h.opts).toHaveLength(1);
  });

  it("is never focusable, hidden at creation, transparent, sandboxed, and loads the page", () => {
    const h = harness();
    h.port.show();
    const o = h.opts[0]!;
    expect(o.focusable).toBe(false);
    expect(o.show).toBe(false);
    expect(o.transparent).toBe(true);
    expect(o.frame).toBe(false);
    expect(o.skipTaskbar).toBe(true);
    expect(o.webPreferences).toEqual({ preload: "/p.js", contextIsolation: true, sandbox: true, nodeIntegration: false });
    expect(h.calls).toContainEqual(["loadFile", "/coachCard.html"]);
    expect(h.calls).toContainEqual(["setAlwaysOnTop", true, "screen-saver"]);
    expect(h.calls).toContainEqual(["setVisibleOnAllWorkspaces", true, { visibleOnFullScreen: true }]);
  });

  it("is click-through for good: setIgnoreMouseEvents([true]) once", () => {
    const h = harness();
    h.port.show(); h.port.hide(); h.port.show(); h.port.card({ kind: "plan", rows: ["a"], offer: null });
    expect(h.calls.filter((c) => c[0] === "setIgnoreMouseEvents")).toEqual([["setIgnoreMouseEvents", true]]);
  });

  it("show uses showInactive only, never show or focus", () => {
    const h = harness();
    h.port.show();
    expect(h.calls.some((c) => c[0] === "showInactive")).toBe(true);
    expect(h.calls.some((c) => c[0] === "show" || c[0] === "focus")).toBe(false);
  });

  it("is placed at cardBounds of the primary display", () => {
    const h = harness();
    h.port.show();
    expect(h.calls).toContainEqual(["setBounds", cardBounds(h.display)]);
    expect(cardBounds(h.display)).toEqual({ x: 615, y: 38, width: 691, height: 140 });
  });

  it("is placed again when the display changes", () => {
    const h = harness();
    h.port.show();
    h.display.width = 1728; h.display.height = 1117;
    h.port.show();
    expect(h.calls.filter((c) => c[0] === "setBounds").at(-1)).toEqual(["setBounds", { x: 553, y: 39, width: 622, height: 145 }]);
  });

  it("sends on coach-card only what cardViewOf accepts; a refused view clears the page (A-M5)", () => {
    const h = harness();
    h.port.card({ kind: "plan", rows: ["a", "« oui » importe Conquérant"], offer: 1 });
    h.port.card({ kind: "plan", rows: Array(7).fill("x"), offer: null });
    h.port.card({ kind: "nope" } as never);
    h.port.card({ kind: "loading", head: null, allies: [], enemies: [] });
    h.port.card({ kind: "loading", head: "h", allies: ["a"], enemies: [] });
    expect(h.sent).toEqual([
      ["coach-card", { kind: "plan", rows: ["a", "« oui » importe Conquérant"], offer: 1 }],
      // never the last good card (an old rune offer) left painted
      ["coach-card", null], ["coach-card", null], ["coach-card", null],
      ["coach-card", { kind: "loading", head: "h", allies: ["a"], enemies: [] }],
    ]);
  });

  it("sends what the validator cleaned, not the raw value", () => {
    const h = harness();
    h.port.card({ kind: "plan", rows: ["a‮b"], offer: null });
    expect(h.sent).toEqual([["coach-card", { kind: "plan", rows: ["ab"], offer: null }]]);
  });

  it("null clears the card", () => {
    const h = harness();
    h.port.card(null);
    expect(h.sent).toEqual([["coach-card", null]]);
  });

  it("holds a card until the page has loaded", () => {
    const h = harness(true);
    h.port.card({ kind: "plan", rows: ["a"], offer: null });
    expect(h.sent).toEqual([]);
    h.finishLoad();
    expect(h.sent).toEqual([["coach-card", { kind: "plan", rows: ["a"], offer: null }]]);
  });

  it("hide hides, and nothing works after destroy", () => {
    const h = harness();
    h.port.show(); h.port.hide();
    expect(h.calls).toContainEqual(["hide"]);
    h.port.destroy();
    h.port.card({ kind: "plan", rows: ["a"], offer: null });
    h.port.show();
    expect(h.sent).toEqual([]);
    expect(h.opts).toHaveLength(1);
  });
  it("denies every new window and prevents every navigation", () => {
    const h = harness();
    h.port.show();
    expect(h.handlers).toHaveLength(1);
    expect(h.handlers[0]()).toEqual({ action: "deny" });
    const nav = h.listeners.filter(([e]) => e === "will-navigate");
    expect(nav).toHaveLength(1);
    let prevented = false;
    nav[0][1]({ preventDefault: () => { prevented = true; } });
    expect(prevented).toBe(true);
  });
});
