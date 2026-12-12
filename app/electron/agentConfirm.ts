import { randomUUID } from "node:crypto";
import { sendTo } from "./send.js";

export interface AgentQuestion { agent: string; title: string; message: string; detail: string; ok: string }

interface SenderEvent { sender: unknown; senderFrame: unknown }
interface ConfirmWindow {
  isDestroyed(): boolean;
  on(event: "closed", listener: () => void): unknown;
  webContents: { mainFrame: unknown; isDestroyed(): boolean; send(channel: string, ...args: unknown[]): void; on(event: string, listener: () => void): unknown };
}
interface ConfirmIpc { on(channel: string, listener: (event: SenderEvent, id: unknown, accepted?: unknown) => void): unknown }

/** The page answers « shown » in a few milliseconds; without it nobody can see the question (page loading, crashed or stuck). */
export const SHOWN_WITHIN_MS = 5000;

/**
 * The question asked before an agent's configuration file is written, shown by the overlay page. It always ends, and only
 * a click on the page's button for this very question accepts: a page that closes, crashes, reloads or never shows the
 * question, a second question and Escape all refuse.
 */
export function makeAgentConfirm(d: { ipc: ConfirmIpc; win: ConfirmWindow; cancelLabel(): string; front(): void }): {
  confirm(q: AgentQuestion): Promise<boolean>;
  /** Refuses the open question, if any; true when there was one. */
  refuse(): boolean;
} {
  const { win } = d;
  let open: { id: string; timer: ReturnType<typeof setTimeout>; resolve(accepted: boolean): void } | null = null;
  const settle = (accepted: boolean): boolean => {
    if (!open) return false;
    const { id, timer, resolve } = open;
    open = null;
    clearTimeout(timer);
    sendTo(win, "agent-confirm-close", id); // no effect on a page that answered; one that opens the dialog late closes it
    resolve(accepted);
    return true;
  };
  const refuse = (): boolean => settle(false);
  const current = (event: SenderEvent, id: unknown): boolean => open !== null && id === open.id && !win.isDestroyed()
    && event.sender === win.webContents && event.senderFrame != null && event.senderFrame === win.webContents.mainFrame;
  d.ipc.on("agent-confirm-shown", (event, id) => { if (current(event, id)) clearTimeout(open!.timer); });
  d.ipc.on("agent-confirm-result", (event, id, accepted) => { if (current(event, id)) settle(accepted === true); });
  win.on("closed", refuse);
  win.webContents.on("render-process-gone", refuse);
  win.webContents.on("did-start-loading", refuse); // a reload: the page that showed the question is gone
  return {
    confirm(q) {
      refuse();
      if (win.isDestroyed()) return Promise.resolve(false);
      return new Promise((resolve) => {
        const id = randomUUID();
        open = { id, timer: setTimeout(refuse, SHOWN_WITHIN_MS), resolve };
        d.front();
        sendTo(win, "agent-confirm", { id, agent: q.agent, title: q.title, message: q.message, detail: q.detail, ok: q.ok, cancel: d.cancelLabel() });
      });
    },
    refuse,
  };
}
