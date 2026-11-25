import { describe, expect, it } from "vitest";
import { reportBounds } from "../../core/coach/placement.js";
import type { ReportView } from "../../core/coach/report.js";
import { createCoachReport } from "../coachReport.js";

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
  const port = createCoachReport({ BrowserWindow: FakeWindow, display: () => display, preload: "/p.js", page: "/coachReport.html" });
  return { calls, sent, opts, handlers, listeners, port, display, finishLoad: () => loadDone() };
}

const good = (): ReportView => ({
  kind: "report",
  curve: { points: [{ minute: 0, pct: 50 }, { minute: 10, pct: 60 }, { minute: 20, pct: 40 }], tips: [{ minute: 10, row: "10 min : 50 % -> 60 %" }] },
  rows: ["a", "b"],
});

describe("coach report window", () => {
  it("is created lazily, at the first report or the first show", () => {
    const h = harness();
    expect(h.opts).toHaveLength(0);
    h.port.hide();
    expect(h.opts).toHaveLength(0);
    h.port.report(good());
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
    expect(h.calls).toContainEqual(["loadFile", "/coachReport.html"]);
    expect(h.calls).toContainEqual(["setAlwaysOnTop", true, "screen-saver"]);
    expect(h.calls).toContainEqual(["setVisibleOnAllWorkspaces", true, { visibleOnFullScreen: true }]);
  });

  it("is click-through for good: setIgnoreMouseEvents([true]) once, whatever is shown", () => {
    const h = harness();
    h.port.show(); h.port.hide(); h.port.show(); h.port.report(good());
    expect(h.calls.filter((c) => c[0] === "setIgnoreMouseEvents")).toEqual([["setIgnoreMouseEvents", true]]);
  });

  it("show uses showInactive only, never show or focus", () => {
    const h = harness();
    h.port.show();
    expect(h.calls.some((c) => c[0] === "showInactive")).toBe(true);
    expect(h.calls.some((c) => c[0] === "show" || c[0] === "focus")).toBe(false);
  });

  it("is placed at reportBounds of the primary display, again when it changes", () => {
    const h = harness();
    h.port.show();
    expect(h.calls).toContainEqual(["setBounds", reportBounds(h.display)]);
    expect(reportBounds(h.display)).toEqual({ x: 480, y: 38, width: 960, height: 140 });
    h.display.width = 1728; h.display.height = 1117;
    h.port.show();
    expect(h.calls.filter((c) => c[0] === "setBounds").at(-1)).toEqual(["setBounds", { x: 432, y: 39, width: 864, height: 145 }]);
  });

  it("sends on coach-report only what reportViewOf accepts; a refused view clears the page", () => {
    const h = harness();
    h.port.report(good());
    h.port.report({ kind: "report", curve: null, rows: [] });
    h.port.report({ kind: "nope" } as never);
    h.port.report({ kind: "report", curve: { points: [{ minute: 0, pct: 140 }, { minute: 1, pct: 3 }], tips: [] }, rows: ["a"] });
    h.port.report({ kind: "report", curve: null, rows: ["z"] });
    expect(h.sent).toEqual([
      ["coach-report", good()],
      // never the last good report left painted
      ["coach-report", null], ["coach-report", null], ["coach-report", null],
      ["coach-report", { kind: "report", curve: null, rows: ["z"] }],
    ]);
  });

  it("sends what the validator cleaned, not the raw value", () => {
    const h = harness();
    h.port.report({ kind: "report", curve: null, rows: ["a\u202eb"] });
    expect(h.sent).toEqual([["coach-report", { kind: "report", curve: null, rows: ["ab"] }]]);
  });

  it("null clears the report", () => {
    const h = harness();
    h.port.report(null);
    expect(h.sent).toEqual([["coach-report", null]]);
  });

  it("holds a report until the page has loaded", () => {
    const h = harness(true);
    h.port.report(good());
    expect(h.sent).toEqual([]);
    h.finishLoad();
    expect(h.sent).toEqual([["coach-report", good()]]);
  });

  it("hide hides, and nothing works after destroy", () => {
    const h = harness();
    h.port.show(); h.port.hide();
    expect(h.calls).toContainEqual(["hide"]);
    h.port.destroy();
    h.port.report(good());
    h.port.show();
    expect(h.sent).toEqual([]);
    expect(h.opts).toHaveLength(1);
    expect(h.calls).toContainEqual(["destroy"]);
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
