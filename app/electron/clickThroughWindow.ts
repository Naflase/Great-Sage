import type { Rect } from "../core/coach/placement.js";

export interface CoachBrowserWindow {
  isDestroyed(): boolean;
  setAlwaysOnTop(flag: boolean, level: "screen-saver"): void;
  setVisibleOnAllWorkspaces(visible: boolean, options: { visibleOnFullScreen: boolean }): void;
  setIgnoreMouseEvents(ignore: boolean): void;
  setBounds(bounds: Rect): void;
  loadFile(path: string): unknown;
  showInactive(): void;
  hide(): void;
  destroy(): void;
  webContents: {
    send(channel: string, value: unknown): void;
    once(event: string, listener: () => void): unknown;
    on(event: "will-navigate", listener: (e: { preventDefault(): void }) => void): unknown;
    setWindowOpenHandler(handler: () => { action: "deny" }): unknown;
  };
}
export type BrowserWindowCtor = new (options: Record<string, unknown>) => CoachBrowserWindow;

export interface ClickThroughWindow {
  show(): void; hide(): void; setBounds(r: Rect): void; send(channel: string, value: unknown): void; destroy(): void;
}

/**
 * A dedicated click-through window shared by the in-game coach and the pre-game card: never focusable, never clickable,
 * shown without focus, created at first use. Plan 21's options, in one place.
 */
export function clickThroughWindow(d: { BrowserWindow: BrowserWindowCtor; preload: string; page: string }): ClickThroughWindow {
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
    // The page is ours and static: it opens no window and goes nowhere else.
    w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    w.webContents.on("will-navigate", (e) => e.preventDefault());
    loaded = false;
    queue = [];
    w.webContents.once("did-finish-load", () => { loaded = true; queue.splice(0).forEach((f) => f()); });
    void w.loadFile(d.page);
    win = w;
    return w;
  };

  return {
    show() { ensure()?.showInactive(); },
    hide() { if (win && !win.isDestroyed()) win.hide(); },
    setBounds(r) { ensure()?.setBounds(r); },
    // A message sent before the page has loaded would be lost: hold it until it has.
    send(channel, value) {
      const w = ensure();
      if (!w) return;
      const go = () => { if (!w.isDestroyed()) w.webContents.send(channel, value); };
      if (loaded) go(); else queue.push(go);
    },
    destroy() { closed = true; if (win && !win.isDestroyed()) win.destroy(); win = null; },
  };
}
