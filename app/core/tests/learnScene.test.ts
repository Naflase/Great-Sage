import { describe, expect, it } from "vitest";
import { cleanAnimation, cleanScene, validateOrder } from "../learnProtocol.js";
import { cacheGet, cachePut, EMPTY_CACHE } from "../learnStore.js";
import { SCENE_LABEL_MAX, SCENE_LINKS_MAX, SCENE_NODES_MAX } from "../learnTypes.js";

const BORNES = { cle: "src/a.py#total", empreinte: "0123456789abcdef", lignes: 5 };
const scene = () => ({
  noeuds: [{ genre: "entree", nom: "Panier" }, { genre: "boucle", nom: "Chaque ligne" }, { genre: "sortie", nom: "Total" }] as Record<string, unknown>[],
  liens: [{ de: 0, vers: 1, nom: null }, { de: 1, vers: 2, nom: "somme" }, { de: 2, vers: 1, nom: "suivante" }] as Record<string, unknown>[],
  etapes: [{ noeuds: [0, 1], liens: [0], valeur: null }, { noeuds: [2], liens: [1], valeur: { noeud: 2, texte: "25.0" } }] as Record<string, unknown>[],
});
const animation = (extra: Record<string, unknown> = {}) => ({ titre: "T", recap: "r", idee: "i", surTonCode: "s", notions: [], exemple: true,
  etapes: [{ ligne: 1, texte: "un", variables: [], appel: null }, { ligne: 2, texte: "deux", variables: [], appel: null }], ...extra });

describe("cleanScene", () => {
  it("keeps a closed description, and only its known fields; a loop may go back", () => {
    const s = scene();
    Object.assign(s.noeuds[0], { x: 12, couleur: "red", svg: "<svg/>", onclick: "x" });
    expect(cleanScene({ ...s, style: "x" }, 2)).toEqual({ noeuds: [{ genre: "entree", nom: "Panier" }, { genre: "boucle", nom: "Chaque ligne" }, { genre: "sortie", nom: "Total" }], liens: scene().liens, etapes: scene().etapes });
  });

  it("a condition with a single way out loses its name, which would tell of a choice the scene does not show", () => {
    const s = scene();
    s.noeuds[1].genre = "condition";
    s.liens = [{ de: 0, vers: 1, nom: "teste" }, { de: 1, vers: 2, nom: "oui : large" }];
    expect(cleanScene(s, 2)!.liens.map((l) => l.nom)).toEqual(["teste", null]);
    s.liens.push({ de: 1, vers: 0, nom: "non" });
    expect(cleanScene(s, 2)!.liens.map((l) => l.nom)).toEqual(["teste", "oui : large", "non"]);
  });

  it.each<[string, (s: ReturnType<typeof scene>) => void]>([
    ["unknown kind", (s) => { s.noeuds[0].genre = "image"; }],
    ["inherited kind", (s) => { s.noeuds[0].genre = "constructor"; }],
    ["empty label", (s) => { s.noeuds[0].nom = " \u200b"; }],
    ["label that is not a text", (s) => { s.noeuds[0].nom = { toString: () => "x" }; }],
    ["secret in a label", (s) => { s.noeuds[0].nom = "ghp_abcdefghijklmnopqrstuvwxyz0123456789"; }],
    ["secret assignment in a label", (s) => { s.noeuds[0].nom = 'password = "hunter2"'; }],
    ["masked line as a label", (s) => { s.noeuds[0].nom = "x [masked]"; }],
    ["secret in a link", (s) => { s.liens[0].nom = "token=hunter2"; }],
    ["too many nodes", (s) => { while (s.noeuds.length <= SCENE_NODES_MAX) s.noeuds.push({ genre: "donnee", nom: "x" }); }],
    ["one node", (s) => { s.noeuds.length = 1; s.liens = []; s.etapes = s.etapes.map(() => ({ noeuds: [0], liens: [], valeur: null })); }],
    ["too many links", (s) => { while (s.liens.length <= SCENE_LINKS_MAX) s.liens.push({ de: 0, vers: 2, nom: null }); }],
    ["link out of range", (s) => { s.liens[0].vers = 3; }], ["negative index", (s) => { s.liens[0].de = -1; }], ["fractional index", (s) => { s.liens[0].de = .5; }], ["index as text", (s) => { s.liens[0].de = "0"; }],
    ["step node out of range", (s) => { s.etapes[0].noeuds = [3]; }], ["step link out of range", (s) => { s.etapes[0].liens = [3]; }], ["step without a node", (s) => { s.etapes[0].noeuds = []; }],
    ["value on no node", (s) => { s.etapes[0].valeur = { noeud: 9, texte: "1" }; }], ["missing step", (s) => { s.etapes.pop(); }], ["extra step", (s) => { s.etapes.push(s.etapes[0]); }],
    ["getter", (s) => { Object.defineProperty(s.noeuds[0], "nom", { get: () => { throw new Error("run"); }, enumerable: true }); }],
  ])("refused whole: %s", (_name, break_) => {
    const s = scene();
    break_(s);
    expect(cleanScene(s, 2)).toBeNull();
    // and the explanation is never lost with it
    const a = cleanAnimation(animation({ scene: s }), BORNES);
    expect(a?.etapes).toHaveLength(2);
    expect(a).not.toHaveProperty("scene");
  });

  it("not an object, or nothing: no scene", () => {
    for (const v of [undefined, null, 3, "x", [], {}, { noeuds: [], liens: [], etapes: [] }]) expect(cleanScene(v, 2)).toBeNull();
  });

  it("markup in a label stays a plain text, a long one gets an ellipsis, invisible characters go", () => {
    const s = scene();
    s.noeuds[0].nom = "<img src=x>";
    s.noeuds[1].nom = "mot ".repeat(50);
    s.noeuds[2].nom = "To\u202Etal\u200b";
    const out = cleanScene(s, 2)!;
    expect(out.noeuds[0].nom).toBe("<img src=x>");
    expect(out.noeuds[1].nom).toHaveLength(SCENE_LABEL_MAX);
    expect(out.noeuds[1].nom.endsWith("…")).toBe(true);
    expect(out.noeuds[2].nom).toBe("Total");
  });

  it("a repeated link is merged and one to itself dropped, the steps following", () => {
    const s = scene();
    s.liens = [{ de: 1, vers: 1, nom: null }, { de: 0, vers: 1, nom: "a" }, { de: 0, vers: 1, nom: "b" }, { de: 1, vers: 2, nom: null }];
    s.etapes = [{ noeuds: [1, 0, 1], liens: [2, 1, 0], valeur: null }, { noeuds: [2], liens: [3], valeur: null }];
    expect(cleanScene(s, 2)).toMatchObject({ liens: [{ de: 0, vers: 1, nom: "a" }, { de: 1, vers: 2, nom: null }], etapes: [{ noeuds: [0, 1], liens: [0] }, { noeuds: [2], liens: [1] }] });
  });

  it("a value that is a secret next to its node's name is dropped, the scene stays", () => {
    const s = scene();
    s.noeuds[2].nom = "mot password";
    s.etapes[1].valeur = { noeud: 2, texte: "hunter2" };
    expect(cleanScene(s, 2)?.etapes[1]).toEqual({ noeuds: [2], liens: [1], valeur: null });
  });

  it("steps dropped from the animation are dropped from the scene too", () => {
    const a = cleanAnimation(animation({ scene: scene(), etapes: [{ ligne: 99, texte: "hors" }, { ligne: 2, texte: "deux", variables: [], appel: null }] }), BORNES)!;
    expect(a.etapes.map((s) => s.texte)).toEqual(["deux"]);
    expect(a.scene?.etapes).toEqual([scene().etapes[1]]);
  });

  it("an order carries it, checked again; an unknown field still refuses the order", () => {
    const order = (a: Record<string, unknown>) => validateOrder({ type: "jouer", animation: { cle: BORNES.cle, empreinte: BORNES.empreinte, ...a }, numeros: [1, 2, 3], niveau: 3 });
    expect(order(animation({ scene: scene() }))).toMatchObject({ animation: { scene: { noeuds: [{}, {}, {}] } } });
    expect(order(animation({ scene: { noeuds: "x" } }))).not.toHaveProperty("animation.scene");
    expect(order(animation({ html: "x" }))).toBeNull();
  });

  it("the cache keeps it, and still reads an explanation stored before scenes existed", () => {
    const now = new Date("2026-12-12T10:00:00.000Z"), entry = (a: unknown) => ({ animation: a as never, vu: now.toISOString(), code: null, lignes: 5 });
    const withScene = cleanAnimation(animation({ scene: scene() }), BORNES)!, old = cleanAnimation(animation(), BORNES)!;
    const cache = cachePut(cachePut(EMPTY_CACHE, "a", entry(withScene), now), "b", entry(old), now);
    expect(cache.version).toBe(1);
    expect(cacheGet(cache, "a", now)?.animation.scene).toEqual(withScene.scene);
    expect(cacheGet(cache, "b", now)?.animation).toEqual(old);
  });
});
