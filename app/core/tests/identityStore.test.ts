import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadIdentity, saveIdentity } from "../identityStore.js";

const dir = () => mkdtempSync(join(tmpdir(), "identity-"));
const NOW = new Date("2026-10-11T10:00:00.000Z");

describe("identity store", () => {
  it("no file: nobody, nothing written", () => {
    const p = join(dir(), "identite.json");
    expect(loadIdentity(p, NOW)).toEqual({ identity: { name: null, sayName: false }, warning: null });
    expect(existsSync(p)).toBe(false);
  });

  it("round trip, mode 0600, no temporary file left", () => {
    const d = dir();
    const p = join(d, "sous", "identite.json");
    expect(saveIdentity(p, { name: "  Aki ", sayName: true })).toBe(true);
    expect(loadIdentity(p, NOW).identity).toEqual({ name: "Aki", sayName: true });
    expect(statSync(p).mode & 0o777).toBe(0o600);
    expect(readdirSync(join(d, "sous"))).toEqual(["identite.json"]);
    expect(saveIdentity(p, { name: "Bo", sayName: false })).toBe(true);
    expect(statSync(p).mode & 0o777).toBe(0o600);
    expect(loadIdentity(p, NOW).identity).toEqual({ name: "Bo", sayName: false });
  });

  it("hostile values are cleaned on save and on load", () => {
    const p = join(dir(), "identite.json");
    saveIdentity(p, { name: "‮Aki\u0007", sayName: "yes" as unknown as boolean });
    expect(JSON.parse(readFileSync(p, "utf8"))).toEqual({ version: 1, name: "Aki", sayName: false });
    writeFileSync(p, JSON.stringify({ version: 1, name: "‮" + "b".repeat(80), sayName: 1 }));
    expect(loadIdentity(p, NOW).identity).toEqual({ name: "b".repeat(40), sayName: false });
    writeFileSync(p, JSON.stringify({ version: 1, name: { a: 1 }, sayName: true }));
    expect(loadIdentity(p, NOW).identity).toEqual({ name: null, sayName: true });
    expect(saveIdentity(p, { name: 42 as unknown as string, sayName: true })).toBe(true);
    expect(loadIdentity(p, NOW).identity).toEqual({ name: null, sayName: true });
  });

  it.each(["not json", "[1]", '{"version":2,"name":"x"}', "null"])("damaged file %s is set aside, never thrown", (raw) => {
    const d = dir();
    const p = join(d, "identite.json");
    writeFileSync(p, raw);
    const r = loadIdentity(p, NOW);
    expect(r.identity).toEqual({ name: null, sayName: false });
    expect(r.warning).toMatch(/identite\.json\.corrompu-/);
    expect(r.warning).not.toContain(d);
    expect(existsSync(p)).toBe(false);
    expect(readdirSync(d).some((f) => f.startsWith("identite.json.corrompu-"))).toBe(true);
  });

  it("an unwritable location returns false instead of throwing", () => {
    const d = dir();
    const blocker = join(d, "fichier");
    writeFileSync(blocker, "x");
    expect(saveIdentity(join(blocker, "identite.json"), { name: "Aki", sayName: true })).toBe(false);
  });

  it("an unreadable file is left alone and read as nobody", () => {
    const p = join(dir(), "identite.json");
    writeFileSync(p, "{}");
    chmodSync(p, 0o000);
    expect(() => loadIdentity(p, NOW)).not.toThrow();
    chmodSync(p, 0o600);
  });

  it("the katakana reading round-trips, and an old file without it loads unchanged", () => {
    const p = join(dir(), "identite.json");
    expect(saveIdentity(p, { name: "Naflase", sayName: true, reading: "ナフラセ" })).toBe(true);
    expect(loadIdentity(p, NOW).identity).toEqual({ name: "Naflase", sayName: true, reading: "ナフラセ" });
    writeFileSync(p, JSON.stringify({ version: 1, name: "Aki", sayName: true }));
    expect(loadIdentity(p, NOW).identity).toEqual({ name: "Aki", sayName: true });
    expect(loadIdentity(p, NOW).warning).toBeNull();
  });

  it.each(["Naflase", "なふらせ", "ア".repeat(25), "", 42, null])("an invalid reading (%s) is dropped on save and on load", (bad) => {
    const p = join(dir(), "identite.json");
    saveIdentity(p, { name: "Aki", sayName: true, reading: bad as string });
    expect(loadIdentity(p, NOW).identity).toEqual({ name: "Aki", sayName: true });
    writeFileSync(p, JSON.stringify({ version: 1, name: "Aki", sayName: true, reading: bad }));
    expect(loadIdentity(p, NOW).identity).toEqual({ name: "Aki", sayName: true });
  });
});
