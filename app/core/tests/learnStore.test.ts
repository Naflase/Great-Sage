import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it } from "vitest";
import { LearnStore, CacheStore, EMPTY_LEARN, EMPTY_CACHE, cacheKey, cacheGet, cachePut, forProject, type CacheEntry, type LearnProject } from "../learnStore.js";
import { makeCodec, PROTECTED_DATA_FILES } from "../secureFile.js";
const dirs: string[] = [];
const file = (name: string) => { const d = mkdtempSync(join(tmpdir(), "learn-test-")); dirs.push(d); return join(d, name); };
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
const key = Buffer.alloc(32, 7);
const now = new Date();
const project = (annonce = now.toISOString()): LearnProject => ({ mode: "apprendre", annonce, plusTard: 0, dernierPlusTard: null, objectifDemande: null, niveau: "debutant", feuille: null, notions: { boucle: { etat: "vue", vue: annonce, revoir: null } }, rayures: [], refusees: [] });
const entry = (vu = now.toISOString()): CacheEntry => ({ lignes: 10, vu, code: null, animation: { cle: "src/a.ts#run", empreinte: "0123456789abcdef", titre: "Unique animation title", etapes: [{ ligne: 1, texte: "Step", variables: [], appel: null }], recap: "Done", idee: "Idea", surTonCode: "Code", notions: ["boucle"], exemple: true } });
describe("learning stores", () => {
  it("round trips both encrypted files and protects their names", () => {
    const a = file("apprentissage.json"), b = file("explications.json");
    const d = { ...structuredClone(EMPTY_LEARN), projets: { demo: project() } };
    const c = { ...structuredClone(EMPTY_CACHE), entrees: { demo: entry() } };
    const learn = new LearnStore(a, key), cache = new CacheStore(b, key);
    learn.save(d); cache.save(c);
    expect(learn.load()).toEqual(d); expect(cache.load()).toEqual(c);
    for (const p of [a, b]) { const raw = readFileSync(p, "utf8"); expect(raw).toMatch(/^SAGE-ENC1/); expect(raw).not.toContain("boucle"); expect(raw).not.toContain("Unique animation title"); }
    expect(PROTECTED_DATA_FILES).toEqual(expect.arrayContaining(["apprentissage.json", "explications.json"]));
  });
  it("handles damage, unknown versions and invalid types without throwing", () => {
    for (const Store of [LearnStore, CacheStore]) for (const raw of ["{", '{"version":2}', '{"version":1,"projets":4,"entrees":false}']) {
      const p = file("test.json"); writeFileSync(p, raw); expect(new Store(p, key).load()).toEqual(Store === LearnStore ? EMPTY_LEARN : EMPTY_CACHE);
    }
  });
  it("cleans hostile cached animations using the stored extract length", () => {
    const p = file("explications.json"), e = entry(); e.animation.etapes.push({ ligne: 99, texte: "Bad", variables: [], appel: null }); e.animation.notions.push("<b>");
    writeFileSync(p, makeCodec(key).encode("explications.json", JSON.stringify({ version: 1, entrees: { demo: e } })));
    const loaded = new CacheStore(p, key).load().entrees.demo;
    expect(loaded.animation.etapes).toHaveLength(1); expect(loaded.animation.notions).toEqual(["boucle"]);
  });
  it("bounds projects and keeps only the progress schema", () => {
    const p = file("apprentissage.json"), store = new LearnStore(p, key);
    const projets = Object.fromEntries(Array.from({ length: 31 }, (_, i) => [`p${i}`, { ...project(new Date(now.getTime() + i).toISOString()), lignes: ["SECRET_SOURCE_LINE"] }]));
    store.save({ version: 1, projets, revue: { jour: null } }); const d = store.load();
    expect(Object.keys(d.projets)).toHaveLength(30); expect(d.projets.p0).toBeUndefined();
    expect(Object.keys(d.projets.p1).sort()).toEqual(Object.keys(project()).sort()); expect(JSON.stringify(d)).not.toContain("SECRET_SOURCE_LINE");
  });
  it("preserves short roadmaps and validates step ids and notions", () => {
    const p = file("apprentissage.json"), s = new LearnStore(p, key), d = structuredClone(EMPTY_LEARN), v = project();
    v.feuille = { objectif: "Goal", etapes: [{ id: "Step_1", titre: "Step", minutes: 5, fichiers: [], symbole: null, etat: "en_cours" }], validee: true, maj: now.toISOString() };
    v.rayures = [{ id: "Step_1", commit: "verif", at: now.toISOString(), auto: true }, { id: "<b>", commit: "verif", at: now.toISOString(), auto: true }]; v.refusees = ["Step_1", "<b>"]; v.notions["<b>"] = { etat: "vue", vue: null, revoir: null };
    d.projets.demo = v; s.save(d); const result = s.load().projets.demo;
    expect(result.feuille?.etapes).toHaveLength(1); expect(result.rayures).toHaveLength(1); expect(result.refusees).toEqual(["Step_1"]); expect(Object.keys(result.notions)).toEqual(["boucle"]);
  });
  it("keeps « Oui pour tout » per project, and only a true value", () => {
    const p = file("apprentissage.json"), s = new LearnStore(p, key), d = structuredClone(EMPTY_LEARN);
    d.projets.a = { ...project(), lireTout: true }; d.projets.b = { ...project(), lireTout: "yes" as never }; d.projets.c = project();
    s.save(d); const back = new LearnStore(p, key).load().projets;
    expect(back.a.lireTout).toBe(true); expect(back.b.lireTout).toBeUndefined(); expect(back.c.lireTout).toBeUndefined();
  });
  it("keeps a refused step's commit (id|hash) across a reload, and nothing else", () => {
    const p = file("apprentissage.json"), s = new LearnStore(p, key), d = structuredClone(EMPTY_LEARN), v = project();
    v.refusees = ["etape-1|abc1234", "etape-1|../x", "__proto__|abc1234", "etape-1|verif", "etape-1|ABC1234", "etape-1|abc12", `etape-1|${"a".repeat(41)}`,
      "etape-2|0123456789abcdef0123456789abcdef01234567", "a|b|abc1234", "Step_1"];
    d.projets.demo = v; s.save(d);
    expect(new LearnStore(p, key).load().projets.demo.refusees).toEqual(["etape-1|abc1234", "etape-2|0123456789abcdef0123456789abcdef01234567", "Step_1"]);
  });
  it("bounds and expires cache entries and rejects oversized entries", () => {
    let c = structuredClone(EMPTY_CACHE);
    for (let i = 0; i < 301; i++) c = cachePut(c, `p|${i}`, entry(new Date(now.getTime() + i).toISOString()), now);
    expect(Object.keys(c.entrees)).toHaveLength(300); expect(c.entrees["p|0"]).toBeUndefined();
    const huge = entry(); huge.code = ["x".repeat(9000)]; expect(cachePut(c, "huge", huge, now)).toEqual(c);
    const old = entry(new Date(now.getTime() - 61 * 86400000).toISOString()); c.entrees.old = old;
    expect(cacheGet(c, "old", now)).toBeNull(); const s = new CacheStore(file("explications.json"), key); s.save(c); expect(s.load().entrees.old).toBeUndefined();
  });
  it("keys exact extracts by project, language and level", () => {
    const k = cacheKey("p", "hash", ["a"], "debutant", "fr");
    for (const other of [cacheKey("q", "hash", ["a"], "debutant", "fr"), cacheKey("p", "hash", ["b"], "debutant", "fr"), cacheKey("p", "hash", ["a"], "intermediaire", "fr"), cacheKey("p", "hash", ["a"], "debutant", "en")]) expect(other).not.toBe(k);
    expect(forProject({ version: 1, entrees: { [k]: entry(), [cacheKey("prefix", "hash", ["a"], "debutant", "fr")]: entry() } }, "p")).toEqual([k]);
  });
  it("forgets files and set-aside copies but never overwrites locked data", () => {
    for (const Store of [LearnStore, CacheStore]) {
      const p = file("test.json"), s = new Store(p, key); writeFileSync(p, "bad"); s.load();
      writeFileSync(`${p}.corrompu-copy`, "bad"); expect(s.forget()).toBe(true); expect(existsSync(p)).toBe(false); expect(existsSync(`${p}.corrompu-copy`)).toBe(false);
      writeFileSync(p, makeCodec(key).encode("test.json", "{}")); const before = readFileSync(p, "utf8"); const wrong = new Store(p, Buffer.alloc(32, 8));
      expect(wrong.forget()).toBe(false);
      if (wrong instanceof LearnStore) wrong.save(structuredClone(EMPTY_LEARN)); else wrong.save(structuredClone(EMPTY_CACHE));
      expect(readFileSync(p, "utf8")).toBe(before);
    }
  });
});
