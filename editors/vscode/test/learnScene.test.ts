import { describe, expect, it } from "vitest";
import { SCENE_KINDS, type Scene, type SceneKind } from "../../../app/core/learnTypes.js";
import { CHIP_PX, EMBLEM_R, fit, LABEL_PX, layoutScene, plainScene, sceneState, SCENE_W, textWidth, VALUE_PX, wrap, type Box } from "../src/learn/scene.js";

const make = (n: number, links: [number, number, string?][], o: { nom?: (i: number) => string; kinds?: SceneKind[]; valued?: boolean } = {}): Scene => ({
  noeuds: Array.from({ length: n }, (_, i) => ({ genre: o.kinds?.[i] ?? SCENE_KINDS[i % SCENE_KINDS.length], nom: o.nom?.(i) ?? `Noeud ${i}` })),
  liens: links.map(([de, vers, nom]) => ({ de, vers, nom: nom ?? null })),
  etapes: Array.from({ length: n }, (_, i) => ({ noeuds: [i], liens: [], valeur: o.valued ? { noeud: i, texte: "db.t4g.medium-value" } : null })),
});
const hit = (a: Box, b: Box): boolean => a.x < b.x + b.w - .01 && b.x < a.x + a.w - .01 && a.y < b.y + b.h - .01 && b.y < a.y + a.h - .01;
/** Everything that must never touch: emblems, names, values, link labels; all inside the drawing. */
function problems(s: Scene): string[] {
  const L = layoutScene(s), out: string[] = [];
  const boxes: [string, Box][] = [
    ...L.nodes.flatMap((n, i): [string, Box][] => [[`emblem ${i}`, { x: n.x - EMBLEM_R, y: n.y - EMBLEM_R, w: 2 * EMBLEM_R, h: 2 * EMBLEM_R }], [`name ${i}`, n.label], ...(n.value ? [[`value ${i}`, n.value] as [string, Box]] : [])]),
    ...L.threads.flatMap((t, i): [string, Box][] => (t.chip ? [[`link ${i}`, t.chip]] : [])),
  ];
  boxes.forEach(([a, x], i) => {
    if (x.x < 0 || x.y < 0 || x.x + x.w > L.w || x.y + x.h > L.h) out.push(`${a} outside`);
    for (const [b, y] of boxes.slice(i + 1)) if (hit(x, y)) out.push(`${a} over ${b}`);
  });
  for (const n of L.nodes) for (const l of n.lines) if (textWidth(l, LABEL_PX) > n.label.w) out.push(`name too long: ${l}`);
  for (const t of L.threads) {
    if (t.chip && textWidth(t.chip.text, CHIP_PX) > t.chip.w) out.push("link label too long");
    const xy = [...t.d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
    if (xy.some(([x, y]) => !Number.isFinite(x) || x < 0 || x > L.w || y < 0 || y > L.h)) out.push(`thread outside: ${t.d}`);
  }
  return out;
}
/** A repeatable pseudo-random source. */
const rand = (seed: number) => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

describe("layout of the scene", () => {
  it("nothing overlaps nor leaves the drawing, for every size, long names, values and any links", () => {
    const words = ["Total", "Environnement", "Quantité positive ?", "Parcours des lignes du panier", "aws_db_instance.boutique_principale", "W".repeat(40), "値".repeat(40)];
    for (let seed = 1; seed <= 1_500; seed++) {
      const r = rand(seed * 7919), n = 2 + Math.floor(r() * 5), links: [number, number, string?][] = [];
      for (let k = Math.floor(r() * 9); k > 0; k--) {
        const a = Math.floor(r() * n), b = Math.floor(r() * n);
        if (a !== b && !links.some(([x, y]) => x === a && y === b)) links.push([a, b, r() < .6 ? ["oui", "si remise", "WWWWWWWWWWWWWWWWWWWW"][Math.floor(r() * 3)] : undefined]);
      }
      const s = make(n, links, { nom: () => words[Math.floor(r() * words.length)], valued: r() < .6 });
      expect(problems(s), JSON.stringify(s)).toEqual([]);
      expect(layoutScene(s)).toEqual(layoutScene(s)); // same description, same picture
    }
  });

  it("a condition feeds its two outcomes side by side, the result below", () => {
    const L = layoutScene(make(5, [[0, 1], [1, 2, "oui"], [1, 3, "non"], [2, 4], [3, 4]]));
    expect(L.nodes.map((n) => n.row)).toEqual([0, 0, 1, 1, 2]);
    expect(L.nodes[2].x).toBeLessThan(SCENE_W / 2);
    expect(L.nodes[3].x).toBeGreaterThan(SCENE_W / 2);
    expect(L.nodes[4].x).toBe(SCENE_W / 2);
  });

  it("a loop goes back: its link is known as such, cycles and lone nodes are fine", () => {
    expect(layoutScene(make(3, [[0, 1], [1, 2], [2, 1]])).threads.map((t) => t.back)).toEqual([false, false, true]);
    expect(problems(make(2, [[0, 1], [1, 0]]))).toEqual([]);
    expect(problems(make(6, []))).toEqual([]);
  });

  it("long texts end with an ellipsis, never before « ? », and balanced lines are preferred", () => {
    expect(wrap("Payée en 2026 ?", 80, LABEL_PX).at(-1)).not.toBe("?");
    expect(wrap("W".repeat(40), 120, LABEL_PX).at(-1)).toMatch(/…$/);
    expect(wrap("Total", 120, LABEL_PX)).toEqual(["Total"]);
    expect(fit("db.t4g.medium et la suite", 80, VALUE_PX)).toMatch(/^db.*…$/);
  });
});

describe("the state of a step", () => {
  const s: Scene = { ...make(5, [[0, 1], [1, 2, "oui"], [1, 3, "non"], [2, 0]], { kinds: ["boucle", "condition", "donnee", "donnee", "sortie"] }),
    etapes: [{ noeuds: [0], liens: [], valeur: { noeud: 2, texte: "0" } }, { noeuds: [1, 2], liens: [0, 1], valeur: { noeud: 2, texte: "5" } }, { noeuds: [0], liens: [3], valeur: null }, { noeuds: [3], liens: [2], valeur: null }] };
  const threads = layoutScene(s).threads, at = (i: number) => sceneState(s, threads, i);
  it("depends on the step only; values stay until they change", () => {
    expect([0, 1, 2].map((i) => at(i).values.get(2))).toEqual(["0", "5", "5"]);
    expect([...at(2).seen].sort()).toEqual([0, 1, 2]);
  });
  it("the way not taken closes, and opens when a later step takes it", () => {
    expect([...at(0).closed]).toEqual([]);
    expect([...at(1).closed]).toEqual([2]);
    expect([...at(3).closed]).toEqual([1]);
  });
  it("a loop counts its turns when its link back is travelled", () => {
    expect([0, 1, 2].map((i) => at(i).turns.get(0))).toEqual([1, 1, 2]);
  });
});

describe("the plain scene (no description from Claude)", () => {
  const words = { then: "puis", step: (n: number) => `étape ${n}` };
  const v = (nom: string, valeur: string) => ({ nom, valeur });
  it("joins what the steps name, in their order and by nothing else", () => {
    const s = plainScene([{ variables: [v("somme", "0")], appel: null }, { variables: [v("ligne", "2")], appel: null }, { variables: [v("ligne", "2"), v("somme", "25")], appel: null }, { variables: [], appel: "round" }, { variables: [], appel: null }], words)!;
    expect(s.noeuds).toEqual([{ genre: "donnee", nom: "somme" }, { genre: "donnee", nom: "ligne" }, { genre: "traitement", nom: "round" }, { genre: "traitement", nom: "étape 5" }]);
    expect(s.liens).toEqual([{ de: 0, vers: 1, nom: "puis" }, { de: 1, vers: 0, nom: "puis" }, { de: 0, vers: 2, nom: "puis" }, { de: 2, vers: 3, nom: "puis" }]);
    expect(s.etapes.map((e) => e.valeur?.texte ?? null)).toEqual(["0", "2", "25", null, null]);
  });
  it("is nothing when there is nothing to join, and never shows a secret", () => {
    expect(plainScene([{ variables: [v("a", "1")], appel: null }], words)).toBeNull();
    expect(plainScene([], words)).toBeNull();
    expect(JSON.stringify(plainScene([{ variables: [v("password", "hunter2")], appel: null }, { variables: [v("a", "1")], appel: null }], words))).not.toContain("hunter2");
  });
});
