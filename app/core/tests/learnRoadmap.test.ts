import { describe, expect, it } from "vitest";
import type { Roadmap } from "../learnTypes.js";
import { canAskToRead, currentStep, editRoadmap, markDone, proposalFor, roadmapFiles, stepsFromCommits, undoLast } from "../learnRoadmap.js";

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
  it("undoLast falls back to the latest strike whose step is still done", () => {
    let f = roadmap();
    const a = markDone(f, "s1", "c1", now)!; f = a.feuille;
    const b = markDone(f, "s2", "c2", now)!; f = b.feuille;
    f = { ...f, etapes: f.etapes.map(s => s.id === "s2" ? { ...s, etat: "a_faire" as const } : s) };
    expect(undoLast(f, [a.rayure, b.rayure])!.annulee).toEqual(a.rayure);
    expect(undoLast(roadmap(), [a.rayure, b.rayure])).toBeNull();
  });
  it("documents the edit conventions", () => {
    const r = roadmap();
    expect(editRoadmap(r, { type: "ajouter", titre: "N", apres: "s2" }, now).etapes.map(s => s.id).slice(0, 4)).toEqual(["s1", "s2", "etape-1", "s3"]);
    expect(editRoadmap(r, { type: "ajouter", titre: "N", apres: null }, now).etapes[0].id).toBe("etape-1");
    expect(editRoadmap(r, { type: "ajouter", titre: "  ", apres: null }, now)).toEqual(r);
    expect(editRoadmap(r, { type: "ajouter", titre: "N", apres: "nope" }, now)).toEqual(r);
    for (const vers of [0, 5, 1.5]) expect(editRoadmap(r, { type: "deplacer", id: "s1", vers }, now)).toEqual(r);
    expect(editRoadmap(r, { type: "modifier", id: "nope", titre: "X" }, now)).toEqual(r);
    const del = editRoadmap(r, { type: "supprimer", id: "s1" }, now);
    expect(del.etapes.map(s => s.etat)).toEqual(["en_cours", "a_faire", "a_faire"]);
    expect(del.etapes[0].id).toBe("s2");
    const multi = roadmap(); multi.etapes[0].etat = "faite"; multi.etapes[1].etat = multi.etapes[2].etat = "en_cours";
    expect(currentStep(multi)!.id).toBe("s2");
    expect(editRoadmap(multi, { type: "valider" }, now).etapes.map(s => s.etat)).toEqual(["faite", "en_cours", "a_faire", "a_faire"]);
  });
  it("only a single safe, explainable file may be asked for", () => {
    expect(canAskToRead("README.md")).toBe(true);
    expect(canAskToRead("docs/guide.md")).toBe(true);
    for (const f of [".env", ".env.local", "secrets/a.md", "id_rsa", "src/*.ts", "../x.md", "/etc/passwd", "", 3 as never])
      expect(canAskToRead(f)).toBe(false);
  });
  it("guards a corrupted file setting", () => {
    expect(roadmapFiles("oops" as never)).toEqual([]);
    expect(roadmapFiles({} as never)).toEqual([]);
    expect(roadmapFiles(["README.md", "docs/résumé.md"])).toEqual(["README.md"]);
  });
  it("bounds the strike source", () => {
    const d = markDone(roadmap(), "s1", `a\u0007\u202e${"x".repeat(10000)}`, now)!;
    expect(d.rayure.commit.length).toBeLessThanOrEqual(200);
    expect(d.rayure.commit).not.toMatch(/[\u0000-\u001f\u202e]/);
  });
});
