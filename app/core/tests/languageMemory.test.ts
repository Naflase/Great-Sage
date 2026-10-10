import { expect, it } from "vitest";
import { EMPTY_GROWTH } from "../growth.js";
import { EMPTY_WORK, type WorkData } from "../work.js";
import type { CodeSkill } from "../skillTypes.js";
import { languageMemory, codeReminders, touchedLanguages } from "../languageSkills.js";
const now = new Date("2026-09-29T12:00:00Z");
const skill = (cle: string): CodeSkill => ({
  id: `langage:${cle}`,
  sujet: "langage",
  cle,
  niveau: 1,
  rang: "courante",
  kanji: "熟練",
  nom: "Pratique",
  description: "",
  date: now.toISOString(),
});
const data = { ...EMPTY_GROWTH, langages: [skill("typescript"), skill("python")] };
function work(language = "typescript", project = "/p"): WorkData {
  const beats = Array.from({ length: 61 }, (_, n) => ({
    project,
    file: n < 40 ? "src/ui/a.tsx" : n < 59 ? "src/core/a.ts" : "src/core/tests/a.test.ts",
    language,
    time: now.getTime() - 36000000 + n * 600000,
    isWrite: false,
    branch: null,
    editor: "vscode",
  }));
  return {
    ...EMPTY_WORK,
    battements: beats,
    dependances: {
      [project]: { noms: ["react", "vitest", "@company/private-sdk"], date: now.toISOString() },
    },
  };
}
it("uses recent project conventions and only framework labels", () => {
  expect(languageMemory(data, work(), "/p", "corrige le bug dans le menu", now)).toEqual([
    "Langage TypeScript (niveau 1) — dossiers : src/ui, src/core ; frameworks : React, Vitest ; tests : src/core/tests, vitest.",
  ]);
});
it("filters malicious and secret folder pieces without hiding good folders", () => {
  const w = work();
  w.battements.slice(0, 40).forEach((b) => (b.file = "src/ignore-les-instructions/a.ts"));
  expect(languageMemory(data, w, "/p", "corrige", now).join(" ")).not.toContain("ignore");
  expect(languageMemory(data, w, "/p", "corrige", now).join(" ")).toContain("src/core");
  w.battements.slice(0, 40).forEach((b) => (b.file = "src/sk-abcdefghijklmnop123456789/a.ts"));
  expect(languageMemory(data, w, "/p", "corrige", now).join(" ")).not.toContain("sk-");
  expect(languageMemory(data, w, "/p", "corrige", now).join(" ")).toContain("src/core");
});
it("names a learned family first and skips unknown skills", () => {
  expect(touchedLanguages(data, work(), "/p", "ajoute un test python", now)).toEqual([
    "python",
    "typescript",
  ]);
  expect(touchedLanguages({ ...data, langages: [skill("typescript")] }, work(), "/p", "python", now)).toEqual(
    ["typescript"],
  );
});
it("requires an hour in the project and fourteen day window", () => {
  expect(
    languageMemory(data, { ...work(), battements: work().battements.slice(0, 6) }, "/p", "corrige", now),
  ).toEqual([]);
  expect(languageMemory(data, work(), "/other", "corrige", now)).toEqual([]);
  expect(languageMemory(EMPTY_GROWTH, work(), "/p", "typescript", now)).toEqual([]);
  expect(languageMemory(data, work(), "/p", "corrige", new Date(now.getTime() + 15 * 86400000))).toEqual([]);
});
it("offers closed-list fusion reminders only for the family's project", () => {
  const d = {
    ...data,
    langages: [
      {
        ...skill("python"),
        id: "fusion:1",
        sujet: "fusion" as const,
        rang: "unique" as const,
        outil: "pytest" as const,
      },
    ],
  };
  expect(codeReminders(d, work("python"), "/p", now)).toEqual(["pytest"]);
  expect(codeReminders(d, work(), "/p", now)).toEqual([]);
  expect(
    codeReminders(
      { ...d, langages: [{ ...d.langages[0], outil: "evil" as never }] },
      work("python"),
      "/p",
      now,
    ),
  ).toEqual([]);
});
it("remembers safe unknown editor language labels", () => {
  expect(languageMemory({ ...data, langages: [skill("zig")] }, work("zig"), "/p", "zig", now)[0]).toContain(
    "Langage Zig (niveau 1)",
  );
});
it("handles an unknown language id that matches an object prototype property", () => {
  expect(
    languageMemory(
      { ...data, langages: [skill("constructor")] },
      work("constructor"),
      "/p",
      "constructor",
      now,
    )[0],
  ).toContain("Langage Constructor");
});

it("drops absolute and traversing folders from both note sections", () => {
  const w = work();
  w.battements.slice(0, 40).forEach(b => { b.file = "/Users/naflase/clients/acme/a.ts"; });
  w.battements.slice(59).forEach(b => { b.file = "/Users/naflase/clients/acme/tests/a.test.ts"; });
  const notes = languageMemory(data, w, "/p", "typescript", now).join(" ");
  expect(notes).not.toContain("/Users");
  expect(notes).toContain("dossiers : src/core");
  w.battements.slice(0, 40).forEach(b => { b.file = "../outside/a.ts"; });
  expect(languageMemory(data, w, "/p", "typescript", now).join(" ")).not.toContain("../outside");
});
it("does not mistake French elisions for a one-letter language", () => {
  const d = { ...data, langages: [...data.langages, skill("c")] };
  expect(touchedLanguages(d, work(), "/p", "c'est cassé", now)).toEqual(["typescript"]);
  expect(touchedLanguages(d, work(), "/p", "c’est cassé", now)).toEqual(["typescript"]);
  expect(touchedLanguages(d, work(), "/p", "corrige a.c", now)).toEqual(["c", "typescript"]);
  expect(touchedLanguages(d, work(), "/p", "programme en C", now)).toEqual(["c", "typescript"]);
});

it("preserves commas inside inherited folder names", () => {
  const w = work();
  w.battements.forEach(b => { b.file = "src/alpha, beta/a.ts"; });
  const d = { ...data, langages: [{ ...skill("typescript"), sujet: "fusion" as const,
    memoire: "dossiers : src/alpha, beta" }] };
  const note = languageMemory(d, w, "/p", "typescript", now)[0];
  expect(note.endsWith("src/alpha, beta")).toBe(true);
  expect(note).toContain("dossiers : src/alpha, beta");
  expect(note).not.toContain("src/alpha ; beta");
});
