import { describe, expect, it } from "vitest";
import { norm } from "../quick.js";
import { AUTO_STRIKES_MAX, nextTask, openTasks, parseTaskFile, parseTodoLines, strikesFrom, TASK_TEXT_MAX, TASKS_PER_SOURCE } from "../tasks.js";
import type { Task, TaskSource } from "../tasks.js";

const task = (texte: string, source: TaskSource = "fichier"): Task => ({ id: norm(texte), texte, source });
const now = "2026-10-22T10:00:00.000Z";

describe("tasks", () => {
  it("reads unchecked file tasks in order and keeps at most fifty", () => {
    expect(parseTaskFile("- [ ] Écrire le tri\n- [x] fini\n* [ ] tests")).toEqual([
      task("Écrire le tri"), task("tests"),
    ]);
    expect(parseTaskFile("  - [ ] nested\r\n* [X] done\n- [ ]  \nplain text")).toEqual([task("nested")]);
    expect(TASKS_PER_SOURCE).toBe(50);
    expect(parseTaskFile(Array.from({ length: 60 }, (_, i) => `- [ ] tâche ${i}`).join("\n")))
      .toEqual(Array.from({ length: 50 }, (_, i) => task(`tâche ${i}`)));
  });

  it("hostile task lines are cut and stripped", () => {
    const [found] = parseTaskFile("- [ ] \u0000\u202E" + "x".repeat(10_000));
    expect(TASK_TEXT_MAX).toBe(120);
    expect(found.texte).toBe("x".repeat(120));
    expect(found.texte).not.toMatch(/[\p{Cc}\p{Cf}]/u);
    expect(found.id).toBe(norm(found.texte));
  });

  it("reads TODO text after the marker and keeps at most fifty", () => {
    expect(parseTodoLines("src/a.ts:12:// TODO: trier la liste\nb.py:3:# TODO(x) gérer les erreurs")).toEqual([
      task("trier la liste", "todo"), task("gérer les erreurs", "todo"),
    ]);
    expect(parseTodoLines("src/TODO:12:// nothing\na.ts:2:// TODO \u202Egérer\u0000\na.ts:3:// TODO: \na.ts:4:// TODOS later"))
      .toEqual([task("gérer", "todo")]);
    expect(parseTodoLines(Array.from({ length: 60 }, (_, i) => `a.ts:${i + 1}:// TODO: tâche ${i}`).join("\n")))
      .toHaveLength(50);
    expect(parseTodoLines("a.ts:1:// TODO: " + "x".repeat(10_000))[0].texte).toHaveLength(120);
  });

  it("orders sources, merges identities and removes struck tasks", () => {
    const fichier = [task("Écrire le tri"), task("Terminée")];
    const dictees = [task("éCRIRE LE TRI", "dictee"), task("Ajouter les tests", "dictee")];
    const todo = [task("ajouter les TESTS", "todo"), task("Documenter", "todo")];
    expect(openTasks({ fichier, dictees, todo }, [{ id: "terminee", commit: "abc", at: now, auto: true }]))
      .toEqual([fichier[0], dictees[1], todo[1]]);
    expect(openTasks({ fichier: [task("Un"), { ...task("Deux"), id: "un" }], dictees: [], todo: [] }, []))
      .toEqual([task("Un")]);
    expect(fichier).toHaveLength(2);
  });

  it("returns the first open task or null", () => {
    const first = task("Écrire le tri");
    expect(nextTask([first, task("tests")])).toBe(first);
    expect(nextTask([])).toBeNull();
  });

  it("strikes a task covered by a commit", () => {
    const open = [task("Écrire le tri par insertion")];
    expect(strikesFrom(open, [{ hash: "abc", sujet: "feat: écrire le tri par insertion" }], new Set(), now))
      .toEqual([{ id: open[0].id, commit: "abc", at: now, auto: true }]);
  });

  it("cleans commit subjects without applying the shorter task text limit", () => {
    expect(strikesFrom([task("Écrire le tri")], [{ hash: "abc", sujet: "prefix ".repeat(20) + "écri\u0000re le tri\u202E" }], new Set(), now))
      .toEqual([{ id: "ecrire le tri", commit: "abc", at: now, auto: true }]);
  });

  it("matches all significant words as words regardless of order", () => {
    const open = [task("Gérer les erreurs réseau")];
    expect(strikesFrom(open, [{ hash: "abc", sujet: "reseau: erreurs mieux gerees, gerer les echecs" }], new Set(), now)).toHaveLength(1);
    expect(strikesFrom(open, [{ hash: "abc", sujet: "gerer le reseau" }], new Set(), now)).toEqual([]);
    expect(strikesFrom([task("cache tests")], [{ hash: "abc", sujet: "cached tests" }], new Set(), now)).toEqual([]);
  });

  it("a vague commit strikes nothing", () => {
    expect(strikesFrom([task("Écrire le tri")], [{ hash: "abc", sujet: "fix stuff" }, { hash: "def", sujet: "update" }], new Set(), now))
      .toEqual([]);
  });

  it("requires two significant words or a complete multiword phrase", () => {
    expect(strikesFrom([task("tests")], [{ hash: "abc", sujet: "add tests" }], new Set(), now)).toEqual([]);
    expect(strikesFrom([task("ajouter des tests")], [{ hash: "abc", sujet: "ajouter des tests unitaires" }], new Set(), now)).toHaveLength(1);
    expect(strikesFrom([task("le tri")], [{ hash: "abc", sujet: "feat: le tri rapide" }], new Set(), now)).toHaveLength(1);
    expect(strikesFrom([task("!!!")], [{ hash: "abc", sujet: "fix stuff" }], new Set(), now)).toEqual([]);
  });

  it("at most three strikes per check", () => {
    const open = Array.from({ length: 10 }, (_, i) => task(`tests partie ${i}`));
    expect(AUTO_STRIKES_MAX).toBe(3);
    expect(strikesFrom(open, [{ hash: "abc", sujet: "tests partie" }], new Set(), now).map((s) => s.id))
      .toEqual(open.slice(0, 3).map((t) => t.id));
  });

  it("never strikes a refused pair and strikes each identity once", () => {
    const open = [task("ajouter des tests")];
    const commits = [{ hash: "abc", sujet: "ajouter des tests" }, { hash: "def", sujet: "ajouter des tests" }];
    expect(strikesFrom(open, commits.slice(0, 1), new Set([`${open[0].id}|abc`]), now)).toEqual([]);
    expect(strikesFrom([...open, ...open], commits, new Set([`${open[0].id}|abc`]), now))
      .toEqual([{ id: open[0].id, commit: "def", at: now, auto: true }]);
  });
});
