// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { showCard } from "../coachCardView.js";

const html = readFileSync(join(import.meta.dirname, "../coachCard.html"), "utf8");
const body = html.replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, "").replace(/<script[\s\S]*?<\/script>/g, "");

describe("coach card view", () => {
  beforeEach(() => { document.body.innerHTML = body; });
  const plan = () => document.getElementById("plan")!;
  const loading = () => document.getElementById("loading")!;
  const texts = (el: Element) => Array.from(el.children).map((c) => c.textContent);

  it("a plan card shows one row per row, in order, and hides the loading block", () => {
    showCard(document.body, { kind: "plan", rows: ["un", "deux", "trois"], offer: null });
    expect(texts(plan())).toEqual(["un", "deux", "trois"]);
    expect(plan().hidden).toBe(false);
    expect(loading().hidden).toBe(true);
  });

  it("a row is text, never HTML", () => {
    showCard(document.body, { kind: "plan", rows: ["<img src=x onerror=alert(1)>"], offer: null });
    expect(document.querySelector("img")).toBeNull();
    expect(plan().textContent).toBe("<img src=x onerror=alert(1)>");
    showCard(document.body, { kind: "loading", head: "<b>x</b>", allies: ["<i>a</i>"], enemies: ["<u>e</u>"] });
    expect(document.querySelector("b, i, u")).toBeNull();
    expect(document.getElementById("head")!.textContent).toBe("<b>x</b>");
  });

  it("a loading card fills two columns", () => {
    showCard(document.body, { kind: "loading", head: "Départ estimé : 51 %", allies: ["a1", "a2"], enemies: ["e1"] });
    expect(document.getElementById("head")!.textContent).toBe("Départ estimé : 51 %");
    expect(texts(document.getElementById("allies")!)).toEqual(["a1", "a2"]);
    expect(texts(document.getElementById("enemies")!)).toEqual(["e1"]);
    expect(loading().hidden).toBe(false);
    expect(plan().hidden).toBe(true);
    expect(plan().children).toHaveLength(0);
  });

  it("a second card replaces the first, never adds to it", () => {
    showCard(document.body, { kind: "plan", rows: ["un", "deux"], offer: null });
    showCard(document.body, { kind: "plan", rows: ["trois"], offer: null });
    expect(texts(plan())).toEqual(["trois"]);
    showCard(document.body, { kind: "loading", head: null, allies: ["a"], enemies: [] });
    showCard(document.body, { kind: "loading", head: null, allies: ["b"], enemies: [] });
    expect(texts(document.getElementById("allies")!)).toEqual(["b"]);
  });

  it("null clears everything", () => {
    showCard(document.body, { kind: "plan", rows: ["un"], offer: null });
    showCard(document.body, null);
    expect(plan().children).toHaveLength(0);
    showCard(document.body, { kind: "loading", head: "h", allies: ["a"], enemies: ["e"] });
    showCard(document.body, null);
    expect(document.getElementById("head")!.textContent).toBe("");
    expect(document.getElementById("allies")!.children).toHaveLength(0);
    expect(document.getElementById("enemies")!.children).toHaveLength(0);
    expect(plan().hidden).toBe(true);
    expect(loading().hidden).toBe(true);
  });

  it("the page loads nothing remote and carries coach.html's policy", () => {
    const policy = (page: string) => /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(page)?.[1];
    const coach = readFileSync(join(import.meta.dirname, "../coach.html"), "utf8");
    expect(policy(coach)).toBeTruthy();
    expect(policy(html)).toBe(policy(coach));
    expect(html).not.toMatch(/https?:\/\//);
    expect(html).toContain('<script src="coachCard.js"></script>');
  });

  it("sets the rune-offer row (and the import's outcome in its place) apart from the facts above it, in fr and en", () => {
    const offer = (rows: string[], at: number | null) => {
      showCard(document.body, { kind: "plan", rows, offer: at });
      return Array.from(plan().children).map((c) => c.classList.contains("offer"));
    };
    const facts = ["Face à Darius : 46 % sur 52 parties", "Objectif : 7 sbires/min", "Runes : Conquérant · Poigne de l'immortel"];
    // the row the card view names (B-M6), whatever its text: never re-derived from the translated templates
    expect(offer([...facts, "« oui » importe Conquérant"], 3)).toEqual([false, false, false, true]);
    expect(offer([...facts, "Import des runes impossible"], 3)).toEqual([false, false, false, true]);
    expect(offer(["Against Darius: 46% over 52 games", "Runes: Conquerer · Grasp", "“yes” imports Conquerer"], 2)).toEqual([false, false, true]);
    expect(offer([...facts, "« oui » importe Conquérant"], null)).toEqual([false, false, false, false]);   // no index: nothing set apart
    expect(offer(["Runes importées : Conquérant", "x"], 1)).toEqual([false, true]);
    expect(offer(facts, null)).toEqual([false, false, false]);
    expect(html).toMatch(/\.offer\s*\{[^}]*color:\s*var\(--ink\)/);
  });

  it("the dark background wraps the rows it holds, never the whole window", () => {
    const rule = (sel: string) => new RegExp(`${sel}\\s*\\{([^}]*)\\}`).exec(html)?.[1] ?? "";
    const box = rule("#plan, #loading");
    expect(box).toMatch(/background: var\(--pill\)/);
    expect(box).toMatch(/width: fit-content/);
    expect(box).toMatch(/max-width: 100%/);
    expect(box).not.toMatch(/(^|[^-])height: 100%/);
    expect(rule("html, body")).toMatch(/background: transparent/);
  });

  it("clips rows with an ellipsis instead of wrapping", () => {
    expect(html).toMatch(/white-space: nowrap/);
    expect(html).toMatch(/text-overflow: ellipsis/);
    expect(html).toMatch(/overflow: hidden/);
  });
});
