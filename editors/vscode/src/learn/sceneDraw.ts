// Draws the animated scene in the Sage's own grammar (app/ui/skillFrames.ts, the ring menu, the work scene): emblems drawn by
// light, rays, nebula, the seal and its invented script. Only `createElementNS`, attributes built from numbers, and text nodes:
// the labels are the only words that come from outside. Motion is CSS (media/learn.css); the plain drawing is the final state.
import type { MessageKey, Params } from "../../../../app/core/i18n.js";
import type { Scene, SceneKind } from "../../../../app/core/learnTypes.js";
import { CHIP_PX, EMBLEM_R, fit, LABEL_PX, layoutScene, sceneState, textWidth, VALUE_PX, type SceneLayout, type SceneState } from "./scene.js";
import type { ViewEl } from "./view.js";

export interface SceneDeps {
  svg(tag: string, attrs?: Record<string, string>, ...children: ViewEl[]): ViewEl;
  /** An SVG element holding a text, as text. */
  text(tag: string, attrs: Record<string, string>, text: string): ViewEl;
  t(key: MessageKey, params?: Params): string;
  still: boolean;
}

/** Decoration only: the meaning is in the emblem's shape and its written label. */
const KANJI: Record<SceneKind, string> = { entree: "入", donnee: "値", traitement: "解", condition: "岐", boucle: "環", ressource: "創", sortie: "果" };
const WORDS = "Sapientia · Memoria · Veritas · Lumen · Ratio · Analysis · Scientia · Omnia · Calculus · Harmonia · ";
/** Seconds: the casting before the first step, a spark's flight, and the gap between two sparks of one step. */
const CAST = 1.1, FLIGHT = .6, NEXT = .5;

const n1 = (n: number): string => String(+n.toFixed(1));
const pol = (r: number, deg: number): string => `${n1(Math.sin(deg * Math.PI / 180) * r)} ${n1(-Math.cos(deg * Math.PI / 180) * r)}`;
const poly = (n: number, r: number, from = 0): string => `M${Array.from({ length: n }, (_, i) => pol(r, from + i * 360 / n)).join("L")}Z`;
const spokes = (n: number, r1: number, r2: number, from = 0): string => Array.from({ length: n }, (_, i) => `M${pol(r1, from + i * 360 / n)}L${pol(r2, from + i * 360 / n)}`).join("");

export class SceneDrawing {
  readonly el: ViewEl;
  readonly layout: SceneLayout;
  private readonly nodes: { g: ViewEl; value: ViewEl | null; count: ViewEl | null; shown: string }[] = [];
  private readonly threads: ViewEl[] = [];
  private readonly fx: ViewEl;
  private classes = new Set<string>();

  constructor(private readonly scene: Scene, private readonly d: SceneDeps) {
    const L = this.layout = layoutScene(scene);
    this.fx = d.svg("g", { class: "fx" });
    const threads = L.threads.map((t) => {
      const g = d.svg("g", { class: "thread" }, d.svg("path", { d: t.d, pathLength: "1", class: "line d" }),
        d.svg("path", { d: "M0 0L-4.5 -8.5L0 -6L4.5 -8.5Z", transform: `translate(${n1(t.tip.x)} ${n1(t.tip.y)}) rotate(${t.tip.a})`, class: "tip" }));
      this.threads.push(g);
      return g;
    });
    const nodes = scene.noeuds.map((_, n) => this.node(n));
    const chips = L.threads.flatMap((t) => (t.chip ? [d.svg("g", { class: "chip" },
      d.text("title", {}, t.chip.nom), d.svg("rect", { x: n1(t.chip.x), y: n1(t.chip.y), width: n1(t.chip.w), height: n1(t.chip.h), rx: "2" }),
      d.text("text", { x: n1(t.chip.x + t.chip.w / 2), y: n1(t.chip.y + t.chip.h / 2 + CHIP_PX * .35), "text-anchor": "middle" }, t.chip.text))] : []));
    this.el = d.svg("svg", { viewBox: `0 0 ${L.w} ${L.h}`, class: "scene", role: "img" }, ...this.sky(), d.svg("g", { class: "threads-all" }, ...threads), this.fx, ...nodes, ...chips);
    this.el.style.setProperty("--shape", (L.w / L.h).toFixed(4)); // learn.css keeps the whole scene in view
  }

  // ---------------------------------------------------------------- the sky behind: nebula, rays, the great seal
  private sky(): ViewEl[] {
    const { d, layout: { w, h } } = this, R = w / 2 - 8, grad = (id: string, ...stops: [string, string, string][]) =>
      d.svg("radialGradient", { id }, ...stops.map(([offset, color, opacity]) => d.svg("stop", { offset, "stop-color": color, "stop-opacity": opacity })));
    const rays = (from: number) => Array.from({ length: 48 }, (_, i) => { // fixed, irregular, from the centre outwards
      const a = from + i * 7.5 + (i * 29 % 7), r1 = 30 + (i * 53 % 80);
      return `M${pol(r1, a)}L${pol(Math.min(h / 2 + 10, r1 + 50 + (i * 71 % 130)), a)}`;
    }).join("");
    const script = d.text("textPath", { href: "#scene-script", textLength: n1(2 * Math.PI * (R - 17) - 4) }, WORDS);
    return [
      d.svg("defs", {}, grad("scene-green", ["0", "#32c86e", ".42"], ["1", "#32c86e", "0"]), grad("scene-blue", ["0", "#286eff", ".46"], ["1", "#286eff", "0"]),
        grad("scene-core", ["0", "#ffffff", "1"], [".35", "#e8fffb", ".95"], [".62", "#6ff5e8", ".55"], ["1", "#3fd88a", "0"]),
        grad("scene-glow", [".5", "#7ff0e4", ".5"], ["1", "#7ff0e4", "0"]), grad("scene-amber", [".5", "#ffb45f", ".45"], ["1", "#ffb45f", "0"]),
        d.svg("path", { id: "scene-script", d: `M0 ${n1(17 - R)}a${n1(R - 17)} ${n1(R - 17)} 0 1 1 -.01 0z` })),
      d.svg("g", { class: "sky", transform: `translate(${n1(w / 2)} ${n1(h / 2)})` },
        d.svg("ellipse", { cx: "-60", cy: n1(h * .2), rx: "170", ry: n1(h * .42), fill: "url(#scene-green)" }), d.svg("ellipse", { cx: "66", cy: n1(-h * .16), rx: "170", ry: n1(h * .44), fill: "url(#scene-blue)" }),
        d.svg("g", { class: "rays one" }, d.svg("path", { d: rays(0) })), d.svg("g", { class: "rays two" }, d.svg("path", { d: rays(8) })),
        d.svg("g", { class: "great" },
          d.svg("g", { class: "turn" }, d.svg("circle", { r: n1(R - 4), class: "band" }), d.svg("circle", { r: n1(R - 11), class: "ticks" })),
          d.svg("g", { class: "back" }, d.svg("text", { class: "script" }, script), d.svg("path", { d: poly(6, R - 28), class: "hex d", pathLength: "1" })),
          d.svg("circle", { r: n1(R + 2), class: "edge d", pathLength: "1" }), d.svg("circle", { r: n1(R - 4), class: "closing", pathLength: "1", transform: "rotate(-90)" }))),
    ];
  }

  // ---------------------------------------------------------------- one node: its emblem, its name, its value
  private node(n: number): ViewEl {
    const { d } = this, p = this.layout.nodes[n], line = (path: string, cls = "c1") => d.svg("path", { d: path, class: `${cls} d`, pathLength: "1" });
    const ring = (r: number, cls = "c1") => d.svg("circle", { r: n1(r), class: `${cls} d`, pathLength: "1" });
    const mo = (cls: string, ...children: ViewEl[]) => d.svg("g", { class: cls }, ...children);
    const at = (x: number, y: number, ...children: ViewEl[]) => d.svg("g", { transform: `translate(${n1(x)} ${n1(y)})` }, ...children);
    const core = (r: number) => d.svg("circle", { r: n1(r), class: "core", fill: "url(#scene-core)" });
    let count: ViewEl | null = null;
    const art = ((): ViewEl[] => {
      switch (p.genre) {
        case "entree": return [ // a crystal, light falling into it
          line("M0 -33L23 -7L0 33L-23 -7Z"), line("M-23 -7L-8 -7L0 -33L8 -7L23 -7M-8 -7L0 33L8 -7M-8 -7H8", "c2 thin"), d.svg("path", { d: "M-8 -7L0 33L8 -7L0 -24Z", class: "fill" }),
          mo("fall", line("M-32 -30l7 7M32 -30l-7 7", "c3")), line("M-34 4h6M28 4h6M-30 18l5 -3M30 18l-5 -3", "c1 thin")];
        case "donnee": return [ // plates in orbit round a core
          core(13), mo("orbit", line("M-34 0a34 12 0 1 0 68 0a34 12 0 1 0 -68 0", "c2"), ...[[-30, -10, 11, 7], [14, -17, 14, 8], [22, 5, 10, 7], [-16, 7, 13, 8]].map(([x, y, w, h], i) =>
            d.svg("rect", { x: String(x), y: String(y), width: String(w), height: String(h), class: i % 2 ? "plate-full" : "plate-line" }))),
          mo("orbit slow", line("M-12 0a12 34 0 1 0 24 0a12 34 0 1 0 -24 0", "c1 thin"), d.svg("rect", { x: "-6", y: "-37", width: "12", height: "7", class: "plate-full green" }))];
        case "traitement": return [ // the seal at work: gyroscope rings in the green hexagon
          line(poly(6, 35), "c3 wide"), mo("gyro-a", line("M-29 0a29 11 0 1 0 58 0a29 11 0 1 0 -58 0", "c1 wide")), mo("gyro-b", line("M-29 0a29 11 0 1 0 58 0a29 11 0 1 0 -58 0", "c2 wide")), core(12)];
        case "condition": return [ // a gate: one way in, two ways out
          line("M0 -37V-23", "c4 wide"), mo("half left", line("M-3 -23L-23 -3L-3 17Z", "c4 wide"), d.svg("path", { d: "M-6 -13L-17 -3L-6 8Z", class: "fill amber" })),
          mo("half right", line("M3 -23L23 -3L3 17Z", "c4 wide"), d.svg("path", { d: "M6 -13L17 -3L6 8Z", class: "fill amber" })),
          line("M-5 21Q-20 22 -24 35M5 21Q20 22 24 35", "c4"), line("M-28 29L-24 36L-18 31M28 29L24 36L18 31", "c4"), line("M-36 -16V10M36 -16V10M-32 -20V14M32 -20V14", "c1 thin")];
        case "boucle": count = d.text("text", { class: "count", y: "6", "text-anchor": "middle" }, ""); return [ // a ring that goes round, and how many times
          ring(21, "c2 thin"), line(`M${pol(31, 20)}A31 31 0 0 1 ${pol(31, 160)}M${pol(31, 200)}A31 31 0 0 1 ${pol(31, 340)}`, "c1 wide"),
          line(`M${pol(38, 152)}L${pol(31, 164)}L${pol(24, 153)}M${pol(38, 332)}L${pol(31, 344)}L${pol(24, 333)}`, "c1"), mo("round", at(0, -31, d.svg("circle", { r: "8", fill: "url(#scene-core)" }))), count];
        case "ressource": return [ // a great seal that takes shape
          ring(37, "c1"), mo("turn", d.svg("circle", { r: "32", class: "ticks" })), line(poly(6, 27), "c3 wide"), mo("back", line(poly(4, 22), "c2"), line(poly(4, 22, 45), "c2 thin")),
          d.svg("path", { d: poly(6, 13), class: "fill solid" }), line(poly(6, 13), "c1"), line("M0 -13V0M0 0L11.3 6.5M0 0L-11.3 6.5", "c0 thin")];
        case "sortie": return [ // a star: what comes out
          mo("turn", line(spokes(16, 27, 36), "c1 thin"), line(spokes(8, 25, 38, 22.5), "c3")),
          line(`M${Array.from({ length: 16 }, (_, i) => pol(i % 2 ? 9 : i % 4 ? 17 : 29, i * 22.5)).join("L")}Z`, "c1 wide"), d.svg("path", { d: `M${Array.from({ length: 8 }, (_, i) => pol(i % 2 ? 6 : 20, i * 45)).join("L")}Z`, class: "fill solid" }), core(8)];
      }
    })();
    const name = d.svg("g", { class: "name" }, d.svg("rect", { x: n1(p.label.x), y: n1(p.label.y), width: n1(p.label.w), height: n1(p.label.h), rx: "2" }),
      ...p.lines.map((l, i) => d.text("text", { x: n1(p.x), y: n1(p.label.y + 13.5 + i * 17), "text-anchor": "middle", "font-size": String(LABEL_PX) }, l)));
    const value = p.value ? d.svg("g", { class: "value" }) : null;
    const g = d.svg("g", { class: "emb" }, d.text("title", {}, `${p.nom} (${d.t(`learn.scene.${p.genre}`)})`),
      at(p.x, p.y, d.svg("circle", { r: n1(EMBLEM_R + 14), class: "glow", fill: p.genre === "condition" ? "url(#scene-amber)" : "url(#scene-glow)" }), d.svg("circle", { r: n1(EMBLEM_R), class: "disc" }),
        d.svg("g", { class: "art" }, ...art), at(29, -29, d.svg("circle", { r: "9", class: "stamp" }), d.text("text", { class: "kanji-s", y: "4.5", "text-anchor": "middle" }, KANJI[p.genre]))),
      name, ...(value ? [value] : []));
    g.style.setProperty("--o", String(this.layout.order.indexOf(n)));
    this.nodes[n] = { g, value, count, shown: "" };
    return g;
  }

  /** The classes of the whole drawing: casting, whole, paused, slow. */
  private mark(name: string, on: boolean): void {
    if (on) this.classes.add(name); else this.classes.delete(name);
    this.el.setAttribute("class", ["scene", ...(this.d.still ? ["still"] : []), ...this.classes].join(" "));
  }
  pause(on: boolean): void { this.mark("paused", on); }
  slow(on: boolean): void { this.mark("slow", on); }

  /** The picture of step `i`. `cast`: the drawing opens first (a new or replayed animation). */
  show(i: number, cast = false): void {
    const { scene, layout, d } = this, st = sceneState(scene, layout.threads, i);
    this.mark("whole", false);
    this.mark("casting", cast && !d.still);
    const flights = [...st.used].sort((a, b) => Number(layout.threads[a].back) - Number(layout.threads[b].back) || layout.order.indexOf(scene.liens[a].de) - layout.order.indexOf(scene.liens[b].de));
    const start = d.still ? 0 : cast ? CAST : 0, arrival = new Map<number, number>();
    const sparks: ViewEl[] = [];
    flights.forEach((l, k) => {
      const at = start + k * NEXT, spark = d.svg("path", { d: layout.threads[l].d, pathLength: "1", class: "spark" });
      spark.style.setProperty("--w", `${at.toFixed(2)}s`);
      sparks.push(spark);
      arrival.set(scene.liens[l].vers, Math.max(arrival.get(scene.liens[l].vers) ?? 0, at + FLIGHT));
      const burst = d.svg("g", { transform: `translate(${n1(layout.nodes[scene.liens[l].vers].x)} ${n1(layout.nodes[scene.liens[l].vers].y)})` }, d.svg("circle", { r: n1(EMBLEM_R), class: "wave" }),
        ...Array.from({ length: 8 }, (_, a) => d.svg("g", { transform: `rotate(${a * 45 + 22})` }, d.svg("path", { d: `M0 ${-EMBLEM_R - 2}v-5`, class: "part" }))));
      burst.style.setProperty("--w", `${(at + FLIGHT).toFixed(2)}s`);
      if (!d.still) sparks.push(burst);
    });
    this.fx.replaceChildren(...(d.still ? [] : sparks));
    this.threads.forEach((g, l) => {
      g.style.setProperty("--w", `${(st.used.has(l) ? start + flights.indexOf(l) * NEXT : 0).toFixed(2)}s`);
      g.setAttribute("class", `thread ${st.used.has(l) ? "used" : st.closed.has(l) ? "closed" : st.travelled.has(l) ? "done" : "idle"}`);
    });
    this.nodes.forEach((node, n) => {
      const wait = `${(st.on.has(n) ? arrival.get(n) ?? start : 0).toFixed(2)}s`;
      node.g.style.setProperty("--w", wait);
      node.g.setAttribute("class", `emb ${scene.noeuds[n].genre} ${st.on.has(n) ? "on" : st.seen.has(n) ? "seen" : "quiet"}`);
      if (node.count) node.count.textContent = st.turns.has(n) ? `×${st.turns.get(n)}` : "";
      this.engrave(n, st.values.get(n) ?? "", cast);
    });
    this.el.setAttribute("aria-label", this.alt(st, i));
  }

  /** The whole is understood: everything is joined and the seal closes round it. */
  finish(): void {
    this.mark("casting", false);
    this.fx.replaceChildren();
    // what no step ever reached stays quiet: the finale joins what was explained, nothing more
    const st = sceneState(this.scene, this.layout.threads, this.scene.etapes.length - 1);
    this.threads.forEach((g, l) => {
      const { de, vers } = this.scene.liens[l];
      if (!st.closed.has(l) && st.seen.has(de) && st.seen.has(vers)) g.setAttribute("class", "thread done");
    });
    this.mark("whole", true);
  }

  private engrave(n: number, text: string, again: boolean): void {
    const node = this.nodes[n], box = this.layout.nodes[n].value;
    if (!node.value || !box || (node.shown === text && !again)) return;
    node.shown = text;
    if (!text) { node.value.replaceChildren(); return; }
    const { d } = this, shown = fit(text, box.w - 10, VALUE_PX * 1.08), w = Math.min(box.w, Math.max(34, textWidth(shown, VALUE_PX * 1.08) + 14)), x = box.x + (box.w - w) / 2, { y, h } = box;
    node.value.replaceChildren(d.svg("g", { class: "engraved" }, d.text("title", {}, text), d.svg("rect", { x: n1(x), y: n1(y), width: n1(w), height: n1(h), rx: "2" }),
      d.svg("path", { d: `M${n1(x - 1)} ${n1(y + 6)}v-7h7M${n1(x + w - 6)} ${n1(y - 1)}h7v7M${n1(x + w + 1)} ${n1(y + h - 6)}v7h-7M${n1(x + 6)} ${n1(y + h + 1)}h-7v-7`, class: "corners" }),
      d.text("text", { x: n1(box.x + box.w / 2), y: n1(y + h / 2 + 4.6), "text-anchor": "middle", "font-size": String(VALUE_PX) }, shown)));
  }

  /** The text of the picture: what is at play, which way it goes, the value that changed. */
  private alt(st: SceneState, i: number): string {
    const { scene, d } = this, name = (n: number): string => scene.noeuds[n].nom, v = scene.etapes[i]?.valeur;
    return d.t("learn.scene.alt", {
      n: i + 1, total: scene.etapes.length, noeuds: [...st.on].map(name).join(", "),
      liens: [...st.used].map((l) => d.t("learn.scene.link", { de: name(scene.liens[l].de), vers: name(scene.liens[l].vers) })).join(""),
      valeur: v ? d.t("learn.scene.value", { nom: name(v.noeud), valeur: v.texte }) : "",
    }).trim();
  }
}
