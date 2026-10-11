import { describe, expect, it } from "vitest";
import { MAX_TRIES, RECOVERY_CHANNEL, WAIT_MS, installRecoveryIpc, type RecoverOutcome } from "../recoveryIpc.js";

function setup(outcomes: (phrase: string) => RecoverOutcome | Promise<RecoverOutcome>) {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  const mainFrame = {};
  const webContents = { mainFrame };
  let destroyed = false;
  const win = { isDestroyed: () => destroyed, webContents };
  let clock = 1_000_000;
  const tried: string[] = [];
  let recovered = 0;
  installRecoveryIpc({ handle: (c, l) => handlers.set(c, l as never) }, win, {
    recover: async (p) => { tried.push(p); return outcomes(p); },
    onRecovered: () => { recovered++; },
    now: () => clock,
  });
  const ok = { sender: webContents, senderFrame: mainFrame };
  const send = (...args: unknown[]) => handlers.get(RECOVERY_CHANNEL)!(ok, ...args) as Promise<unknown>;
  return { handlers, send, ok, tried, get recovered() { return recovered; }, tick: (ms: number) => { clock += ms; }, destroy: () => { destroyed = true; }, webContents };
}

describe("recovery window IPC", () => {
  it("one channel only; a right phrase relaunches once, then every call is refused", async () => {
    const s = setup((p) => (p === "BONNE" ? "ok" : "wrong"));
    expect([...s.handlers.keys()]).toEqual([RECOVERY_CHANNEL]);
    expect(await s.send("BONNE")).toEqual({ ok: true });
    expect(s.recovered).toBe(1);
    expect(await s.send("BONNE")).toEqual({ ok: false, reason: "refuse" });
    expect(s.recovered).toBe(1);
  });

  it("refuses a foreign sender, a sub-frame and a destroyed window, without trying the phrase", async () => {
    const s = setup(() => "ok");
    const h = s.handlers.get(RECOVERY_CHANNEL)!;
    expect(await h({ sender: {}, senderFrame: s.ok.senderFrame }, "X")).toEqual({ ok: false, reason: "refuse" });
    expect(await h({ sender: s.webContents, senderFrame: {} }, "X")).toEqual({ ok: false, reason: "refuse" });
    expect(await h({ sender: s.webContents, senderFrame: null }, "X")).toEqual({ ok: false, reason: "refuse" });
    s.destroy();
    expect(await s.send("X")).toEqual({ ok: false, reason: "refuse" });
    expect(s.tried).toEqual([]);
  });

  it("the payload is exactly one non-empty string of reasonable length", async () => {
    const s = setup(() => "wrong");
    for (const bad of [[], [42], [{ toString: () => "x" }], ["  "], ["A".repeat(201)], ["A", "B"]]) {
      expect(await s.send(...bad)).toEqual({ ok: false, reason: "format" });
    }
    expect(s.tried).toEqual([]);
  });

  it("5 wrong phrases, then 30 s of refusal without trying; then tries again", async () => {
    const s = setup(() => "wrong");
    for (let i = 1; i < MAX_TRIES; i++) expect(await s.send("FAUX")).toEqual({ ok: false, reason: "phrase", left: MAX_TRIES - i });
    expect(await s.send("FAUX")).toEqual({ ok: false, reason: "attente", seconds: 30 });
    expect(s.tried).toHaveLength(MAX_TRIES);
    s.tick(WAIT_MS - 1000);
    expect(await s.send("FAUX")).toEqual({ ok: false, reason: "attente", seconds: 1 });
    expect(s.tried).toHaveLength(MAX_TRIES);
    s.tick(1000);
    expect(await s.send("FAUX")).toEqual({ ok: false, reason: "phrase", left: MAX_TRIES - 1 });
  });

  it("one try at a time; a Keychain failure is reported, a thrown error counts as a wrong phrase", async () => {
    let release!: () => void;
    const s = setup((p) => (p === "LENT" ? new Promise((r) => { release = () => r("wrong"); }) : p === "TROUSSEAU" ? "keychain" : Promise.reject(new Error("x"))));
    const first = s.send("LENT");
    await Promise.resolve();
    expect(await s.send("AUTRE")).toEqual({ ok: false, reason: "occupe" });
    release();
    expect(await first).toEqual({ ok: false, reason: "phrase", left: MAX_TRIES - 1 });
    expect(await s.send("TROUSSEAU")).toEqual({ ok: false, reason: "trousseau" });
    expect(await s.send("BOUM")).toEqual({ ok: false, reason: "phrase", left: MAX_TRIES - 2 });
    expect(s.recovered).toBe(0);
  });
});
