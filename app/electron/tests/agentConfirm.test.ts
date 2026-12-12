import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeAgentConfirm, SHOWN_WITHIN_MS } from "../agentConfirm.js";

const QUESTION = { agent: "Codex", title: "Connecter Codex", message: "m", detail: "+ /path", ok: "Appliquer" };

function setup() {
  const ipc = new Map<string, (event: { sender: unknown; senderFrame: unknown }, ...a: unknown[]) => void>();
  const events = new Map<string, () => void>();
  const sent: Array<[string, any]> = [];
  let destroyed = false;
  const order: string[] = [];
  const webContents = {
    mainFrame: {} as unknown, isDestroyed: () => destroyed, on: (name: string, cb: () => void) => { events.set(name, cb); },
    send: (channel: string, value: unknown) => { order.push(channel); sent.push([channel, value]); },
  };
  const win = { isDestroyed: () => destroyed, on: (name: string, cb: () => void) => { events.set(`win:${name}`, cb); }, webContents };
  const port = makeAgentConfirm({ ipc: { on: (name, cb) => { ipc.set(name, cb); } }, win, cancelLabel: () => "Annuler", front: () => { order.push("front"); } });
  const own = { sender: webContents as unknown, senderFrame: webContents.mainFrame };
  const ask = () => { // the answer as it stands: undefined while the question is open
    const q: { answer?: boolean; id: string } = { id: "" };
    void port.confirm(QUESTION).then((v) => { q.answer = v; });
    q.id = sent.at(-1)?.[1]?.id;
    return q;
  };
  return { port, sent, order, events, own, ask,
    shown: (id: unknown, from = own) => ipc.get("agent-confirm-shown")!(from, id),
    result: (id: unknown, ok: unknown, from = own) => ipc.get("agent-confirm-result")!(from, id, ok),
    destroy: () => { destroyed = true; } };
}
const flush = () => vi.advanceTimersByTimeAsync(0);

describe("agent confirmation (main process)", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("brings the overlay to the front, sends the question, and resolves with the page's answer", async () => {
    for (const ok of [true, false]) {
      const s = setup();
      const q = s.ask();
      expect(s.order).toEqual(["front", "agent-confirm"]);
      expect(s.sent[0][1]).toEqual({ id: q.id, ...QUESTION, cancel: "Annuler" });
      s.shown(q.id);
      await vi.advanceTimersByTimeAsync(3_600_000); // shown: the user takes the time needed
      expect(q.answer).toBeUndefined();
      s.result(q.id, ok);
      await flush();
      expect(q.answer).toBe(ok);
      expect(vi.getTimerCount()).toBe(0);
    }
  });

  it("only `true` accepts", async () => {
    for (const odd of ["true", 1, {}, undefined, null]) {
      const s = setup();
      const q = s.ask();
      s.result(q.id, odd);
      await flush();
      expect(q.answer).toBe(false);
    }
  });

  it("ignores an answer from another window or frame, and an answer with another id", async () => {
    const s = setup();
    const q = s.ask();
    s.result(q.id, true, { ...s.own, sender: {} });
    s.result(q.id, true, { ...s.own, senderFrame: {} });
    s.result(q.id, true, { ...s.own, senderFrame: null });
    s.result("other", true);
    s.result(undefined, true);
    await flush();
    expect(q.answer).toBeUndefined();
  });

  it("a second question refuses the first one; the first one's late answer accepts nothing", async () => {
    const s = setup();
    const first = s.ask();
    s.shown(first.id);
    const second = s.ask();
    await flush();
    expect(first.answer).toBe(false);
    expect(second.id).not.toBe(first.id);
    s.result(first.id, true);
    await flush();
    expect(second.answer).toBeUndefined();
    s.result(second.id, true);
    await flush();
    expect(second.answer).toBe(true);
  });

  it("the page never says that the dialog is shown (not loaded, crashed): refused, and closed should it open late", async () => {
    const s = setup();
    const q = s.ask();
    s.shown("other");
    s.shown(q.id, { ...s.own, sender: {} });
    await vi.advanceTimersByTimeAsync(SHOWN_WITHIN_MS - 1);
    expect(q.answer).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(q.answer).toBe(false);
    expect(s.sent.at(-1)).toEqual(["agent-confirm-close", q.id]);
    s.result(q.id, true);
    await flush();
    expect(q.answer).toBe(false);
  });

  it.each(["render-process-gone", "did-start-loading", "win:closed"])("%s while the dialog is open: refused at once", async (event) => {
    const s = setup();
    const q = s.ask();
    s.shown(q.id);
    s.events.get(event)!();
    await flush();
    expect(q.answer).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a destroyed window: refused, nothing sent", async () => {
    const s = setup();
    s.destroy();
    const q = s.ask();
    await flush();
    expect(q.answer).toBe(false);
    expect(s.sent).toEqual([]);
  });

  it("refuse() closes the open question and says whether there was one (the global Escape)", async () => {
    const s = setup();
    expect(s.port.refuse()).toBe(false);
    const q = s.ask();
    s.shown(q.id);
    expect(s.port.refuse()).toBe(true);
    await flush();
    expect(q.answer).toBe(false);
    expect(s.sent.at(-1)).toEqual(["agent-confirm-close", q.id]);
    expect(s.port.refuse()).toBe(false);
  });
});
