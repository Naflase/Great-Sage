import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  PLAIN_CODEC, SecureFileError, dataCodec, isEncrypted, makeCodec, readData, setDataCodec, writeData,
} from "../secureFile.js";

const MAGIC = "SAGE-ENC1\n";
const dir = () => mkdtempSync(join(tmpdir(), "securefile-"));
const flip = (stored: string, at: number): string => {
  const buf = Buffer.from(stored.slice(MAGIC.length), "base64");
  buf[at] ^= 0x01;
  return MAGIC + buf.toString("base64");
};

afterEach(() => setDataCodec(PLAIN_CODEC));

describe("secure file envelope", () => {
  const key = randomBytes(32);
  const codec = makeCodec(key);

  it("round trip, magic line, never the plaintext in the envelope", () => {
    const plain = JSON.stringify({ souvenir: "le café de 7 h" });
    const stored = codec.encode("memoire.json", plain);
    expect(stored.startsWith(MAGIC)).toBe(true);
    expect(stored).not.toContain("café");
    expect(isEncrypted(stored)).toBe(true);
    expect(codec.decode("memoire.json", stored)).toBe(plain);
  });

  it("a fresh iv every time: the same text never gives the same envelope", () => {
    expect(codec.encode("a.json", "x")).not.toBe(codec.encode("a.json", "x"));
  });

  it("unicode, empty string and a 1 MB payload", () => {
    const uni = "Élodie 😀 日本語 \u0000 ünïcødé";
    expect(codec.decode("j.json", codec.encode("j.json", uni))).toBe(uni);
    expect(codec.decode("j.json", codec.encode("j.json", ""))).toBe("");
    const big = "é".repeat(512 * 1024);
    expect(codec.decode("big.json", codec.encode("big.json", big))).toBe(big);
  });

  it("legacy plaintext (no magic) passes through unchanged", () => {
    expect(codec.decode("memoire.json", '{"a":1}')).toBe('{"a":1}');
    expect(isEncrypted('{"a":1}')).toBe(false);
    expect(codec.decode("memoire.json", "")).toBe("");
  });

  it("a flipped byte anywhere (iv, tag, ciphertext) throws SecureFileError", () => {
    const stored = codec.encode("memoire.json", "secret du jour");
    for (const at of [0, 11, 12, 27, 28, 30]) {
      expect(() => codec.decode("memoire.json", flip(stored, at))).toThrow(SecureFileError);
    }
  });

  it("a wrong key throws, with a French message and no data", () => {
    const stored = codec.encode("memoire.json", "secret du jour");
    let err: unknown;
    try {
      makeCodec(randomBytes(32)).decode("memoire.json", stored);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(SecureFileError);
    expect((err as Error).message).toMatch(/clé|modifié/);
    expect((err as Error).message).not.toContain("secret");
  });

  it("the file name is authenticated: moving memoire.json onto journal.json is refused", () => {
    const stored = codec.encode("memoire.json", "secret");
    expect(() => codec.decode("journal.json", stored)).toThrow(SecureFileError);
  });

  it("truncated, garbage or non-base64 envelopes throw", () => {
    expect(() => codec.decode("a.json", MAGIC)).toThrow(SecureFileError);
    expect(() => codec.decode("a.json", MAGIC + "AAAA")).toThrow(SecureFileError);
    expect(() => codec.decode("a.json", MAGIC + "@@@not base64@@@")).toThrow(SecureFileError);
    const stored = codec.encode("a.json", "x");
    expect(() => codec.decode("a.json", stored + "AAAA")).toThrow(SecureFileError);
  });

  it("refuses a key that is not 32 bytes", () => {
    expect(() => makeCodec(randomBytes(16))).toThrow(SecureFileError);
  });

  it("the codec keeps its own copy of the key (zeroing the caller's buffer does not break it)", () => {
    const k = randomBytes(32);
    const c = makeCodec(k);
    const stored = c.encode("a.json", "x");
    k.fill(0);
    expect(c.decode("a.json", stored)).toBe("x");
  });

  it("PLAIN_CODEC is the identity, but never hands an envelope over as if it were text", () => {
    expect(PLAIN_CODEC.encode("a.json", "x")).toBe("x");
    expect(PLAIN_CODEC.decode("a.json", "x")).toBe("x");
    expect(() => PLAIN_CODEC.decode("a.json", codec.encode("a.json", "x"))).toThrow(SecureFileError);
  });
});

describe("readData / writeData", () => {
  it("default codec is PLAIN_CODEC; plain write round trip", () => {
    expect(dataCodec()).toBe(PLAIN_CODEC);
    const p = join(dir(), "memoire.json");
    writeData(p, '{"a":1}');
    expect(readFileSync(p, "utf8")).toBe('{"a":1}');
    expect(readData(p)).toBe('{"a":1}');
  });

  it("encrypted: on-disk envelope, mode 0600, no temp file left, AAD = basename", () => {
    const d = dir();
    const p = join(d, "sous", "memoire.json");
    setDataCodec(makeCodec(randomBytes(32)));
    writeData(p, '{"secret":"x"}');
    const raw = readFileSync(p, "utf8");
    expect(isEncrypted(raw)).toBe(true);
    expect(raw).not.toContain("secret");
    expect(statSync(p).mode & 0o777).toBe(0o600);
    expect(readdirSync(join(d, "sous"))).toEqual(["memoire.json"]);
    expect(readData(p)).toBe('{"secret":"x"}');
    // the same bytes under another name are refused
    const q = join(d, "sous", "journal.json");
    writeFileSync(q, raw);
    expect(() => readData(q)).toThrow(SecureFileError);
  });

  it("a pre-existing temp file with loose permissions is tightened and replaced", () => {
    const d = dir();
    const p = join(d, "memoire.json");
    writeFileSync(`${p}.tmp`, "old", { mode: 0o644 });
    setDataCodec(makeCodec(randomBytes(32)));
    writeData(p, "x");
    expect(statSync(p).mode & 0o777).toBe(0o600);
    expect(existsSync(`${p}.tmp`)).toBe(false);
  });

  it("legacy plaintext on disk is still read once a key is set", () => {
    const p = join(dir(), "memoire.json");
    writeFileSync(p, '{"a":1}');
    setDataCodec(makeCodec(randomBytes(32)));
    expect(readData(p)).toBe('{"a":1}');
  });

  it("a failed write leaves the old file intact and no temp file", () => {
    const d = dir();
    const p = join(d, "memoire.json");
    writeFileSync(p, "ancien");
    const failing = {
      renameSync: () => {
        throw new Error("disque plein");
      },
    };
    expect(() => writeData(p, "nouveau", { fs: failing })).toThrow();
    expect(readFileSync(p, "utf8")).toBe("ancien");
    expect(existsSync(`${p}.tmp`)).toBe(false);
  });

  it("an explicit codec in deps overrides the registry", () => {
    const p = join(dir(), "a.json");
    const c = makeCodec(randomBytes(32));
    writeData(p, "x", { codec: c });
    expect(isEncrypted(readFileSync(p, "utf8"))).toBe(true);
    expect(readData(p, { codec: c })).toBe("x");
    expect(() => readData(p)).toThrow(SecureFileError); // registry is still PLAIN_CODEC
  });
});
