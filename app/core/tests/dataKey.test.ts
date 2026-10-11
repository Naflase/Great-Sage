import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DATA_KEY_ACCOUNT, DATA_KEY_SERVICE, DataKeyLostError, createRecovery, encodeRecoveryPhrase, getDataKey, normaliseRecoveryPhrase, recoverKey,
  restoreKeyToKeychain, type Runner,
} from "../dataKey.js";

const dir = () => mkdtempSync(join(tmpdir(), "datakey-"));
const PHRASE = /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){7}$/;

/** A fake `security` CLI backed by a Map; records every call. */
function fakeKeychain(opts: { failAdd?: boolean; failFind?: number; stored?: string } = {}) {
  const items = new Map<string, string>();
  if (opts.stored !== undefined) items.set(`${DATA_KEY_SERVICE}|${DATA_KEY_ACCOUNT}`, opts.stored);
  const calls: string[][] = [];
  const run: Runner = async (cmd, args) => {
    calls.push([cmd, ...args]);
    expect(cmd).toBe("security");
    const s = args[args.indexOf("-s") + 1];
    const a = args[args.indexOf("-a") + 1];
    const id = `${s}|${a}`;
    if (args[0] === "find-generic-password") {
      if (opts.failFind) return { code: opts.failFind, out: "" };
      return items.has(id) ? { code: 0, out: `${items.get(id)}\n` } : { code: 44, out: "" };
    }
    if (args[0] === "add-generic-password") {
      if (opts.failAdd) return { code: 1, out: "" };
      if (items.has(id) && !args.includes("-U")) return { code: 45, out: "" };
      items.set(id, args[args.indexOf("-w") + 1]);
      return { code: 0, out: "" };
    }
    return { code: 1, out: "" };
  };
  return { run, calls, items };
}

async function messageOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error("expected a rejection");
}

describe("data key custody", () => {
  it("creates the key once (one add-generic-password), then reuses it; the phrase is given only at creation", async () => {
    const kc = fakeKeychain();
    const recoveryFile = join(dir(), "cle-secours.json");
    const first = await getDataKey({ run: kc.run, recoveryFile });
    expect(first.key.length).toBe(32);
    expect(first.phrase).toMatch(PHRASE);
    const second = await getDataKey({ run: kc.run, recoveryFile });
    expect(second.key.equals(first.key)).toBe(true);
    expect(second.phrase).toBeNull();
    const adds = kc.calls.filter((c) => c[1] === "add-generic-password");
    expect(adds.length).toBe(1);
    expect(adds[0]).toContain(DATA_KEY_SERVICE);
    expect(adds[0]).toContain(DATA_KEY_ACCOUNT);
    expect(adds[0]).not.toContain("-U"); // creation never overwrites an existing item
    expect(existsSync(recoveryFile)).toBe(true);
    expect(statSync(recoveryFile).mode & 0o777).toBe(0o600);
    // the phrase itself is never stored
    const file = readFileSync(recoveryFile, "utf8");
    expect(file).not.toContain(first.phrase!);
    expect(file).not.toContain(normaliseRecoveryPhrase(first.phrase!));
    expect(file).not.toContain(first.key.toString("hex"));
    expect(file).not.toContain(first.key.toString("base64"));
    expect(readdirSync(join(recoveryFile, ".."))).toEqual(["cle-secours.json"]);
  });

  it("recovery round trip: the phrase gives back the key, in any reasonable spelling", async () => {
    const kc = fakeKeychain();
    const recoveryFile = join(dir(), "cle-secours.json");
    const { key, phrase } = await getDataKey({ run: kc.run, recoveryFile });
    expect((await recoverKey(phrase!, { run: kc.run, recoveryFile })).equals(key)).toBe(true);
    const sloppy = ` ${phrase!.toLowerCase().replace(/-/g, " ").replace(/0/g, "o").replace(/1/g, "l")} `;
    expect((await recoverKey(sloppy, { run: kc.run, recoveryFile })).equals(key)).toBe(true);
  });

  it("phrase format and normalisation", () => {
    const p = encodeRecoveryPhrase(Buffer.alloc(20, 0xff));
    expect(p).toBe("ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ");
    expect(encodeRecoveryPhrase(Buffer.alloc(20, 0))).toBe("0000-0000-0000-0000-0000-0000-0000-0000");
    expect(encodeRecoveryPhrase(randomBytes(20))).toMatch(PHRASE);
    expect(normaliseRecoveryPhrase("abcd-oOiI lL01 ")).toBe("ABCD00111101");
  });

  it("a wrong or malformed phrase throws a French error that leaks nothing", async () => {
    const kc = fakeKeychain();
    const recoveryFile = join(dir(), "cle-secours.json");
    const { phrase } = await getDataKey({ run: kc.run, recoveryFile });
    const wrong = encodeRecoveryPhrase(randomBytes(20));
    const m1 = await messageOf(recoverKey(wrong, { run: kc.run, recoveryFile }));
    expect(m1).toMatch(/phrase de secours/);
    expect(m1).not.toContain(wrong);
    const m2 = await messageOf(recoverKey("trop court", { run: kc.run, recoveryFile }));
    expect(m2).toMatch(/phrase de secours/);
    expect(m1 + m2).not.toContain(phrase!);
  });

  it("restoreKeyToKeychain puts the key back (overwrite allowed), then getDataKey reuses it", async () => {
    const recoveryFile = join(dir(), "cle-secours.json");
    const first = fakeKeychain();
    const { key, phrase } = await getDataKey({ run: first.run, recoveryFile });
    const fresh = fakeKeychain(); // new Mac: empty keychain, recovery file copied over
    const back = await recoverKey(phrase!, { run: fresh.run, recoveryFile });
    await restoreKeyToKeychain(back, { run: fresh.run, recoveryFile });
    const again = await getDataKey({ run: fresh.run, recoveryFile });
    expect(again.key.equals(key)).toBe(true);
    expect(again.phrase).toBeNull();
  });

  it("an empty keychain next to an existing recovery file never mints a new key", async () => {
    const recoveryFile = join(dir(), "cle-secours.json");
    await getDataKey({ run: fakeKeychain().run, recoveryFile });
    const lost = fakeKeychain();
    const m = await messageOf(getDataKey({ run: lost.run, recoveryFile }));
    expect(m).toMatch(/phrase de secours/);
    expect(lost.calls.some((c) => c[1] === "add-generic-password")).toBe(false);
  });

  it("the lost-key error is typed: recoverable with a recovery file, not without one but with encrypted data", async () => {
    const recoveryFile = join(dir(), "cle-secours.json");
    await getDataKey({ run: fakeKeychain().run, recoveryFile });
    const withFile = await getDataKey({ run: fakeKeychain().run, recoveryFile }).catch((e: unknown) => e);
    expect(withFile).toBeInstanceOf(DataKeyLostError);
    expect((withFile as DataKeyLostError).recoverable).toBe(true);
    const bare = fakeKeychain();
    const noFile = join(dir(), "cle-secours.json");
    const err = await getDataKey({ run: bare.run, recoveryFile: noFile, encryptedDataExists: () => true }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DataKeyLostError);
    expect((err as DataKeyLostError).recoverable).toBe(false);
    expect(bare.calls.some((c) => c[1] === "add-generic-password")).toBe(false);
    expect(existsSync(noFile)).toBe(false);
    // no encrypted data: a genuine first launch
    expect((await getDataKey({ run: fakeKeychain().run, recoveryFile: noFile, encryptedDataExists: () => false })).phrase).toMatch(PHRASE);
  });

  it("keychain failures throw clear French errors and never fall back to a weak key", async () => {
    const recoveryFile = join(dir(), "cle-secours.json");
    const add = fakeKeychain({ failAdd: true });
    expect(await messageOf(getDataKey({ run: add.run, recoveryFile }))).toMatch(/Trousseau/);
    const locked = fakeKeychain({ failFind: 51 });
    const m = await messageOf(getDataKey({ run: locked.run, recoveryFile: join(dir(), "c.json") }));
    expect(m).toMatch(/Trousseau/);
    expect(locked.calls.some((c) => c[1] === "add-generic-password")).toBe(false);
    const thrower: Runner = async () => {
      throw new Error("spawn security ENOENT");
    };
    expect(await messageOf(getDataKey({ run: thrower, recoveryFile: join(dir(), "d.json") }))).toMatch(/Trousseau/);
  });

  it("a damaged keychain item is refused, never overwritten, and its value never echoed", async () => {
    const kc = fakeKeychain({ stored: "deadbeef-not-a-key" });
    const m = await messageOf(getDataKey({ run: kc.run, recoveryFile: join(dir(), "c.json") }));
    expect(m).toMatch(/Trousseau/);
    expect(m).not.toContain("deadbeef");
    expect(kc.calls.some((c) => c[1] === "add-generic-password")).toBe(false);
  });

  it("restore of a bad key and a missing or damaged recovery file are refused", async () => {
    const kc = fakeKeychain();
    const recoveryFile = join(dir(), "cle-secours.json");
    await expect(restoreKeyToKeychain(Buffer.alloc(16), { run: kc.run, recoveryFile })).rejects.toThrow();
    const phrase = encodeRecoveryPhrase(randomBytes(20));
    expect(await messageOf(recoverKey(phrase, { run: kc.run, recoveryFile }))).toMatch(/secours/);
    writeFileSync(recoveryFile, "{pas du json");
    expect(await messageOf(recoverKey(phrase, { run: kc.run, recoveryFile }))).toMatch(/secours/);
  });

  it("no secret appears in any thrown message", async () => {
    const recoveryFile = join(dir(), "cle-secours.json");
    const kc = fakeKeychain();
    const { key, phrase } = await getDataKey({ run: kc.run, recoveryFile });
    const failing = fakeKeychain({ failAdd: true });
    const msgs = [
      await messageOf(recoverKey(encodeRecoveryPhrase(randomBytes(20)), { run: kc.run, recoveryFile })),
      await messageOf(restoreKeyToKeychain(key, { run: failing.run, recoveryFile })),
      await messageOf(createRecovery(key, { run: kc.run, recoveryFile: join(dir(), "absent", "\u0000bad") })),
    ];
    for (const m of msgs) {
      expect(m).not.toContain(key.toString("hex"));
      expect(m).not.toContain(key.toString("base64"));
      expect(m).not.toContain(phrase!);
      expect(m).not.toContain(normaliseRecoveryPhrase(phrase!));
    }
  });
});
