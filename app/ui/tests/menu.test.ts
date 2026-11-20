// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { render } from "../render.js";
import type { View } from "../../core/types.js";

const body = readFileSync(join(import.meta.dirname, "../index.html"), "utf8").replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
const css = readFileSync(join(import.meta.dirname, "../sage.css"), "utf8");
const base: View = { phase: "menu", mode: null, command: "", tools: [], confirm: null, outcome: null, subtitle: null, warning: null,
  voiceOnline: true, micOnline: true, celebration: null, growth: null };
const ring = () => document.getElementById("ring-menu")!;

describe("ring menu", () => {
  beforeEach(() => { document.body.innerHTML = body; });

  it("places one node per option around the orb, with its kanji, name and value, as text", () => {
    render(document, { ...base, menu: { page: "main", items: [
      { key: "croissance", k: "成長", fr: "Croissance", v: "64 %" }, { key: "confirmations", k: "確認", fr: "<b>x</b>" },
      { key: "memoire", k: "記憶", fr: "Mémoire" }, { key: "amelioration", k: "改善", fr: "Amélioration", v: "2 en attente" },
      { key: "intro", k: "序", fr: "Rejouer l'intro" }, { key: "recharger", k: "再起動", fr: "Recharger" }, { key: "majour", k: "更新", fr: "Mettre à jour" }] } });
    expect(ring().dataset.page).toBe("main");
    const nodes = [...ring().querySelectorAll(".node")] as HTMLElement[];
    expect(nodes.map((n) => n.dataset.key)).toEqual(["croissance", "confirmations", "memoire", "amelioration", "intro", "recharger", "majour"]);
    expect(nodes[0].querySelector(".k")!.textContent).toBe("成長");
    expect(nodes[0].querySelector(".v")!.textContent).toBe("64 %");
    expect(nodes[1].querySelector(".fr")!.textContent).toBe("<b>x</b>");
    expect(ring().querySelector("b")).toBeNull();
    expect(nodes[0].style.left).not.toBe(nodes[3].style.left + "x");
  });

  it("the Confirmations page marks the current mode; nothing is shown outside the menu", () => {
    render(document, { ...base, menu: { page: "confirmations", items: [{ key: "toujours", k: "毎回", fr: "Toujours" },
      { key: "auto", k: "自動", fr: "Automatique", v: "✓", sel: true }, { key: "retour", k: "戻る", fr: "Retour" }] } });
    expect(ring().dataset.page).toBe("confirmations");
    expect(ring().querySelector(".node.sel")!.getAttribute("data-key")).toBe("auto");
    render(document, { ...base, phase: "veille", menu: null });
    expect(ring().dataset.page).toBe("");
    expect(ring().querySelectorAll(".node")).toHaveLength(0);
  });

  it("a switch shows on or off with its own class, never the highlight of a choice", () => {
    render(document, { ...base, menu: { page: "confiance", items: [{ key: "rechercheLibre", k: "天眼", fr: "Recherche libre", v: "activé", on: true },
      { key: "lectureWebLibre", k: "天網", fr: "Lecture web libre", v: "désactivé", on: false }, { key: "retour", k: "戻る", fr: "Retour" }] } });
    const node = (key: string) => ring().querySelector(`.node[data-key="${key}"]`)!;
    expect(node("rechercheLibre").className).toBe("node on");
    expect(node("lectureWebLibre").className).toBe("node off");
    expect(node("retour").className).toBe("node");
  });

  it("a switched-on card keeps the dark card: a turquoise border, glow and value, no bright fill", () => {
    const rules = [...css.matchAll(/([^{}]*\.node\.on[^{}]*)\{([^}]*)\}/g)];
    expect(rules.length).toBeGreaterThan(0);
    for (const [, , body] of rules) expect(body).not.toMatch(/background/);
    expect(css).toMatch(/#ring-menu \.node\.on \{[^}]*border-color: #5ff5e6;/);
    expect(css).toMatch(/#ring-menu \.node\.on \{[^}]*box-shadow: 0 0 18px rgba\(95,245,230,\.5\)/);
    expect(css).toMatch(/#ring-menu \.node\.on \.v \{[^}]*color: #5ff5e6;[^}]*font-weight: 700/);
    expect(css).toMatch(/#ring-menu \.node\.off \.v \{[^}]*color: #8a9aa6;/);
  });

  it("the orb comes to the centre while the menu is open; reduced motion stills it", () => {
    expect(css).toMatch(/#sage\[data-phase="menu"\] #mini\s*\{/);
    const section = css.slice(css.indexOf("/* ---- ring menu ---- */"), css.indexOf("/* ---- end ring menu ---- */"));
    expect(section).toMatch(/prefers-reduced-motion/);
    expect(section).not.toMatch(/background:\s*#fff\b/);
  });
});
