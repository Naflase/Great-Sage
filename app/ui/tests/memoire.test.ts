// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderMemory } from "../memoireView.js";

const HTML = readFileSync(join(import.meta.dirname, "../memoire.html"), "utf8");
const view = {
  faits: [{ id: "dicté", texte: "dicté", auto: false }, { id: "<b>appris</b>", texte: "<b>appris</b>", auto: true }],
  projets: [{ id: "/p", resume: "Projet Node." }],
  lecons: [{ id: "utiliser pnpm", texte: "utiliser pnpm", projet: "/p" }],
  habitudes: [],
};

describe("memory window", () => {
  beforeEach(() => {
    document.body.innerHTML = HTML.replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
  });

  it("shows the inner state in the header", () => {
    renderMemory(document, { ...view, etat: "curieux" }, { forget: () => {}, forgetAll: () => {} });
    expect(document.getElementById("etat")!.textContent).toBe("État : curieux");
  });

  it("lists the four sections as text, auto-learned facts marked", () => {
    renderMemory(document, view, { forget: () => {}, forgetAll: () => {} });
    const faits = [...document.querySelectorAll("#faits li")];
    expect(faits.map((li) => li.querySelector(".texte")!.textContent)).toEqual(["dicté", "<b>appris</b>"]);
    expect(document.querySelector("#faits b")).toBeNull();
    expect(faits[1].classList.contains("auto")).toBe(true);
    expect(document.querySelector("#projets li .texte")!.textContent).toBe("/p — Projet Node.");
    expect(document.querySelector("#habitudes li.vide")!.textContent).toBe("Rien pour l'instant.");
  });

  it("forgets one item", () => {
    const forget = vi.fn();
    renderMemory(document, view, { forget, forgetAll: () => {} });
    (document.querySelector("#lecons li button") as HTMLButtonElement).click();
    expect(forget).toHaveBeenCalledWith("lecon", "utiliser pnpm");
  });

  it("« Tout oublier » needs a second click", () => {
    const forgetAll = vi.fn();
    renderMemory(document, view, { forget: () => {}, forgetAll });
    const btn = document.getElementById("tout") as HTMLButtonElement;
    btn.click();
    expect(forgetAll).not.toHaveBeenCalled();
    expect(btn.textContent).toBe("Confirmer : tout oublier ?");
    btn.click();
    expect(forgetAll).toHaveBeenCalledTimes(1);
  });
});
