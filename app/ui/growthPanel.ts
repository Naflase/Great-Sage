import { formatDate, formatNumber, getLanguage, t, type MessageKey } from "../core/i18n.js";
import type { GrowthView, SkillCard } from "../core/growth.js";
import { duree } from "../core/languages.js";
import { fmt } from "../core/numbers.js";
import type { Rank } from "../core/ranks.js";
import type { SkillDemo } from "../core/skillSheet.js";
import type { View } from "../core/types.js";
import { SKY, layoutSky } from "./constellation.js";
import { playCard, skillCardSvg, type CardPlayback } from "./skillCard.js";
import { skillFrame } from "./skillFrames.js";

/**
 * The Croissance panel (spec 2026-10-12, direction E « fusion »): tabs Vue (constellation, gauge ring, stages, list by rank),
 * Compétences (search, rank filter, grid), Code, Mémoire, Journal; a skill's sheet opens in a side drawer.
 * Everything shown is built here with textContent / createElementNS: no user text ever goes through innerHTML.
 * The panel stays until it is closed (button, Échap, « close »): render() only follows the view, the sheet and tabs live here.
 */

/** The Croissance herald lasts 2.2 s and starts fading .35 s before its end (app/ui/sage.css): the panel enters as it fades. */
export const PANEL_AFTER_HERALD_MS = 1850;
/** Length of the exit (sage.css « g-close »): the panel is really hidden at its end. */
export const PANEL_EXIT_MS = 600;
const SHEET_EXIT_MS = 200;

const NS = "http://www.w3.org/2000/svg";
const TABS = ["vue", "comp", "code", "mem", "log"] as const;
type Tab = (typeof TABS)[number];
/** The Japanese word of each rank, as on the sheets of the reference (decorative, never translated). */
const RANK_JP: Record<Rank, string> = { intrinseque: "固有", courante: "コモン", extraordinaire: "エクストラ", unique: "ユニーク", ultime: "アルティメット",
  origine: "起源", resistance: "耐性" };
/** Decorative Japanese bands of Raphael's frame (aria-hidden), each repeated three times so the slow scroll loops. */
const BANDS: Record<"t" | "r" | "b" | "l", string> = {
  t: "告 · 解析完了 ◆ 智慧之王 · 演算開始 ◆ 並列演算 · 思考加速 ◆ 森羅万象 · 鑑定 ◆ 0x7F3A·E1C9 ◆ 因果律 · 確認 ◆ 魔素 · 適応 ◆ 進化 · 了 ◆ ",
  r: "解 · 真理之眼 · 魔素 · 適応 · 進化 · 演算開始 · 了 ◆ ",
  b: "解 · 真理之眼 ◆ 0x0D4B·92AF ◆ 演算完了 · 確認 ◆ 解析鑑定 · 並列演算 ◆ 魔素濃度 · 安定 ◆ 告 · 進化 ◆ 0xA61C ◆ ",
  l: "智慧之王 · 森羅万象 · 解析鑑定 · 思考加速 · 並列演算 · 因果律 · 確認 ◆ ",
};

interface Entry { card: SkillCard; rang: Rank }
interface PanelState {
  sig: string;
  open: boolean;
  tab: Tab;
  viewFilter: Rank | "";
  compFilter: Rank | "";
  query: string;
  selected: string | null;
  opener: HTMLElement | SVGElement | null;
  entries: Map<string, Entry>;
  timer?: ReturnType<typeof setTimeout>;
  sheetTimer?: ReturnType<typeof setTimeout>;
  still: boolean;
  hooks: GrowthPanelHooks | null;
  /** the entrance of the card at the top of the open sheet, if any */
  card?: CardPlayback | null;
}
/** One state per panel element (a new page, or a test's fresh markup, starts closed). */
const STATES = new WeakMap<object, PanelState>();
function stateOf(doc: Document): PanelState {
  const key: object = doc.getElementById("growth") ?? doc;
  let s = STATES.get(key);
  if (!s) {
    s = { sig: "", open: false, tab: "vue", viewFilter: "", compFilter: "", query: "", selected: null, opener: null, entries: new Map(), still: false, hooks: null };
    STATES.set(key, s);
  }
  return s;
}
const ESCAPE_BOUND = new WeakSet<Document>();

// ---------- small DOM helpers (text only) ----------
function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, cls = "", text?: string): HTMLElementTagNameMap[K] {
  const e = doc.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
function svg(doc: Document, tag: string, attrs: Record<string, string | number> = {}, text?: string): SVGElement {
  const e = doc.createElementNS(NS, tag) as SVGElement;
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (text !== undefined) e.textContent = text;
  return e;
}
const $ = (doc: Document, id: string) => doc.getElementById(id);
const firstKanji = (k: string) => Array.from(k)[0] ?? "";
const rankLabel = (r: Rank) => t(`ui.growth.rank.${r}` as MessageKey);
const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const validDate = (iso: string | null): iso is string => !!iso && !Number.isNaN(Date.parse(iso));
const later = (doc: Document, fn: () => void, ms: number) => (doc.defaultView ?? globalThis).setTimeout(fn, ms);
const stop = (doc: Document, id?: ReturnType<typeof setTimeout>) => { if (id !== undefined) (doc.defaultView ?? globalThis).clearTimeout(id); };
/** Restarts a one-shot CSS animation class. */
function replay(e: Element, cls: string): void {
  e.classList.remove(cls);
  void (e as HTMLElement).getBoundingClientRect?.();
  e.classList.add(cls);
}

// ---------- decoration (Raphael's frame), built once ----------
function magicCircle(doc: Document, cls: string): SVGElement {
  const s = svg(doc, "svg", { class: `g-mc ${cls}`, viewBox: "0 0 200 200" });
  const g = svg(doc, "g", { fill: "none", stroke: "currentColor", "stroke-width": ".8" });
  for (const r of [96, 70, 40]) g.append(svg(doc, "circle", { cx: 100, cy: 100, r }));
  for (let i = 0; i < 72; i++) {
    const a = (i * Math.PI) / 36, long = i % 6 === 0 ? 10 : 4;
    g.append(svg(doc, "line", { x1: (100 + 84 * Math.cos(a)).toFixed(1), y1: (100 + 84 * Math.sin(a)).toFixed(1),
      x2: (100 + (84 + long) * Math.cos(a)).toFixed(1), y2: (100 + (84 + long) * Math.sin(a)).toFixed(1) }));
  }
  g.append(svg(doc, "polygon", { points: "100,30 160.6,135 39.4,135" }), svg(doc, "polygon", { points: "100,170 39.4,65 160.6,65" }));
  s.append(g);
  return s;
}
function seal(doc: Document, pos: string): HTMLElement {
  const span = el(doc, "span", `g-seal ${pos}`);
  const s = svg(doc, "svg", { viewBox: "0 0 40 40" });
  const g = svg(doc, "g", { fill: "none", stroke: "currentColor", "stroke-width": "1" });
  g.append(svg(doc, "circle", { cx: 20, cy: 20, r: 18 }), svg(doc, "circle", { cx: 20, cy: 20, r: 13 }),
    svg(doc, "polygon", { points: "20,8 30.4,26 9.6,26" }), svg(doc, "polygon", { points: "20,32 9.6,14 30.4,14" }));
  s.append(g, svg(doc, "circle", { cx: 20, cy: 20, r: 2.2, fill: "currentColor" }));
  span.append(s);
  return span;
}
function decorate(doc: Document, panel: HTMLElement): void {
  if (panel.querySelector(".g-runes")) return;
  const mc = el(doc, "div", "g-mcbg");
  mc.setAttribute("aria-hidden", "true");
  mc.append(magicCircle(doc, "m1"), magicCircle(doc, "m2"));
  const runes = el(doc, "div", "g-runes");
  runes.setAttribute("aria-hidden", "true");
  for (const side of ["t", "r", "b", "l"] as const) {
    const band = el(doc, "span", `g-rb ${side}`);
    band.append(el(doc, "span", "g-jt", BANDS[side].repeat(3)));
    runes.append(band);
  }
  runes.append(seal(doc, "tl"), seal(doc, "tr"), seal(doc, "bl"), seal(doc, "br"), el(doc, "span", "g-veil"));
  panel.prepend(mc, runes);
}

// ---------- the sky (Vue) ----------
function orb(doc: Document): SVGElement {
  const g = svg(doc, "g", { class: "g-orb", "aria-hidden": "true" });
  const defs = svg(doc, "defs");
  const grad = svg(doc, "radialGradient", { id: "growth-orb-core" });
  for (const [o, c, a] of [["0", "#fff", "1"], [".45", "var(--acc)", ".9"], ["1", "var(--acc)", "0"]]) grad.append(svg(doc, "stop", { offset: o, "stop-color": c, "stop-opacity": a }));
  defs.append(grad);
  g.append(defs, svg(doc, "circle", { cx: SKY.c, cy: SKY.c, r: 40, class: "g-orb-bg" }),
    svg(doc, "polygon", { points: hexagon(SKY.c, SKY.c, 24), class: "g-orb-hex" }),
    svg(doc, "circle", { cx: SKY.c, cy: SKY.c, r: 18, fill: "url(#growth-orb-core)" }));
  return g;
}
const hexagon = (cx: number, cy: number, r: number) =>
  Array.from({ length: 6 }, (_, i) => { const a = (Math.PI / 3) * i - Math.PI / 2; return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`; }).join(" ");

function gauge(doc: Document, g: GrowthView): SVGElement {
  const c = SKY.c, R = 52;
  const grp = svg(doc, "g", { class: "g-gauge" });
  const pct = g.evolved || g.available ? 100 : Math.floor(g.ratio * 100);
  grp.append(svg(doc, "circle", { cx: c, cy: c, r: R, class: "g-track" }));
  const arc = svg(doc, "circle", { id: "growth-arc", cx: c, cy: c, r: R, class: "g-arc", pathLength: 100, transform: `rotate(-90 ${c} ${c})` });
  arc.style.setProperty("--pct", String(pct));
  grp.append(arc);
  const engrave = svg(doc, "g", { class: "g-engrave", fill: "none" });
  engrave.append(svg(doc, "circle", { cx: c, cy: c, r: R - 5 }), svg(doc, "circle", { cx: c, cy: c, r: R + 5 }));
  grp.append(engrave);
  // the four stages on the ring: 0 at the top, 1 right, 2 bottom, 3 left (25 / 50 / 75 %); 4 is the evolution
  const cur = g.evolved ? 4 : g.stage;
  [[0, -1], [1, 0], [0, 1], [-1, 0]].forEach(([dx, dy], i) => {
    grp.append(svg(doc, "line", { x1: c + dx * (R - 6), y1: c + dy * (R - 6), x2: c + dx * (R + 8), y2: c + dy * (R + 8), class: "g-tick" }));
    grp.append(svg(doc, "text", { x: c + dx * 70, y: c + dy * 70 + 5.5, "text-anchor": "middle", class: i === cur ? "g-stg cur" : "g-stg" }, String(i)));
  });
  grp.append(svg(doc, "circle", { cx: c, cy: c - R, r: 5, class: "g-goal" }));
  return grp;
}

function sky(doc: Document, g: GrowthView, st: PanelState): void {
  const root = $(doc, "growth-sky");
  if (!root) return;
  const list = g.rangs.flatMap((grp) => grp.skills.map((s) => ({ id: s.id, rang: grp.rang })));
  const layout = layoutSky(list);
  const orbits = svg(doc, "g", { class: "g-orbits fd" });
  orbits.style.setProperty("--t", ".65s");
  for (const o of layout.orbits) {
    const circle = svg(doc, "circle", { cx: SKY.c, cy: SKY.c, r: o.r, class: "g-orbit" });
    if (o.rang) circle.dataset.rank = o.rang;
    orbits.append(circle);
  }
  const stars = svg(doc, "g", { class: "g-stars" });
  const links = svg(doc, "g", { class: "g-links fd" });
  links.style.setProperty("--t", "1.1s");
  for (const k of layout.links) {
    const p = svg(doc, "path", { d: `M${k.from.x} ${k.from.y} A${k.r} ${k.r} 0 0 1 ${k.to.x} ${k.to.y}`, class: "g-link" });
    p.dataset.rank = k.rang;
    links.append(p);
  }
  stars.append(links);
  const size = layout.r >= 12 ? 16.5 : 15.5; // ≥ 13 px once the sky is drawn at 392 px for 452 units
  layout.stars.forEach((s, i) => {
    const e = st.entries.get(s.id);
    if (!e) return;
    const node = svg(doc, "g", { class: e.card.emergente ? "g-node fd em" : "g-node fd", tabindex: 0, role: "button", "aria-haspopup": "dialog",
      "aria-label": `${e.card.kanji} ${e.card.nom}` });
    node.dataset.skill = s.id;
    node.dataset.rank = s.rang;
    node.style.setProperty("--t", `${Math.min(1.5, 0.75 + i * 0.03).toFixed(2)}s`);
    node.append(svg(doc, "circle", { cx: s.x, cy: s.y, r: layout.r + 4, class: "g-halo" }), svg(doc, "circle", { cx: s.x, cy: s.y, r: layout.r, class: "g-body" }),
      svg(doc, "text", { x: s.x, y: s.y + size * 0.36, "text-anchor": "middle", "font-size": size }, firstKanji(e.card.kanji)));
    stars.append(node);
  });
  root.setAttribute("aria-label", t("ui.growth.constellation"));
  root.dataset.mode = layout.mode;
  root.replaceChildren(orbits, gauge(doc, g), orb(doc), stars);
}

// ---------- lists ----------
function chips(doc: Document, id: string, g: GrowthView, active: Rank | ""): void {
  const box = $(doc, id);
  if (!box) return;
  box.setAttribute("aria-label", t("ui.growth.filterLabel"));
  const total = g.rangs.reduce((a, grp) => a + grp.skills.length, 0);
  const make = (rang: Rank | "", label: string, n: number) => {
    const b = el(doc, "button", "g-chip");
    b.type = "button";
    b.dataset.filter = rang;
    if (rang) b.dataset.rank = rang;
    b.setAttribute("aria-pressed", String(active === rang));
    b.append(el(doc, "b", "", label), doc.createTextNode(` ${formatNumber(n)}`));
    return b;
  };
  box.replaceChildren(make("", t("ui.growth.filterAll"), total), ...g.rangs.map((grp) => make(grp.rang, rankLabel(grp.rang), grp.skills.length)));
}

function legend(doc: Document, g: GrowthView): void {
  $(doc, "skills")?.replaceChildren(...g.rangs.map((grp) => {
    const section = el(doc, "section", "g-grp");
    section.dataset.rank = grp.rang;
    const h = el(doc, "h4", "g-rh", `${RANK_JP[grp.rang]} · ${rankLabel(grp.rang)} (${formatNumber(grp.skills.length)})`);
    const ul = el(doc, "ul", "g-list");
    ul.replaceChildren(...grp.skills.map((s) => {
      const li = el(doc, "li", s.emergente ? "acquise emergente" : "acquise");
      const b = el(doc, "button", "g-sk");
      b.type = "button";
      b.dataset.skill = s.id;
      b.setAttribute("aria-haspopup", "dialog");
      b.append(el(doc, "span", "g-kj", s.kanji), el(doc, "span", "nom", s.nom));
      if (s.emergente) b.append(el(doc, "span", "marque", t("ui.render.emergent")));
      li.append(b);
      return li;
    }));
    section.append(h, ul);
    return section;
  }) ?? []);
}

function grid(doc: Document, g: GrowthView): void {
  const ul = $(doc, "growth-cards");
  if (!ul) return;
  const items: HTMLElement[] = [];
  for (const grp of g.rangs) {
    const h = el(doc, "li", "g-gh", `${RANK_JP[grp.rang]} · ${rankLabel(grp.rang)} `);
    h.dataset.rank = grp.rang;
    h.append(el(doc, "span", "g-cnt", formatNumber(grp.skills.length)));
    items.push(h);
    for (const s of grp.skills) {
      const li = el(doc, "li", "g-cell");
      li.dataset.rank = grp.rang;
      li.dataset.q = norm(`${s.kanji} ${s.nom} ${s.effet} ${rankLabel(grp.rang)}`);
      const b = el(doc, "button", s.emergente ? "g-card em" : "g-card");
      b.type = "button";
      b.dataset.skill = s.id;
      b.dataset.rank = grp.rang;
      b.setAttribute("aria-haspopup", "dialog");
      b.append(el(doc, "span", "g-kj", s.kanji), el(doc, "span", "g-nm", s.nom));
      if (s.emergente) b.append(el(doc, "span", "g-emt", t("ui.render.emergent")));
      li.append(b);
      items.push(li);
    }
  }
  ul.replaceChildren(...items);
}

function filterGrid(doc: Document, st: PanelState): void {
  const q = norm(st.query.trim());
  let shown = 0, total = 0;
  const cells = [...(doc.getElementById("growth-cards")?.querySelectorAll<HTMLElement>(".g-cell") ?? [])];
  for (const c of cells) {
    total++;
    const ok = (!st.compFilter || c.dataset.rank === st.compFilter) && (!q || (c.dataset.q ?? "").includes(q));
    c.hidden = !ok;
    if (ok) shown++;
  }
  for (const h of doc.getElementById("growth-cards")?.querySelectorAll<HTMLElement>(".g-gh") ?? []) {
    h.hidden = !cells.some((c) => c.dataset.rank === h.dataset.rank && !c.hidden);
  }
  const out = $(doc, "growth-shown");
  if (out) out.textContent = `${formatNumber(shown)} / ${formatNumber(total)}`;
  const none = $(doc, "growth-nomatch");
  if (none) none.hidden = shown > 0;
}

function filterView(doc: Document, st: PanelState): void {
  const f = st.viewFilter;
  for (const n of doc.querySelectorAll<SVGElement>("#growth-sky .g-node, #growth-sky .g-link")) n.classList.toggle("dim", !!f && n.dataset.rank !== f);
  for (const s of doc.querySelectorAll<HTMLElement>("#skills .g-grp")) s.hidden = !!f && s.dataset.rank !== f;
}

function code(doc: Document, g: GrowthView): void {
  const section = $(doc, "code-time");
  if (section) section.hidden = !g.code;
  const empty = $(doc, "code-empty");
  if (empty) empty.hidden = !!g.code;
  const langs = g.code?.langages ?? [];
  const max = Math.max(1, ...langs.map((l) => l.total));
  $(doc, "code-time-list")?.replaceChildren(...langs.map((l, i) => {
    const li = el(doc, "li", "g-cl e");
    li.dataset.lang = l.cle;
    li.style.setProperty("--t", `${(0.5 + i * 0.1).toFixed(2)}s`);
    const cn = el(doc, "div", "g-cn");
    cn.append(el(doc, "span", "num", l.label), el(doc, "span", "mut", l.niveau !== null ? t("ui.growth.code.level", { level: String(l.niveau) }) : t("ui.growth.code.noLevel")));
    const bar = el(doc, "div", "g-cb");
    const fill = el(doc, "i");
    fill.style.width = `${Math.max(2, Math.round((l.total / max) * 100))}%`;
    bar.append(fill);
    const cv = el(doc, "div", "g-cv");
    cv.append(el(doc, "span", "num", duree(l.total)), el(doc, "span", "mut", ` · ${t("ui.growth.code.week", { week: duree(l.semaine) })}`));
    li.append(cn, bar, cv);
    if (l.agentsTotal > 0) {
      const ag = el(doc, "div", "g-ca mut", t("ui.growth.code.agents", { total: duree(l.agentsTotal),
        detail: l.agents.map((a) => `${a.label} ${duree(a.total)}`).join(" · ") }));
      ag.dataset.agents = l.agents.map((a) => a.outil).join(" ");
      li.append(ag);
    }
    return li;
  }));
  const total = $(doc, "code-total");
  if (total) total.textContent = g.code ? t("ui.growth.code.total", { total: duree(g.code.total), week: duree(g.code.semaine) }) : "";
}

function memory(doc: Document, g: GrowthView): void {
  $(doc, "prefs")?.replaceChildren(...g.preferences.map((p, i) => {
    const li = el(doc, "li", "g-pref e");
    li.style.setProperty("--t", `${Math.min(1.4, 0.5 + i * 0.08).toFixed(2)}s`);
    li.append(el(doc, "span", "g-ix", String(i + 1).padStart(2, "0")), el(doc, "span", "g-pt", p));
    return li;
  }));
  const empty = $(doc, "prefs-empty");
  if (empty) empty.hidden = g.preferences.length > 0;
}

function journal(doc: Document, g: GrowthView): void {
  $(doc, "journal")?.replaceChildren(...g.journal.map((j, i) => {
    const li = el(doc, "li", "g-gain e");
    li.style.setProperty("--t", `${Math.min(1.2, 0.45 + i * 0.06).toFixed(2)}s`);
    const when = validDate(j.date) ? formatDate(new Date(j.date), { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
    li.append(el(doc, "span", "mut", when), el(doc, "span", "g-src", j.source), el(doc, "span", "g-pts", `+${formatNumber(j.points)}`));
    return li;
  }));
  const empty = $(doc, "journal-empty");
  if (empty) empty.hidden = g.journal.length > 0;
}

function summary(doc: Document, g: GrowthView): void {
  const percent = Math.floor(g.ratio * 100);
  const stage = g.evolved ? 4 : g.stage;
  $(doc, "growth")?.setAttribute("data-avail", g.available ? "on" : "off");
  const pill = $(doc, "growth-pill");
  if (pill) pill.textContent = g.evolved ? t("ui.growth.pillEvolved") : g.available ? t("ui.growth.pillAvailable") : t("ui.growth.pill", { percent, stage });
  const gauge = $(doc, "gauge-text");
  if (gauge) gauge.textContent = t("ui.render.gauge", { points: fmt(g.points), goal: fmt(g.objectif), percent }) + (g.available ? t("ui.render.evolutionAvailable") : "");
  const next = [0.25, 0.5, 0.75, 1][Math.min(3, g.stage)] * g.objectif;
  const line = $(doc, "growth-stage-line");
  if (line) line.textContent = g.evolved ? t("ui.growth.stageEvolved") : t("ui.growth.stageLine", { stage, next: fmt(Math.ceil(next)) });
  const segs = $(doc, "growth-segs");
  if (segs) {
    segs.setAttribute("aria-label", t("ui.growth.stages", { stage }));
    segs.replaceChildren(...[0, 1, 2, 3, 4].map((i) => {
      const s = el(doc, "i", i === 4 ? "g-sg gold" : "g-sg");
      if (i < stage || (i === 4 && g.evolved)) s.classList.add("done");
      if (i === stage && !g.evolved) s.classList.add("cur");
      s.append(el(doc, "b", "", String(i)));
      return s;
    }));
  }
  const counts: Array<[string, string]> = [
    ["growth-n-skills", formatNumber(g.rangs.reduce((a, grp) => a + grp.skills.length, 0))],
    ["growth-n-code", g.code ? duree(g.code.total) : ""],
    ["growth-n-mem", formatNumber(g.preferences.length)],
    ["growth-n-log", formatNumber(g.journal.length)],
  ];
  for (const [id, text] of counts) { const e = $(doc, id); if (e) e.textContent = text; }
}

// ---------- the sheet ----------
function demo(doc: Document, d: SkillDemo | null, kanji: string): SVGElement {
  const s = svg(doc, "svg", { viewBox: "0 0 280 80", class: "g-demo", "aria-hidden": "true" });
  const caption = (text: string) => svg(doc, "text", { x: 0, y: 76, class: "g-dn" }, text);
  if (!d) { // no measurable effect: the rank's hexagonal badge
    s.classList.add("badge");
    const ring = svg(doc, "g", { class: "g-bring" });
    for (let i = 0; i < 36; i++) {
      const a = (i * Math.PI) / 18, r1 = 34, r2 = i % 3 === 0 ? 41 : 38;
      ring.append(svg(doc, "line", { x1: (140 + r1 * Math.cos(a)).toFixed(1), y1: (36 + r1 * Math.sin(a)).toFixed(1), x2: (140 + r2 * Math.cos(a)).toFixed(1), y2: (36 + r2 * Math.sin(a)).toFixed(1) }));
    }
    s.append(ring, svg(doc, "polygon", { points: hexagon(140, 36, 28), class: "g-hex" }),
      svg(doc, "text", { x: 140, y: 44, "text-anchor": "middle", class: "g-bk" }, Array.from(kanji).slice(0, 2).join("")));
    return s;
  }
  const num = (v: number) => formatNumber(v, getLanguage(), { maximumFractionDigits: 2 });
  switch (d.kind) {
    case "barres": {
      const unit = d.mesure === "annonce" ? (v: number) => `${num(v)} s` : ["faits", "lecons", "variantes"].includes(d.mesure) ? num : (v: number) => `×${num(v)}`;
      const width = (v: number) => Math.max(40, Math.round((v / Math.max(d.base, d.avec)) * 170));
      const rows: Array<[string, number, string]> = [[t(d.mesure === "annonce" ? "ui.growth.demo.without" : "ui.growth.demo.base"), d.base, "g-dbase"],
        [t("ui.growth.demo.with"), d.avec, "g-dwith"]];
      rows.forEach(([label, v, cls], i) => {
        const y = 14 + i * 30, w = width(v);
        const fill = svg(doc, "rect", { x: 64, y, width: w, height: 14, rx: 3, class: `g-dfill ${cls}` });
        fill.style.setProperty("--fd", `${(0.6 + (v / Math.max(d.base, d.avec)) * 0.9).toFixed(2)}s`);
        s.append(svg(doc, "text", { x: 0, y: y + 11, class: "g-dl" }, label), svg(doc, "rect", { x: 64, y, width: w, height: 14, rx: 3, class: `g-dtrack ${cls}` }), fill,
          svg(doc, "text", { x: 70 + w, y: y + 11, class: "g-dv" }, unit(v)));
      });
      s.append(caption(t(`ui.growth.demo.${d.mesure}` as MessageKey)));
      return s;
    }
    case "tentatives":
      for (let i = 1; i <= d.avec; i++) {
        s.append(svg(doc, "circle", { cx: 40 * i, cy: 30, r: 13, class: i > d.base ? "g-try new" : "g-try" }),
          svg(doc, "text", { x: 40 * i, y: 35, "text-anchor": "middle", class: "g-dv" }, String(i)));
      }
      s.append(caption(t("ui.growth.demo.tentatives", { base: d.base, avec: d.avec })));
      return s;
    case "reseau":
      s.append(svg(doc, "path", { d: "M20 30h70", class: "g-wire" }), svg(doc, "path", { d: "M110 30h70", class: "g-wire" }),
        svg(doc, "path", { d: "M94 22l12 16M106 22l-12 16", class: "g-cut" }), svg(doc, "path", { d: "M100 50a18 18 0 1 1 18 -18", class: "g-retry" }),
        svg(doc, "circle", { cx: 210, cy: 30, r: 10, class: "g-ok" }), caption(t("ui.growth.demo.reseau", { base: d.base, avec: d.avec })));
      return s;
    case "theme": {
      const win = svg(doc, "g", { class: "g-win" });
      win.dataset.preview = d.theme;
      win.append(svg(doc, "rect", { x: 40, y: 6, width: 200, height: 54, rx: 8, class: "g-wbg" }), svg(doc, "rect", { x: 54, y: 18, width: 70, height: 6, rx: 3, class: "g-wl" }),
        svg(doc, "rect", { x: 54, y: 32, width: 150, height: 5, rx: 2, class: "g-wl2" }), svg(doc, "rect", { x: 54, y: 43, width: 120, height: 5, rx: 2, class: "g-wl2" }));
      s.append(win, caption(t("ui.growth.demo.theme")));
      return s;
    }
    case "nom":
      s.append(svg(doc, "circle", { cx: 30, cy: 30, r: 14, class: "g-ok" }),
        svg(doc, "path", { d: "M58 12h200a8 8 0 0 1 8 8v20a8 8 0 0 1 -8 8h-180l-14 10l4 -10h-10a8 8 0 0 1 -8 -8v-20a8 8 0 0 1 8 -8z", class: "g-bub" }),
        svg(doc, "text", { x: 160, y: 35, "text-anchor": "middle", class: "g-dv" }, t("ui.growth.demo.nameBubble")), caption(t("ui.growth.demo.name")));
      return s;
  }
}

function sheetBody(doc: Document, e: Entry): HTMLElement[] {
  const { card, rang } = e;
  const f = card.fiche;
  const head = el(doc, "div", "g-fh");
  head.dataset.rank = rang;
  const who = el(doc, "div");
  const rankLine = el(doc, "div", "g-fr");
  rankLine.append(el(doc, "span", "g-rkc", `${RANK_JP[rang]} · ${rankLabel(rang)}`));
  if (f.n !== null) rankLine.append(el(doc, "span", "mut", ` №${String(f.n).padStart(3, "0")}`));
  who.append(el(doc, "div", "g-fn", card.nom), rankLine);
  head.append(el(doc, "span", "g-fk", card.kanji), who);
  const box = el(doc, "div", "g-fdemo");
  box.dataset.rank = rang;
  box.append(demo(doc, f.demo, card.kanji));
  const out: HTMLElement[] = [head, box];
  if (f.effet) {
    out.push(el(doc, "h4", "", t("ui.growth.sheet.gives")), el(doc, "p", "g-eff", f.effet));
    if (f.aVenir) out.push(el(doc, "p", "g-soon", t("ui.growth.sheet.toCome")));
  } else {
    out.push(el(doc, "p", "g-nob", t("ui.growth.sheet.noBonus")));
    if (f.designe) out.push(el(doc, "p", "g-tt", t("ui.growth.sheet.designates", { text: f.designe })));
  }
  out.push(el(doc, "h4", "", t("ui.growth.sheet.obtained")), el(doc, "p", "", f.obtention));
  if (f.progression) {
    const p = f.progression;
    out.push(el(doc, "h4", "", t("ui.growth.sheet.progress")), el(doc, "p", "num", `${fmt(p.count)} / ${fmt(p.target)}${p.count >= p.target ? " ✓" : ""}`));
  }
  const dl = el(doc, "dl");
  if (validDate(card.date)) {
    const time = el(doc, "time", "", formatDate(new Date(card.date), { day: "2-digit", month: "2-digit", year: "numeric" }));
    time.dateTime = card.date;
    const dd = el(doc, "dd");
    dd.append(time);
    dl.append(el(doc, "dt", "", t("ui.growth.sheet.date")), dd);
  }
  dl.append(el(doc, "dt", "", t("ui.growth.sheet.state")), el(doc, "dd", "", t(card.emergente ? "ui.growth.sheet.emergentState" : "ui.growth.sheet.acquired")));
  out.push(dl);
  return out;
}

/** Up to three caption lines of at most 55 characters (the card's text column), the last one cut with « … ». */
function captionLines(text: string): string[] {
  const out = [""];
  for (const w of text.split(/\s+/).filter(Boolean)) {
    if ((out[out.length - 1] + " " + w).trim().length > 55) out.push(w); else out[out.length - 1] = (out[out.length - 1] + " " + w).trim();
  }
  if (out.length > 3) { out.length = 3; out[2] = out[2].slice(0, 54) + "…"; }
  return out;
}

/** The card of an owned skill that has its own frame (skillFrames.ts), at the top of its sheet; null for every other skill.
 * Same card as the end of the onboarding: trusted markup from skillCardSvg (texts escaped there), parsed as SVG, never as HTML. */
function frameCard(doc: Document, e: Entry): HTMLElement | null {
  const { card } = e;
  if (!skillFrame(card.id) || card.fiche.n === null) return null;
  const markup = skillCardSvg({
    id: card.id, skill: card.id, kanji: card.kanji, nom: card.nom.toUpperCase(), accent: "#7ff0e4",
    code: t("ui.growth.sheet.cardCode", { id: String(card.fiche.n).padStart(3, "0") }), micro: captionLines(card.effet.toUpperCase()),
  });
  const svgEl = new DOMParser().parseFromString(markup, "image/svg+xml").documentElement;
  const wrap = el(doc, "div", "g-fcard");
  wrap.setAttribute("aria-hidden", "true"); // the sheet's own head already names the skill
  wrap.append(doc.importNode(svgEl, true));
  return wrap;
}

function stopCard(st: PanelState): void { st.card?.stop(); st.card = null; }

function mark(doc: Document, id: string | null): void {
  for (const e of doc.querySelectorAll<HTMLElement | SVGElement>("#growth [data-skill]")) e.classList.toggle("sel", id !== null && e.dataset.skill === id);
}

function fillSheet(doc: Document, st: PanelState): boolean {
  const e = st.selected ? st.entries.get(st.selected) : undefined;
  const sheet = $(doc, "growth-sheet");
  const body = $(doc, "growth-sheet-body");
  if (!e || !sheet || !body) return false;
  sheet.dataset.rank = e.rang;
  sheet.setAttribute("aria-label", t("ui.growth.sheet.dialog", { name: e.card.nom }));
  stopCard(st);
  const card = frameCard(doc, e);
  body.replaceChildren(...(card ? [card] : []), ...sheetBody(doc, e));
  body.scrollTop = 0;
  mark(doc, st.selected);
  return true;
}

function openSheet(doc: Document, id: string, from: HTMLElement | SVGElement | null): void {
  const st = stateOf(doc);
  if (!st.entries.has(id)) return;
  st.selected = id;
  if (from) st.opener = from;
  stop(doc, st.sheetTimer);
  if (!fillSheet(doc, st)) return;
  const sheet = $(doc, "growth-sheet")!;
  sheet.hidden = false;
  sheet.classList.remove("leaving");
  replay(sheet, "in");
  // its card plays its entrance once as the sheet opens; reduced motion keeps the final state (playCard checks it too)
  const card = st.still ? null : sheet.querySelector("#growth-sheet-body > .g-fcard svg[data-skill-id]");
  if (card) st.card = playCard(card);
  $(doc, "growth-stage")?.classList.add("open");
  (sheet.querySelector(".g-dclose") as HTMLElement | null)?.focus();
}

/** Closes the sheet and gives the focus back to what opened it; false when no sheet was open. */
export function closeSheet(doc: Document, focusBack = true): boolean {
  const st = stateOf(doc);
  const sheet = $(doc, "growth-sheet");
  const stage = $(doc, "growth-stage");
  const hide = () => { if (sheet) { sheet.hidden = true; sheet.classList.remove("leaving", "in"); } };
  if (!sheet || !stage?.classList.contains("open")) { // already closed (or leaving): a fresh panel hides it at once
    if (!focusBack) { stop(doc, st.sheetTimer); hide(); }
    return false;
  }
  st.selected = null;
  stopCard(st);
  mark(doc, null);
  stage.classList.remove("open");
  sheet.classList.remove("in");
  stop(doc, st.sheetTimer);
  if (st.still || !focusBack) hide();
  else { sheet.classList.add("leaving"); st.sheetTimer = later(doc, hide, SHEET_EXIT_MS); }
  if (focusBack && st.opener?.isConnected) (st.opener as HTMLElement).focus();
  st.opener = null;
  return true;
}

// ---------- tabs ----------
export function showTab(doc: Document, tab: Tab, focus = false): void {
  const st = stateOf(doc);
  st.tab = tab;
  TABS.forEach((name, i) => {
    const b = $(doc, `growth-tab-${name}`);
    const p = $(doc, `growth-p-${name}`);
    const on = name === tab;
    b?.setAttribute("aria-selected", String(on));
    if (b) b.tabIndex = on ? 0 : -1;
    if (p) {
      p.hidden = !on;
      if (on) replay(p, "gl");
    }
    if (on) $(doc, "growth-ink")?.style.setProperty("--i", String(i));
  });
  if (focus) $(doc, `growth-tab-${tab}`)?.focus();
}

// ---------- render (called by render.ts on every view) ----------
function build(doc: Document, g: GrowthView, st: PanelState): void {
  st.entries = new Map(g.rangs.flatMap((grp) => grp.skills.map((card): [string, Entry] => [card.id, { card, rang: grp.rang }])));
  if (st.viewFilter && !g.rangs.some((x) => x.rang === st.viewFilter)) st.viewFilter = "";
  if (st.compFilter && !g.rangs.some((x) => x.rang === st.compFilter)) st.compFilter = "";
  summary(doc, g);
  sky(doc, g, st);
  chips(doc, "growth-filter", g, st.viewFilter);
  legend(doc, g);
  chips(doc, "growth-cfilter", g, st.compFilter);
  grid(doc, g);
  code(doc, g);
  memory(doc, g);
  journal(doc, g);
  filterView(doc, st);
  filterGrid(doc, st);
  readout(doc, null);
  if (st.selected && !fillSheet(doc, st)) closeSheet(doc, false);
}

function readout(doc: Document, id: string | null): void {
  const out = $(doc, "growth-readout");
  if (!out) return;
  const e = id ? stateOf(doc).entries.get(id) : undefined;
  if (!e) { out.textContent = t("ui.growth.readout"); return; }
  out.replaceChildren(el(doc, "b", "", e.card.kanji), doc.createTextNode(` ${e.card.nom}`));
}

export function renderGrowth(doc: Document, v: View): void {
  const panel = $(doc, "growth");
  if (!panel) return;
  const st = stateOf(doc);
  const g = v.growth;
  st.still = v.animations === "reduit";
  panel.dataset.jp = g?.evolved ? "on" : "off";
  decorate(doc, panel);
  if (g) {
    const sig = JSON.stringify([getLanguage(), g]);
    if (sig !== st.sig) { st.sig = sig; build(doc, g, st); }
  }
  const open = v.phase === "annonce" && v.celebration?.kind === "croissance";
  if (open === st.open) return;
  st.open = open;
  stop(doc, st.timer);
  if (open) { // a fresh panel: the Vue tab, no sheet, no filter
    st.query = "";
    st.viewFilter = st.compFilter = "";
    const q = $(doc, "growth-q") as HTMLInputElement | null;
    if (q) q.value = "";
    closeSheet(doc, false);
    if (g) { chips(doc, "growth-filter", g, ""); chips(doc, "growth-cfilter", g, ""); filterView(doc, st); filterGrid(doc, st); }
    showTab(doc, "vue");
    if (st.still) panel.dataset.state = "in";
    else {
      panel.dataset.state = "wait"; // hidden under the herald, then the entry plays (never an animation-delay)
      st.timer = later(doc, () => { if (st.open) panel.dataset.state = "in"; }, PANEL_AFTER_HERALD_MS);
    }
  } else {
    closeSheet(doc, false);
    if (st.still || panel.dataset.state !== "in") panel.dataset.state = "";
    else {
      panel.dataset.state = "out";
      st.timer = later(doc, () => { if (!st.open) panel.dataset.state = ""; }, PANEL_EXIT_MS);
    }
  }
}

// ---------- events (mounted once by main.ts) ----------
export interface GrowthPanelHooks { close(): void }

export function mountGrowthPanel(doc: Document, hooks: GrowthPanelHooks): void {
  const panel = $(doc, "growth");
  if (!panel || panel.dataset.mounted) return;
  panel.dataset.mounted = "on";
  stateOf(doc).hooks = hooks;
  const skillOf = (target: EventTarget | null) => (target as Element | null)?.closest?.<HTMLElement | SVGElement>("[data-skill]") ?? null;
  panel.addEventListener("click", (ev) => {
    const target = ev.target as Element;
    const tab = target.closest<HTMLElement>("[role=tab]");
    if (tab) { showTab(doc, tab.id.replace("growth-tab-", "") as Tab); return; }
    if (target.closest(".g-dclose")) { closeSheet(doc); return; }
    const chip = target.closest<HTMLElement>(".g-chip");
    if (chip) {
      const st = stateOf(doc);
      const view = chip.parentElement?.id === "growth-filter";
      const f = (chip.dataset.filter ?? "") as Rank | "";
      if (view) st.viewFilter = f; else st.compFilter = f;
      for (const c of chip.parentElement?.querySelectorAll(".g-chip") ?? []) c.setAttribute("aria-pressed", String(c === chip));
      if (view) filterView(doc, st);
      else { $(doc, "growth-p-comp")?.classList.add("settled"); filterGrid(doc, st); }
      return;
    }
    const skill = skillOf(target);
    if (skill?.dataset.skill) openSheet(doc, skill.dataset.skill, skill);
  });
  panel.addEventListener("keydown", (ev) => {
    const target = ev.target as Element;
    const tab = target.closest<HTMLElement>("[role=tab]");
    if (tab) {
      const i = TABS.indexOf(tab.id.replace("growth-tab-", "") as Tab);
      const n = ({ ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 } as Record<string, number>)[ev.key];
      if (n === undefined) return;
      ev.preventDefault();
      showTab(doc, TABS[(n + TABS.length) % TABS.length], true);
      return;
    }
    const node = target.closest<SVGElement>(".g-node");
    if (node?.dataset.skill && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); openSheet(doc, node.dataset.skill, node); }
  });
  panel.addEventListener("input", (ev) => {
    const q = ev.target as HTMLInputElement;
    if (q.id !== "growth-q") return;
    const st = stateOf(doc);
    st.query = q.value;
    $(doc, "growth-p-comp")?.classList.add("settled");
    filterGrid(doc, st);
  });
  const hover = (on: boolean) => (ev: Event) => {
    const s = skillOf(ev.target);
    if (!s || !(s.classList.contains("g-node") || s.classList.contains("g-sk"))) return;
    for (const x of doc.querySelectorAll<HTMLElement | SVGElement>("#growth [data-skill]")) x.classList.toggle("on", on && x.dataset.skill === s.dataset.skill);
    readout(doc, on ? s.dataset.skill ?? null : null);
  };
  for (const name of ["mouseover", "focusin"]) panel.addEventListener(name, hover(true));
  for (const name of ["mouseout", "focusout"]) panel.addEventListener(name, hover(false));
  // Échap: the sheet first, then the panel (the typed request box keeps its own Échap); one listener per page
  if (ESCAPE_BOUND.has(doc)) return;
  ESCAPE_BOUND.add(doc);
  doc.addEventListener("keydown", (ev) => {
    const st = stateOf(doc);
    if (ev.key !== "Escape" || !st.open || (ev.target as Element | null)?.id === "typed-input") return;
    ev.preventDefault();
    if (!closeSheet(doc)) st.hooks?.close();
  });
}
