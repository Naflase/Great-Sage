import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadIdentity, saveIdentity } from "../identityStore.js";
import { loadJournal, saveJournal } from "../journalStore.js";
import { EMPTY_PROGRESSION, loadProgression, saveProgression } from "../progressionStore.js";
import { EMPTY_MEMORY, loadMemory, saveMemory } from "../memoryStore.js";
import { PLAIN_CODEC, isEncrypted, makeCodec, setDataCodec } from "../secureFile.js";
import { loadSuggestions, saveSuggestions } from "../suggestionsStore.js";
import { EMPTY_WORK } from "../work.js";
import { loadWork, saveWork } from "../workStore.js";
import { EMPTY_SUGGESTIONS } from "../suggestions.js";
import { EMPTY_JOURNAL } from "../journal.js";

const NOW = new Date("2026-10-11T10:00:00.000Z");
const dir = () => mkdtempSync(join(tmpdir(), "sage-protected-"));
afterEach(() => setDataCodec(PLAIN_CODEC));

interface Case {
  name: string;
  /** a plaintext file as the store wrote it before encryption existed; `marker` is a string found in it */
  legacy: string;
  marker: string;
  load(p: string): { value: unknown; warning: string | null; locked?: true };
  /** writes something different from `legacy` */
  save(p: string): void;
}

const CASES: Case[] = [
  { name: "progression.json", marker: "recursion",
    legacy: JSON.stringify({ version: 1, notions: { recursion: { vues: 1, dernier: NOW.toISOString(), difficulte: 3 } } }),
    load: (p) => { const r = loadProgression(p, NOW); return { value: r.data, warning: r.warning, locked: r.locked }; },
    save: (p) => saveProgression(p, { ...EMPTY_PROGRESSION, notions: { autre: { vues: 2, dernier: NOW.toISOString(), difficulte: 2 } } }) },
  { name: "memoire.json", marker: "café de 7 h",
    legacy: JSON.stringify({ ...EMPTY_MEMORY, lecons: [{ texte: "café de 7 h", projet: null, date: "2026-10-01" }] }),
    load: (p) => { const r = loadMemory(p, NOW); return { value: r.data, warning: r.warning, locked: r.locked }; },
    save: (p) => saveMemory(p, { ...EMPTY_MEMORY, lecons: [{ texte: "autre", projet: null, date: "2026-10-02" }] }) },
  { name: "journal.json", marker: "ouvre le projet secret",
    legacy: JSON.stringify({ ...EMPTY_JOURNAL, entries: [{ date: "2026-10-01T08:00:00.000Z", type: "appris", texte: "ouvre le projet secret" }] }),
    load: (p) => { const r = loadJournal(p, NOW); return { value: r.data, warning: r.warning, locked: r.locked }; },
    save: (p) => saveJournal(p, { ...EMPTY_JOURNAL, entries: [{ date: "2026-10-02T08:00:00.000Z", type: "appris", texte: "autre" }] }) },
  { name: "travail.json", marker: "/Users/u/projet-secret",
    legacy: JSON.stringify({ ...EMPTY_WORK, anciens: { "2026-10-01": { total: 60, langages: {}, projets: { "/Users/u/projet-secret": 60 }, frameworks: {} } } }),
    load: (p) => { const r = loadWork(p, NOW); return { value: r.data, warning: r.warning, locked: r.locked }; },
    save: (p) => saveWork(p, { ...EMPTY_WORK, anciens: { "2026-10-02": { total: 5, langages: {}, projets: { "/Users/u/autre": 5 }, frameworks: {} } } }) },
  { name: "suggestions.json", marker: "lance la musique",
    legacy: JSON.stringify({ ...EMPTY_SUGGESTIONS, voix: { derniere: "lance la musique", derniereCode: null } }),
    load: (p) => { const r = loadSuggestions(p, NOW); return { value: r.data, warning: r.warning, locked: r.locked }; },
    save: (p) => saveSuggestions(p, { ...EMPTY_SUGGESTIONS, voix: { derniere: "autre", derniereCode: null } }) },
  { name: "identite.json", marker: "Aki",
    legacy: JSON.stringify({ version: 1, name: "Aki", sayName: true }),
    load: (p) => { const r = loadIdentity(p, NOW); return { value: r.identity, warning: r.warning, locked: r.locked }; },
    save: (p) => { saveIdentity(p, { name: "Bo", sayName: false }); } },
];

describe.each(CASES)("$name encrypted at rest", (c) => {
  it("round trip through the codec: the file is an envelope without the plaintext, and mode 0600", () => {
    setDataCodec(makeCodec(randomBytes(32)));
    const p = join(dir(), c.name);
    c.save(p);
    const stored = readFileSync(p, "utf8");
    expect(isEncrypted(stored)).toBe(true);
    expect(stored).not.toContain("autre");
    expect(statSync(p).mode & 0o777).toBe(0o600);
    const r = c.load(p);
    expect(r.warning).toBeNull();
    expect(r.locked).toBeUndefined();
    expect(JSON.stringify(r.value)).toMatch(/autre|Bo/);
    expect(readdirSync(join(p, ".."))).toEqual([c.name]);
  });

  it("a legacy plaintext file still loads, and the next save writes it encrypted", () => {
    setDataCodec(makeCodec(randomBytes(32)));
    const p = join(dir(), c.name);
    writeFileSync(p, c.legacy);
    const r = c.load(p);
    expect(r.warning).toBeNull();
    expect(JSON.stringify(r.value)).toContain(c.marker);
    c.save(p);
    expect(isEncrypted(readFileSync(p, "utf8"))).toBe(true);
  });

  it("a wrong key locks the store: defaults with a warning and a flag, the file is never set aside nor written", () => {
    const p = join(dir(), c.name);
    setDataCodec(makeCodec(randomBytes(32)));
    c.save(p);
    const before = readFileSync(p);
    setDataCodec(makeCodec(randomBytes(32))); // another key
    const r = c.load(p);
    expect(r.locked).toBe(true);
    expect(r.warning).toMatch(/verrouill/);
    expect(JSON.stringify(r.value)).not.toMatch(/autre|Bo/);
    c.save(p);
    c.save(p);
    expect(readFileSync(p).equals(before)).toBe(true);
    expect(readdirSync(join(p, ".."))).toEqual([c.name]); // nothing set aside, no temp file
  });

  it("no key at all (plain codec) over an encrypted file: locked too, never replaced by plain text", () => {
    const p = join(dir(), c.name);
    setDataCodec(makeCodec(randomBytes(32)));
    c.save(p);
    const before = readFileSync(p);
    setDataCodec(PLAIN_CODEC);
    expect(c.load(p).locked).toBe(true);
    c.save(p);
    expect(readFileSync(p).equals(before)).toBe(true);
  });

  it("a tampered envelope is left byte-identical and locks the store", () => {
    const p = join(dir(), c.name);
    setDataCodec(makeCodec(randomBytes(32)));
    c.save(p);
    const s = readFileSync(p, "utf8");
    const i = s.length - 5;
    const tampered = s.slice(0, i) + (s[i] === "A" ? "B" : "A") + s.slice(i + 1);
    writeFileSync(p, tampered);
    const r = c.load(p);
    expect(r.locked).toBe(true);
    c.save(p);
    expect(readFileSync(p, "utf8")).toBe(tampered);
    expect(readdirSync(join(p, ".."))).toEqual([c.name]);
  });

  it("a save that comes before any load still never clobbers an envelope it cannot open", () => {
    const p = join(dir(), `x-${c.name}`);
    setDataCodec(makeCodec(randomBytes(32)));
    c.save(p);
    const before = readFileSync(p);
    setDataCodec(makeCodec(randomBytes(32)));
    const fresh = join(dir(), c.name);
    writeFileSync(fresh, before); // same bytes, a path this process never loaded
    c.save(fresh);
    expect(readFileSync(fresh).equals(before)).toBe(true);
  });

  it("damaged JSON inside a valid envelope is still set aside, as before", () => {
    const key = randomBytes(32);
    setDataCodec(makeCodec(key));
    const p = join(dir(), c.name);
    writeFileSync(p, makeCodec(key).encode(c.name, "{abîmé"));
    const r = c.load(p);
    expect(r.locked).toBeUndefined();
    expect(r.warning).toMatch(/mise? de côté|mises de côté/);
    expect(existsSync(p)).toBe(false);
  });
});

describe("a save to a locked store says so (« Tout oublier » must not pretend)", () => {
  it("saveMemory, saveJournal and saveSuggestions return false on a locked file, true otherwise", () => {
    const d = dir();
    setDataCodec(makeCodec(randomBytes(32)));
    const files = { m: join(d, "memoire.json"), j: join(d, "journal.json"), s: join(d, "suggestions.json") };
    expect(saveMemory(files.m, EMPTY_MEMORY)).toBe(true);
    expect(saveJournal(files.j, EMPTY_JOURNAL)).toBe(true);
    expect(saveSuggestions(files.s, EMPTY_SUGGESTIONS)).toBe(true);
    setDataCodec(makeCodec(randomBytes(32)));
    loadMemory(files.m, NOW);
    loadJournal(files.j, NOW);
    loadSuggestions(files.s, NOW);
    expect(saveMemory(files.m, EMPTY_MEMORY)).toBe(false);
    expect(saveJournal(files.j, EMPTY_JOURNAL)).toBe(false);
    expect(saveSuggestions(files.s, EMPTY_SUGGESTIONS)).toBe(false);
  });
});
