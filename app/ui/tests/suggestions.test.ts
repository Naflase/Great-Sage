// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderImprovement } from "../ameliorationView.js";
import { renderSuggestions } from "../suggestionsView.js";

const body = (file: string) => readFileSync(join(import.meta.dirname, `../${file}`), "utf8")
  .replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
const item = (id: string, etat: string, titre = `<b>${id}</b>`) =>
  ({ id, cle: id, famille: "reglage" as const, titre, detail: "d", etat: etat as never, date: "2026-09-27T10:00:00.000Z", maj: "m", action: { type: "confirmation" as const } });

describe("Suggestions window", () => {
  beforeEach(() => { document.body.innerHTML = body("suggestions.html"); });

  it("is the « Amélioration » window, with « Améliorer la prochaine »", () => {
    const next = vi.fn();
    renderSuggestions(document, [], { accept: vi.fn(), refuse: vi.fn(), next });
    expect(document.querySelector("h1")!.textContent).toContain("AMÉLIORATION");
    (document.getElementById("prochaine") as HTMLButtonElement).click();
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("lists suggestions as text with their state; only new ones can be accepted or refused", () => {
    const accept = vi.fn(), refuse = vi.fn();
    renderSuggestions(document, [item("a", "nouvelle"), item("b", "faite")], { accept, refuse });
    const rows = [...document.querySelectorAll("#liste li")];
    expect(rows.map((r) => r.querySelector(".titre")!.textContent)).toEqual(["<b>a</b>", "<b>b</b>"]);
    expect(document.querySelector("#liste b")).toBeNull();
    expect(rows[1].querySelector(".etat")!.textContent).toBe("faite");
    expect(rows[1].querySelectorAll("button")).toHaveLength(0);
    (rows[0].querySelector("button.accepter") as HTMLButtonElement).click();
    (rows[0].querySelector("button.refuser") as HTMLButtonElement).click();
    expect(accept).toHaveBeenCalledWith("a");
    expect(refuse).toHaveBeenCalledWith("a");
  });
});

describe("Improvement window", () => {
  beforeEach(() => { document.body.innerHTML = body("amelioration.html"); });

  it("shows summary and changes as text, then offers to publish only after it was applied", () => {
    const act = { accept: vi.fn(), refuse: vi.fn(), publish: vi.fn(), finish: vi.fn() };
    const v = { id: "k1", titre: "Améliorer mon code : x", resume: "J'ai corrigé x.", diff: "<script>alert(1)</script>\n+ ligne" };
    renderImprovement(document, v, act, "pret");
    expect(document.getElementById("diff")!.textContent).toContain("<script>alert(1)</script>");
    expect(document.querySelector("#diff script")).toBeNull();
    expect((document.getElementById("publier") as HTMLButtonElement).hidden).toBe(true);
    (document.getElementById("accepter") as HTMLButtonElement).click();
    expect(act.accept).toHaveBeenCalled();
    renderImprovement(document, v, act, "applique");
    expect((document.getElementById("accepter") as HTMLButtonElement).hidden).toBe(true);
    expect((document.getElementById("publier") as HTMLButtonElement).hidden).toBe(false);
  });

  it("labels changed test files as text without marking ordinary source files", () => {
    const paths = ["tests/helper.ts", "app/core/tests/helper.ts", "app/x.test.ts", "voice/test_x.py", "app/x.ts", "app/contest/file.ts", "tests/<img>.ts"];
    const diff = paths.map((p) => `diff --git a/${p} b/${p}\n--- a/${p}\n+++ b/${p}\n+code`).join("\n");
    renderImprovement(document, { id: "x", titre: "t", resume: "r", diff },
      { accept: vi.fn(), refuse: vi.fn(), publish: vi.fn(), finish: vi.fn() }, "pret");
    const text = document.getElementById("diff")!.textContent!;
    for (const p of paths.filter((p) => p !== "app/x.ts" && p !== "app/contest/file.ts")) {
      expect(text).toContain(`[test] diff --git a/${p} b/${p}`);
    }
    expect(text).not.toContain("[test] diff --git a/app/x.ts");
    expect(text).not.toContain("[test] diff --git a/app/contest/file.ts");
    expect(document.querySelector("#diff img")).toBeNull();
  });

  it("after the merge: « Terminer et mettre à jour »; a failed push can be retried and says the change stays local", () => {
    document.body.innerHTML = body("amelioration.html");
    const act = { accept: vi.fn(), refuse: vi.fn(), publish: vi.fn(), finish: vi.fn() };
    const v = { id: "k1", titre: "t", resume: "r", diff: "d" };
    const visible = (id: string) => !(document.getElementById(id) as HTMLButtonElement).hidden;
    renderImprovement(document, v, act, "pret");
    expect(visible("terminer")).toBe(false);
    renderImprovement(document, v, act, "applique");
    expect(visible("terminer")).toBe(true);
    (document.getElementById("terminer") as HTMLButtonElement).click();
    expect(act.finish).toHaveBeenCalled();
    renderImprovement(document, v, act, "nonpublie");
    expect(visible("publier")).toBe(true);
    expect(document.getElementById("statut")!.textContent).toContain("en local");
    renderImprovement(document, v, act, "echec");
    expect(visible("publier") || visible("terminer") || visible("accepter")).toBe(false);
  });
});
