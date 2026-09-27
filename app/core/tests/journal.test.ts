import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EMPTY_JOURNAL, MAX_ENTRIES, addEntry, forgetInJournal, commandText, dayKey, describeEntry, entriesFor, localSummary } from "../journal.js";
import { loadJournal, saveJournal } from "../journalStore.js";

const at = (day: number, hour: number, min = 0) => new Date(2026, 8, day, hour, min); // September 2026, local

describe("journal entries", () => {
  it("masks commands holding a secret and shortens long ones", () => {
    expect(commandText("analyse ce projet")).toBe("analyse ce projet");
    expect(commandText("le mot de passe est hunter2, connecte-toi")).toBe("(commande masquée)");
    expect(commandText("x".repeat(200)).length).toBeLessThanOrEqual(80);
  });

  it("dates entries and keeps 90 days and 2000 entries at most", () => {
    let j = addEntry(EMPTY_JOURNAL, { type: "tache", texte: "vieille", issue: "reussie" }, at(1, 9));
    j = addEntry(j, { type: "tache", texte: "récente", issue: "reussie" }, new Date(2026, 11, 15, 9)); // > 90 days later
    expect(j.entries.map((e) => e.texte)).toEqual(["récente"]);
    let big = EMPTY_JOURNAL;
    for (let i = 0; i < MAX_ENTRIES + 10; i++) big = addEntry(big, { type: "appris", texte: `n${i}` }, at(20, 9, 0));
    expect(big.entries).toHaveLength(MAX_ENTRIES);
    expect(big.entries[0].texte).toBe("n10");
  });

  it("selects today, yesterday and the last 7 days in local time", () => {
    let j = EMPTY_JOURNAL;
    for (const [d, h, t] of [[20, 23, "semaine"], [26, 23, "hier"], [27, 0, "aujourd'hui minuit"], [27, 9, "aujourd'hui"]] as const) {
      j = addEntry(j, { type: "appris", texte: t }, at(d, h));
    }
    const now = at(27, 12);
    expect(entriesFor(j, "aujourdhui", now).map((e) => e.texte)).toEqual(["aujourd'hui minuit", "aujourd'hui"]);
    expect(entriesFor(j, "hier", now).map((e) => e.texte)).toEqual(["hier"]);
    expect(entriesFor(j, "semaine", now).map((e) => e.texte)).toEqual(["hier", "aujourd'hui minuit", "aujourd'hui"]);
    expect(dayKey(now)).toBe("2026-09-27");
  });

  it("describes entries as short lines of data", () => {
    const e = { date: at(27, 9, 5).toISOString(), type: "tache" as const, texte: "analyse ce projet", issue: "echouee" as const };
    expect(describeEntry(e)).toBe("09:05 tâche échouée : « analyse ce projet »");
  });

  it("summarises a period locally", () => {
    const now = at(27, 12);
    let j = addEntry(EMPTY_JOURNAL, { type: "tache", texte: "a", issue: "reussie" }, at(27, 9));
    j = addEntry(j, { type: "tache", texte: "b", issue: "echouee" }, at(27, 10));
    j = addEntry(j, { type: "appris", texte: "tu aimes Rust" }, at(27, 10));
    expect(localSummary(entriesFor(j, "aujourdhui", now), "aujourdhui"))
      .toEqual({ jp: "告。今日は二件のタスクを行いました。", fr: "Aujourd'hui : 2 tâches (1 échec), j'ai appris 1 chose." });
    expect(localSummary([], "hier")).toEqual({ jp: "告。特筆すべき出来事はありません。", fr: "Je n'ai rien vécu de notable hier." });
  });
});

describe("journal.json", () => {
  const file = () => join(mkdtempSync(join(tmpdir(), "sage-journal-")), "journal.json");

  it("saves safely and loads back", () => {
    const p = file();
    const j = addEntry(EMPTY_JOURNAL, { type: "evolution", texte: "Raphael" }, at(27, 9));
    saveJournal(p, j);
    expect(loadJournal(p).data).toEqual(j);
  });

  it("keeps only valid entries of a hand-edited file, and puts an unreadable one aside", () => {
    const p = file();
    writeFileSync(p, JSON.stringify({ version: 1, entries: [{ date: "2026-09-27T09:00:00.000Z", type: "appris", texte: "ok" },
      { date: "pas une date", type: "appris", texte: "x" }, { date: "2026-09-27T09:00:00.000Z", type: "inconnu", texte: "x" }, 3],
      remarques: "x" }));
    expect(loadJournal(p).data).toEqual({ ...EMPTY_JOURNAL, entries: [{ date: "2026-09-27T09:00:00.000Z", type: "appris", texte: "ok" }] });
    writeFileSync(p, "{ cassé");
    expect(loadJournal(p).warning).toContain("journal.json.corrompu-");
  });
});

describe("forgetting in the journal", () => {
  it("removes forgotten text from what the journal says it learned", () => {
    let j = addEntry(EMPTY_JOURNAL, { type: "appris", texte: "le code du wifi est X ; tu aimes Rust" }, at(27, 9));
    j = addEntry(j, { type: "appris", texte: "tu travailles en TypeScript" }, at(27, 9));
    const one = forgetInJournal(j, ["le code du wifi est X"]);
    expect(one.entries.map((e) => e.texte)).toEqual(["(oublié) ; tu aimes Rust", "tu travailles en TypeScript"]);
    expect(forgetInJournal(j, "tout").entries.map((e) => e.texte)).toEqual(["(oublié)", "(oublié)"]);
  });
});

describe("attempts", () => {
  it("keeps the number of attempts of a task", () => {
    const f = join(mkdtempSync(join(tmpdir(), "j-")), "journal.json");
    writeFileSync(f, JSON.stringify({ version: 1, entries: [{ date: new Date().toISOString(), type: "tache", texte: "x", issue: "reussie", tentatives: 2 },
      { date: new Date().toISOString(), type: "tache", texte: "y", tentatives: "trois" }], remarques: {} }));
    const d = loadJournal(f).data;
    expect(d.entries[0].tentatives).toBe(2);
    expect(d.entries[1]).not.toHaveProperty("tentatives");
  });
});
