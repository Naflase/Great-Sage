import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Answer, type ConfirmRequest, type Confirmer, type PauseGate, withTimeout } from "../confirm.js";

const req: ConfirmRequest = { id: "c1", kind: "action", tool: "Bash", detail: "git push", reason: "r" };
const never: Confirmer = () => new Promise<Answer>(() => {});

/** A fake gate that counts its listeners. */
function fakeGate(initial = false) {
  let value = initial;
  const listeners = new Set<(p: boolean) => void>();
  const gate: PauseGate & { set(v: boolean): void; listeners(): number } = {
    paused: () => value,
    onChange(cb) { listeners.add(cb); return () => { listeners.delete(cb); }; },
    set(v) { value = v; for (const cb of [...listeners]) cb(v); },
    listeners: () => listeners.size,
  };
  return gate;
}

/** Whether a promise has settled, observed without waiting. */
function track<T>(p: Promise<T>) {
  const state = { settled: false };
  p.then(() => { state.settled = true; }, () => { state.settled = true; });
  return state;
}

describe("withTimeout with a pause gate", () => {
  let gate: ReturnType<typeof fakeGate>;
  let ctrl: AbortController;
  beforeEach(() => { vi.useFakeTimers(); gate = fakeGate(); ctrl = new AbortController(); });
  afterEach(() => { vi.useRealTimers(); });

  it("does not count down while paused and restarts from zero on release", async () => {
    gate.set(true);
    const p = withTimeout(never, 30_000, gate)(req, ctrl.signal);
    const s = track(p);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(s.settled).toBe(false);
    gate.set(false);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(s.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(p).resolves.toBe(false);
  });

  it("a pause mid-wait throws away the elapsed time", async () => {
    const p = withTimeout(never, 30_000, gate)(req, ctrl.signal);
    const s = track(p);
    await vi.advanceTimersByTimeAsync(20_000);
    gate.set(true); // F19: a confirmation already waiting is paused too
    await vi.advanceTimersByTimeAsync(60_000);
    expect(s.settled).toBe(false);
    gate.set(false);
    await vi.advanceTimersByTimeAsync(10_000); // 30 s since the start of the wait: not yet
    expect(s.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(19_999);
    expect(s.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(p).resolves.toBe(false);
  });

  it("abort refuses at once even while paused", async () => {
    gate.set(true);
    const p = withTimeout(never, 30_000, gate)(req, ctrl.signal);
    ctrl.abort();
    await expect(p).resolves.toBe(false);
    expect(gate.listeners()).toBe(0);
  });

  it("an already aborted signal refuses without subscribing", async () => {
    ctrl.abort();
    await expect(withTimeout(never, 30_000, gate)(req, ctrl.signal)).resolves.toBe(false);
    expect(gate.listeners()).toBe(0);
  });

  it("an answer during the pause still resolves", async () => {
    gate.set(true);
    let answer!: (v: Answer) => void;
    const p = withTimeout(() => new Promise<Answer>((r) => { answer = r; }), 30_000, gate)(req, ctrl.signal);
    await vi.advanceTimersByTimeAsync(5_000);
    answer(true);
    await expect(p).resolves.toBe(true);
    expect(gate.listeners()).toBe(0);
  });

  it("100 pause flips keep one listener and still refuse after a full delay", async () => {
    const p = withTimeout(never, 30_000, gate)(req, ctrl.signal);
    const s = track(p);
    for (let i = 0; i < 100; i++) {
      gate.set(i % 2 === 0);
      expect(gate.listeners()).toBeLessThanOrEqual(1);
      await vi.advanceTimersByTimeAsync(6_000);
    }
    expect(s.settled).toBe(false); // last state: released (i = 99) 6 s ago
    gate.set(false); // a repeated release does not re-arm: idempotent
    await vi.advanceTimersByTimeAsync(23_999);
    expect(s.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(p).resolves.toBe(false);
    expect(gate.listeners()).toBe(0);
  });

  it("a repeated pause keeps it paused and a timed-out confirmation ignores the gate", async () => {
    const p = withTimeout(never, 30_000, gate)(req, ctrl.signal);
    await vi.advanceTimersByTimeAsync(30_000);
    await expect(p).resolves.toBe(false);
    expect(gate.listeners()).toBe(0);
    gate.set(true);
    gate.set(false);
    expect(vi.getTimerCount()).toBe(0); // nothing re-armed after the end
  });

  it("the timeout and a pause never turn into a yes", async () => {
    const p = withTimeout(never, 30_000, gate)(req, ctrl.signal);
    gate.set(true);
    gate.set(true);
    gate.set(false);
    await vi.advanceTimersByTimeAsync(30_000);
    await expect(p).resolves.toBe(false);
  });

  describe("a broken gate refuses, exactly once, and leaves nothing behind", () => {
    function counted(signal: AbortSignal) {
      const added = { n: 0 };
      const add = signal.addEventListener.bind(signal);
      const remove = signal.removeEventListener.bind(signal);
      signal.addEventListener = ((...a: Parameters<typeof add>) => { added.n++; add(...a); }) as typeof add;
      signal.removeEventListener = ((...a: Parameters<typeof remove>) => { added.n--; remove(...a); }) as typeof remove;
      return added;
    }
    const boom = () => { throw new Error("broken gate"); };

    it("a throwing paused() refuses at once", async () => {
      const listeners = counted(ctrl.signal);
      let subscribed = 0;
      const broken: PauseGate = { paused: boom, onChange: () => { subscribed++; return () => { subscribed--; }; } };
      const asked = vi.fn(never);
      await expect(withTimeout(asked, 30_000, broken)(req, ctrl.signal)).resolves.toBe(false);
      expect(asked).not.toHaveBeenCalled();
      expect(subscribed).toBe(0);
      expect(listeners.n).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("a throwing onChange refuses at once", async () => {
      const listeners = counted(ctrl.signal);
      const broken: PauseGate = { paused: () => false, onChange: boom };
      await expect(withTimeout(never, 30_000, broken)(req, ctrl.signal)).resolves.toBe(false);
      expect(listeners.n).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("a throwing unsubscribe still refuses on the delay", async () => {
      const listeners = counted(ctrl.signal);
      const broken: PauseGate = { paused: () => false, onChange: () => boom };
      const p = withTimeout(never, 30_000, broken)(req, ctrl.signal);
      await vi.advanceTimersByTimeAsync(30_000);
      await expect(p).resolves.toBe(false);
      expect(listeners.n).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("a throwing unsubscribe still resolves an answer and an abort", async () => {
      const broken: PauseGate = { paused: () => false, onChange: () => boom };
      await expect(withTimeout(async () => true, 30_000, broken)(req, ctrl.signal)).resolves.toBe(true);
      const p = withTimeout(never, 30_000, broken)(req, ctrl.signal);
      ctrl.abort();
      await expect(p).resolves.toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("a gate that answers during subscription and then throws settles once", async () => {
      const callbacks = new Set<(paused: boolean) => void>();
      const broken: PauseGate = { paused: () => false, onChange: (cb, onCleanup) => {
        callbacks.add(cb);
        onCleanup?.(() => callbacks.delete(cb));
        cb(true);
        cb(false);
        throw new Error("late");
      } };
      const settle = vi.fn();
      const p = withTimeout(never, 30_000, broken)(req, ctrl.signal);
      p.then(settle);
      await expect(p).resolves.toBe(false);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(settle).toHaveBeenCalledTimes(1);
      expect(callbacks.size).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  it("without a gate, unchanged", async () => {
    const p = withTimeout(never, 30, undefined)(req, ctrl.signal);
    await vi.advanceTimersByTimeAsync(30);
    await expect(p).resolves.toBe(false);
  });
});
