import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ANIM_MAX_MS, ANIM_STEPS_MAX, SLOW_FACTOR, STEP_MS, type Animation, type Roadmap } from "../../../app/core/learnTypes.js";
import { translate } from "../../../app/core/i18n.js";
import { NEANT_CSS_VARS } from "../../../app/core/learnTheme.js";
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

  it("more than 6 steps are cut to 6 even if the host forgot", () => {
    play(anim(Array.from({ length: 12 }, (_, i) => step(1, `s${i}`))));
    expect(withClass(doc.root, "dot")).toHaveLength(6);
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
    click(byText(doc.root, "🐢")[0]);
    expect(tick()).toBe(STEP_MS * SLOW_FACTOR);
    expect(posted).toContainEqual({ type: "controle", action: "ralentir" });
  });

  it("skip ends the animation and shows the recap", () => {
    play();
    expect(withClass(doc.root, "recap")).toHaveLength(0);
    click(byText(doc.root, "⏭")[0]);
    expect(timers.size).toBe(0);
    const recap = withClass(doc.root, "recap");
    expect(recap).toHaveLength(1);
    expect(recap[0].textContent).toContain(t("learn.anim.recap", { texte: "le recap" }));
    expect(posted).toContainEqual({ type: "controle", action: "passer" });
  });

  it("pause stops the timer and resumes it", () => {
    play();
    click(byText(doc.root, "⏸")[0]);
    expect(timers.size).toBe(0);
    click(byText(doc.root, "⏸")[0]);
    expect(timers.size).toBe(1);
  });

  it("reduced motion shows final states only", () => {
    reduced = true;
    play();
    expect(timers.size).toBe(0);
    expect(withClass(doc.root, "recap")).toHaveLength(1);
    expect(posted).toEqual([]);
    expect(withClass(doc.root, "still").length).toBeGreaterThan(0);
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
    click(byText(doc.root, "⏭")[0]);
    click(byText(doc.root, t("learn.anim.understood"))[0]);
    click(byText(doc.root, t("learn.anim.review"))[0]);
    click(byText(doc.root, t("learn.anim.replay"))[0]);
    expect(posted.filter((m) => (m as { type: string }).type === "fin")).toEqual([
      { type: "fin", cle: CLE, choix: "compris" }, { type: "fin", cle: CLE, choix: "aRevoir" }, { type: "fin", cle: CLE, choix: "rejouer" },
    ]);
    expect(withClass(doc.root, "recap")).toHaveLength(0); // replay restarts
  });

  it("the free question is sent as a question event", () => {
    play();
    click(byText(doc.root, "❓")[0]);
    const input = els(doc.root, (e) => e.tag === "input")[0];
    input.value = "  pourquoi 400 ? ";
    click(byText(doc.root, t("learn.ctl.question"))[0]);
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

  it("the memory shows the notions by state with the morning offer", () => {
    send("memory", { projet: "api-todo", resume: { vues: ["routes"], aRevoir: ["codes-http"], pasVues: ["persistance"] } });
    const text = visibleText(doc.root);
    expect(text).toContain(t("learn.memory.title", { projet: "api-todo" }));
    expect(text).toContain("routes");
    expect(text).toContain(t("learn.review.offer", { notion: "codes-http" }));
    expect(withClass(doc.root, "notion")).toHaveLength(3);
    expect(withClass(doc.root, "review")).toHaveLength(1);
  });

  it("the map and the path show breadcrumbs and go up", () => {
    send("carte", { carte: { fichiers: ["a.ts", "b.ts"], liens: [[0, 1]] } });
    expect(visibleText(doc.root)).toContain("a.ts");
    click(byText(doc.root, t("learn.zoom.up"))[0]);
    expect(posted).toContainEqual({ type: "zoom", vers: "remonter" });
    send("trajet", { trajet: { action: "POST /tasks", fonctions: [{ nom: "route", fichier: "a.ts" }, { nom: "valider", fichier: "a.ts" }] } });
    click(byText(doc.root, "valider")[0]);
    expect(posted).toContainEqual({ type: "descendre", appel: "valider" });
    click(byText(doc.root, t("learn.zoom.map"))[0]);
    expect(posted).toContainEqual({ type: "zoom", vers: "carte" });
  });

  it("showMessage translates the key with its params", () => {
    send("message", { key: "learn.step.done", params: { n: 3, suivante: "Stocker" } });
    expect(visibleText(doc.root)).toContain(t("learn.step.done", { n: 3, suivante: "Stocker" }));
    expect(visibleText(doc.root)).toContain("Stocker");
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

describe("view source", () => {
  it("never builds HTML from text", () => {
    for (const file of ["../src/learn/view.ts", "../src/learn/panel.ts"]) {
      const source = readFileSync(resolve(__dirname, file), "utf8").replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, "");
      for (const word of ["innerHTML", "outerHTML", "insertAdjacentHTML", "eval(", "new Function", "document.write"]) expect(source).not.toContain(word);
    }
  });
});
