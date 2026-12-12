import { orbPlace, type OrbPlace } from "../core/outputMode.js";
import type { Heard, Phase } from "../core/types.js";
import { typedHeard } from "../core/typed.js";

interface SenderEvent { sender: unknown; senderFrame: unknown }
interface OverlayWindow {
  isDestroyed(): boolean;
  setIgnoreMouseEvents(ignore: boolean, options: { forward: boolean }): void;
  webContents: { mainFrame: unknown; on(event: string, listener: () => void): unknown };
}
interface InputIpc {
  on(channel: string, listener: (event: SenderEvent, value: unknown) => void): unknown;
  handle(channel: string, listener: (event: SenderEvent, value: unknown) => boolean): unknown;
}
interface InputOptions {
  phase(): Phase;
  confirmationPending(): boolean;
  onHeard(heard: Heard): void;
  setTypingOpen(on: boolean): void;
  /** The user moved the orb; null puts it back in its default corner. */
  onOrb(place: OrbPlace | null): void;
}

/** Overlay-only IPC, kept independent of Electron startup so the boundary is testable. */
export function installOverlayInput(ipc: InputIpc, win: OverlayWindow, opts: InputOptions): void {
  const trusted = (event: SenderEvent) => !win.isDestroyed() && event.sender === win.webContents
    && event.senderFrame != null && event.senderFrame === win.webContents.mainFrame;
  const releaseMouse = () => {
    opts.setTypingOpen(false);
    if (!win.isDestroyed()) win.setIgnoreMouseEvents(true, { forward: true });
  };
  // Electron 44 reports crashes through render-process-gone (the old crashed event is deprecated).
  win.webContents.on("render-process-gone", releaseMouse);
  win.webContents.on("did-fail-load", releaseMouse);
  // A reload: the new page starts with nothing pointed and never sends « off ». Not did-start-loading: the old page still
  // runs then, and can take the mouse again before it is replaced.
  win.webContents.on("did-navigate", releaseMouse);
  ipc.handle("typed", (event, payload) => {
    if (!trusted(event) || opts.confirmationPending() || opts.phase() === "confirmation") return false;
    const phase = opts.phase();
    const heard = typedHeard(payload, phase);
    if (!heard || ((phase === "travail" || phase === "reflexion") && !heard.stop)) return false;
    opts.onHeard(heard);
    return true;
  });
  ipc.on("typing", (event, on) => {
    if (!trusted(event)) return;
    opts.setTypingOpen(on === true && !opts.confirmationPending());
  });
  ipc.on("orb-place", (event, value) => {
    if (!trusted(event)) return;
    const place = orbPlace(value);
    if (place || value === null) opts.onOrb(place); // anything else changes nothing
  });
  ipc.on("interactive", (event, on) => {
    if (trusted(event)) win.setIgnoreMouseEvents(on !== true, { forward: true });
  });
}
