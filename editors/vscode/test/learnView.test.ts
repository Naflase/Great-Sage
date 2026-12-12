import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ANIM_MAX_MS, ANIM_STEPS_MAX, SLOW_FACTOR, STEP_MS, type Animation, type Roadmap, type Scene } from "../../../app/core/learnTypes.js";
import { translate } from "../../../app/core/i18n.js";
import { NEANT_CSS_VARS } from "../../../app/core/learnTheme.js";
import { FAIL_ACTIONS, FAIL_REASONS } from "../src/learn/panel.js";
import { animationMs, LearnView, type ViewDoc, type ViewEl, type ViewEnv, type ViewText } from "../src/learn/view.js";

// A tiny DOM stand-in: elements, text nodes, listeners and CSSOM style, enough to read what the view builds.
class FakeText implements ViewText {
  constructor(public data: string) {}
}
class FakeEl implements ViewEl {
  className = "";
  value = "";
  children: (FakeEl | FakeText)[] = [];
  attrs: Record<string, string> = {};
  props: Record<string, string> = {};
  listeners: Record<string, ((e: { key?: string }) => void)[]> = {};
  readonly style = { setProperty: (name: string, value: string) => { this.props[name] = value; } };
  constructor(public readonly tag: string) {}
  get textContent(): string { return this.children.map((c) => (c instanceof FakeText ? c.data : c.textContent)).join(""); }
  set textContent(v: string) { this.children = v === "" ? [] : [new FakeText(v)]; }
  appendChild(c: FakeEl | FakeText): void { this.children.push(c); }
  replaceChildren(...c: (FakeEl | FakeText)[]): void { this.children = c; }
  setAttribute(name: string, value: string): void { this.attrs[name] = value; }
  addEventListener(type: string, fn: (e: { key?: string }) => void): void { (this.listeners[type] ??= []).push(fn); }
  focus(): void { /* nothing */ }
}
const makeDoc = (): ViewDoc & { root: FakeEl } => ({
  root: new FakeEl("div"),
  createElement: (tag: string) => new FakeEl(tag),
  createElementNS: (_ns: string, tag: string) => new FakeEl(tag),
  createTextNode: (data: string) => new FakeText(data),
});

const all = (el: FakeEl | FakeText): (FakeEl | FakeText)[] => (el instanceof FakeText ? [el] : [el, ...el.children.flatMap(all)]);
const els = (root: FakeEl, pred: (e: FakeEl) => boolean): FakeEl[] => all(root).filter((n): n is FakeEl => n instanceof FakeEl && pred(n));
const withClass = (root: FakeEl, cls: string) => els(root, (e) => e.className.split(" ").includes(cls));
const byText = (root: FakeEl, text: string) => els(root, (e) => e.tag === "button" && e.textContent === text);
const click = (e: FakeEl) => e.listeners.click?.forEach((f) => f({}));
const visibleText = (root: FakeEl) => root.textContent;

const CLE = "src/app.ts#route";
const EMP = "0123456789abcdef";
const step = (ligne: number, texte: string, extra: Partial<Animation["etapes"][number]> = {}) => ({ ligne, texte, variables: [], appel: null, ...extra });
const anim = (etapes = [step(1, "un"), step(2, "deux"), step(3, "trois"), step(4, "quatre")], extra: Partial<Animation> = {}): Animation => ({
  cle: CLE, empreinte: EMP, titre: "POST", etapes, recap: "le recap", idee: "l'idee", surTonCode: "sur le code", notions: ["http"], exemple: true, ...extra,
});
const extrait = (n = 4) => ({
  numeros: Array.from({ length: n }, (_, i) => 312 + i), lignes: Array.from({ length: n }, (_, i) => `ligne ${i}`),
  replieesAvant: 311, replieesApres: 0, fichier: "src/app.ts", symbole: "route",
});

let doc: ReturnType<typeof makeDoc>;
let posted: unknown[];
let timers: Map<number, { fn: () => void; ms: number }>;
let nextTimer: number;
let reduced: boolean;
let view: LearnView;

const env = (): ViewEnv => ({
  doc, post: (m) => posted.push(m),
  setTimeout: (fn, ms) => { timers.set(++nextTimer, { fn, ms }); return nextTimer; },
  clearTimeout: (id) => { timers.delete(id); },
  reducedMotion: () => reduced,
});
/** Runs the next scheduled timer (the animation advancing by one step). */
const tick = () => { const [id, t] = [...timers.entries()][0] ?? []; if (id !== undefined) { timers.delete(id); t.fn(); } return t?.ms; };
const send = (kind: string, data: unknown, lang = "fr") => view.handle({ kind, lang, data });
const play = (a: Animation = anim(), ex = extrait(), niveau = 3) => send("play", { animation: a, extrait: ex, niveau });
const t = (key: string, params?: Record<string, string | number>) => translate("fr", key as never, params);

beforeEach(() => {
  doc = makeDoc(); posted = []; timers = new Map(); nextTimer = 0; reduced = false;
  view = new LearnView(env());
});
afterEach(() => vi.restoreAllMocks());

describe("animation rendering", () => {
  it("animation text is set with textContent only", () => {
    play(anim([step(1, "<img src=x onerror=alert(1)>", { variables: [{ nom: "<b>x</b>", valeur: "<script>1</script>" }], appel: "f" })]));
    expect(els(doc.root, (e) => ["img", "script", "b"].includes(e.tag))).toEqual([]);
    expect(visibleText(doc.root)).toContain("<img src=x onerror=alert(1)>");
    expect(all(doc.root).some((n) => n instanceof FakeText && n.data === "<img src=x onerror=alert(1)>")).toBe(true);
  });

  it("an animation lasts under 30 s", () => {
    expect(animationMs(ANIM_STEPS_MAX, false)).toBe(ANIM_STEPS_MAX * STEP_MS);
    expect(animationMs(ANIM_STEPS_MAX, false)).toBeLessThan(ANIM_MAX_MS);
    expect(animationMs(ANIM_STEPS_MAX, true)).toBe(ANIM_STEPS_MAX * STEP_MS * SLOW_FACTOR); // 36 s, accepted because requested
    play(anim(Array.from({ length: 6 }, (_, i) => step(i % 4 + 1, `s${i}`))));
    let total = 0;
    while (timers.size) total += tick() ?? 0;
    expect(total).toBe(24_000);
    expect(withClass(doc.root, "recap")).toHaveLength(1);
  });

  it("more than 6 steps are refused even if the host forgot", () => {
    play(anim(Array.from({ length: 12 }, (_, i) => step(1, `s${i}`))));
    expect(withClass(doc.root, "dot")).toHaveLength(0);
    expect(posted).toEqual([]);
  });

  it("shows no voice button (nothing listens to it); progression keeps flowing", () => {
    play();
    expect(byText(doc.root, t("learn.ctl.voice"))).toHaveLength(0);
    tick();
    expect(posted.at(-1)).toEqual({ type: "etape", cle: CLE, n: 2 });
    send("control", { action: "passer" });
    expect(posted.at(-1)).toEqual({ type: "etape", cle: CLE, n: 4 });
  });

  it("drops steps with an out of range or fractional line rather than clamping them", () => {
    play(anim([step(0, "bad zero"), step(5, "bad high"), step(1.5, "bad fraction"), step(2, "valid")]));
    expect(withClass(doc.root, "stp").map((s) => s.textContent)).toEqual(["1. valid"]);
    expect(withClass(doc.root, "lit")[0].textContent).toContain("313");
  });

  it.each([[0, 2, 3, 4], [1, 2, 2, 4], [4, 3, 2, 1]])("refuses invalid extract numbers %j", (...numeros) => {
    play(anim(), { ...extrait(), numeros });
    expect(posted).toEqual([]);
    expect(timers.size).toBe(0);
  });

  it("controls have short translated labels under their icons", () => {
    play();
    const keys = ["pause", "replay", "slow", "question", "skip"];
    expect(withClass(doc.root, "ctl")).toHaveLength(keys.length);
    withClass(doc.root, "ctl").forEach((button, i) => {
      expect(withClass(button, "ctl-label")[0]?.textContent).toBe(t(`learn.ctl.${keys[i]}`));
    });
  });

  it("descending twice replaces the call crumb even without a project", () => {
    play(anim([step(1, "a", { appel: "valider" })]));
    click(withClass(doc.root, "call")[0]);
    click(withClass(doc.root, "call")[0]);
    expect(withClass(doc.root, "crumb").map((e) => e.textContent)).toEqual(["app.ts", "route", "valider"]);
  });

  it("breadcrumbs include the project and the call after descending", () => {
    send("play", { projet: "api-todo", animation: anim([step(1, "a", { appel: "valider" })]), extrait: extrait(), niveau: 3 });
    expect(withClass(doc.root, "crumb").map((e) => e.textContent)).toEqual(["api-todo", "app.ts", "route"]);
    click(withClass(doc.root, "call")[0]);
    expect(withClass(doc.root, "crumb").map((e) => e.textContent)).toEqual(["api-todo", "app.ts", "route", "valider"]);
    expect(posted.at(-1)).toEqual({ type: "descendre", appel: "valider" });
  });

  it("sends the step event at the start of each step", () => {
    play();
    expect(posted).toEqual([{ type: "etape", cle: CLE, n: 1 }]);
    tick();
    expect(posted[1]).toEqual({ type: "etape", cle: CLE, n: 2 });
  });

  it("lights the current line by rank, shows real numbers and folded lines", () => {
    play(anim(), { ...extrait(4), numeros: [10, 11, 20, 21] });
    const rows = withClass(doc.root, "ln");
    expect(rows[0].textContent).toContain("10");
    expect(withClass(doc.root, "fold").map((e) => e.textContent)).toContain(t("learn.folded", { n: 8 }));
    expect(withClass(doc.root, "fold").map((e) => e.textContent)).toContain(t("learn.folded", { n: 311 }));
    expect(withClass(doc.root, "lit")).toHaveLength(1);
    tick(); tick();
    const lit = withClass(doc.root, "lit");
    expect(lit).toHaveLength(1);
    expect(lit[0].textContent).toContain("20");
    expect(withClass(doc.root, "orb")[0].props["--row"]).toBeDefined();
  });

  it("slow mode multiplies the step duration", () => {
    play();
    click(byText(doc.root, t("learn.ctl.slow"))[0]);
    expect(tick()).toBe(STEP_MS * SLOW_FACTOR);
    expect(posted).toContainEqual({ type: "controle", action: "ralentir" });
  });

  it("skip ends the animation and shows the recap", () => {
    play();
    expect(withClass(doc.root, "recap")).toHaveLength(0);
    click(byText(doc.root, t("learn.ctl.skip"))[0]);
    expect(timers.size).toBe(0);
    const recap = withClass(doc.root, "recap");
    expect(recap).toHaveLength(1);
    expect(recap[0].textContent).toContain(t("learn.anim.recap", { texte: "le recap" }));
    expect(posted).toContainEqual({ type: "controle", action: "passer" });
    expect(posted.at(-1)).toEqual({ type: "etape", cle: CLE, n: 4 });
  });

  it("pause stops the timer and resumes it", () => {
    play();
    click(byText(doc.root, t("learn.ctl.pause"))[0]);
    expect(timers.size).toBe(0);
    click(byText(doc.root, t("learn.ctl.pause"))[0]);
    expect(timers.size).toBe(1);
  });

  it("reduced motion shows final states only", () => {
    reduced = true;
    play();
    expect(timers.size).toBe(0);
    expect(withClass(doc.root, "recap")).toHaveLength(1);
    expect(posted).toEqual([{ type: "etape", cle: CLE, n: 4 }]);
    expect(withClass(doc.root, "still").length).toBeGreaterThan(0);
  });

  it("variable name and value have a visible separator", () => {
    play(anim([step(1, "a", { variables: [{ nom: "titre", valeur: "Lire" }] })]));
    expect(withClass(doc.root, "watch")[0].textContent).toContain("titre = Lire");
  });

  it("values carry the example label", () => {
    play(anim([step(1, "a", { variables: [{ nom: "titre", valeur: "Lire" }, { nom: "n", valeur: "2" }] })]));
    const boxes = withClass(doc.root, "watch");
    expect(boxes).toHaveLength(2);
    for (const b of boxes) expect(b.textContent).toContain(t("learn.anim.example"));
    expect(boxes[0].textContent).toContain("titre");
    expect(boxes[0].textContent).toContain("Lire");
  });

  it("a call is a link that goes down", () => {
    play(anim([step(1, "a", { appel: "valider" })]));
    const link = els(doc.root, (e) => e.tag === "button" && e.textContent.includes("valider"));
    expect(link).toHaveLength(1);
    click(link[0]);
    expect(posted).toContainEqual({ type: "descendre", appel: "valider" });
  });

  it("the recap offers understood, replay and review tomorrow", () => {
    play();
    click(byText(doc.root, t("learn.ctl.skip"))[0]);
    click(byText(doc.root, t("learn.anim.understood"))[0]);
    click(byText(doc.root, t("learn.anim.review"))[0]);
    click(byText(doc.root, t("learn.anim.replay")).at(-1)!); // the first one is the control of the bar
    expect(posted.filter((m) => (m as { type: string }).type === "fin")).toEqual([
      { type: "fin", cle: CLE, choix: "compris" }, { type: "fin", cle: CLE, choix: "aRevoir" }, { type: "fin", cle: CLE, choix: "rejouer" },
    ]);
    expect(withClass(doc.root, "recap")).toHaveLength(0); // replay restarts
  });

  it("the free question is sent as a question event", () => {
    play();
    click(byText(doc.root, t("learn.ctl.question"))[0]);
    const input = els(doc.root, (e) => e.tag === "input")[0];
    input.value = "  pourquoi 400 ? ";
    click(byText(doc.root, t("learn.ctl.send"))[0]);
    expect(posted).toContainEqual({ type: "question", cle: CLE, texte: "pourquoi 400 ?" });
    expect(input.value).toBe("");
  });

  it("the three levels switch the text and tell the host", () => {
    play(anim(), extrait(), 1);
    expect(visibleText(doc.root)).toContain("l'idee");
    click(byText(doc.root, t("learn.more"))[0]);
    expect(visibleText(doc.root)).toContain("sur le code");
    expect(posted).toContainEqual({ type: "niveau", cle: CLE, n: 2 });
    click(byText(doc.root, t("learn.level3"))[0]);
    expect(posted).toContainEqual({ type: "niveau", cle: CLE, n: 3 });
    click(byText(doc.root, t("learn.showCode"))[0]);
    expect(posted).toContainEqual({ type: "montreCode", cle: CLE });
  });

  it("show code prints the lines with textContent", () => {
    play();
    send("code", { lignes: ["const a = '<i>';", "  b()"] });
    const pre = els(doc.root, (e) => e.tag === "pre" && e.className.includes("sample"))[0];
    expect(pre.textContent).toContain("const a = '<i>';");
    expect(els(doc.root, (e) => e.tag === "i")).toEqual([]);
  });
});

describe("other screens", () => {
  const roadmap = (): Roadmap => ({
    objectif: "API", validee: false, maj: "2026-10-23T08:00:00.000Z",
    etapes: [
      { id: "a", titre: "Un", minutes: 5, fichiers: ["package.json"], symbole: null, etat: "faite" },
      { id: "b", titre: "Deux", minutes: 10, fichiers: [], symbole: null, etat: "a_faire" },
    ],
  });
  const lastFeuille = () => (posted.filter((m) => (m as { type: string }).type === "feuilleModif").at(-1) as { feuille: Roadmap }).feuille;

  it("the roadmap lists the steps and validate, add and reorder send feuilleModif", () => {
    send("roadmap", { roadmap: roadmap() });
    expect(visibleText(doc.root)).toContain(t("learn.roadmap.title", { objectif: "API" }));
    expect(visibleText(doc.root)).toContain(t("learn.roadmap.step", { n: 1, titre: "Un", minutes: 5, fichiers: "package.json" }));
    click(byText(doc.root, t("learn.roadmap.ok"))[0]);
    expect(lastFeuille().validee).toBe(true);
    click(byText(doc.root, t("learn.roadmap.add"))[0]);
    expect(lastFeuille().etapes).toHaveLength(3);
    expect(lastFeuille().validee).toBe(false);
    expect(new Set(lastFeuille().etapes.map((e) => e.id)).size).toBe(3);
    click(byText(doc.root, t("learn.roadmap.reorder"))[0]);
    click(byText(doc.root, "↓")[0]);
    expect(lastFeuille().etapes.map((e) => e.titre).slice(0, 2)).toEqual(["Deux", "Un"]);
  });

  it("editing a title sends the modified roadmap", () => {
    send("roadmap", { roadmap: roadmap() });
    click(byText(doc.root, t("learn.roadmap.edit"))[0]);
    const input = els(doc.root, (e) => e.tag === "input" && e.attrs.type === "text")[0];
    input.value = "Nouveau titre";
    input.listeners.change?.forEach((f) => f({}));
    expect(lastFeuille().etapes[0].titre).toBe("Nouveau titre");
  });

  it.each([undefined, {}, { n: 1, total: 2 }, { n: 3, total: 2, debut: 10, fin: 5 }])("proposal without complete valid info shows only its title: %j", (info) => {
    send("proposal", { proposal: { etape: roadmap().etapes[1], fichier: "src/app.ts", symbole: "route", lignes: 14, secondes: 25 }, info });
    expect(withClass(doc.root, "strong")[0].textContent).toBe("Deux");
  });

  it("proposal with complete info shows real ranks and lines", () => {
    send("proposal", { proposal: { etape: roadmap().etapes[1], fichier: "src/app.ts", symbole: "route", lignes: 14, secondes: 25 }, info: { n: 2, total: 3, debut: 10, fin: 23 } });
    expect(withClass(doc.root, "strong")[0].textContent).toBe(t("learn.propose", { n: 2, total: 3, titre: "Deux", debut: 10, fin: 23, secondes: 25 }));
  });

  it("the proposal offers run, later and I know it", () => {
    send("proposal", { proposal: { etape: roadmap().etapes[1], fichier: "src/app.ts", symbole: "route", lignes: 14, secondes: 25 } });
    expect(visibleText(doc.root)).toContain("Deux");
    click(byText(doc.root, t("learn.propose.run"))[0]);
    click(byText(doc.root, t("learn.propose.later"))[0]);
    click(byText(doc.root, t("learn.propose.know"))[0]);
    expect(posted).toEqual([
      { type: "proposition", etape: "b", choix: "lancer" }, { type: "proposition", etape: "b", choix: "plusTard" }, { type: "proposition", etape: "b", choix: "jeConnais" },
    ]);
  });

  it("the memory shows a neutral morning hint with no unanswered question", () => {
    send("memory", { projet: "api-todo", resume: { vues: ["routes"], aRevoir: ["codes-http"], pasVues: ["persistance"] } });
    const text = visibleText(doc.root);
    expect(text).toContain(t("learn.memory.title", { projet: "api-todo" }));
    expect(text).toContain("routes");
    expect(text).toContain("À revoir demain matin : codes-http");
    expect(text).not.toContain("?");
    expect(els(doc.root, (e) => e.tag === "button")).toEqual([]);
    expect(withClass(doc.root, "notion")).toHaveLength(3);
    expect(withClass(doc.root, "review")).toHaveLength(1);
  });

  it.each([false, true])("memory timeline uses real review notions, reduced motion=%s", (reduce) => {
    reduced = reduce;
    send("memory", { resume: { vues: ["routes"], aRevoir: ["codes-http", "json"], pasVues: [] } });
    const timeline = withClass(doc.root, "memory-timeline")[0];
    expect(timeline?.textContent).toContain("Aujourd'hui");
    expect(timeline?.textContent).toContain("La nuit");
    expect(timeline?.textContent).toContain("Demain matin");
    expect(timeline?.textContent).toContain("codes-http");
    expect(timeline?.textContent).toContain("json");
    expect(withClass(timeline, "still").length > 0).toBe(reduce);
    expect(timers.size).toBe(0);
  });

  it("does not invent review notions for an empty memory timeline", () => {
    send("memory", { resume: { vues: ["routes"], aRevoir: [], pasVues: [] } });
    expect(withClass(doc.root, "memory-timeline")).toHaveLength(0);
  });

  it("the map and the path show breadcrumbs and go down into a function", () => {
    send("carte", { carte: { fichiers: ["a.ts", "b.ts"], liens: [[0, 1]] } });
    expect(visibleText(doc.root)).toContain("a.ts");
    send("trajet", { trajet: { action: "POST /tasks", fonctions: [{ nom: "route", fichier: "a.ts" }, { nom: "valider", fichier: "a.ts" }] } });
    click(byText(doc.root, "valider")[0]);
    expect(posted).toContainEqual({ type: "descendre", appel: "valider" });
  });

  it("no zoom tab or control that does nothing; « remonter » only after going down into a call", () => {
    play();
    for (const key of ["learn.zoom.map", "learn.zoom.path", "learn.zoom.lines", "learn.zoom.up"]) expect(byText(doc.root, t(key))).toEqual([]);
    expect(withClass(doc.root, "call")).toEqual([]);
    send("play", { animation: anim(), extrait: extrait(), niveau: 3, back: true });
    click(byText(doc.root, t("learn.zoom.up"))[0]);
    expect(posted).toContainEqual({ type: "zoom", vers: "remonter" });
  });

  it("waiting says what is analysed, turns the seal, and can be cancelled", () => {
    send("wait", { nom: "main.tf" });
    expect(visibleText(doc.root)).toContain("Le Sage analyse main.tf…");
    expect(els(doc.root, (e) => e.attrs.class === "seal turning")).toHaveLength(1);
    click(byText(doc.root, t("learn.wait.cancel"))[0]);
    expect(posted).toEqual([{ type: "action", action: "annuler" }]);
    reduced = true;
    send("wait", {});
    expect(visibleText(doc.root)).toContain(t("learn.wait.code"));
    expect(els(doc.root, (e) => e.attrs.class === "seal turning")).toHaveLength(0);
  });

  it("every failure reason has its own text in both languages, and known actions only", () => {
    const said = new Set<string>();
    for (const raison of FAIL_REASONS) for (const lang of ["fr", "en"]) {
      send("fail", { raison, actions: ["reessayer", "pirate"], langages: "Python, Go", source: "" }, lang);
      const text = withClass(doc.root, "text")[0].textContent;
      expect(text, raison).not.toMatch(/learn\.|[{}]/);
      said.add(text);
      expect(withClass(doc.root, "btn")).toHaveLength(1);
    }
    expect(said.size).toBe(FAIL_REASONS.length * 2);
    for (const a of FAIL_ACTIONS) { send("fail", { raison: "annule", actions: [a], source: "app.ts" }); expect(withClass(doc.root, "btn")[0].textContent, a).not.toMatch(/learn\.|[{}]/); }
    send("fail", { raison: "langage", actions: [], langages: "Python, Go" });
    expect(visibleText(doc.root)).toContain("pour protéger tes secrets. Types acceptés : Python, Go.");
  });

  it("an unknown reason changes nothing; a failure replaces a running animation", () => {
    play();
    expect(timers.size).toBe(1);
    send("fail", { raison: "pirate", actions: [] });
    expect(withClass(doc.root, "anim")).toHaveLength(1);
    send("fail", { raison: "injoignable", actions: ["reessayer", "revenir"] });
    expect(timers.size).toBe(0);
    click(byText(doc.root, t("learn.do.reessayer"))[0]);
    expect(posted).toContainEqual({ type: "action", action: "reessayer" });
  });

  describe("the animated scene", () => {
    const scene: Scene = { noeuds: [{ genre: "entree", nom: "Panier" }, { genre: "condition", nom: "<b>Prod</b> ?" }, { genre: "donnee", nom: "Grande" }, { genre: "donnee", nom: "Petite" }],
      liens: [{ de: 0, vers: 1, nom: null }, { de: 1, vers: 2, nom: "oui" }, { de: 1, vers: 3, nom: "non" }],
      etapes: [{ noeuds: [0], liens: [], valeur: null }, { noeuds: [0, 1], liens: [0], valeur: null }, { noeuds: [1, 2], liens: [1], valeur: { noeud: 2, texte: "t4g" } }, { noeuds: [2], liens: [], valeur: { noeud: 2, texte: "fini" } }] };
    const svg = () => els(doc.root, (e) => e.tag === "svg" && /^scene/.test(e.attrs.class ?? ""))[0];
    const states = (cls: string) => els(svg(), (e) => (e.attrs.class ?? "").startsWith(`${cls} `)).map((e) => e.attrs.class.split(" ").at(-1));
    const go = (n: number) => click(withClass(doc.root, "stp-go")[n - 1]);
    const withScene = (o: unknown = scene) => play({ ...anim(), scene: o } as Animation);
    /** The line, the list, the caption and the scene, all read from the page. */
    const shown = () => ({ line: withClass(doc.root, "ln").findIndex((e) => e.className.includes("lit")) + 1, list: withClass(doc.root, "stp").findIndex((e) => e.className.includes("now")) + 1,
      caption: withClass(doc.root, "caption")[0].textContent, scene: Number(/étape (\d)/.exec(svg().attrs["aria-label"])?.[1]) });
    const same = (n: number) => expect(shown()).toEqual({ line: n, list: n, caption: ["un", "deux", "trois", "quatre"][n - 1], scene: n });

    it("is drawn from our own shapes, the labels as texts only, and says itself in words", () => {
      withScene();
      go(3);
      expect(svg().attrs.role).toBe("img");
      expect(svg().attrs["aria-label"]).toBe("Schéma, étape 3 sur 4. En jeu : <b>Prod</b> ?, Grande. <b>Prod</b> ? vers Grande. Grande vaut t4g.");
      expect(els(svg(), (e) => ["b", "img", "script", "foreignObject", "a", "image", "use"].includes(e.tag))).toEqual([]);
      const attrs = els(svg(), () => true).flatMap((e) => Object.entries(e.attrs)).filter(([k]) => k !== "aria-label");
      expect(attrs.filter(([k, v]) => /^on|^style$/i.test(k) || /Prod|Panier|Grande|javascript:|https?:/.test(v))).toEqual([]);
      expect(attrs.filter(([k]) => k === "href").map(([, v]) => v)).toEqual(["#scene-script"]);
    });

    it("the line, the scene and the text stay on the same step: time, pause, click, slower, skip, replay", () => {
      withScene();
      same(1);
      tick(); same(2);
      click(byText(doc.root, t("learn.ctl.pause"))[0]);
      expect(svg().attrs.class).toContain("paused");
      go(4); same(4);
      expect(timers.size).toBe(0); // still paused
      go(1); same(1);
      click(byText(doc.root, t("learn.ctl.pause"))[0]);
      expect(svg().attrs.class).not.toContain("paused");
      click(byText(doc.root, t("learn.ctl.slow"))[0]);
      expect(svg().attrs.class).toContain("slow");
      tick(); same(2);
      click(byText(doc.root, t("learn.ctl.skip"))[0]); same(4);
      expect(svg().attrs.class).toContain("whole");
      go(2); same(2);
      expect(svg().attrs.class).not.toContain("whole");
      click(byText(doc.root, t("learn.ctl.replay"))[0]); same(1);
      expect(svg().attrs.class).toContain("casting");
    });

    it("lights what is spoken of, opens one way of the condition and closes the other", () => {
      withScene();
      go(3);
      expect(states("thread")).toEqual(["done", "used", "closed"]);
      expect(states("emb")).toEqual(["seen", "on", "on", "quiet"]);
      expect(els(svg(), (e) => e.attrs.class === "engraved").map((e) => e.textContent)).toEqual(["t4gt4g"]); // its full title, then the text
      go(4);
      expect(visibleText(svg())).toContain("fini");
    });

    it("reduced motion: the final picture of each step, no spark, no casting", () => {
      reduced = true;
      withScene();
      same(4);
      go(3); same(3);
      expect(svg().attrs.class).toMatch(/still/);
      expect(svg().attrs.class).not.toMatch(/casting/);
      expect(els(svg(), (e) => ["spark", "part", "wave"].includes(e.attrs.class))).toEqual([]);
      expect(states("thread")).toEqual(["done", "used", "closed"]);
    });

    it("no scene or an invalid one: a plain one that says it only shows the order", () => {
      for (const bad of [null, { ...scene, noeuds: "<svg>" }, { ...scene, etapes: scene.etapes.slice(1) }]) {
        withScene(bad);
        expect(visibleText(doc.root)).toContain(t("learn.scene.order"));
        expect(visibleText(svg())).toContain("étape 1");
        expect(visibleText(svg())).not.toContain("Grande");
        go(2); same(2);
      }
      withScene();
      expect(visibleText(doc.root)).not.toContain(t("learn.scene.order"));
    });

    it("a single step has no scene and keeps its explanation", () => {
      play(anim([step(1, "seul")]));
      expect(svg()).toBeUndefined();
      expect(withClass(doc.root, "caption")[0].textContent).toBe("seul");
    });
  });

  it("a masked line says so, in the reader's language", () => {
    play(anim(), { ...extrait(2), lignes: ["a = 1", "[masked]"] });
    expect(withClass(doc.root, "masked").map((e) => e.textContent)).toEqual([`◇ ${t("learn.masked")}`]);
    expect(visibleText(doc.root)).not.toContain("[masked]");
  });

  it("the step by step is one click away from the idea", () => {
    play(anim(), extrait(), 1);
    click(byText(doc.root, `▶ ${t("learn.level3")}`)[0]);
    expect(withClass(doc.root, "anim")).toHaveLength(1);
  });

  it("showMessage translates the key with its params", () => {
    send("message", { key: "learn.step.done", params: { n: 3, suivante: "Stocker" } });
    expect(visibleText(doc.root)).toContain(t("learn.step.done", { n: 3, suivante: "Stocker" }));
    expect(visibleText(doc.root)).toContain("Stocker");
  });

  it("cleans message parameters received directly from the host", () => {
    send("message", { key: "learn.step.done", params: { n: 3, suivante: "  A\u202eB\u0000e\u0301  " } });
    expect(visibleText(doc.root)).toContain("ABé");
    expect(visibleText(doc.root)).not.toMatch(/[\u202e\u0000]/);
  });

  it("texts follow the language sent with each order", () => {
    send("message", { key: "learn.anim.understood" }, "en");
    expect(visibleText(doc.root)).toContain(translate("en", "learn.anim.understood"));
    expect(translate("en", "learn.anim.understood")).not.toBe(t("learn.anim.understood"));
  });

  it("a message with a key outside learn is not translated", () => {
    send("message", { key: "brain.learn.fence" });
    expect(visibleText(doc.root)).not.toContain(t("brain.learn.fence"));
  });

  it("an unknown kind from the host is ignored", () => {
    play();
    const before = visibleText(doc.root);
    expect(() => { send("nope", { a: 1 }); view.handle(null); view.handle("x"); view.handle({ kind: 3 }); view.handle({ kind: "play", data: { animation: 3 } }); }).not.toThrow();
    expect(visibleText(doc.root)).toBe(before);
  });

  it("a hostile payload with __proto__ does not pollute or throw", () => {
    const hostile = JSON.parse('{"kind":"message","lang":"fr","data":{"__proto__":{"polluted":true},"key":"learn.paused"}}');
    expect(() => view.handle(hostile)).not.toThrow();
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
  });

  it("applies the Neant palette through the CSSOM", () => {
    for (const [name, value] of Object.entries(NEANT_CSS_VARS)) expect(doc.root.props[name]).toBe(value);
  });
});

// Preserve quoted strings (including URLs); remove actual line and block comments only.
const stripComments = (source: string): string => source.replace(/("(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`)|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g, (match, quoted: string | undefined) => quoted ?? "");
const unsafeSinks = [ /\b(?:innerHTML|outerHTML|insertAdjacentHTML)\b/, /\beval\s*\(/, /new\s+Function\b/, /document\.write/, /setAttribute\s*\(\s*["']on/i, /\.(?:src|href)\s*=/ ];

describe("view source", () => {
  it("comment stripping keeps URLs and forbidden code on the same line", () => {
    const code = 'const url = "http://example.test"; node.innerHTML = text; // comment';
    expect(stripComments(code)).toContain('"http://example.test"; node.innerHTML = text;');
    expect(stripComments('/* block */ const url = "https://example.test"; // tail')).toBe(' const url = "https://example.test"; ');
  });

  it.each(['node.setAttribute("onclick", text)', "node.setAttribute('onload', text)", 'node.src = text', 'node.href = text'])("the sink guard detects %s after a URL", (sink) => {
    const code = stripComments(`const url = "http://example.test"; ${sink}`);
    expect(unsafeSinks.some((pattern) => pattern.test(code))).toBe(true);
  });

  it("all prose containers can wrap an unbroken word without a minimum width", () => {
    const css = readFileSync(resolve(__dirname, "../media/learn.css"), "utf8");
    for (const cls of ["cap11", "caption", "stp", "watch", "node", "crumbs"]) {
      const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(",").some((selector) => selector.trim() === `.${cls}`)).map((m) => m[2]).join(";");
      expect(rules).toMatch(/overflow-wrap:\s*anywhere/);
      expect(rules).toMatch(/min-width:\s*0/);
    }
  });

  it("never builds HTML from text", () => {
    for (const file of ["../src/learn/view.ts", "../src/learn/panel.ts", "../media/learn.js"]) {
      const source = stripComments(readFileSync(resolve(__dirname, file), "utf8"));
      for (const sink of unsafeSinks) expect(source, file).not.toMatch(sink);
    }
  });
});

// Real browser regression: wrapping must constrain the page, rather than hide overflow.
describe("narrow panel layout", () => {
  it.skipIf(process.env.LEARN_LAYOUT_BRAVE !== "1")("wraps unbroken words in captions, variables, nodes and breadcrumbs at 560 px", async () => {
    const { chromium } = createRequire(resolve(__dirname, "../../../app/package.json"))("playwright");
    const browser = await chromium.launch({ executablePath: "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser", headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 560, height: 900 } });
      await page.setContent('<div id="root"></div>');
      await page.addStyleTag({ content: readFileSync(resolve(__dirname, "../media/learn.css"), "utf8") });
      await page.addScriptTag({ content: 'window.acquireVsCodeApi = () => ({ postMessage() {} });' });
      await page.addScriptTag({ content: readFileSync(resolve(__dirname, "../media/learn.js"), "utf8") });
      const word = "W".repeat(140);
      await page.evaluate((data: unknown) => window.dispatchEvent(new MessageEvent("message", { data })), {
        kind: "play", data: { animation: anim([step(1, word, { variables: [{ nom: "W".repeat(24), valeur: "W".repeat(40) }] })], { titre: "W".repeat(80) }), extrait: { ...extrait(), fichier: "W".repeat(80), symbole: "W".repeat(80) }, niveau: 3 },
      });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(560);
      const separation = await page.locator(".watch").evaluate((box: Element) => {
        const name = box.querySelector(".nm")!.getBoundingClientRect(), value = box.querySelector(".val")!.getBoundingClientRect();
        return value.left - name.right >= 4 || value.top >= name.bottom;
      });
      expect(separation).toBe(true);
      await page.evaluate((data: unknown) => window.dispatchEvent(new MessageEvent("message", { data })), { kind: "carte", data: { carte: { fichiers: [word], liens: [] } } });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(560);
    } finally { await browser.close(); }
  });
});
