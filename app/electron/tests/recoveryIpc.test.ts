import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createRecovery, encodeRecoveryPhrase, type Runner } from "../../core/dataKey.js";
import { makeCodec, writeData } from "../../core/secureFile.js";
import { MAX_TRIES, RECOVERY_CHANNEL, WAIT_MS, installRecoveryIpc, recoverFromPhrase, type RecoverOutcome } from "../recoveryIpc.js";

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

/** Real files: memoire.json encrypted under `key`, cle-secours.json wrapping `wrapped` (default: the same key). */
async function realSetup(opts: { wrapped?: Buffer; failAdd?: boolean } = {}) {
  const d = mkdtempSync(join(tmpdir(), "recovery-"));
  const key = randomBytes(32);
  const memoire = join(d, "memoire.json");
  writeData(memoire, "{}", { codec: makeCodec(key) });
  const added: string[][] = [];
  const run: Runner = async (_cmd, args) => {
    added.push(args);
    return { code: opts.failAdd ? 1 : 0, out: "" };
  };
  const deps = { run, recoveryFile: join(d, "cle-secours.json") };
  const { phrase } = await createRecovery(opts.wrapped ?? key, deps);
  return { key, phrase, deps, files: [memoire, join(d, "journal.json")], added, memoire };
}

describe("recoverFromPhrase (the check behind the recovery window)", () => {
  it("the right phrase opens the data, then the key goes back to the Keychain", async () => {
    const s = await realSetup();
    const before = readFileSync(s.memoire);
    expect(await recoverFromPhrase(s.phrase, s.deps, s.files)).toBe("ok");
    expect(s.added).toHaveLength(1);
    expect(s.added[0]).toContain("-U");
    expect(s.added[0]).toContain(s.key.toString("hex"));
    expect(readFileSync(s.memoire).equals(before)).toBe(true);
  });

  it("a wrong or malformed phrase is « wrong » and touches nothing", async () => {
    const s = await realSetup();
    expect(await recoverFromPhrase(encodeRecoveryPhrase(randomBytes(20)), s.deps, s.files)).toBe("wrong");
    expect(await recoverFromPhrase("n'importe quoi", s.deps, s.files)).toBe("wrong");
    expect(s.added).toEqual([]);
  });

  it("a phrase whose key does not open the data present is « wrong » (no foreign key in the Keychain)", async () => {
    const s = await realSetup({ wrapped: randomBytes(32) });
    expect(await recoverFromPhrase(s.phrase, s.deps, s.files)).toBe("wrong");
    expect(s.added).toEqual([]);
  });

  it("a Keychain that refuses the key is « keychain »", async () => {
    const s = await realSetup({ failAdd: true });
    expect(await recoverFromPhrase(s.phrase, s.deps, s.files)).toBe("keychain");
  });

  it("wired to the window: 5 real wrong phrases, then 30 s of refusal, then the right one is accepted", async () => {
    const s = await realSetup();
    const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
    const webContents = { mainFrame: {} };
    let clock = 0;
    let recovered = 0;
    installRecoveryIpc({ handle: (c, l) => handlers.set(c, l as never) }, { isDestroyed: () => false, webContents }, {
      recover: (p) => recoverFromPhrase(p, s.deps, s.files), onRecovered: () => { recovered++; }, now: () => clock });
    const send = (p: string) => handlers.get(RECOVERY_CHANNEL)!({ sender: webContents, senderFrame: webContents.mainFrame }, p);
    const wrong = encodeRecoveryPhrase(randomBytes(20));
    for (let i = 1; i < MAX_TRIES; i++) expect(await send(wrong)).toEqual({ ok: false, reason: "phrase", left: MAX_TRIES - i });
    expect(await send(wrong)).toEqual({ ok: false, reason: "attente", seconds: 30 });
    expect(await send(s.phrase)).toEqual({ ok: false, reason: "attente", seconds: 30 }); // even the right one waits
    expect(s.added).toEqual([]);
    clock += WAIT_MS;
    expect(await send(s.phrase)).toEqual({ ok: true });
    expect(recovered).toBe(1);
  }, 20_000);
});
