// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLanguage } from "../../core/i18n.js";
import { applyDom } from "../i18nDom.js";
import { FOLD_MS, menuSpots } from "../menu.js";
import { render } from "../render.js";
import type { View } from "../../core/types.js";
import { bodyMarkup } from "./htmlBody.js";

const body = bodyMarkup(readFileSync(join(import.meta.dirname, "../index.html"), "utf8"));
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

  it("no two cards touch, whatever the number of options, and every card stays in the menu", () => {
    const H = 16.5; // a card with a value, in % of the menu's height (measured by the e2e)
    for (let n = 1; n <= 20; n++) {
      const { cols, spots } = menuSpots(n);
      const w = 85 / cols;
      expect(spots).toHaveLength(n);
      spots.forEach((a, i) => {
        expect(a.left - w / 2).toBeGreaterThanOrEqual(0);
        expect(a.left + w / 2).toBeLessThanOrEqual(100);
        for (const b of spots.slice(i + 1)) expect(Math.abs(a.left - b.left) > w || Math.abs(a.top - b.top) > H, `${n} options, card ${i}`).toBe(true);
      });
    }
  });

  it("the Confirmations page marks the current mode; nothing is shown outside the menu", () => {
    render(document, { ...base, menu: { page: "confirmations", items: [{ key: "toujours", k: "毎回", fr: "Toujours" },
      { key: "auto", k: "自動", fr: "Automatique", v: "✓", sel: true }, { key: "retour", k: "戻る", fr: "Retour" }] } });
    expect(ring().dataset.page).toBe("confirmations");
    expect(ring().querySelector(".node.sel")!.getAttribute("data-key")).toBe("auto");
    render(document, { ...base, phase: "veille", menu: null });
    expect(ring().dataset.page).toBe("");
    expect(ring().inert).toBe(true); // folding away (see the closing test)
  });

  it("closing: the cards fold away dead to every input, at once when nothing may move; reopening meanwhile gives a live menu", () => {
    vi.useFakeTimers();
    try {
      const open: View = { ...base, menu: { page: "main", items: [{ key: "intro", k: "序", fr: "Intro" }, { key: "majour", k: "更新", fr: "Mettre à jour" }] } };
      const closed: View = { ...base, phase: "veille", menu: null };
      render(document, open);
      render(document, closed);
      expect([ring().inert, ring().dataset.closing, ring().querySelectorAll(".node").length]).toEqual([true, "on", 2]);
      render(document, open);
      vi.advanceTimersByTime(1000);
      expect([ring().inert, ring().dataset.closing, ring().dataset.page, ring().querySelectorAll(".node").length]).toEqual([false, undefined, "main", 2]);
      render(document, closed);
      vi.advanceTimersByTime(FOLD_MS);
      expect([ring().inert, ring().dataset.closing, ring().querySelectorAll(".node").length]).toEqual([false, undefined, 0]);
      render(document, { ...open, animations: "reduit" });
      render(document, { ...closed, animations: "reduit" });
      expect([ring().dataset.closing, ring().querySelectorAll(".node").length]).toEqual([undefined, 0]);
    } finally { vi.useRealTimers(); }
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

  // The notice Riot requires of a product that uses its games and its API: the same English text in both languages, word for word.
  // The product's name is the one shown in the language (« Grand Sage » in French, « Great Sage » in English: the naming rule).
  const noticeOf = (name: string) => `${name} isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.`;
  const RIOT_NOTICE = noticeOf("Grand Sage");
  const coachPage: View = { ...base, menu: { page: "coach", items: [{ key: "coachActif", k: "起動", fr: "Activé", v: "activé", on: true }, { key: "retour", k: "戻る", fr: "Retour" }] } };
  const legal = () => ring().querySelector<HTMLElement>(".legal");

  it("the coach page shows Riot's legal notice, in French and in English, as small text that takes no click", () => {
    for (const language of ["fr", "en"] as const) {
      document.body.innerHTML = body;
      setLanguage(language);
      applyDom(document);
      render(document, coachPage);
      expect(ring().dataset.page).toBe("coach");
      expect(legal()?.textContent).toBe(noticeOf(language === "fr" ? "Grand Sage" : "Great Sage"));
      expect(legal()?.getAttribute("lang")).toBe("en");
      expect(ring().querySelectorAll(".node .legal")).toHaveLength(0);
    }
    setLanguage("fr");
  });

  it("the notice is the one the READMEs carry, and shows on the coach page only", () => {
    for (const readme of ["../../../README.md", "../../../README.fr.md"]) expect(readFileSync(join(import.meta.dirname, readme), "utf8")).toContain(RIOT_NOTICE);
    expect(css).toMatch(/#ring-menu \.legal \{ display: none; \}/);
    expect(css).toMatch(/#ring-menu\[data-page="coach"\] \.legal \{[^}]*display: block;[^}]*font: clamp\(9px, \.7vw, 11px\)/);
    // small and discreet: no bold, no bright colour, no click
    const rule = /#ring-menu\[data-page="coach"\] \.legal \{([^}]*)\}/.exec(css)![1]!;
    expect(rule).not.toMatch(/font-weight|pointer-events:\s*auto|cursor/);
    document.body.innerHTML = body;
    applyDom(document);
    render(document, { ...base, menu: { page: "main", items: [{ key: "coach", k: "指導", fr: "Coach League", v: "désactivé" }] } });
    expect(ring().dataset.page).toBe("main");
  });
});
