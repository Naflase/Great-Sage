import { coachBounds, type Rect } from "../core/coach/placement.js";
import type { CoachPosition } from "../core/coach/settings.js";
import { chipOf, lineOf, type ChipView, type LineView } from "../core/coach/view.js";

interface CoachBrowserWindow {
  isDestroyed(): boolean;
  setAlwaysOnTop(flag: boolean, level: "screen-saver"): void;
  setVisibleOnAllWorkspaces(visible: boolean, options: { visibleOnFullScreen: boolean }): void;
  setIgnoreMouseEvents(ignore: boolean): void;
  setBounds(bounds: Rect): void;
  loadFile(path: string): unknown;
  showInactive(): void;
  hide(): void;
  destroy(): void;
  webContents: { send(channel: string, value: unknown): void; once(event: string, listener: () => void): unknown };
}
type BrowserWindowCtor = new (options: Record<string, unknown>) => CoachBrowserWindow;

export interface CoachWindowPort {
  show(): void; hide(): void; place(p: CoachPosition): void;
  line(v: LineView | null): void; chip(v: ChipView | null): void; destroy(): void;
}

/** A dedicated click-through window: never focusable, never clickable, created at the first game. */
export function createCoachWindow(d: { BrowserWindow: BrowserWindowCtor; display(): Rect; preload: string; page: string }): CoachWindowPort {
  let win: CoachBrowserWindow | null = null;
  let closed = false;
  let loaded = false;
  let queue: Array<() => void> = [];

  const ensure = (): CoachBrowserWindow | null => {
    if (closed) return null;
    if (win && !win.isDestroyed()) return win;
    const w = new d.BrowserWindow({
      transparent: true, frame: false, hasShadow: false, resizable: false, movable: false,
      focusable: false, skipTaskbar: true, show: false, backgroundColor: "#00000000",
      webPreferences: { preload: d.preload, contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    w.setAlwaysOnTop(true, "screen-saver");
    w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    w.setIgnoreMouseEvents(true);
    loaded = false;
    queue = [];
    w.webContents.once("did-finish-load", () => { loaded = true; queue.splice(0).forEach((f) => f()); });
    void w.loadFile(d.page);
    win = w;
    return w;
  };
  // A message sent before the page has loaded would be lost: hold it until it has.
  const send = (channel: string, value: unknown) => {
    const w = ensure();
    if (!w) return;
    const go = () => { if (!w.isDestroyed()) w.webContents.send(channel, value); };
    if (loaded) go(); else queue.push(go);
  };

  return {
    show() { ensure()?.showInactive(); },
    hide() { if (win && !win.isDestroyed()) win.hide(); },
    place(p) { ensure()?.setBounds(coachBounds(d.display(), p)); },
    line(v) { if (v === null) send("coach-line", null); else { const ok = lineOf(v); if (ok) send("coach-line", ok); } },
    chip(v) { if (v === null) send("coach-chip", null); else { const ok = chipOf(v); if (ok) send("coach-chip", ok); } },
    destroy() { closed = true; if (win && !win.isDestroyed()) win.destroy(); win = null; },
  };
}
