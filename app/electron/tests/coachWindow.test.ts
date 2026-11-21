import { describe, expect, it } from "vitest";
import { coachBounds } from "../../core/coach/placement.js";
import { createCoachWindow } from "../coachWindow.js";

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
      send: (ch: string, v: unknown) => { calls.push(["send", ch, v]); sent.push([ch, v]); },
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
  const port = createCoachWindow({ BrowserWindow: FakeWindow, display: () => display, preload: "/p.js", page: "/coach.html" });
  return { calls, sent, opts, handlers, listeners, port, display, finishLoad: () => loadDone() };
}

describe("coach window", () => {
  it("is not focusable, hidden at creation, sandboxed, and loads the page", () => {
    const h = harness();
    h.port.show();
    const o = h.opts[0]!;
    expect(o.focusable).toBe(false);
    expect(o.show).toBe(false);
    expect(o.transparent).toBe(true);
    expect(o.frame).toBe(false);
    expect(o.backgroundColor).toBe("#00000000");
    expect(o.webPreferences).toEqual({ preload: "/p.js", contextIsolation: true, sandbox: true, nodeIntegration: false });
    expect(h.calls).toContainEqual(["loadFile", "/coach.html"]);
    expect(h.calls).toContainEqual(["setAlwaysOnTop", true, "screen-saver"]);
  });

  it("holds messages until the page has loaded, then sends them in order", () => {
    const h = harness(true);
    h.port.chip({ text: "62 %", trend: "up" });
    h.port.line({ text: "ok", ms: 4000 });
    expect(h.sent).toEqual([]);
    h.finishLoad();
    expect(h.sent).toEqual([["coach-chip", { text: "62 %", trend: "up" }], ["coach-line", { text: "ok", ms: 4000 }]]);
    h.port.line(null);
    expect(h.sent).toHaveLength(3);
  });

  it("is visible over full-screen games, and hide hides", () => {
    const h = harness();
    h.port.show();
    expect(h.calls).toContainEqual(["setVisibleOnAllWorkspaces", true, { visibleOnFullScreen: true }]);
    h.port.hide();
    expect(h.calls).toContainEqual(["hide"]);
  });

  it("is created lazily", () => {
    const h = harness();
    expect(h.opts).toHaveLength(0);
    h.port.show();
    h.port.show();
    expect(h.opts).toHaveLength(1);
  });

  it("is click-through for good: setIgnoreMouseEvents([true]) only", () => {
    const h = harness();
    h.port.show(); h.port.hide(); h.port.show();
    const ign = h.calls.filter((c) => c[0] === "setIgnoreMouseEvents");
    expect(ign).toEqual([["setIgnoreMouseEvents", true]]);
  });

  it("show uses showInactive, never show or focus", () => {
    const h = harness();
    h.port.show();
    expect(h.calls.some((c) => c[0] === "showInactive")).toBe(true);
    expect(h.calls.some((c) => c[0] === "show" || c[0] === "focus")).toBe(false);
  });

  it("place sets the coachBounds of the primary display", () => {
    const h = harness();
    const p = { droite: 0.004, haut: 0.03 };
    h.port.place(p);
    expect(h.calls).toContainEqual(["setBounds", coachBounds(h.display, p)]);
  });

  it("sends only what lineOf and chipOf accept", () => {
    const h = harness();
    h.port.line({ text: "ok", ms: 4000 });
    h.port.line({ text: "", ms: 4000 });
    h.port.line({ text: "x", ms: 1e9 });
    h.port.chip({ text: "62 %", trend: "up" });
    h.port.chip({ text: "62 %", trend: "sideways" as never });
    expect(h.sent).toEqual([["coach-line", { text: "ok", ms: 4000 }], ["coach-chip", { text: "62 %", trend: "up" }]]);
  });

  it("null clears the line and the chip", () => {
    const h = harness();
    h.port.line(null); h.port.chip(null);
    expect(h.sent).toEqual([["coach-line", null], ["coach-chip", null]]);
  });

  it("sends nothing after destroy", () => {
    const h = harness();
    h.port.show();
    h.port.destroy();
    h.port.line({ text: "ok", ms: 4000 });
    h.port.chip({ text: "62 %", trend: "up" });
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
