import { randomBytes } from "node:crypto";
import * as nodeFs from "node:fs";
import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PLAIN_CODEC, encryptAtRest, encryptedCopies, hasEncryptedData, isEncrypted, keyOpensData, makeCodec, readData, writeData, type DataCodec } from "../secureFile.js";

const dir = () => mkdtempSync(join(tmpdir(), "sage-migrate-"));
const MEMO = JSON.stringify({ version: 1, projets: {}, lecons: [{ texte: "souvenir", projet: null, date: "2026-10-01" }], habitudes: {} }) + "\n";
const JOURNAL = JSON.stringify({ version: 1, entries: [] }) + "\n";

describe("encryptAtRest (start-up migration)", () => {
  it("encrypts every plain file under its own name, 0600, no plaintext or temp file left; a second run is a no-op", () => {
    const d = dir();
    const codec = makeCodec(randomBytes(32));
    const files = ["memoire.json", "journal.json", "travail.json"].map((n) => join(d, n));
    writeFileSync(files[0], MEMO);
    writeFileSync(files[1], JOURNAL); // travail.json absent
    expect(encryptAtRest(files, { codec })).toEqual({ encrypted: 2, unchanged: 1, left: 0, failed: 0 });
    for (const [p, text] of [[files[0], MEMO], [files[1], JOURNAL]] as const) {
      const stored = readFileSync(p, "utf8");
      expect(isEncrypted(stored)).toBe(true);
      expect(stored).not.toContain("souvenir");
      expect(readData(p, { codec })).toBe(text); // bound to the original name, not the temp one
      expect(statSync(p).mode & 0o777).toBe(0o600);
    }
    expect(readdirSync(d).sort()).toEqual(["journal.json", "memoire.json"]);
    const once = readFileSync(files[0]);
    expect(encryptAtRest(files, { codec })).toEqual({ encrypted: 0, unchanged: 3, left: 0, failed: 0 });
    expect(readFileSync(files[0]).equals(once)).toBe(true);
  });

  it("a failed read-back leaves the original byte-identical and removes the temp file", () => {
    const d = dir();
    const p = join(d, "memoire.json");
    writeFileSync(p, MEMO);
    const real = makeCodec(randomBytes(32));
    const liar: DataCodec = { encode: real.encode, decode: (n, s) => `${real.decode(n, s)} ` }; // read-back differs
    expect(encryptAtRest([p], { codec: liar })).toEqual({ encrypted: 0, unchanged: 0, left: 0, failed: 1 });
    expect(readFileSync(p, "utf8")).toBe(MEMO);
    expect(readdirSync(d)).toEqual(["memoire.json"]);
  });

  it("a write failure (disk full) leaves the original untouched", () => {
    const d = dir();
    const p = join(d, "journal.json");
    writeFileSync(p, JOURNAL);
    const fs = { writeFileSync: (() => { throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" }); }) as typeof nodeFs.writeFileSync };
    expect(encryptAtRest([p], { codec: makeCodec(randomBytes(32)), fs }).failed).toBe(1);
    expect(readFileSync(p, "utf8")).toBe(JOURNAL);
    expect(readdirSync(d)).toEqual(["journal.json"]);
  });

  it("an original changed during the migration is not replaced", () => {
    const d = dir();
    const p = join(d, "memoire.json");
    writeFileSync(p, MEMO);
    let reads = 0;
    const fs = { readFileSync: ((path: string, enc: BufferEncoding) => {
      if (path === p && ++reads === 2) writeFileSync(p, JOURNAL); // someone writes between the first read and the rename
      return nodeFs.readFileSync(path, enc);
    }) as typeof nodeFs.readFileSync };
    expect(encryptAtRest([p], { codec: makeCodec(randomBytes(32)), fs }).failed).toBe(1);
    expect(readFileSync(p, "utf8")).toBe(JOURNAL);
    expect(readdirSync(d)).toEqual(["memoire.json"]);
  });

  it("a plain file that is not JSON is left as it is, for the store's damaged-file handling", () => {
    const d = dir();
    const p = join(d, "suggestions.json");
    writeFileSync(p, "{abîmé");
    expect(encryptAtRest([p], { codec: makeCodec(randomBytes(32)) })).toEqual({ encrypted: 0, unchanged: 0, left: 1, failed: 0 });
    expect(readFileSync(p, "utf8")).toBe("{abîmé");
  });

  it("an envelope under another key is never touched; without a key nothing happens", () => {
    const d = dir();
    const p = join(d, "memoire.json");
    writeData(p, MEMO, { codec: makeCodec(randomBytes(32)) });
    const before = readFileSync(p);
    expect(encryptAtRest([p], { codec: makeCodec(randomBytes(32)) }).unchanged).toBe(1);
    expect(readFileSync(p).equals(before)).toBe(true);
    const q = join(d, "journal.json");
    writeFileSync(q, JOURNAL);
    expect(encryptAtRest([q], { codec: PLAIN_CODEC })).toEqual({ encrypted: 0, unchanged: 1, left: 0, failed: 0 });
    expect(readFileSync(q, "utf8")).toBe(JOURNAL);
  });
});

describe("hasEncryptedData", () => {
  it("true only when one of the files holds an envelope; absent files do not count", () => {
    const d = dir();
    const a = join(d, "memoire.json");
    const b = join(d, "journal.json");
    expect(hasEncryptedData([a, b])).toBe(false);
    writeFileSync(a, MEMO);
    expect(hasEncryptedData([a, b])).toBe(false);
    writeData(b, JOURNAL, { codec: makeCodec(randomBytes(32)) });
    expect(hasEncryptedData([a, b])).toBe(true);
  });

  it("also counts the encrypted copies set aside (.corrompu-*, avant-restauration-*/), never other files", () => {
    const d = dir();
    const a = join(d, "memoire.json");
    const enc = makeCodec(randomBytes(32)).encode("memoire.json", MEMO);
    nodeFs.writeFileSync(join(d, "autre.json.corrompu-x"), enc);
    expect(hasEncryptedData([a])).toBe(false);
    const aside = join(d, "memoire.json.corrompu-2026-10-01T10-00-00-000Z");
    nodeFs.writeFileSync(aside, enc);
    expect(hasEncryptedData([a])).toBe(true);
    nodeFs.rmSync(aside);
    nodeFs.mkdirSync(join(d, "avant-restauration-2026"));
    nodeFs.writeFileSync(join(d, "avant-restauration-2026", "memoire.json"), enc);
    expect(hasEncryptedData([a])).toBe(true);
    expect(encryptedCopies([a]).sort()).toEqual([a, join(d, "avant-restauration-2026", "memoire.json")].sort());
  });
});

describe("keyOpensData", () => {
  it("opens / refused / none, an aside copy decoded under its original name", () => {
    const d = dir();
    const key = randomBytes(32);
    const a = join(d, "memoire.json");
    expect(keyOpensData(key, [a])).toBe("none");
    nodeFs.writeFileSync(a, MEMO); // plain: proves nothing
    expect(keyOpensData(key, [a])).toBe("none");
    nodeFs.writeFileSync(join(d, "memoire.json.corrompu-2026"), makeCodec(key).encode("memoire.json", MEMO));
    expect(keyOpensData(key, encryptedCopies([a]))).toBe("opens");
    expect(keyOpensData(randomBytes(32), encryptedCopies([a]))).toBe("refused");
    writeData(a, MEMO, { codec: makeCodec(randomBytes(32)) }); // one file under another key, one aside copy under ours
    expect(keyOpensData(key, encryptedCopies([a]))).toBe("opens");
  });
});

describe("writeData private option", () => {
  it("plain text written 0600 when asked", () => {
    const p = join(dir(), "identite.json");
    writeData(p, "{}", { codec: PLAIN_CODEC, private: true });
    expect(readFileSync(p, "utf8")).toBe("{}");
    expect(statSync(p).mode & 0o777).toBe(0o600);
  });
});
