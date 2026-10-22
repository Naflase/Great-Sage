import { describe, expect, it } from "vitest";
import type { Roadmap } from "../learnTypes.js";
import { currentStep, editRoadmap, markDone, proposalFor, roadmapFiles, stepsFromCommits, undoLast } from "../learnRoadmap.js";

const now = "2026-10-23T10:00:00.000Z";
const roadmap = (n = 4): Roadmap => ({ objectif: "Build tasks", validee: false, maj: now,
  etapes: Array.from({ length: n }, (_, i) => ({ id: `s${i + 1}`, titre: "Add the POST tasks route", minutes: 10,
    fichiers: ["src/tasks.ts"], symbole: "tasks", etat: i === 0 ? "en_cours" : "a_faire" })) });

describe("learnRoadmap", () => {
  it("filters and bounds file patterns", () => {
    expect(roadmapFiles(undefined)).toEqual([]);
    expect(roadmapFiles(["README.md", "../secret", "src/*.ts", "x".repeat(121)])).toEqual(["README.md", "src/*.ts"]);
    expect(roadmapFiles(Array.from({ length: 8 }, (_, i) => `${i}.md`))).toHaveLength(5);
  });
  it("finds and marks the first unfinished step", () => {
    const r = roadmap(); r.etapes[0].etat = r.etapes[1].etat = "faite";
    expect(currentStep(r)).toMatchObject({ id: "s3", etat: "en_cours" });
    r.etapes.forEach(s => { s.etat = "faite"; });
    expect(currentStep(r)).toBeNull();
  });
  it("edits within bounds, preserves ids and sanitises titles", () => {
    const r = roadmap(8);
    expect(editRoadmap(r, { type: "ajouter", titre: "Extra", apres: null }, now)).toEqual(r);
    const moved = editRoadmap(r, { type: "deplacer", id: "s4", vers: 1 }, now);
    expect(moved.etapes.map(s => s.id)).toEqual(["s4", "s1", "s2", "s3", "s5", "s6", "s7", "s8"]);
    const edited = editRoadmap(r, { type: "modifier", id: "s1", titre: `\u202e${"x".repeat(100)}` }, now);
    expect(edited.etapes[0].titre).toBe("x".repeat(80));
    expect(r.etapes[0].titre).toBe("Add the POST tasks route");
    expect(editRoadmap(roadmap(1), { type: "supprimer", id: "s1" }, now).etapes).toHaveLength(1);
    expect(editRoadmap(r, { type: "valider" }, now).validee).toBe(true);
  });
  it("adds unique ids and permits a roadmap below four steps", () => {
    const r = editRoadmap(roadmap(1), { type: "ajouter", titre: "Next", apres: "s1" }, now);
    expect(r.etapes).toHaveLength(2);
    expect(new Set(r.etapes.map(s => s.id)).size).toBe(2);
    expect(editRoadmap(r, { type: "supprimer", id: "s1" }, now).etapes[0].etat).toBe("en_cours");
  });
  it("marks done and undoes the last automatic strike", () => {
    const r = roadmap();
    const done = markDone(r, "s1", "verif", now)!;
    expect(done.rayure).toEqual({ id: "s1", commit: "verif", at: now, auto: true });
    expect(done.feuille.etapes[1].etat).toBe("en_cours");
    const undone = undoLast(done.feuille, [done.rayure, { ...done.rayure, id: "s2", auto: false }])!;
    expect(undone.annulee).toEqual(done.rayure);
    expect(undone.feuille.etapes[0].etat).toBe("en_cours");
    expect(undoLast(r, [])).toBeNull();
    expect(markDone(done.feuille, "s1", "verif", now)).toBeNull();
    expect(markDone(r, "absent", "verif", now)).toBeNull();
  });
  it("reuses commit matching and refused pairs", () => {
    const r = roadmap(1); r.etapes[0].titre = "Ajouter la route POST tasks";
    const commits = [{ hash: "abc", sujet: "feat: ajouter la route post tasks" }];
    expect(stepsFromCommits(r, commits, new Set(), now)).toHaveLength(1);
    expect(stepsFromCommits(r, [{ hash: "abc", sujet: "fix stuff" }], new Set(), now)).toEqual([]);
    expect(stepsFromCommits(r, commits, new Set(["s1|abc"]), now)).toEqual([]);
    r.etapes[0].etat = "faite";
    expect(stepsFromCommits(r, commits, new Set(), now)).toEqual([]);
  });
  it("leaves proposal measurements to the extension", () => {
    const step = roadmap().etapes[0];
    expect(proposalFor(step, 14)).toEqual({ etape: step, fichier: "src/tasks.ts", symbole: "tasks", lignes: 0, secondes: 0 });
  });
});
