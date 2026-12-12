// Script of the learn panel's webview (compiled to media/learn.js). It is written against a tiny `ViewDoc` so tests can use
// a fake DOM. Security rules: every text goes through `createTextNode` / `textContent`, never through markup; the data it
// receives (animation, roadmap, code) is treated as untrusted text; nothing is evaluated; it never sees the project path.
import { translate, type Language, type MessageKey, type Params } from "../../../../app/core/i18n.js";
import { cleanShort } from "../../../../app/core/untrusted.js";
import { cleanScene, PROTOCOL_MASKED_LINE } from "../../../../app/core/learnProtocol.js";
import { NEANT_CSS_VARS } from "../../../../app/core/learnTheme.js";
import { ANIM_STEPS_MAX, EXTRACT_MAX_LINES, LINE_MAX_CHARS, ROADMAP_MAX, SLOW_FACTOR, STEP_MINUTES_MAX, STEP_MS, type Scene } from "../../../../app/core/learnTypes.js";
import { plainScene } from "./scene.js";
import { SceneDrawing } from "./sceneDraw.js";

export interface ViewText { data: string }
export interface ViewEvent { key?: string }
export interface ViewEl {
  className: string;
  textContent: string;
  value: string;
  readonly style: { setProperty(name: string, value: string): void };
  appendChild(child: ViewEl | ViewText): void;
  replaceChildren(...children: (ViewEl | ViewText)[]): void;
  setAttribute(name: string, value: string): void;
  addEventListener(type: string, listener: (e: ViewEvent) => void): void;
  focus(): void;
}
export interface ViewDoc {
  readonly root: ViewEl;
  createElement(tag: string): ViewEl;
  createElementNS(ns: string, tag: string): ViewEl;
  createTextNode(data: string): ViewText;
}
export interface ViewEnv {
  doc: ViewDoc;
  post(message: unknown): void;
  setTimeout(fn: () => void, ms: number): number;
  clearTimeout(id: number): void;
  reducedMotion(): boolean;
}

/** Whole duration of an animation: one `STEP_MS` per step (slow mode on request multiplies it). */
export const animationMs = (steps: number, slow: boolean): number => steps * STEP_MS * (slow ? SLOW_FACTOR : 1);

const SVG = "http://www.w3.org/2000/svg";
const TEXT_MAX = 600;
const NOTIONS_SHOWN = 100;
const MESSAGE_KEY = /^learn\.[A-Za-z0-9.]+$/;
const KINDS = ["play", "roadmap", "proposal", "memory", "carte", "trajet", "code", "message", "control", "wait", "fail"] as const;
/** The buttons a failure screen may offer (panel.ts FAIL_ACTIONS). */
const ACTIONS = ["autoriser", "reprendre", "approuver", "reessayer", "source", "apprendre", "revenir"];
/** The seal's script: the Sage's invented Latin (spec animations). */
const SCRIPT = "Sapientia \u00b7 Memoria \u00b7 Veritas \u00b7 Lumen \u00b7 Ratio \u00b7 Analysis \u00b7 Scientia \u00b7 ";
/** Outline icons of the controls, on a 16 x 16 grid. */
const ICONS = {
  pause: "M5.5 3v10M10.5 3v10", replay: "M4 3v10M13 3.5L6.5 8l6.5 4.5z", slow: "M8 2.5a5.5 5.5 0 1 0 .01 0zM8 5v3.5l2.5 1.5",
  question: "M5.5 6a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.1.8-1.1 1.6M8 12.4v.4", skip: "M12 3v10M3 3.5L9.5 8L3 12.5z", voice: "M2.5 6v4H5l3.5 3V3L5 6zM11 5.5a3.5 3.5 0 0 1 0 5M12.8 3.5a6 6 0 0 1 0 9",
} as const;

type Rec = Record<string, unknown>;
type Level = 1 | 2 | 3;
type Child = ViewEl | string | null;

const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
/** Own property only: a hostile `__proto__` or inherited field is never read. */
const get = (o: unknown, k: string): unknown => (isRec(o) && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
const str = (v: unknown, max = TEXT_MAX): string => (typeof v === "string" ? v.slice(0, max) : "");
const int = (v: unknown, low: number, high: number, fallback: number): number =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(high, Math.max(low, Math.round(v))) : fallback;
const list = (v: unknown, max: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : []);
const strs = (v: unknown, max: number, len = TEXT_MAX): string[] => list(v, max).filter((x): x is string => typeof x === "string").map((x) => x.slice(0, len));
const isLevel = (n: unknown): n is Level => n === 1 || n === 2 || n === 3;

interface Step { ligne: number; texte: string; variables: { nom: string; valeur: string }[]; appel: string | null }
interface Extract { numeros: number[]; lignes: string[]; avant: number; apres: number; fichier: string; symbole: string }
interface Play {
  cle: string; titre: string; recap: string; idee: string; surTonCode: string; etapes: Step[]; ex: Extract;
  niveau: Level; idx: number; done: boolean; paused: boolean; slow: boolean; muted: boolean; timer: number | null;
  rows: ViewEl[]; rowPos: number[]; orb: ViewEl | null; wrap: ViewEl | null; steps: ViewEl[]; dots: ViewEl[];
  caption: ViewEl | null; watch: ViewEl | null; calls: ViewEl | null; recapBox: ViewEl | null; ask: ViewEl | null;
  /** The animated scene: Claude's description, or the plain order of the steps (`plain`). Null: nothing to draw. */
  scene: Scene | null; plain: boolean; drawing: SceneDrawing | null;
  askInput: ViewEl | null; pauseBtn: ViewEl | null; slowBtn: ViewEl | null;
}
interface RoadStep { id: string; titre: string; minutes: number; fichiers: string[]; symbole: string | null; etat: string }
interface Road { objectif: string; etapes: RoadStep[]; validee: boolean }
type Zoom = "carte" | "trajet" | "lignes";

export class LearnView {
  private readonly doc: ViewDoc;
  private lang: Language = "fr";
  private readonly header: ViewEl;
  private readonly main: ViewEl;
  private readonly extra: ViewEl;
  private readonly msg: ViewEl;
  private play: Play | null = null;
  private road: Road | null = null;
  private roadMode: "view" | "edit" | "order" = "view";
  private zoom: Zoom = "lignes";
  private crumbs: string[] = [];
  private lineCrumbs: string[] = [];
  /** This animation was reached by going down into a call: « remonter » goes back to the one before. */
  private canGoUp = false;

  constructor(private readonly env: ViewEnv) {
    this.doc = env.doc;
    const root = this.doc.root;
    for (const [name, value] of Object.entries(NEANT_CSS_VARS)) root.style.setProperty(name, value); // CSSOM: allowed by the CSP
    root.className = "learn";
    this.header = this.h("header", "top");
    this.main = this.h("main", "screen");
    this.extra = this.h("section", "extra");
    this.msg = this.h("div", "msg");
    this.msg.setAttribute("role", "status");
    root.replaceChildren(this.header, this.main, this.extra, this.msg);
  }

  // ---------------------------------------------------------------- helpers
  private t = (key: MessageKey, params?: Params): string => translate(this.lang, key, params);

  private h(tag: string, cls = "", ...children: Child[]): ViewEl {
    const el = this.doc.createElement(tag);
    if (cls) el.className = cls;
    for (const c of children) if (c !== null) el.appendChild(typeof c === "string" ? this.doc.createTextNode(c) : c);
    return el;
  }

  private svg(tag: string, attrs: Record<string, string> = {}, ...children: ViewEl[]): ViewEl {
    const el = this.doc.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    for (const c of children) el.appendChild(c);
    return el;
  }

  private button(label: string, onClick: () => void, cls = "btn", title?: string): ViewEl {
    const b = this.h("button", cls, label);
    b.setAttribute("type", "button");
    if (title) { b.setAttribute("title", title); b.setAttribute("aria-label", title); }
    b.addEventListener("click", onClick);
    return b;
  }

  /** A control of the animation: a drawn icon over its written name. */
  private control(icon: keyof typeof ICONS, label: string, onClick: () => void): ViewEl {
    const b = this.h("button", "btn ctl", this.svg("svg", { viewBox: "0 0 16 16", class: "ctl-icon", "aria-hidden": "true" }, this.svg("path", { d: ICONS[icon] })), this.h("span", "ctl-label", label));
    b.setAttribute("type", "button");
    b.addEventListener("click", onClick);
    return b;
  }

  private post(message: Rec): void { this.env.post(message); }

  /**
   * The Sage's seal (decoration only): outer band and ticks, green hexagon, two gyroscope rings, the invented script and the
   * white heart. `turning` while the Sage works; still otherwise, and always when motion is reduced.
   */
  private seal(turning: boolean): ViewEl {
    const script = this.svg("textPath", { href: "#seal-script", textLength: "476" });
    script.appendChild(this.doc.createTextNode(SCRIPT));
    const hexagon = Array.from({ length: 6 }, (_, i) => `${(62 * Math.sin(i * Math.PI / 3)).toFixed(1)},${(-62 * Math.cos(i * Math.PI / 3)).toFixed(1)}`).join(" ");
    const still = !turning || this.env.reducedMotion();
    return this.svg("svg", { viewBox: "-104 -104 208 208", class: still ? "seal" : "seal turning", "aria-hidden": "true" },
      this.svg("defs", {}, this.svg("path", { id: "seal-script", d: "M0 -76a76 76 0 1 1 -.01 0z" })),
      this.svg("g", { class: "turn" }, this.svg("circle", { r: "92", class: "band" }), this.svg("circle", { r: "99", class: "line" }), this.svg("circle", { r: "86", class: "ticks" })),
      this.svg("g", { class: "back" }, this.svg("text", { class: "script" }, script), this.svg("polygon", { points: hexagon, class: "hex" })),
      this.svg("ellipse", { rx: "50", ry: "19", class: "gyro one" }), this.svg("ellipse", { rx: "50", ry: "19", class: "gyro two" }),
      this.svg("circle", { r: "17", class: "halo" }), this.svg("polygon", { points: "0,-12 9,0 0,12 -9,0", class: "heart" }));
  }

  /** A title with its glowing kanji: the kanji is decoration, the meaning is always written. */
  private title(kanji: string, text: string): ViewEl {
    const k = this.h("span", "kanji", kanji);
    k.setAttribute("aria-hidden", "true");
    return this.h("h2", "title", k, this.h("span", "title-text", text));
  }

  // ---------------------------------------------------------------- host messages
  handle(raw: unknown): void {
    try {
      const kind = get(raw, "kind");
      if (typeof kind !== "string" || !(KINDS as readonly string[]).includes(kind)) return;
      const lang = get(raw, "lang");
      if (lang === "fr" || lang === "en") this.lang = lang;
      const data = get(raw, "data");
      if (!isRec(data)) return;
      switch (kind) {
        case "play": this.onPlay(data); break;
        case "roadmap": this.onRoadmap(data); break;
        case "proposal": this.onProposal(data); break;
        case "memory": this.onMemory(data); break;
        case "carte": this.onCarte(data); break;
        case "trajet": this.onTrajet(data); break;
        case "code": this.onCode(data); break;
        case "message": this.onMessage(data); break;
        case "control": this.onControl(data); break;
        case "wait": this.onWait(data); break;
        case "fail": this.onFail(data); break;
      }
    } catch {
      // A malformed message is ignored; nothing is logged (it could hold code or text).
    }
  }

  private newScreen(): void {
    this.stop();
    this.extra.replaceChildren();
    this.msg.replaceChildren();
    this.play = null;
  }

  // ---------------------------------------------------------------- waiting and failure
  private onWait(d: Rec): void {
    const nom = str(get(d, "nom"), 80);
    this.newScreen();
    this.header.replaceChildren();
    const text = this.h("div", "wait-text", this.title("解析", nom ? this.t("learn.wait", { nom }) : this.t("learn.wait.code")), this.h("p", "dim", this.t("learn.wait.note")));
    text.setAttribute("role", "status");
    this.main.replaceChildren(this.h("section", "wait", this.seal(true),
      this.svg("svg", { viewBox: "0 0 60 34", class: this.env.reducedMotion() ? "threads still" : "threads", "aria-hidden": "true" },
        ...["M30 0v34", "M22 0C22 18 6 16 6 34", "M38 0c0 18 16 16 16 34"].map((path) => this.svg("path", { d: path, pathLength: "1" }))),
      this.h("div", "plate", text, this.h("div", "actions", this.button(this.t("learn.wait.cancel"), () => this.post({ type: "action", action: "annuler" }))))));
  }

  private onFail(d: Rec): void {
    const key = `learn.fail.${str(get(d, "raison"), 20)}`;
    const params = { langages: str(get(d, "langages"), 300), source: str(get(d, "source"), 80) };
    const text = MESSAGE_KEY.test(key) ? this.t(key as MessageKey, params) : key;
    if (text === key) return; // unknown reason
    this.newScreen();
    this.header.replaceChildren();
    const said = this.h("div", "", this.title("不明", this.t("learn.fail.title")), this.h("p", "text", text));
    said.setAttribute("role", "status");
    const actions = strs(get(d, "actions"), 3, 20).filter((a) => ACTIONS.includes(a));
    this.main.replaceChildren(this.h("section", "fail", this.seal(false), this.h("div", "plate warn", said,
      this.h("div", "actions", ...actions.map((a, i) => this.button(this.t(`learn.do.${a}` as MessageKey, params), () => this.post({ type: "action", action: a }), i === 0 ? "btn f" : "btn"))))));
  }

  private onMessage(d: Rec): void {
    const key = str(get(d, "key"), 80);
    if (!MESSAGE_KEY.test(key)) return;
    const params: Params = {};
    const raw = get(d, "params");
    if (isRec(raw)) {
      for (const k of Object.keys(raw).slice(0, 8)) {
        const v = raw[k];
        if (!/^\w{1,20}$/.test(k)) continue;
        if (typeof v === "string") params[k] = cleanShort(v, TEXT_MAX) ?? "";
        else if (typeof v === "number" && Number.isFinite(v)) params[k] = v;
      }
    }
    const text = this.t(key as MessageKey, params);
    if (text === key) return; // unknown key: nothing to show
    this.msg.replaceChildren(this.h("p", "note", text));
  }

  private onCode(d: Rec): void {
    const lines = strs(get(d, "lignes"), EXTRACT_MAX_LINES, LINE_MAX_CHARS);
    if (!lines.length) return;
    const pre = this.h("pre", "code sample");
    for (const l of lines) pre.appendChild(this.h("span", "src", l));
    this.extra.replaceChildren(this.h("h3", "cap11", this.t("learn.showCode")), pre);
  }

  private onControl(d: Rec): void {
    const action = get(d, "action");
    if (action === "pause") this.togglePause(false);
    else if (action === "rejouer") this.replay(false);
    else if (action === "ralentir") this.toggleSlow(false);
    else if (action === "passer") this.skip(false);
  }

  // ---------------------------------------------------------------- zoom header
  private renderHeader(): void {
    const crumbs = this.h("nav", "crumbs");
    this.crumbs.forEach((c, i) => {
      if (i > 0) crumbs.appendChild(this.h("span", "sep"));
      crumbs.appendChild(this.h("span", i === this.crumbs.length - 1 ? "crumb now" : "crumb", c));
    });
    // The map and path zooms are not built yet (spec §5.5): no tab for them, only « remonter » after going down into a call.
    const tabs = this.h("div", "zooms");
    if (this.canGoUp && this.zoom === "lignes") tabs.appendChild(this.button(this.t("learn.zoom.up"), () => this.post({ type: "zoom", vers: "remonter" })));
    this.header.replaceChildren(crumbs, tabs);
  }

  private onCarte(d: Rec): void {
    const c = get(d, "carte");
    const files = strs(get(c, "fichiers"), 8, 120);
    if (!files.length) return;
    this.newScreen();
    this.zoom = "carte";
    this.crumbs = [str(get(d, "projet"), 80)].filter(Boolean);
    this.renderHeader();
    const nodes = this.h("div", "map");
    files.forEach((f) => nodes.appendChild(this.h("span", "node", f)));
    const links = this.h("ul", "links");
    for (const l of list(get(c, "liens"), 24)) {
      const a = Array.isArray(l) ? l[0] : undefined, b = Array.isArray(l) ? l[1] : undefined;
      if (typeof a === "number" && typeof b === "number" && files[a] !== undefined && files[b] !== undefined) {
        links.appendChild(this.h("li", "link", `${files[a]} → ${files[b]}`));
      }
    }
    this.main.replaceChildren(nodes, links);
  }

  private onTrajet(d: Rec): void {
    const t = get(d, "trajet");
    const fns = list(get(t, "fonctions"), 6).map((f) => ({ nom: str(get(f, "nom"), 80), fichier: str(get(f, "fichier"), 120) })).filter((f) => f.nom);
    if (!fns.length) return;
    this.newScreen();
    this.zoom = "trajet";
    this.crumbs = [str(get(d, "projet"), 80), str(get(t, "action"), 120)].filter(Boolean);
    this.renderHeader();
    const chain = this.h("ol", "chain");
    fns.forEach((f, i) => {
      chain.appendChild(this.h("li", "fn", this.button(f.nom, () => { this.crumbs = [str(get(d, "projet"), 80), f.fichier.split("/").pop() ?? "", f.nom].filter(Boolean); this.renderHeader(); this.post({ type: "descendre", appel: f.nom }); }, "btn link-fn"), this.h("span", "dim", f.fichier)));
      if (i < fns.length - 1) chain.appendChild(this.h("li", "arrow", "→"));
    });
    this.main.replaceChildren(chain);
  }

  // ---------------------------------------------------------------- roadmap (screen 2)
  private onRoadmap(d: Rec): void {
    const r = get(d, "roadmap");
    const etapes: RoadStep[] = list(get(r, "etapes"), ROADMAP_MAX).map((s, i) => ({
      id: str(get(s, "id"), 40) || `etape-${i + 1}`, titre: str(get(s, "titre"), 80), minutes: int(get(s, "minutes"), 1, STEP_MINUTES_MAX, 10),
      fichiers: strs(get(s, "fichiers"), 3, 120), symbole: typeof get(s, "symbole") === "string" ? str(get(s, "symbole"), 80) : null, etat: str(get(s, "etat"), 12),
    }));
    if (!etapes.length) return;
    this.newScreen();
    this.road = { objectif: str(get(r, "objectif"), 200), etapes, validee: get(r, "validee") === true };
    this.roadMode = "view";
    this.header.replaceChildren();
    this.renderRoadmap();
  }

  private emitRoadmap(validee: boolean): void {
    if (!this.road) return;
    this.road.validee = validee;
    this.post({
      type: "feuilleModif",
      feuille: {
        objectif: this.road.objectif, validee, maj: new Date().toISOString(),
        etapes: this.road.etapes.map((s) => ({ id: s.id, titre: s.titre, minutes: s.minutes, fichiers: [...s.fichiers], symbole: s.symbole, etat: s.etat })),
      },
    });
  }

  private renderRoadmap(): void {
    const road = this.road;
    if (!road) return;
    const rows = this.h("div", "steps-list");
    road.etapes.forEach((s, i) => {
      const row = this.h("div", `hi etat-${/^[a-z_]{1,10}$/.test(s.etat) ? s.etat : "a_faire"}`);
      if (this.roadMode === "edit") {
        const title = this.h("input", "field");
        title.setAttribute("type", "text");
        title.value = s.titre;
        title.addEventListener("change", () => { if (title.value.trim()) { s.titre = title.value.trim().slice(0, 80); this.emitRoadmap(false); } });
        const minutes = this.h("input", "field short");
        minutes.setAttribute("type", "number");
        minutes.value = String(s.minutes);
        minutes.addEventListener("change", () => { s.minutes = int(Number(minutes.value), 1, STEP_MINUTES_MAX, s.minutes); this.emitRoadmap(false); });
        row.appendChild(title);
        row.appendChild(minutes);
        row.appendChild(this.button("×", () => { if (road.etapes.length > 1) { road.etapes.splice(i, 1); this.emitRoadmap(false); this.renderRoadmap(); } }, "btn small"));
      } else {
        row.appendChild(this.h("span", "road-line", this.t("learn.roadmap.step", { n: i + 1, titre: s.titre, minutes: s.minutes, fichiers: s.fichiers.join(", ") })));
      }
      if (this.roadMode === "order") {
        row.appendChild(this.button("↑", () => this.moveStep(i, -1), "btn small"));
        row.appendChild(this.button("↓", () => this.moveStep(i, 1), "btn small"));
      }
      rows.appendChild(row);
    });
    const actions = this.h("div", "actions",
      this.button(this.t("learn.roadmap.edit"), () => { this.roadMode = this.roadMode === "edit" ? "view" : "edit"; this.renderRoadmap(); }),
      this.button(this.t("learn.roadmap.add"), () => this.addStep()),
      this.button(this.t("learn.roadmap.reorder"), () => { this.roadMode = this.roadMode === "order" ? "view" : "order"; this.renderRoadmap(); }),
      this.button(this.t("learn.roadmap.ok"), () => this.emitRoadmap(true), "btn f"),
    );
    this.main.replaceChildren(
      this.title("道程", this.t("learn.roadmap.title", { objectif: road.objectif })), rows, actions, this.h("p", "dim", this.t("learn.roadmap.note")),
    );
  }

  private moveStep(i: number, by: -1 | 1): void {
    const road = this.road;
    const j = i + by;
    if (!road || j < 0 || j >= road.etapes.length) return;
    [road.etapes[i], road.etapes[j]] = [road.etapes[j], road.etapes[i]];
    this.emitRoadmap(false);
    this.renderRoadmap();
  }

  private addStep(): void {
    const road = this.road;
    if (!road || road.etapes.length >= ROADMAP_MAX) return;
    let n = road.etapes.length + 1;
    while (road.etapes.some((s) => s.id === `etape-${n}`)) n++;
    road.etapes.push({ id: `etape-${n}`, titre: this.t("learn.roadmap.add"), minutes: 10, fichiers: [], symbole: null, etat: "a_faire" });
    this.roadMode = "edit";
    this.emitRoadmap(false);
    this.renderRoadmap();
  }

  // ---------------------------------------------------------------- proposal (screen 3)
  private onProposal(d: Rec): void {
    const p = get(d, "proposal");
    const step = get(p, "etape");
    const id = str(get(step, "id"), 40);
    if (!id) return;
    const titre = str(get(step, "titre"), 80);
    this.newScreen();
    this.header.replaceChildren();
    const info = get(d, "info");
    const n = get(info, "n"), total = get(info, "total"), debut = get(info, "debut"), fin = get(info, "fin");
    const positive = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v < 10_000_000;
    const label = positive(n) && positive(total) && n <= total && positive(debut) && positive(fin) && debut <= fin
      ? this.t("learn.propose", { n, total, titre, debut, fin, secondes: int(get(p, "secondes"), 0, 3600, 0) })
      : this.t("learn.propose.short", { titre });
    const where = str(get(p, "symbole"), 80) || str(get(p, "fichier"), 120).split("/").pop() || "";
    const choose = (choix: string) => () => this.post({ type: "proposition", etape: id, choix });
    this.main.replaceChildren(
      this.h("div", "hi", this.h("span", "strong", label), this.h("span", "dim", where)),
      this.h("div", "actions",
        this.button(this.t("learn.propose.run"), choose("lancer"), "btn f"), this.button(this.t("learn.propose.later"), choose("plusTard")), this.button(this.t("learn.propose.know"), choose("jeConnais"))),
    );
  }

  // ---------------------------------------------------------------- memory (screen 8)
  private onMemory(d: Rec): void {
    const resume = get(d, "resume");
    const vues = strs(get(resume, "vues"), NOTIONS_SHOWN, 40), aRevoir = strs(get(resume, "aRevoir"), NOTIONS_SHOWN, 40), pasVues = strs(get(resume, "pasVues"), NOTIONS_SHOWN, 40);
    this.newScreen();
    this.header.replaceChildren();
    const rows = this.h("div", "notions");
    const add = (notion: string, state: "seen" | "review" | "unseen", label: string, bar: "full" | "part" | "empty") => {
      const diamond = this.svg("svg", { viewBox: "0 0 20 20", class: "gem", "aria-hidden": "true" }, this.svg("polygon", { points: "10,1 19,10 10,19 1,10" }));
      rows.appendChild(this.h("div", `notion ${state}`, diamond, this.h("span", "nm", notion), this.h("span", "dim", label), this.h("span", "track", this.h("span", `fill ${bar}`))));
    };
    vues.forEach((n) => add(n, "seen", this.t("learn.memory.seen"), "full"));
    aRevoir.forEach((n) => add(n, "review", this.t("learn.memory.review"), "part"));
    pasVues.forEach((n) => add(n, "unseen", this.t("learn.memory.unseen"), "empty"));
    const projet = str(get(d, "projet"), 80);
    const children: Child[] = [this.title("記憶", this.t("learn.memory.title", { projet })), rows];
    if (aRevoir[0] !== undefined) children.push(this.h("div", "hi offer", this.t("learn.memory.tomorrowNote", { notion: aRevoir[0] })));
    if (aRevoir.length) children.push(this.memoryTimeline(aRevoir));
    this.main.replaceChildren(...(children.filter((c): c is ViewEl => c !== null)));
  }

  private memoryTimeline(notions: string[]): ViewEl {
    const marker = this.svg("circle", { cx: "12", cy: "12", r: "5", class: "memory-marker" });
    const rail = this.svg("svg", { viewBox: "0 0 300 24", class: "memory-rail", "aria-hidden": "true" },
      this.svg("line", { x1: "12", y1: "12", x2: "288", y2: "12", class: "memory-line" }),
      ...[12, 150, 288].map((x) => this.svg("polygon", { points: `${x},6 ${x + 6},12 ${x},18 ${x - 6},12`, class: "memory-gem" })), marker);
    return this.h("section", this.env.reducedMotion() ? "memory-timeline still" : "memory-timeline",
      this.h("div", "memory-stages",
        this.h("div", "memory-stage", this.h("h3", "cap11", this.t("learn.memory.today")), this.h("p", "", notions.join(", "))),
        this.h("div", "memory-stage", this.h("h3", "cap11", this.t("learn.memory.night")), this.h("p", "", this.t("learn.memory.kept"))),
        this.h("div", "memory-stage", this.h("h3", "cap11", this.t("learn.memory.tomorrow")), this.h("p", "", this.t("learn.memory.tomorrowNote", { notion: notions.join(", ") })))), rail);
  }

  // ---------------------------------------------------------------- animation (screens 4 to 6)
  private onPlay(d: Rec): void {
    const a = get(d, "animation");
    const ex = get(d, "extrait");
    const lignes = strs(get(ex, "lignes"), EXTRACT_MAX_LINES, LINE_MAX_CHARS);
    const rawNumbers = get(ex, "numeros"), rawSteps = get(a, "etapes");
    if (!Array.isArray(rawNumbers) || rawNumbers.length !== lignes.length || !Array.isArray(rawSteps) || rawSteps.length > ANIM_STEPS_MAX) return;
    const validNumber = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 1 && n <= 10_000_000;
    if (rawNumbers.some((n, i) => !validNumber(n) || (i > 0 && n <= rawNumbers[i - 1]))) return;
    const numeros = rawNumbers as number[];
    if (!lignes.length) return;
    const etapes: Step[] = rawSteps.filter((s) => {
      const ligne = get(s, "ligne");
      return validNumber(ligne) && ligne <= lignes.length;
    }).map((s) => ({
      ligne: get(s, "ligne") as number, texte: str(get(s, "texte"), 140),
      variables: list(get(s, "variables"), 4).map((v) => ({ nom: str(get(v, "nom"), 24), valeur: str(get(v, "valeur"), 40) })),
      appel: typeof get(s, "appel") === "string" && get(s, "appel") !== "" ? str(get(s, "appel"), 80) : null,
    }));
    const cle = str(get(a, "cle"), 512);
    if (!etapes.length || !cle) return;
    this.newScreen();
    const fichier = str(get(ex, "fichier"), 200).split("/").pop() ?? "";
    const described = cleanScene(get(a, "scene"), etapes.length);
    this.play = {
      scene: described ?? plainScene(etapes, { then: this.t("learn.scene.then"), step: (n) => this.t("learn.scene.step", { n }) }), plain: described === null, drawing: null,
      cle, titre: str(get(a, "titre"), 80), recap: str(get(a, "recap"), 160), idee: str(get(a, "idee"), 400), surTonCode: str(get(a, "surTonCode"), 400), etapes,
      ex: { numeros, lignes, avant: int(get(ex, "replieesAvant"), 0, 1e7, 0), apres: int(get(ex, "replieesApres"), 0, 1e7, 0), fichier, symbole: str(get(ex, "symbole"), 80) },
      niveau: isLevel(get(d, "niveau")) ? (get(d, "niveau") as Level) : 3, idx: -1, done: false, paused: false, slow: false, muted: false, timer: null,
      rows: [], rowPos: [], orb: null, wrap: null, steps: [], dots: [], caption: null, watch: null, calls: null, recapBox: null, ask: null, askInput: null, pauseBtn: null, slowBtn: null,
    };
    this.zoom = "lignes";
    this.canGoUp = get(d, "back") === true;
    this.lineCrumbs = [str(get(d, "projet"), 80), fichier, this.play.ex.symbole || this.play.titre].filter(Boolean);
    this.crumbs = [...this.lineCrumbs];
    this.renderHeader();
    this.renderLevel();
  }

  /** `focus`: the level was chosen here, so the keyboard stays on its tab. */
  private renderLevel(focus = false): void {
    const p = this.play;
    if (!p) return;
    this.stopTimer();
    let current: ViewEl | null = null;
    const tabs = this.h("div", "levels");
    const names: [Level, string][] = [[1, this.t("learn.level1")], [2, this.t("learn.level2")], [3, this.t("learn.level3")]];
    for (const [n, label] of names) {
      const b = this.button(label, () => this.setLevel(n), n === p.niveau ? "btn tab f" : "btn tab");
      if (n === p.niveau) current = b;
      b.setAttribute("aria-pressed", n === p.niveau ? "true" : "false");
      tabs.appendChild(b);
    }
    if (p.niveau === 3) {
      this.main.replaceChildren(tabs, this.buildAnim(p));
      if (focus) (current as ViewEl | null)?.focus();
      this.startAnim();
      return;
    }
    const text = p.niveau === 1 ? p.idee : p.surTonCode;
    this.main.replaceChildren(tabs, this.h("section", "explain", this.seal(false), this.h("div", "plate", this.title(p.niveau === 1 ? "要点" : "解説", p.titre || p.ex.symbole || p.ex.fichier),
      this.h("p", "text", text || p.recap),
      this.h("div", "actions", this.button(`▶ ${this.t("learn.level3")}`, () => this.setLevel(3), "btn f"),
        p.niveau === 1 ? this.button(this.t("learn.more"), () => this.setLevel(2)) : null))));
    if (focus) (current as ViewEl | null)?.focus();
  }

  private setLevel(n: Level): void {
    const p = this.play;
    if (!p) return;
    p.niveau = n;
    this.post({ type: "niveau", cle: p.cle, n });
    this.renderLevel(true);
  }

  private buildAnim(p: Play): ViewEl {
    const first = p.ex.numeros[0], last = p.ex.numeros[p.ex.numeros.length - 1];
    const code = this.h("pre", "code");
    const fold = (n: number) => { if (n > 0) { code.appendChild(this.h("span", "fold", this.t("learn.folded", { n }))); } };
    let pos = 0;
    p.rows = []; p.rowPos = [];
    fold(p.ex.avant);
    if (p.ex.avant > 0) pos++;
    p.ex.lignes.forEach((line, i) => {
      const gap = i > 0 ? p.ex.numeros[i] - p.ex.numeros[i - 1] - 1 : 0;
      if (gap > 0) { fold(gap); pos++; }
      const row = this.h("span", "ln", this.h("span", "num", String(p.ex.numeros[i])), line.trim() === PROTOCOL_MASKED_LINE ? this.h("span", "src masked", `◇ ${this.t("learn.masked")}`) : this.h("span", "src", line));
      code.appendChild(row);
      p.rows.push(row); p.rowPos.push(pos++);
    });
    fold(p.ex.apres);
    p.orb = this.h("span", "orb", this.svg("svg", { viewBox: "-10 -10 20 20", "aria-hidden": "true" },
      this.svg("ellipse", { rx: "8.5", ry: "3.6", class: "gyro one" }), this.svg("ellipse", { rx: "8.5", ry: "3.6", class: "gyro two" }), this.svg("polygon", { points: "0,-4.5 3.4,0 0,4.5 -3.4,0", class: "heart" })));
    p.wrap = this.h("div", "codewrap", p.orb, code);
    const list = this.h("ol", "stp-list");
    p.steps = p.etapes.map((s, i) => {
      const go = this.button("", () => this.goTo(i), "stp-go");
      go.replaceChildren(this.h("span", "n", `${i + 1}.`), this.doc.createTextNode(` ${s.texte}`));
      const li = this.h("li", "stp next", go);
      list.appendChild(li);
      return li;
    });
    p.dots = p.etapes.map(() => this.h("span", "dot next"));
    p.drawing = p.scene && new SceneDrawing(p.scene, {
      svg: (tag, attrs, ...children) => this.svg(tag, attrs, ...children), t: this.t, still: this.env.reducedMotion(),
      text: (tag, attrs, text) => { const el = this.svg(tag, attrs); el.appendChild(this.doc.createTextNode(text)); return el; },
    });
    if (p.slow) p.drawing?.slow(true);
    p.caption = this.h("p", "caption");
    p.caption.setAttribute("role", "status");
    p.watch = this.h("div", "wv");
    p.calls = this.h("div", "calls");
    p.recapBox = this.h("div", "recap-slot");
    p.ask = this.h("div", "ask");
    const input = this.h("input", "field");
    input.setAttribute("type", "text");
    input.setAttribute("maxlength", "300");
    input.setAttribute("aria-label", this.t("learn.ctl.send"));
    p.askInput = input;
    const send = () => {
      const texte = input.value.trim();
      if (!texte) return;
      this.post({ type: "question", cle: p.cle, texte });
      input.value = "";
    };
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") send(); });
    p.ask.appendChild(input);
    p.ask.appendChild(this.button(this.t("learn.ctl.send"), send));
    return this.h("section", this.env.reducedMotion() ? "anim still" : "anim",
      this.h("div", "topline", this.title("解析", `${p.titre} · ${first}-${last}`), this.controls(p)), p.ask,
      this.h("div", p.drawing ? "stage" : "stage bare",
        this.h("div", "hero", p.drawing && this.h("div", "sky-box", p.drawing.el), p.drawing && p.plain ? this.h("p", "dim plain-note", this.t("learn.scene.order")) : null,
          this.h("div", "deck", p.caption, this.h("div", "dots", ...p.dots)), p.recapBox),
        this.h("div", "aside", p.wrap, p.watch, p.calls, this.h("div", "plate steps", list),
          this.button(this.t("learn.showCode"), () => this.post({ type: "montreCode", cle: p.cle })))));
  }

  private controls(p: Play): ViewEl {
    const bar = this.h("div", "controls");
    const pause = this.control("pause", this.t("learn.ctl.pause"), () => this.togglePause(true));
    const slow = this.control("slow", this.t("learn.ctl.slow"), () => this.toggleSlow(true));
    pause.setAttribute("aria-pressed", "false"); slow.setAttribute("aria-pressed", "false");
    p.pauseBtn = pause; p.slowBtn = slow;
    for (const b of [
      pause, this.control("replay", this.t("learn.ctl.replay"), () => this.replay(true)), slow,
      this.control("question", this.t("learn.ctl.question"), () => { p.ask?.setAttribute("class", "ask open"); p.askInput?.focus(); }),
      this.control("skip", this.t("learn.ctl.skip"), () => this.skip(true)),
    ]) bar.appendChild(b);
    return bar;
  }

  private startAnim(): void {
    const p = this.play;
    if (!p) return;
    this.stopTimer();
    p.done = false; p.paused = false;
    p.pauseBtn?.setAttribute("aria-pressed", "false");
    p.recapBox?.replaceChildren();
    if (this.env.reducedMotion()) {
      this.showStep(p.etapes.length - 1); // no movement: only the final state
      this.finish();
      return;
    }
    p.drawing?.pause(false);
    this.showStep(0, true);
    this.schedule();
  }

  /** A step chosen in the list: everything goes to it; the animation goes on from there, unless it was paused or over. */
  private goTo(i: number): void {
    const p = this.play;
    if (!p) return;
    this.showStep(i);
    this.schedule();
  }

  private schedule(): void {
    const p = this.play;
    if (!p || p.done || p.paused) return;
    this.stopTimer();
    p.timer = this.env.setTimeout(() => {
      p.timer = null;
      if (p.idx >= p.etapes.length - 1) this.finish(); else { this.showStep(p.idx + 1); this.schedule(); }
    }, STEP_MS * (p.slow ? SLOW_FACTOR : 1));
  }

  /** The one place a step is shown: the line, the scene, the text and the values always say the same one. */
  private showStep(i: number, cast = false): void {
    const p = this.play;
    const s = p?.etapes[i];
    if (!p || !s) return;
    p.idx = i;
    p.rows.forEach((r, k) => { r.className = k === s.ligne - 1 ? "ln lit" : "ln"; });
    p.orb?.style.setProperty("--row", String(p.rowPos[s.ligne - 1] ?? 0));
    p.steps.forEach((el, k) => { el.className = `stp ${k < i ? "past" : k === i ? "now" : "next"}`; });
    p.dots.forEach((el, k) => { el.className = `dot ${k < i ? "past" : k === i ? "on" : "next"}`; });
    p.drawing?.show(i, cast);
    if (p.caption) p.caption.textContent = s.texte;
    p.watch?.replaceChildren(...s.variables.map((v) => this.h("div", "watch", this.h("span", "nm", v.nom), " = ", this.h("span", "val", v.valeur), this.h("span", "tag", this.t("learn.anim.example")))));
    p.calls?.replaceChildren(...(s.appel === null ? [] : [this.button(`◇ ${s.appel} ↓`, () => { this.crumbs = [...this.lineCrumbs, s.appel!]; this.renderHeader(); this.post({ type: "descendre", appel: s.appel }); }, "btn call")]));
    this.post({ type: "etape", cle: p.cle, n: i + 1 });
  }

  private finish(): void {
    const p = this.play;
    if (!p) return;
    this.stopTimer();
    p.done = true;
    p.dots.forEach((el) => { el.className = "dot past"; });
    p.drawing?.finish();
    const end = (choix: string, restart = false) => () => { this.post({ type: "fin", cle: p.cle, choix }); if (restart) this.startAnim(); };
    p.recapBox?.replaceChildren(this.h("div", "recap", this.h("p", "", this.t("learn.anim.recap", { texte: p.recap })),
      this.button(this.t("learn.anim.understood"), end("compris"), "btn f"), this.button(this.t("learn.anim.replay"), end("rejouer", true)), this.button(this.t("learn.anim.review"), end("aRevoir"))));
  }

  private togglePause(announce: boolean): void {
    const p = this.play;
    if (!p || p.done) return;
    p.paused = !p.paused;
    p.pauseBtn?.setAttribute("aria-pressed", String(p.paused));
    p.drawing?.pause(p.paused);
    if (p.paused) this.stopTimer(); else this.schedule();
    if (announce) this.post({ type: "controle", action: "pause" });
  }

  private toggleSlow(announce: boolean): void {
    const p = this.play;
    if (!p) return;
    p.slow = !p.slow;
    p.slowBtn?.setAttribute("aria-pressed", String(p.slow));
    p.drawing?.slow(p.slow);
    if (p.timer !== null) this.schedule(); // the running step takes the new duration
    if (announce) this.post({ type: "controle", action: "ralentir" });
  }

  private replay(announce: boolean): void {
    if (!this.play || this.play.niveau !== 3) return;
    if (announce) this.post({ type: "controle", action: "rejouer" });
    this.startAnim();
  }

  private skip(announce: boolean): void {
    const p = this.play;
    if (!p || p.niveau !== 3) return;
    if (announce) this.post({ type: "controle", action: "passer" });
    this.showStep(p.etapes.length - 1);
    this.finish();
  }

  private stopTimer(): void {
    const p = this.play;
    if (p && p.timer !== null) { this.env.clearTimeout(p.timer); p.timer = null; }
  }

  private stop(): void { this.stopTimer(); }
}

// ------------------------------------------------------------------ webview entry point
declare function acquireVsCodeApi(): { postMessage(message: unknown): void };

function boot(): void {
  const api = acquireVsCodeApi();
  const root = document.getElementById("root");
  if (!root) return;
  const doc = {
    root,
    createElement: (tag: string) => document.createElement(tag),
    createElementNS: (ns: string, tag: string) => document.createElementNS(ns, tag),
    createTextNode: (data: string) => document.createTextNode(data),
  } as unknown as ViewDoc;
  const view = new LearnView({
    doc, post: (m) => api.postMessage(m),
    setTimeout: (fn, ms) => window.setTimeout(fn, ms), clearTimeout: (id) => window.clearTimeout(id),
    reducedMotion: () => window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.body.classList.contains("vscode-reduce-motion"),
  });
  window.addEventListener("message", (e: MessageEvent) => view.handle(e.data));
  api.postMessage({ type: "ready" });
}

if (typeof document !== "undefined" && typeof acquireVsCodeApi === "function") boot();
