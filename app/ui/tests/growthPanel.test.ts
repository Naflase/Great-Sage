// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CATALOGUE } from "../../core/catalogue.js";
import { EMPTY_GROWTH, type GrowthData, type GrowthView, growthView } from "../../core/growth.js";
import { setLanguage } from "../../core/i18n.js";
import type { View } from "../../core/types.js";
import { applyDom } from "../i18nDom.js";
import { PANEL_AFTER_HERALD_MS, PANEL_EXIT_MS, mountGrowthPanel } from "../growthPanel.js";
import { render } from "../render.js";

const UI = join(import.meta.dirname, "..");
const HTML = readFileSync(join(UI, "index.html"), "utf8");
const CSS = readFileSync(join(UI, "sage.css"), "utf8");
const NOW = "2026-10-01T10:00:00.000Z";
const base: View = { phase: "veille", mode: null, command: "", tools: [], confirm: null, outcome: null, subtitle: null, warning: null,
  voiceOnline: true, micOnline: true, celebration: null, growth: null };
const $ = (id: string) => document.getElementById(id)!;
const open = (g: GrowthView, extra: Partial<View> = {}): View => ({ ...base, phase: "annonce", celebration: { kind: "croissance" }, growth: g, ...extra });
const owning = (ids: string[], extra: Partial<GrowthData> = {}): GrowthData =>
  ({ ...EMPTY_GROWTH, competences: ids.map((id) => ({ id, date: NOW })), ...extra });
const key = (target: Element, k: string) => target.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));

/** Real progressions of 12 / 26 / 40 / 111 skills (the 5 intrinsic ones are always owned). */
const NON_RAPHAEL = CATALOGUE.filter((s) => s.rang !== "ultime" && s.rang !== "origine" && s.id !== "grand-sage" && s.obtention.type !== "depart");
function progression(n: number): GrowthData {
  if (n >= 111) {
    const emergentes = Array.from({ length: 12 }, (_, i) => ({ id: `em:${i}`, rang: "courante" as const, kanji: `熟${i}`, nom: `Routine ${i}`, description: "",
      type: "zone" as const, effets: ["memoire" as const], signatures: [], projet: "/p", date: NOW, fois: 1, usages: [] }));
    return owning(CATALOGUE.filter((s) => s.obtention.type !== "depart").map((s) => s.id), { evolution: NOW, emergentes });
  }
  return owning(NON_RAPHAEL.slice(0, n - 6).map((s) => s.id)); // + 5 intrinsic + Grand Sage
}
const count = (g: GrowthView) => g.rangs.reduce((a, r) => a + r.skills.length, 0);

describe("Croissance panel", () => {
  beforeEach(() => {
    setLanguage("fr");
    document.body.innerHTML = HTML.replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
    applyDom(document);
    mountGrowthPanel(document, { close: () => {} });
  });
  afterEach(() => { vi.useRealTimers(); setLanguage("fr"); });

  for (const n of [12, 26, 40, 111]) {
    it(`${n} skills: one star each, the list, the grid and the sheets all hold them`, () => {
      const g = growthView(progression(n), 1000);
      expect(count(g)).toBeGreaterThanOrEqual(n);
      render(document, open(g));
      const stars = [...document.querySelectorAll<SVGElement>("#growth-sky .g-node")];
      expect(stars).toHaveLength(count(g));
      expect(document.querySelectorAll("#skills .g-sk")).toHaveLength(count(g));
      expect(document.querySelectorAll("#growth-cards .g-card")).toHaveLength(count(g));
      expect(new Set(stars.map((s) => s.dataset.skill)).size).toBe(count(g));
      for (const s of stars) {
        expect(s.querySelector("text")!.textContent).toHaveLength(1); // the first kanji
        expect(s.dataset.rank).toMatch(/^(intrinseque|courante|extraordinaire|unique|ultime|origine|resistance)$/);
      }
      if (n < 111) expect(g.rangs.map((r) => r.rang)).not.toContain("ultime"); // nothing of what is coming
    });
  }

  it("is a fixed 760 × 620 panel whose lists scroll inside it", () => {
    expect(CSS).toMatch(/#growth \{[^}]*width: 760px;[^}]*height: 620px/);
    expect(CSS).toMatch(/#growth \.g-scroll \{[^}]*overflow-y: auto/);
    for (const id of ["skills", "growth-cards", "code-time-list", "prefs", "journal", "growth-sheet-body"]) expect($(id).classList.contains("g-scroll"), id).toBe(true);
  });

  it("fills the summary, the stages and the legend as text", () => {
    const g = growthView({ ...owning(["analyste"]), points: 640 }, 1000);
    render(document, open(g));
    expect($("gauge-text").textContent).toBe("640 / 1 000 · 64 %");
    expect($("growth-pill").textContent).toBe("64 % · stade 2");
    expect($("growth-stage-line").textContent).toBe("Stade 2 sur 4 · prochain à 750");
    expect([...$("growth-segs").children].map((s) => s.className)).toEqual(["g-sg done", "g-sg done", "g-sg cur", "g-sg", "g-sg gold"]);
    const groups = [...$("skills").querySelectorAll<HTMLElement>("section")];
    expect(groups.map((s) => [s.dataset.rank, s.querySelector("h4")!.textContent])).toEqual([
      ["unique", "ユニーク · Unique (1)"], ["courante", "コモン · Courante (1)"], ["intrinseque", "固有 · Intrinsèque (5)"]]);
    expect($("growth-n-skills").textContent).toBe("7");
    expect($("growth-readout").textContent).toBe("Clique une étoile ou un nom pour sa fiche");
  });

  it("shows emergent names and preferences as text, never as HTML", () => {
    const d = owning([], { preferences: [{ texte: "je travaille en <b>TypeScript</b>", date: NOW }],
      emergentes: [{ id: "em:3", rang: "unique", kanji: "<i>統</i>", nom: "<b>Routine</b>", description: "<img src=x onerror=alert(1)>", type: "zone",
        effets: ["raccourci"], phrase: "<u>route</u>", signatures: [], projet: "/p", date: NOW, fois: 1, usages: [] }] });
    render(document, open(growthView(d, 1000)));
    const li = $("skills").querySelector("li.emergente")!;
    expect(li.className).toBe("acquise emergente");
    expect(li.querySelector(".nom")!.textContent).toBe("<b>Routine</b>");
    expect(li.querySelector(".marque")!.textContent).toBe("émergente");
    (document.querySelector('#growth-sky .g-node[data-skill="em:3"]') as SVGElement).dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect($("growth-sheet").textContent).toContain("<img src=x onerror=alert(1)>");
    expect($("growth").querySelector("img, u")).toBeNull();
    expect([...$("growth").querySelectorAll("b, i")].filter((e) => /Routine|統/.test(e.textContent ?? ""))).toEqual([]);
    expect($("prefs").textContent).toContain("je travaille en <b>TypeScript</b>");
  });

  it("colours each star with its rank: tinted fill, halo and kanji, a clear hover / focus / selected state", () => {
    expect(CSS).toMatch(/\.g-node \.g-body \{[^}]*fill: color-mix\(in srgb, var\(--r\)/);
    expect(CSS).toMatch(/\.g-node text \{[^}]*fill: color-mix\(in srgb, var\(--r\)/);
    expect(CSS).toMatch(/\.g-node \.g-halo \{[^}]*fill: var\(--r\)/);
    expect(CSS).toMatch(/\.g-node:focus-visible \.g-body/);
    expect(CSS).toMatch(/\.g-node\.sel \.g-body \{[^}]*fill: var\(--r\)/);
    for (const [rank, colour] of [["unique", "#b98cff"], ["courante", "#6dffa0"], ["intrinseque", "#5ff5e6"], ["resistance", "#c8d2dc"]]) {
      expect(CSS).toContain(`#growth [data-rank="${rank}"] { --r: ${colour}; }`);
    }
  });

  it("a click on a star opens the sheet beside the sky: kanji, name, rank, №, « Sans bonus », obtention, progress, date, state", () => {
    const d = { ...owning(["analyste"]), compteurs: { ...EMPTY_GROWTH.compteurs, analyses: 132 } };
    render(document, open(growthView(d, 1000)));
    const star = document.querySelector('#growth-sky .g-node[data-skill="analyste"]') as SVGElement;
    star.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    const sheet = $("growth-sheet");
    expect(sheet.hidden).toBe(false);
    expect(sheet.getAttribute("aria-label")).toBe("Fiche : Analyste");
    expect($("growth-stage").classList.contains("open")).toBe(true);
    expect(sheet.querySelector(".g-fk")!.textContent).toBe("解析者");
    expect(sheet.querySelector(".g-fn")!.textContent).toBe("Analyste");
    expect(sheet.querySelector(".g-fr")!.textContent).toBe("コモン · Courante №006");
    expect(sheet.querySelector(".g-nob")!.textContent).toBe("Sans bonus");
    expect(sheet.textContent).not.toContain("Ce que ça te donne");
    expect(sheet.textContent).toContain("10 analyses réussies");
    expect(sheet.querySelector("p.num")!.textContent).toBe("132 / 10 ✓");
    expect(sheet.querySelector("time")!.getAttribute("datetime")).toBe(NOW);
    expect(sheet.textContent).toContain("acquise");
    expect(sheet.querySelector(".g-demo.badge")).not.toBeNull(); // no measurable effect: the rank's badge
    expect(star.classList.contains("sel")).toBe(true);
    expect(document.activeElement).toBe(sheet.querySelector(".g-dclose"));
  });

  describe("the skill's own card at the top of its sheet", () => {
    const original = (Element.prototype as unknown as { animate?: unknown }).animate;
    const calls: Element[] = [];
    beforeEach(() => {
      calls.length = 0;
      (Element.prototype as unknown as { animate: unknown }).animate = function (this: Element) {
        calls.push(this);
        return { finished: new Promise<void>(() => {}), finish() {}, cancel() {} };
      };
    });
    afterEach(() => { (Element.prototype as unknown as { animate?: unknown }).animate = original; });
    const openStar = (id: string, extra: Partial<View> = {}) => {
      render(document, open(growthView(owning([id]), 1000), extra));
      (document.querySelector(`#growth-sky .g-node[data-skill="${id}"]`) as SVGElement).dispatchEvent(new MouseEvent("click", { bubbles: true }));
      return $("growth-sheet");
    };
    it("an owned skill with a frame shows its card first, full width, and plays its entrance once", () => {
      const sheet = openStar("aurore");
      const body = $("growth-sheet-body");
      const wrap = body.firstElementChild as HTMLElement;
      expect(wrap.classList.contains("g-fcard")).toBe(true);
      expect(wrap.getAttribute("aria-hidden")).toBe("true");
      const card = wrap.querySelector("svg[data-skill-id]")!;
      expect(card.querySelector(".skill-frame")!.getAttribute("data-frame")).toBe("aurore");
      expect(card.getAttribute("viewBox")).toBe("0 0 960 360");
      expect(card.textContent).toContain("暁");
      expect(card.textContent).toContain("AURORE");
      expect(card.textContent).toContain("ID 048 · ACQUISITION");
      expect(card.querySelector(".micro")!.textContent).toContain("BONJOUR DU MATIN");
      expect(CSS).toMatch(/#growth \.g-fcard svg \{[^}]*width: 100%;[^}]*height: auto/);
      expect(calls.some((el) => card.contains(el))).toBe(true);
      expect(sheet.querySelector(".g-fh")).not.toBeNull(); // the rest of the sheet is unchanged
    });
    it("a skill without its own frame keeps the sheet as it was", () => {
      openStar("analyste");
      expect(document.querySelector("#growth-sheet .g-fcard, #growth-sheet svg[data-skill-id]")).toBeNull();
      expect($("growth-sheet-body").firstElementChild!.classList.contains("g-fh")).toBe(true);
    });
    it("reduced motion: the card is shown in its final state, nothing runs", () => {
      openStar("maitre-nuit", { animations: "reduit" });
      const card = document.querySelector("#growth-sheet .g-fcard svg[data-skill-id]")!;
      expect(card.querySelector(".skill-frame")).not.toBeNull();
      expect(calls.filter((el) => card.contains(el))).toHaveLength(0);
    });
    it("English: the card speaks English", () => {
      setLanguage("en");
      const card = openStar("naissance-voix-choisie").querySelector("svg[data-skill-id]")!;
      expect(card.textContent).toContain("SKILL ACQUIRED");
      expect(card.textContent).toContain("SPEED");
    });
  });

  it("a measurable bonus shows its real effect and a demo with the catalogue's values", () => {
    const d = owning(["naissance-eveil-eclair", "memoire", "memoire-etendue", "naissance-aube", "naissance-perseverance"]);
    render(document, open(growthView(d, 1000)));
    const pick = (id: string) => (document.querySelector(`#skills .g-sk[data-skill="${id}"]`) as HTMLElement).click();
    pick("naissance-eveil-eclair");
    const sheet = $("growth-sheet");
    expect(sheet.querySelector(".g-eff")!.textContent).toBe("Bonus permanent : annonces de compétence 25 % plus rapides.");
    expect([...sheet.querySelectorAll(".g-demo .g-dv")].map((x) => x.textContent)).toEqual(["3 s", "2,25 s"]);
    pick("memoire-etendue");
    expect([...sheet.querySelectorAll(".g-demo .g-dv")].map((x) => x.textContent)).toEqual(["100", "150"]);
    pick("naissance-perseverance");
    expect(sheet.querySelectorAll(".g-demo .g-try")).toHaveLength(4);
    expect(sheet.querySelectorAll(".g-demo .g-try.new")).toHaveLength(1);
    pick("naissance-aube");
    expect((sheet.querySelector(".g-demo .g-win") as SVGElement).dataset.preview).toBe("aube");
  });

  it("keyboard: arrows / Home / End move between tabs, Enter on a star opens its sheet, Échap closes the sheet then the panel", () => {
    const close = vi.fn();
    document.getElementById("growth")!.removeAttribute("data-mounted");
    mountGrowthPanel(document, { close });
    render(document, open(growthView(owning(["analyste"]), 1000)));
    const tab = (name: string) => $(`growth-tab-${name}`);
    key(tab("vue"), "ArrowRight");
    expect(tab("comp").getAttribute("aria-selected")).toBe("true");
    expect($("growth-p-comp").hidden).toBe(false);
    expect($("growth-p-vue").hidden).toBe(true);
    expect(document.activeElement).toBe(tab("comp"));
    key(tab("comp"), "End");
    expect(tab("log").getAttribute("aria-selected")).toBe("true");
    key(tab("log"), "ArrowRight");
    expect(tab("vue").getAttribute("aria-selected")).toBe("true");
    key(tab("vue"), "ArrowLeft");
    expect(tab("log").getAttribute("aria-selected")).toBe("true");
    key(tab("log"), "Home");
    expect(tab("vue").tabIndex).toBe(0);
    const star = document.querySelector('#growth-sky .g-node[data-skill="analyste"]') as SVGElement;
    key(star, "Enter");
    expect($("growth-sheet").hidden).toBe(false);
    key(document.body, "Escape");
    expect($("growth-stage").classList.contains("open")).toBe(false);
    expect(close).not.toHaveBeenCalled();
    key(document.body, "Escape");
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("searches without accents and filters by rank; the Vue filter dims the other stars", () => {
    render(document, open(growthView(owning(["memoire", "memoire-etendue", "analyste"]), 1000)));
    const q = $("growth-q") as HTMLInputElement;
    q.value = "memoire etendue";
    q.dispatchEvent(new Event("input", { bubbles: true }));
    const visible = () => [...document.querySelectorAll<HTMLElement>("#growth-cards .g-cell")].filter((c) => !c.hidden).map((c) => c.querySelector("button")!.dataset.skill);
    expect(visible()).toEqual(["memoire-etendue"]);
    expect($("growth-shown").textContent).toBe("1 / 9");
    q.value = "";
    q.dispatchEvent(new Event("input", { bubbles: true }));
    (document.querySelector('#growth-cfilter .g-chip[data-filter="courante"]') as HTMLElement).click();
    expect(visible()).toEqual(["analyste", "memoire"]);
    (document.querySelector('#growth-filter .g-chip[data-filter="extraordinaire"]') as HTMLElement).click();
    const dim = [...document.querySelectorAll<SVGElement>("#growth-sky .g-node")].filter((n) => n.classList.contains("dim")).map((n) => n.dataset.skill);
    expect(dim).not.toContain("memoire-etendue");
    expect(dim).toContain("analyste");
    expect([...document.querySelectorAll<HTMLElement>("#skills section")].filter((s) => !s.hidden).map((s) => s.dataset.rank)).toEqual(["extraordinaire"]);
  });

  it("enters after the herald, stays open, then plays a short exit and is really hidden; reduced motion is immediate", () => {
    vi.useFakeTimers();
    const g = growthView(owning([]), 1000);
    render(document, open(g));
    expect($("growth").dataset.state).toBe("wait");
    vi.advanceTimersByTime(PANEL_AFTER_HERALD_MS);
    expect($("growth").dataset.state).toBe("in");
    render(document, open(g)); // more views while open change nothing
    expect($("growth").dataset.state).toBe("in");
    render(document, { ...base, growth: g });
    expect($("growth").dataset.state).toBe("out");
    vi.advanceTimersByTime(PANEL_EXIT_MS);
    expect($("growth").dataset.state).toBe("");
    expect(PANEL_EXIT_MS).toBeLessThanOrEqual(600);
    render(document, open(g, { animations: "reduit" }));
    expect($("growth").dataset.state).toBe("in");
    render(document, { ...base, growth: g, animations: "reduit" });
    expect($("growth").dataset.state).toBe("");
  });

  it("Raphael: a decorative Japanese frame (aria-hidden) with magic circles; the Sage has none", () => {
    render(document, open(growthView(owning([]), 1000)));
    expect($("growth").dataset.jp).toBe("off");
    render(document, open(growthView({ ...owning([]), evolution: NOW }, 1000)));
    expect($("growth").dataset.jp).toBe("on");
    expect($("growth-pill").textContent).toBe("進化 · stade 4");
    expect($("growth-stage-line").textContent).toBe("Stade 4 sur 4 · évolué");
    const runes = document.querySelector("#growth .g-runes")!;
    expect(runes.getAttribute("aria-hidden")).toBe("true");
    expect(runes.textContent).toContain("智慧之王");
    expect(runes.textContent).toContain("森羅万象");
    expect(runes.querySelectorAll(".g-rb")).toHaveLength(4);
    expect(document.querySelector("#growth .g-mcbg")!.getAttribute("aria-hidden")).toBe("true");
    expect(CSS).toMatch(/#growth \.g-mc \{[^}]*opacity: \.09/);
    expect(CSS).toMatch(/#growth\[data-jp="on"\] \.g-rb\.l \.g-jt, #growth\[data-jp="on"\] \.g-rb\.r \.g-jt \{[^}]*writing-mode: vertical-rl/);
  });

  it("is English when English is active: tabs, sheet titles, « No bonus »", () => {
    setLanguage("en");
    applyDom(document);
    render(document, open(growthView(owning(["analyste", "naissance-contemplation"]), 1000)));
    expect($("growth-tab-comp").textContent).toContain("Skills");
    expect($("growth-q").getAttribute("placeholder")).toBe("Search (kanji or name)");
    expect(document.querySelector("#growth h2 small")!.textContent).toBe("GROWTH");
    (document.querySelector('#skills .g-sk[data-skill="analyste"]') as HTMLElement).click();
    expect($("growth-sheet").querySelector(".g-nob")!.textContent).toBe("No bonus");
    expect($("growth-sheet").textContent).toContain("How it is obtained");
    expect($("growth-sheet").querySelector(".g-fr")!.textContent).toBe("コモン · Common №006");
    (document.querySelector('#skills .g-sk[data-skill="naissance-contemplation"]') as HTMLElement).click();
    expect($("growth-sheet").textContent).toContain("What it gives you");
    expect($("growth-sheet").querySelector(".g-eff")!.textContent).toBe("Permanent bonus: subtitles shown 30% longer.");
    expect([...$("growth-sheet").querySelectorAll(".g-demo .g-dv")].map((x) => x.textContent)).toEqual(["×1", "×1.3"]);
  });

  it("keeps the tab, the filters and the open sheet when the same view comes again", () => {
    const g = growthView(owning(["analyste"]), 1000);
    render(document, open(g));
    (document.querySelector('#skills .g-sk[data-skill="analyste"]') as HTMLElement).click();
    const body = $("growth-sheet-body").firstChild;
    render(document, open(g));
    expect($("growth-sheet").hidden).toBe(false);
    expect($("growth-sheet-body").firstChild).toBe(body); // nothing rebuilt
  });

  it("the Code tab shows « dont agents » with the tools, only where agents worked", () => {
    const g = growthView(owning([]), 1000, { total: 7_200, semaine: 7_200, frameworks: {}, agents: { "claude-code": 1_800 },
      langages: { typescript: { total: 3_600, semaine: 3_600, agents: { "claude-code": 1_800 } }, python: { total: 3_600, semaine: 3_600, agents: {} } } });
    render(document, open(g));
    const ts = document.querySelector('#code-time-list li[data-lang="typescript"] .g-ca') as HTMLElement;
    expect(ts.textContent).toContain("dont agents");
    expect(ts.textContent).toContain("Claude Code");
    expect(ts.dataset.agents).toBe("claude-code");
    expect(document.querySelector('#code-time-list li[data-lang="python"] .g-ca')).toBeNull();
    setLanguage("en");
    render(document, open(growthView(owning([]), 1000, { total: 600, semaine: 600, frameworks: {}, langages: { typescript: { total: 600, semaine: 600, agents: { codex: 600 } } } })));
    expect(document.querySelector('#code-time-list li[data-lang="typescript"] .g-ca')!.textContent).toContain("incl. agents");
  });
});

describe("Croissance styles", () => {
  const growthCss = CSS.slice(CSS.indexOf("/* ==== Croissance"), CSS.indexOf("/* ==== end Croissance"));
  it("has its own section, no animation-delay, readable text and a reduced-motion final state", () => {
    expect(growthCss.length).toBeGreaterThan(1000);
    expect(growthCss).not.toMatch(/animation-delay/);
    for (const m of growthCss.matchAll(/animation:([^;}]*)/g)) { // no delay in the shorthand either: one time per animation
      let v = m[1];
      while (/\([^()]*\)/.test(v)) v = v.replace(/\([^()]*\)/g, "");
      for (const part of v.split(",")) expect(part.match(/(?:^|\s)\d*\.?\d+m?s\b/g)?.length ?? 0, m[0]).toBeLessThanOrEqual(1);
    }
    for (const m of growthCss.matchAll(/font(?:-size)?:[^;]*?(\d+(?:\.\d+)?)px/g)) expect(Number(m[1]), m[0]).toBeGreaterThanOrEqual(13);
    expect(growthCss).toMatch(/#sage\[data-still="on"\] #growth \*/);
    expect(growthCss).toMatch(/prefers-reduced-motion/);
    expect(growthCss).not.toMatch(/\.ln\b/);
  });
  it("only the runes' text scrolls at rest, very slowly", () => {
    const infinite = [...growthCss.matchAll(/animation:([^;}]*infinite[^;}]*)/g)].map((m) => m[1]);
    expect(infinite.length).toBeGreaterThan(0);
    for (const a of infinite) {
      expect(a).toMatch(/g-j[xy]r?/);
      expect(Number(/(\d+)s/.exec(a)![1])).toBeGreaterThanOrEqual(90);
    }
  });
});
