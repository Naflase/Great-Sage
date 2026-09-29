import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EMPTY_MEMORY, loadMemory, saveMemory } from "../memoryStore.js";

const file = () => join(mkdtempSync(join(tmpdir(), "sage-mem-")), "memoire.json");

describe("memoire.json", () => {
  it("starts empty, then saves safely and loads back", () => {
    const p = file();
    expect(loadMemory(p)).toEqual({ data: EMPTY_MEMORY, warning: null });
    const data = { ...EMPTY_MEMORY, lecons: [{ texte: "utiliser pnpm", projet: "/p", date: "d" }] };
    saveMemory(p, data);
    expect(existsSync(`${p}.tmp`)).toBe(false);
    expect(loadMemory(p).data).toEqual(data);
  });

  it("puts an unreadable file aside and starts afresh with a warning", () => {
    const p = file();
    writeFileSync(p, "{ pas du json");
    const r = loadMemory(p, new Date("2026-09-27T10:00:00Z"));
    expect(r.data).toEqual(EMPTY_MEMORY);
    expect(r.warning).toContain("memoire.json.corrompu-");
    expect(readdirSync(join(p, "..")).some((f) => f.startsWith("memoire.json.corrompu-"))).toBe(true);
  });

  it("keeps only valid entries of a hand-edited file", () => {
    const p = file();
    writeFileSync(p, JSON.stringify({
      version: 1,
      projets: { "/p": { resume: "ok", maj: "d" }, "/q": { resume: 3 }, "/r": "x" },
      lecons: [{ texte: "ok", projet: null, date: "d" }, { texte: 5 }, "x"],
      habitudes: { a: { libelle: "A", fois: ["d", 3] }, b: { libelle: 2, fois: [] }, c: "x" },
    }));
    expect(loadMemory(p).data).toEqual({
      version: 1, projets: { "/p": { resume: "ok", maj: "d" } }, lecons: [{ texte: "ok", projet: null, date: "d" }],
      habitudes: { a: { libelle: "A", fois: ["d"] } },
    });
    expect(JSON.parse(readFileSync(p, "utf8")).version).toBe(1); // not rewritten on load
  });

  it("drops habits recorded before the filter: secrets and bare answers", () => {
    const f = join(mkdtempSync(join(tmpdir(), "m-")), "memoire.json");
    const d = "2026-09-27T10:00:00.000Z";
    writeFileSync(f, JSON.stringify({ ...EMPTY_MEMORY, habitudes: {
      "tache:oui": { libelle: "« oui »", fois: [d] },
      "tache:mon mot de passe est hunter2": { libelle: "« mon mot de passe est hunter2 »", fois: [d] },
      "tache:lance les tests": { libelle: "« lance les tests »", fois: [d] },
    } }));
    expect(Object.keys(loadMemory(f).data.habitudes)).toEqual(["tache:lance les tests"]);
  });
});


it("caps hand-edited lessons after dropping malformed entries", () => {
  const p = file();
  const lecons = Array.from({ length: 60 }, (_, i) => ({ texte: `leçon ${i}`, date: "d", projet: null }));
  writeFileSync(p, JSON.stringify({ ...EMPTY_MEMORY, lecons: [...lecons, null, { texte: 3 }] }));
  expect(loadMemory(p).data.lecons).toEqual(lecons.slice(10));
});


it("honours an increased lesson limit at load", () => {
  const p = file();
  const lecons = Array.from({ length: 210 }, (_, i) => ({ texte: `leçon ${i}`, date: "d", projet: null }));
  writeFileSync(p, JSON.stringify({ ...EMPTY_MEMORY, lecons }));
  expect(loadMemory(p, new Date(), { lecons: 200 }).data.lecons).toEqual(lecons.slice(10));
});
