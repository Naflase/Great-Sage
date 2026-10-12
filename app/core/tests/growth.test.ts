import { describe, expect, it } from "vitest";
import { EMPTY_GROWTH, type GrowthData, addShortcut, count, evolutionOffered, evolve, forget, growthView, learn, postponeEvolution, record, learnAuto, reward, codePoints } from "../growth.js";
import { EMPTY_COUNTERS } from "../skillTypes.js";

const NOW = "2026-09-26T12:00:00.000Z";
const OBJ = 100_000;
const task = (mode: "analyse" | "execution", success = true, files: string[] = []) => ({ type: "task" as const, mode, success, files });

function times(n: number, d: GrowthData, step: (d: GrowthData) => GrowthData) {
  for (let i = 0; i < n; i++) d = step(d);
  return d;
}

describe("record", () => {
  it("rewards successful tasks by mode", () => {
    const a = record(EMPTY_GROWTH, task("analyse"), OBJ, NOW).data;
    expect(a.points).toBe(10);
    const e = record(a, task("execution"), OBJ, NOW).data;
    expect(e.points).toBe(35);
    expect(e.compteurs).toMatchObject({ analyses: 1, executions: 1, taches: 2 });
    expect(e.journal.map((j) => [j.source, j.points])).toEqual([["analyse", 10], ["execution", 25]]);
  });

  it("gives nothing for a failed task, not even its counters", () => {
    expect(record(EMPTY_GROWTH, task("execution", false, ["/p/a.ts"]), OBJ, NOW).data).toEqual(EMPTY_GROWTH);
    expect(record(EMPTY_GROWTH, { ...task("analyse", false), tools: [{ tool: "Read", target: "a.ts" }] }, OBJ, NOW).data).toBe(EMPTY_GROWTH);
  });

  it("counts each file once across tasks", () => {
    const one = record(EMPTY_GROWTH, task("analyse", true, ["/p/a.ts", "/p/b.ts", "/p/a.ts"]), OBJ, NOW).data;
    expect(one.points).toBe(12);
    const two = record(one, task("analyse", true, ["/p/a.ts", "/p/c.ts"]), OBJ, NOW).data;
    expect(two.points).toBe(12 + 10 + 1);
    expect(two.fichiers).toEqual(["/p/a.ts", "/p/b.ts", "/p/c.ts"]);
  });

  it("counts answered confirmations and unlocks Prudence at 10", () => {
    let unlocked: string[] = [];
    const d = times(10, EMPTY_GROWTH, (x) => {
      const g = record(x, { type: "confirmation" }, OBJ, NOW);
      unlocked = unlocked.concat(g.unlocked.map((u) => u.id));
      return g.data;
    });
    expect(d.compteurs.confirmations).toBe(10);
    expect(unlocked).toEqual(["prudence"]);
    expect(d.points).toBe(100);
  });

  it("unlocks Analyste after 10 successful analyses, once", () => {
    const nine = times(9, EMPTY_GROWTH, (x) => record(x, task("analyse"), OBJ, NOW).data);
    const g = record(nine, task("analyse"), OBJ, NOW);
    expect(g.unlocked).toEqual([{ id: "analyste", nom: "解析者 · Analyste", rang: "courante", motif: "acquisition", aVenir: false }]);
    expect(g.data.points).toBe(100 + 100);
    expect(record(g.data, task("analyse"), OBJ, NOW).unlocked).toEqual([]);
  });

  it("reaching the objective makes the evolution available, it does not evolve by itself", () => {
    const g = record(EMPTY_GROWTH, task("execution"), 20, NOW);
    expect(g.data.evolution).toBeNull();
    expect(growthView(g.data, 20)).toMatchObject({ available: true, evolved: false });
    expect(evolutionOffered(g.data, 20, new Date(NOW))).toBe(true);
    expect(evolutionOffered({ ...EMPTY_GROWTH, points: 10 }, 20, new Date(NOW))).toBe(false); // below the objective nothing is offered
  });

  it("« oui » evolves once; « non » postpones the question by 24 h", () => {
    const ready = { ...EMPTY_GROWTH, points: 30 };
    const later = postponeEvolution(ready, NOW);
    expect(evolutionOffered(later, 20, new Date(Date.parse(NOW) + 23 * 3600_000))).toBe(false);
    expect(evolutionOffered(later, 20, new Date(Date.parse(NOW) + 24 * 3600_000))).toBe(true);
    const done = evolve(ready, NOW);
    expect(done.evolution).toBe(NOW);
    expect(evolve(done, "2027-01-01T00:00:00.000Z").evolution).toBe(NOW);
    expect(evolutionOffered(done, 20, new Date(NOW))).toBe(false);
    expect(growthView(done, 20)).toMatchObject({ available: false, evolved: true, stage: 4 });
  });

  it("keeps only the last 500 journal entries", () => {
    const d = times(510, EMPTY_GROWTH, (x) => record(x, task("analyse"), 10_000_000, NOW).data);
    expect(d.journal).toHaveLength(500);
  });
});

describe("learn and forget", () => {
  it("learns a new preference once", () => {
    const g = learn(EMPTY_GROWTH, " je travaille en TypeScript ", OBJ, NOW);
    expect(g.added).toBe(true);
    expect(g.data.preferences).toEqual([{ texte: "je travaille en TypeScript", date: NOW }]);
    expect(g.data.points).toBe(50);
    const again = learn(g.data, "Je travaille en typescript.", OBJ, NOW);
    expect(again.added).toBe(false);
    expect(again.data.points).toBe(50);
  });

  it("unlocks Mémoire at 5 preferences", () => {
    let d = EMPTY_GROWTH;
    let unlocked: string[] = [];
    for (const t of ["a un", "b deux", "c trois", "d quatre", "e cinq"]) {
      const g = learn(d, `préférence ${t}`, OBJ, NOW);
      d = g.data;
      unlocked = unlocked.concat(g.unlocked.map((u) => u.id));
    }
    expect(unlocked).toEqual(["memoire"]);
  });

  it("forgets the closest preference, or nothing", () => {
    const d = learn(learn(EMPTY_GROWTH, "je travaille en TypeScript", OBJ, NOW).data, "mes tests se lancent avec pnpm", OBJ, NOW).data;
    const f = forget(d, "que je travaille en typescript");
    expect(f.removed).toBe("je travaille en TypeScript");
    expect(f.data.preferences.map((p) => p.texte)).toEqual(["mes tests se lancent avec pnpm"]);
    expect(forget(d, "le chocolat").removed).toBeNull();
  });

  it("dictating the opposite of a fact replaces it", () => {
    const d = { ...EMPTY_GROWTH, preferences: [{ texte: "j'utilise pnpm", date: NOW }] };
    const r = learn(d, "je n'utilise plus pnpm", 100_000, NOW);
    expect(r.added).toBe(true);
    expect(r.data.preferences.map((p) => p.texte)).toEqual(["je n'utilise plus pnpm"]);
  });
});

describe("addShortcut", () => {
  it("stores __proto__ as an own shortcut without changing the prototype", () => {
    const g = addShortcut(EMPTY_GROWTH, "__proto__", "app:Spotify", OBJ, NOW);
    expect(Object.getPrototypeOf(g.data.raccourcis)).toBe(Object.prototype);
    expect(Object.hasOwn(g.data.raccourcis, "__proto__")).toBe(true);
    expect(g.data.raccourcis["__proto__"]).toBe("app:Spotify");
    expect(g.data.compteurs.raccourcisAjoutes).toBe(1);
    expect(g.unlocked.map((u) => u.id)).toEqual(["portail:__proto__"]);
    const again = addShortcut(g.data, "__proto__", "app:Spotify", OBJ, NOW);
    expect(again.added).toBe(false);
    expect(again.data).toBe(g.data);
    expect(again.unlocked).toEqual([]);
  });

  it("adds a shortcut and unlocks its portal skill once", () => {
    const g = addShortcut(EMPTY_GROWTH, "Spotify", "app:Spotify", OBJ, NOW);
    expect(g.added).toBe(true);
    expect(g.data.raccourcis).toEqual({ Spotify: "app:Spotify" });
    expect(g.unlocked).toEqual([{ id: "portail:Spotify", nom: "開門 · Spotify", rang: "courante", motif: "acquisition", aVenir: false }]);
    expect(g.data.points).toBe(100);
    expect(g.data.journal.at(-1)?.source).toBe("compétence 開門 · Spotify"); // the readable name, never « portail:Spotify »
    expect(g.data.compteurs.raccourcisAjoutes).toBe(1);
    const again = addShortcut(g.data, "Spotify", "app:Spotify", OBJ, NOW);
    expect(again.added).toBe(false);
    expect(again.unlocked).toEqual([]);
    expect(again.data.compteurs.raccourcisAjoutes).toBe(1);
  });
});

describe("growthView", () => {
  it("reports ratio, stage, the owned skills by rank — nothing of what is coming —, preferences and the last 10 gains", () => {
    let d = times(12, EMPTY_GROWTH, (x) => record(x, task("analyse"), 1000, NOW).data); // 12×10 + 100 = 220
    d = addShortcut(d, "Spotify", "app:Spotify", 1000, NOW).data; // 320
    const v = growthView(d, 1000);
    expect([v.points, v.stage, v.evolved]).toEqual([320, 1, false]);
    expect(v.ratio).toBeCloseTo(0.32);
    expect(v.rangs.map((g) => [g.rang, g.titre, g.skills.length])).toEqual([["unique", "Uniques", 1], ["courante", "Courantes", 2], ["intrinseque", "Intrinsèques", 5]]);
    expect(v.rangs[1].skills).toEqual([
      { id: "analyste", kanji: "解析者", nom: "Analyste", effet: "Titre", date: NOW, emergente: false, aVenir: false, fiche: expect.objectContaining({ effet: null }) },
      { id: "portail:Spotify", kanji: "開門", nom: "Spotify", effet: "raccourci « Spotify »", date: NOW, emergente: false, aVenir: false, fiche: expect.objectContaining({ n: null }) }]);
    expect(v.rangs[0].skills[0]).toMatchObject({ kanji: "大賢者", nom: "Grand Sage", date: null });
    expect(Object.keys(v)).not.toContain("prochaines");
    expect(JSON.stringify(v)).not.toMatch(/executant|analyse-rapide|guide|verrouill/); // nothing locked, nothing within reach
    expect(v.journal).toHaveLength(10);
    expect(v.journal[0].source).toBe("compétence 開門 · Spotify"); // newest first
    expect(v.journal.find((j) => j.source.startsWith("compétence 解析者"))?.source).toBe("compétence 解析者 · Analyste");
  });

  it("shows the readable name of gains stored with an internal id; an unknown id stays as it is", () => {
    const at = (source: string) => ({ date: NOW, source, points: 100 });
    const d: GrowthData = { ...EMPTY_GROWTH, emergentes: [{ id: "em:1", rang: "courante", kanji: "開拓", nom: "Éclaireur", description: "", type: "action",
      effets: [], signatures: [], projet: "/p", date: NOW, fois: 0, usages: [] }],
      journal: ["compétence analyse-rapide", "compétence portail:YouTube", "compétence em:1", "compétence em:9", "compétence inconnue", "tâche analyse"].map(at) };
    expect(growthView(d, OBJ).journal.map((j) => j.source).reverse()).toEqual(["compétence 高速解析 · Analyse rapide", "compétence 開門 · YouTube",
      "compétence 開拓 · Éclaireur", "compétence em:9", "compétence inconnue", "tâche analyse"]);
  });

  it("hides absorbed skills, marks emergent ones, says « effet à venir », and shows Raphael instead of the Grand Sage", () => {
    const d: GrowthData = { ...EMPTY_GROWTH, evolution: NOW, competences: [{ id: "analyste", date: NOW, remplacee: "analyse-rapide" },
      { id: "analyse-rapide", date: NOW }],
      emergentes: [{ id: "em:1", rang: "courante", kanji: "開拓", nom: "Éclaireur", description: "", type: "action", effets: ["raccourci"],
        signatures: ["k"], projet: "/p", date: NOW, fois: 0, usages: [], phrase: "nouvelle route", commande: "analyse ce projet" }] };
    const v = growthView(d, 1000);
    expect(v.rangs.map((g) => g.rang)).toEqual(["ultime", "extraordinaire", "courante", "intrinseque"]);
    expect(v.rangs[0].skills).toEqual([{ id: "raphael", kanji: "智慧之王", nom: "Raphael", effet: "thème or, personnalité posée", date: NOW, emergente: false, aVenir: false,
      fiche: expect.objectContaining({ n: 79, obtention: "évolution du Grand Sage" }) }]);
    expect(v.rangs[1].skills[0]).toMatchObject({ nom: "Analyse rapide", effet: "rapports d'analyse plus directs — effet à venir", aVenir: true });
    expect(v.rangs[2].skills).toEqual([{ id: "em:1", kanji: "開拓", nom: "Éclaireur", effet: "raccourci vocal « nouvelle route »", date: NOW, emergente: true, aVenir: false,
      fiche: expect.objectContaining({ effet: "Effet émergent : raccourci vocal « nouvelle route »." }) }]);
  });

  it("shows a Résistance reminder and hides absorbed portals and emergent skills", () => {
    const d: GrowthData = { ...EMPTY_GROWTH,
      competences: [{ id: "portail:ancien", date: NOW, remplacee: "em:1" }],
      emergentes: [
        { id: "em:1", rang: "resistance", kanji: "耐", nom: "Vigilance", description: "", type: "resistance",
          effets: ["rappel"], signatures: ["k"], projet: "/p", date: NOW, fois: 0, usages: [], outil: "tsc" },
        { id: "em:old", rang: "courante", kanji: "開", nom: "Ancienne", description: "", type: "action",
          effets: [], signatures: ["old"], projet: "/p", date: NOW, fois: 0, usages: [], remplacee: "em:1" },
      ] };
    const cards = growthView(d, 1000).rangs.flatMap((g) => g.skills);
    expect(cards.find((s) => s.id === "em:1")?.effet).toContain("rappel à Claude");
    expect(JSON.stringify(cards)).not.toContain("undefined");
    expect(cards.map((s) => s.id)).not.toContain("portail:ancien");
    expect(cards.map((s) => s.id)).not.toContain("em:old");
  });

  it("normalizes empty stored dates and orders each rank oldest first", () => {
    const d: GrowthData = { ...EMPTY_GROWTH, competences: [
      { id: "portail:récent", date: NOW }, { id: "analyste", date: "" },
      { id: "portail:ancien", date: "2020-01-01T00:00:00.000Z" },
    ] };
    const cards = growthView(d, 1000).rangs.find((g) => g.rang === "courante")!.skills;
    expect(cards.map((s) => [s.id, s.date])).toEqual([
      ["analyste", null], ["portail:ancien", "2020-01-01T00:00:00.000Z"], ["portail:récent", NOW],
    ]);
  });

  it("stages follow the ratio, and evolution is stage 4", () => {
    const at = (points: number) => growthView({ ...EMPTY_GROWTH, points }, 100).stage;
    expect([at(0), at(25), at(50), at(75), at(99)]).toEqual([0, 1, 2, 3, 3]);
    expect(growthView({ ...EMPTY_GROWTH, points: 100, evolution: NOW }, 100)).toMatchObject({ stage: 4, evolved: true, ratio: 1 });
  });
});

describe("learning by itself", () => {
  it("an auto-learned fact is marked and earns 20 points; a lesson is rewarded", () => {
    const r = learnAuto(EMPTY_GROWTH, "tu travailles en TypeScript", 100_000, "2026-09-27T10:00:00.000Z");
    expect(r.added).toBe(true);
    expect(r.data.preferences).toEqual([{ texte: "tu travailles en TypeScript", date: "2026-09-27T10:00:00.000Z", origine: "auto" }]);
    expect(r.data.points).toBe(20);
    expect(learnAuto(r.data, "Tu travailles en TypeScript.", 100_000, "x").added).toBe(false);
    expect(reward(EMPTY_GROWTH, "leçon", 20, 100_000, "x").data.points).toBe(20); // a lesson is rewarded too
  });

});

describe("counters (spec compétences §3)", () => {
  it("counts each tool of a successful task once, by kind", () => {
    const at = new Date(2026, 8, 28, 6, 30); // 6 h 30 local: a dawn task
    const tools = [{ tool: "Read", target: "a.ts" }, { tool: "Read", target: "b.ts" }, { tool: "Grep", target: "x" }, { tool: "Glob" },
      { tool: "Edit", target: "a.ts" }, { tool: "Edit", target: "a.ts" }, { tool: "Write", target: "c.ts" }, { tool: "Bash", detail: "Bash npm test" },
      { tool: "WebFetch", target: "developer.mozilla.org" }, { tool: "WebSearch", target: "vitest" }, { tool: "TodoWrite" }];
    const c = record(EMPTY_GROWTH, { ...task("execution"), tools, at }, OBJ, NOW).data.compteurs;
    expect(c).toEqual({ ...EMPTY_COUNTERS, taches: 1, executions: 1, lectures: 2, recherchesCode: 2, fichiersModifies: 2, commandes: 1,
      pagesWeb: 1, recherchesWeb: 1, tachesAube: 1 });
    // an unidentified write is not a modified file
    const u = record(EMPTY_GROWTH, { ...task("execution"), tools: [{ tool: "Write" }, { tool: "Edit" }] }, OBJ, NOW).data.compteurs;
    expect([u.fichiersModifies, u.executions]).toEqual([0, 1]);
  });

  it("counts night tasks, successes after a retry and tests repaired", () => {
    const c = record(EMPTY_GROWTH, { ...task("analyse"), at: new Date(2026, 8, 28, 2, 0), attempts: 2, testsRepares: true }, OBJ, NOW).data.compteurs;
    expect(c).toMatchObject({ tachesNuit: 1, tachesAube: 0, reprisesReussies: 1, testsRougesVerts: 1, taches: 1 });
  });

  it("keeps the longest run of days with a task", () => {
    let d = EMPTY_GROWTH;
    for (const day of [1, 2, 3, 3, 5, 6]) d = record(d, { ...task("analyse"), at: new Date(2026, 8, day, 12) }, OBJ, NOW).data;
    expect(d.serie).toEqual({ dernier: "2026-09-06", jours: 2, max: 3 });
  });

  it("lists each project once", () => {
    let d = record(EMPTY_GROWTH, { ...task("analyse"), projet: "/p" }, OBJ, NOW).data;
    d = record(d, { ...task("analyse"), projet: "/p" }, OBJ, NOW).data;
    d = record(d, { ...task("analyse"), projet: "/q" }, OBJ, NOW).data;
    expect(d.projets).toEqual(["/p", "/q"]);
  });

  it("count() adds to one counter, and 0 changes nothing", () => {
    expect(count(EMPTY_GROWTH, "heure", 1, OBJ, NOW).data.compteurs.heure).toBe(1);
    expect(count(EMPTY_GROWTH, "echecsReseau", 3, OBJ, NOW).data.compteurs.echecsReseau).toBe(3);
    expect(count(EMPTY_GROWTH, "heure", 0, OBJ, NOW).data).toBe(EMPTY_GROWTH);
  });

  it.each([NaN, 0, -1])("ignores an invalid increment %s", (n) => {
    const gain = count(EMPTY_GROWTH, "lectures", n, OBJ, NOW);
    expect(gain.data).toBe(EMPTY_GROWTH);
    expect(gain.unlocked).toEqual([]);
  });

  it("ignores inherited tool names", () => {
    const tools = ["__proto__", "constructor", "toString"].map((tool) => ({ tool }));
    expect(record(EMPTY_GROWTH, { ...task("execution"), tools }, OBJ, NOW).data.compteurs)
      .toEqual({ ...EMPTY_COUNTERS, taches: 1, executions: 1 });
  });

  it("owns its default counters independently", () => {
    expect(EMPTY_GROWTH.compteurs).toEqual(EMPTY_COUNTERS);
    expect(EMPTY_GROWTH.compteurs).not.toBe(EMPTY_COUNTERS);
  });
});


describe("code growth",()=>{
  it("codeView adds the agents' share per language family, by tool, from 60 s", () => {
    const g = growthView(EMPTY_GROWTH, 1000, { total: 7_200, semaine: 7_200, frameworks: {}, agents: { "claude-code": 2_400, codex: 30 },
      langages: { typescript: { total: 3_600, semaine: 3_600, agents: { "claude-code": 1_800, codex: 30 } },
        typescriptreact: { total: 1_200, semaine: 1_200, agents: { "claude-code": 600 } }, python: { total: 2_400, semaine: 2_400 } } });
    const ts = g.code!.langages.find((l) => l.cle === "typescript")!;
    expect(ts.agents).toEqual([{ outil: "claude-code", label: "Claude Code", total: 2_400 }]);
    expect(ts.agentsTotal).toBe(2_400);
    expect(g.code!.langages.find((l) => l.cle === "python")).toMatchObject({ agentsTotal: 0, agents: [] });
  });

  it("rewards only new ten-minute units, ignoring repeated and decreased totals",()=>{
    expect(codePoints(EMPTY_GROWTH,0,OBJ,NOW).data).toBe(EMPTY_GROWTH);
    const a=codePoints(EMPTY_GROWTH,1799,OBJ,NOW).data;
    expect(a).toMatchObject({points:2,pointsCode:2,journal:[{source:"temps de code",points:2,date:NOW}]});
    expect(codePoints(a,1799,OBJ,NOW).data).toBe(a);
    expect(codePoints(a,1000,OBJ,NOW).data).toBe(a);
    expect(codePoints(a,3000,OBJ,NOW).data).toMatchObject({points:5,pointsCode:5});
    expect(codePoints(a,NaN,OBJ,NOW).data).toBe(a);
  });
  it("applies the same point bonus as other rewards",()=>{
    const d={...EMPTY_GROWTH,competences:[{id:"expert",date:NOW}]};
    expect(codePoints(d,1800,OBJ,NOW).data.points).toBe(reward(d,"test",3,OBJ,NOW).data.points);
  });
  it("shows active language cards and merges editor families in time rows",()=>{
    const skill={id:"langage:typescript",sujet:"langage" as const,cle:"typescript",rang:"extraordinaire" as const,niveau:4,kanji:"達人",nom:"Maître",description:"",date:NOW};
    const d={...EMPTY_GROWTH,langages:[skill,{...skill,id:"langage:python",cle:"python",remplacee:"fusion:1"}]};
    const g=growthView(d,OBJ,{total:151800,semaine:12600,frameworks:{},langages:{typescript:{total:151200,semaine:12000},typescriptreact:{total:600,semaine:600},plaintext:{total:3600,semaine:3600}}});
    expect(g.rangs.flatMap(x=>x.skills).filter(x=>x.id.startsWith("langage:"))).toEqual([expect.objectContaining({id:"langage:typescript",niveau:4,effet:"mémoire ciblée · niveau 4"})]);
    expect(g.code?.langages).toEqual([{cle:"typescript",label:"TypeScript",total:151800,semaine:12600,niveau:4,agentsTotal:0,agents:[]}]);
    expect(growthView(d,OBJ).code).toBeNull();
  });
});
