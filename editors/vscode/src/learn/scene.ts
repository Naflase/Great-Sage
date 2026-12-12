// The animated scene beside the code: where each emblem, thread and label goes. Pure geometry, no DOM: the description comes
// from `cleanScene` (learnProtocol.ts) and only its kinds, labels and indexes are used. Same description, same picture.
import { cleanScene } from "../../../../app/core/learnProtocol.js";
import { SCENE_LABEL_MAX, type Scene, type SceneKind } from "../../../../app/core/learnTypes.js";

/** Width of the drawing; the panel scales it as a whole, so what does not touch here never touches on screen. */
export const SCENE_W = 300;
/** Radius of an emblem. */
export const EMBLEM_R = 35;
const COLS = [88, 212] as const;
const MID = SCENE_W / 2;
const TEXT_W = 120;
/** A node alone on its row has room for a longer name and value. */
const WIDE_W = 200;
export const LABEL_PX = 14;
export const VALUE_PX = 13;
export const CHIP_PX = 12;
const LABEL_LINE = 17, VALUE_H = 22, CHIP_H = 18, TOP = 12;
/** The side lanes: threads that skip a row or go back run there, where nothing else stands. */
const LANE_FROM = 5, LANE_TO = 21;

export interface Box { x: number; y: number; w: number; h: number }
export interface Placed { genre: SceneKind; nom: string; lines: string[]; x: number; y: number; row: number; label: Box; value: Box | null }
export interface Thread {
  de: number; vers: number; d: string; back: boolean;
  /** The arrow: its tip and the way it points, in degrees (0 = down). */
  tip: { x: number; y: number; a: number };
  chip: (Box & { text: string; nom: string }) | null;
}
export interface SceneLayout { w: number; h: number; nodes: Placed[]; threads: Thread[]; order: number[] }

/** A width on the safe side: the editor's font is not known here. */
export function textWidth(text: string, px: number): number {
  let em = 0;
  for (const ch of text) em += /[mwMW@%—…]/.test(ch) ? .92 : /[iljtfr.,:;'|!()[\] ]/.test(ch) ? .38 : /[A-Z0-9_$#&=+<>~]/.test(ch) ? .7 : (ch.codePointAt(0)! > 0x2e80 ? 1.05 : .6);
  return em * px;
}

/** `text` on one line at most `w` wide, shortened with an ellipsis. */
export function fit(text: string, w: number, px: number): string {
  if (textWidth(text, px) <= w) return text;
  const points = Array.from(text);
  while (points.length && textWidth(`${points.join("")}…`, px) > w) points.pop();
  return `${points.join("").trimEnd()}…`;
}

/** `text` on at most two lines of about the same length, cut between words when it can be (never before « ? », « : »…), shortened with an ellipsis. */
export function wrap(text: string, w: number, px: number): string[] {
  if (textWidth(text, px) <= w) return [text];
  const cuts = [...text.matchAll(/\s+(?![?!:;»])|(?<=[_./-])(?=\w)|(?<=\w)(?=[[(])/g)].map((m) => [text.slice(0, m.index), text.slice(m.index + m[0].length)] as const).filter(([a]) => a && textWidth(a, px) <= w);
  const whole = cuts.filter(([, b]) => textWidth(b, px) <= w).sort((x, y) => Math.max(textWidth(x[0], px), textWidth(x[1], px)) - Math.max(textWidth(y[0], px), textWidth(y[1], px)))[0];
  if (whole) return [...whole];
  const longest = cuts.at(-1);
  if (longest) return [longest[0], fit(longest[1], w, px)];
  const points = Array.from(text); // one long word
  let n = points.length;
  while (n > 1 && textWidth(points.slice(0, n).join(""), px) > w) n--;
  return [points.slice(0, n).join(""), fit(points.slice(n).join(""), w, px)];
}

/** Links that go back to a node already on the way (a loop), found from the sources in order. */
function backLinks(s: Scene): Set<number> {
  const back = new Set<number>(), state = s.noeuds.map(() => 0);
  const visit = (n: number): void => {
    state[n] = 1;
    s.liens.forEach((l, i) => { if (l.de === n) { if (state[l.vers] === 1) back.add(i); else if (state[l.vers] === 0) visit(l.vers); } });
    state[n] = 2;
  };
  const entered = new Set(s.liens.map((l) => l.vers));
  for (const pass of [false, true]) s.noeuds.forEach((_, n) => { if (state[n] === 0 && (pass || !entered.has(n))) visit(n); });
  return back;
}

/** The rows, at most two nodes each: the flow reads left to right, then down; the outcomes of a condition stand side by side. */
function rowsOf(s: Scene, back: Set<number>): number[][] {
  const forward = s.liens.filter((_, i) => !back.has(i)), rank = s.noeuds.map(() => 0);
  for (let pass = 0; pass < s.noeuds.length; pass++) for (const l of forward) rank[l.vers] = Math.max(rank[l.vers], rank[l.de] + 1);
  // a source stands just before what it feeds
  s.noeuds.forEach((_, n) => {
    const fed = forward.filter((l) => l.de === n);
    if (fed.length && !forward.some((l) => l.vers === n)) rank[n] = Math.min(...fed.map((l) => rank[l.vers])) - 1;
  });
  const layers = [...new Set(rank)].sort((a, b) => a - b).map((r) => s.noeuds.map((_, n) => n).filter((n) => rank[n] === r));
  const rows: number[][] = [];
  for (let i = 0; i < layers.length; i++) {
    const next = layers[i + 1];
    if (layers[i].length === 1 && next?.length === 1) { rows.push([layers[i][0], next[0]]); i++; continue; }
    for (let k = 0; k < layers[i].length; k += 2) rows.push(layers[i].slice(k, k + 2));
  }
  return rows;
}

export function layoutScene(s: Scene): SceneLayout {
  const back = backLinks(s), rows = rowsOf(s, back);
  const nodes: Placed[] = s.noeuds.map((n) => ({ genre: n.genre, nom: n.nom, lines: [], x: 0, y: 0, row: 0, label: { x: 0, y: 0, w: 0, h: 0 }, value: null }));
  rows.forEach((row, r) => row.forEach((n, c) => { nodes[n].row = r; nodes[n].x = row.length === 1 ? MID : COLS[c]; nodes[n].lines = wrap(nodes[n].nom, row.length === 1 ? WIDE_W : TEXT_W, LABEL_PX); }));
  const valued = new Set(s.etapes.map((e) => e.valeur?.noeud));
  const side = (n: Placed): -1 | 0 | 1 => (n.x < MID ? -1 : n.x > MID ? 1 : 0);

  // which way each thread goes, and the height its label needs: above a row (heads) or between two rows (gaps)
  type Way = "flat" | "curve" | "lane" | "turn";
  const ways: Way[] = s.liens.map((l) => {
    const a = nodes[l.de], b = nodes[l.vers], down = b.row - a.row;
    if (down === 0) return "flat";
    if (down === 1) return "curve";
    if (side(a) * side(b) !== -1) return "lane";
    return down === -1 ? "curve" : "turn";
  });
  const heads = rows.map(() => [] as number[]), gaps = rows.map(() => [] as number[]);
  s.liens.forEach((l, i) => {
    if (ways[i] === "flat") { if (l.nom || heads[nodes[l.de].row].length || s.liens.some((o, k) => k < i && o.de === l.vers && o.vers === l.de)) heads[nodes[l.de].row].push(i); return; }
    if (ways[i] !== "lane" || l.nom) gaps[nodes[l.vers].row > nodes[l.de].row ? nodes[l.de].row : nodes[l.de].row - 1].push(i);
  });

  const track: number[] = [];
  let y = TOP;
  rows.forEach((row, r) => {
    heads[r].forEach((i) => { track[i] = y + CHIP_H / 2; y += CHIP_H + 3; });
    const center = y + EMBLEM_R;
    const lines = Math.max(...row.map((n) => nodes[n].lines.length)), hasValue = row.some((n) => valued.has(n));
    y += EMBLEM_R * 2 + 6;
    for (const n of row) {
      const p = nodes[n], room = row.length === 1 ? WIDE_W : TEXT_W, w = Math.min(room, Math.max(...p.lines.map((t) => textWidth(t, LABEL_PX)))) + 6;
      p.y = center;
      p.label = { x: p.x - w / 2, y, w, h: p.lines.length * LABEL_LINE + 2 };
      if (valued.has(n)) p.value = { x: p.x - room / 2, y: y + p.lines.length * LABEL_LINE + 5, w: room, h: VALUE_H };
    }
    y += lines * LABEL_LINE + 2 + (hasValue ? VALUE_H + 5 : 0);
    if (r === rows.length - 1) return;
    y += 6;
    gaps[r].forEach((i) => { const h = s.liens[i].nom ? CHIP_H + 1 : 9; track[i] = y + h / 2; y += h; });
    y += 13;
  });

  const bottom = (p: Placed): number => (p.value ? p.value.y + p.value.h : p.label.y + p.label.h) + 2;
  const ports = (n: number, i: number, key: "de" | "vers", down: boolean): number => {
    const same = s.liens.map((_, k) => k).filter((k) => s.liens[k][key] === n && (ways[k] === "curve" || (ways[k] === "turn" && key === "de")) && (nodes[s.liens[k].vers].row > nodes[s.liens[k].de].row) === down)
      .sort((a, b) => nodes[s.liens[a][key === "de" ? "vers" : "de"]].x - nodes[s.liens[b][key === "de" ? "vers" : "de"]].x || a - b);
    return nodes[n].x + (same.indexOf(i) - (same.length - 1) / 2) * 16;
  };
  const laneSide = (i: number): -1 | 1 => {
    const a = side(nodes[s.liens[i].de]), b = side(nodes[s.liens[i].vers]);
    return (ways[i] === "turn" ? b || 1 : a || b || 1) as -1 | 1;
  };
  const lanes = s.liens.map((_, i) => i).filter((i) => ways[i] === "lane" || ways[i] === "turn");
  const laneX = (i: number): number => {
    const sd = laneSide(i), same = lanes.filter((k) => laneSide(k) === sd), step = same.length > 1 ? Math.min(8, (LANE_TO - LANE_FROM) / (same.length - 1)) : 0;
    const x = LANE_TO - 4 - same.indexOf(i) * step;
    return sd < 0 ? Math.max(LANE_FROM, x) : SCENE_W - Math.max(LANE_FROM, x);
  };
  /** `edge`: the lane the label belongs to, so that it never covers the lane outside it. */
  const chipOf = (i: number, cx: number, max: number, edge?: -1 | 1): Thread["chip"] => {
    const nom = s.liens[i].nom;
    if (!nom) return null;
    const text = fit(nom, max - 12, CHIP_PX), w = textWidth(text, CHIP_PX) + 12;
    const x = edge === 1 ? cx + 4 - w : edge === -1 ? cx - 4 : cx - w / 2;
    return { text, nom, x: Math.max(1, Math.min(SCENE_W - 1 - w, x)), y: track[i] - CHIP_H / 2, w, h: CHIP_H };
  };
  const f = (n: number): string => String(+n.toFixed(1));

  const threads: Thread[] = s.liens.map((l, i) => {
    const a = nodes[l.de], b = nodes[l.vers], R = EMBLEM_R + 3, base = { de: l.de, vers: l.vers, back: back.has(i) };
    if (ways[i] === "flat") {
      const dir = b.x > a.x ? 1 : -1;
      if (track[i] === undefined) return { ...base, d: `M${f(a.x + dir * R)} ${f(a.y)}L${f(b.x - dir * (R + 5))} ${f(b.y)}`, tip: { x: b.x - dir * R, y: b.y, a: dir > 0 ? -90 : 90 }, chip: null };
      // over the emblems, its label on top
      const x1 = a.x + dir * 14, x2 = b.x - dir * 14, yTop = a.y - EMBLEM_R - 1;
      return { ...base, d: `M${f(x1)} ${f(yTop)}Q${f(x1)} ${f(track[i])} ${f(x1 + dir * 14)} ${f(track[i])}L${f(x2 - dir * 14)} ${f(track[i])}Q${f(x2)} ${f(track[i])} ${f(x2)} ${f(yTop - 5)}`, tip: { x: x2, y: yTop, a: 0 }, chip: chipOf(i, MID, 88) };
    }
    const down = b.row > a.row, ty = track[i];
    if (ways[i] === "curve") {
      const x1 = ports(l.de, i, "de", down), x2 = ports(l.vers, i, "vers", down), mx = (x1 + x2) / 2;
      const y1 = down ? a.y + EMBLEM_R : a.y - R, y2 = down ? b.y - R : bottom(b), end = down ? y2 - 5 : y2 + 5;
      // straight down to the end of the text under the emblem, then the curve
      const from = down ? bottom(a) : y1;
      return { ...base, d: `M${f(x1)} ${f(y1)}L${f(x1)} ${f(from)}C${f(x1)} ${f(ty)} ${f(x1)} ${f(ty)} ${f(mx)} ${f(ty)}S${f(x2)} ${f(ty)} ${f(x2)} ${f(end)}`, tip: { x: x2, y: y2, a: down ? 0 : 180 }, chip: chipOf(i, mx, 150) };
    }
    const sd = laneSide(i), lx = laneX(i), v = down ? 1 : -1, inward = -sd * 9, x2 = b.x + sd * R;
    const arrive = `L${f(lx)} ${f(b.y - v * 9)}Q${f(lx)} ${f(b.y)} ${f(lx + inward)} ${f(b.y)}L${f(x2 + sd * 5)} ${f(b.y)}`, tip = { x: x2, y: b.y, a: sd < 0 ? -90 : 90 };
    if (ways[i] === "lane") {
      return { ...base, d: `M${f(a.x + sd * R)} ${f(a.y)}L${f(lx + inward)} ${f(a.y)}Q${f(lx)} ${f(a.y)} ${f(lx)} ${f(a.y + v * 9)}${arrive}`, tip, chip: l.nom ? chipOf(i, lx, 130, sd) : null };
    }
    const x1 = ports(l.de, i, "de", down), y1 = down ? a.y + EMBLEM_R : a.y - R, from = down ? bottom(a) : y1;
    return { ...base, d: `M${f(x1)} ${f(y1)}L${f(x1)} ${f(from)}Q${f(x1)} ${f(ty)} ${f(x1 + sd * 12)} ${f(ty)}L${f(lx + inward)} ${f(ty)}Q${f(lx)} ${f(ty)} ${f(lx)} ${f(ty + v * 9)}${arrive}`, tip, chip: chipOf(i, (x1 + lx) / 2, 130) };
  });
  return { w: SCENE_W, h: Math.ceil(y + TOP), nodes, threads, order: rows.flat() };
}

interface PlainStep { variables: readonly { nom: string; valeur: string }[]; appel: string | null }
/**
 * The scene drawn when Claude described none (an older explanation, an invalid answer): one emblem per thing the steps
 * name — the function called, else the variable that changes, else the step itself — joined in the order of the steps
 * and by nothing else (« then »). Null when there is nothing to join.
 */
export function plainScene(steps: readonly PlainStep[], words: { then: string; step(n: number): string }): Scene | null {
  const noeuds: Scene["noeuds"] = [], liens: Scene["liens"] = [], etapes: Scene["etapes"] = [], known = new Map<string, string>();
  let last = -1;
  steps.forEach((s, i) => {
    const changed = s.variables.find((v) => known.has(v.nom) && known.get(v.nom) !== v.valeur) ?? s.variables.find((v) => !known.has(v.nom)) ?? s.variables[0];
    for (const v of s.variables) known.set(v.nom, v.valeur);
    const node = s.appel !== null ? { genre: "traitement" as const, nom: s.appel } : changed ? { genre: "donnee" as const, nom: changed.nom } : { genre: "traitement" as const, nom: words.step(i + 1) };
    const nom = Array.from(node.nom).length > SCENE_LABEL_MAX ? `${Array.from(node.nom).slice(0, SCENE_LABEL_MAX - 1).join("")}…` : node.nom;
    let n = noeuds.findIndex((x) => x.nom === nom && x.genre === node.genre);
    if (n < 0) n = noeuds.push({ genre: node.genre, nom }) - 1;
    const used: number[] = [];
    if (last >= 0 && last !== n) {
      let l = liens.findIndex((x) => x.de === last && x.vers === n);
      if (l < 0) l = liens.push({ de: last, vers: n, nom: words.then }) - 1;
      used.push(l);
    }
    etapes.push({ noeuds: [n], liens: used, valeur: s.appel === null && changed ? { noeud: n, texte: changed.valeur } : null });
    last = n;
  });
  return cleanScene({ noeuds, liens, etapes }, steps.length); // the same checks as Claude's: no secret, no more than fits
}

/** What step `i` looks like: everything derives from the index, so a step reached by a click or a replay is the same. */
export interface SceneState {
  on: Set<number>; seen: Set<number>; used: Set<number>; travelled: Set<number>;
  /** Ways out of a condition that were not the one taken last. */
  closed: Set<number>;
  values: Map<number, string>;
  /** For a loop, how many times it has been gone round so far, the current one included. */
  turns: Map<number, number>;
}
export function sceneState(s: Scene, threads: readonly Thread[], i: number): SceneState {
  const st: SceneState = { on: new Set(s.etapes[i]?.noeuds), seen: new Set(), used: new Set(s.etapes[i]?.liens), travelled: new Set(), closed: new Set(), values: new Map(), turns: new Map() };
  for (let k = 0; k <= i; k++) {
    const e = s.etapes[k];
    if (!e) continue;
    for (const n of e.noeuds) { st.seen.add(n); if (s.noeuds[n].genre === "boucle" && !st.turns.has(n)) st.turns.set(n, 1); }
    for (const l of e.liens) {
      st.travelled.add(l);
      const { de, vers } = s.liens[l];
      if (s.noeuds[de].genre === "condition") s.liens.forEach((o, x) => { if (o.de === de) { if (e.liens.includes(x)) st.closed.delete(x); else st.closed.add(x); } });
      if (threads[l].back && s.noeuds[vers].genre === "boucle") st.turns.set(vers, (st.turns.get(vers) ?? 1) + 1);
    }
    if (e.valeur) st.values.set(e.valeur.noeud, e.valeur.texte);
  }
  return st;
}
