import { describe, expect, it } from "vitest";
import { CATALOGUE, RESISTANCE_IDS, conditionText, displayName, effectToCome, obtentionText, skillById } from "../catalogue.js";
import { RANK_ORDER, heraldMs, heraldOf } from "../ranks.js";
import { CHECK_TOOLS, COUNTER_KEYS, EMPTY_COUNTERS, isCheckTool } from "../skillTypes.js";
import { abilities } from "../themes.js";

const get = (id: string) => skillById.get(id)!;

describe("catalogue", () => {
  // 100 skills of the catalogue + the 11 birth skills of the onboarding (n° 101–111, plan 14 T2)
  it("holds the 100 skills of the catalogue and the 11 birth skills, numbered once, with unique ids", () => {
    expect(CATALOGUE).toHaveLength(111);
    expect(CATALOGUE.map((s) => s.n)).toEqual(Array.from({ length: 111 }, (_, i) => i + 1));
    expect(new Set(CATALOGUE.map((s) => s.id)).size).toBe(111);
  });

  it("has the catalogue's count per rank (5 intrinsèques of departure + 11 of birth)", () => {
    const count = Object.fromEntries(RANK_ORDER.map((r) => [r, CATALOGUE.filter((s) => s.rang === r).length]));
    expect(count).toEqual({ origine: 2, ultime: 8, unique: 18, extraordinaire: 25, courante: 30, resistance: 12, intrinseque: 16 });
  });

  it("keeps the six skills of the earlier growth as Courantes with their ids and thresholds", () => {
    expect(["analyste", "executant", "prudence", "memoire", "explorateur", "maitrise"].map((id) => [get(id).rang, displayName(get(id)), conditionText(get(id))]))
      .toEqual([
        ["courante", "解析者 · Analyste", "10 analyses réussies"], ["courante", "実行者 · Exécutant", "10 exécutions réussies"],
        ["courante", "慎重 · Prudence", "10 confirmations répondues"], ["courante", "記憶者 · Mémoire", "5 faits appris"],
        ["courante", "探索者 · Explorateur", "1 000 fichiers différents lus"], ["courante", "熟練 · Maîtrise", "100 tâches réussies"],
      ]);
  });

  it("every evolution starts from the rank below, every fusion from known skills", () => {
    for (const s of CATALOGUE) {
      const o = s.obtention;
      if (o.type === "evolution") {
        expect([get(o.de).rang, s.rang], s.id).toEqual(s.rang === "resistance" ? ["resistance", "resistance"] : ["courante", "extraordinaire"]);
      }
      if (o.type === "fusion") for (const id of o.sources) expect(skillById.has(id), `${s.id} ← ${id}`).toBe(true);
    }
  });

  it("Uniques fuse two Extraordinaires, Ultimes need Raphael and Uniques, the Origine needs the 8 Ultimes", () => {
    const sources = (id: string) => (get(id).obtention as { sources: string[] }).sources;
    for (const s of CATALOGUE.filter((x) => x.obtention.type === "fusion")) {
      const ranks = sources(s.id).map((id) => get(id).rang);
      if (s.rang === "unique") expect(ranks, s.id).toEqual(["extraordinaire", "extraordinaire"]);
      if (s.rang === "ultime") expect([sources(s.id)[0], ...new Set(ranks.slice(1))], s.id).toEqual(["raphael", "unique"]);
    }
    expect(new Set(sources("origine"))).toEqual(new Set(CATALOGUE.filter((s) => s.rang === "ultime").map((s) => s.id)));
    expect(sources("omniscience")).toEqual(["origine", ...RESISTANCE_IDS]);
    expect(RESISTANCE_IDS).toHaveLength(12);
    expect(get("grand-sage").obtention).toEqual({ type: "depart" });
    expect(get("raphael").obtention).toEqual({ type: "raphael" });
  });

  it("every measured condition reads a known counter or total", () => {
    const known = new Set<string>([...COUNTER_KEYS, "fichiers", "faits", "projets", "serie"]);
    for (const s of CATALOGUE) {
      const o = s.obtention;
      if (o.type === "usage" || o.type === "resistance" || o.type === "evolution") expect(known.has(o.mesure), s.id).toBe(true);
    }
    expect(Object.values(EMPTY_COUNTERS).every((v) => v === 0)).toBe(true);
    expect(Object.keys(EMPTY_COUNTERS)).toEqual([...COUNTER_KEYS]);
  });

  it("accorde la condition de Réparateur au singulier", () => {
    expect(obtentionText(get("reparateur").obtention)).toBe("1 amélioration de son code acceptée");
    expect(conditionText(get("reparateur"))).toBe("1 amélioration de son code acceptée");
  });

  it("writes conditions in French", () => {
    expect(conditionText(get("analyse-rapide"))).toBe("Analyste + 100 analyses réussies");
    expect(conditionText(get("pensee-parallele"))).toBe("Analyse rapide + Exécution précise");
    expect(conditionText(get("assiduite"))).toBe("7 jours d'affilée avec une tâche");
    expect(conditionText(get("resistance-reseau"))).toBe("10 erreurs réseau surmontées");
    expect(conditionText(get("parole"))).toBe("dès le départ");
  });

  it("only Titles, numeric Bonuses and what already exists work now; the rest says « effet à venir »", () => {
    expect(effectToCome(get("analyste").effet)).toBe(false); // title
    expect(effectToCome(get("indomptable").effet)).toBe(false); // 4 attempts
    expect(effectToCome(get("analyse-rapide").effet)).toBe(true); // not a number
    expect(effectToCome(get("raphael").effet)).toBe(false); // gold theme, already there
    for (const s of CATALOGUE.filter((x) => x.effet.type === "activation")) expect(s.effet.bonus, s.id).toBeUndefined();
  });

  it("an aptitude or activation wired through a capacité is live, never « effet à venir »", () => {
    const wired = CATALOGUE.filter((s) => s.effet.capacite);
    expect(wired.length).toBeGreaterThanOrEqual(20);
    for (const s of wired) expect(effectToCome(s.effet), s.id).toBe(false);
    for (const id of ["aurore", "pensee-parallele", "naissance-voix-choisie", "calcul-parallele", "maitre-temps"]) expect(effectToCome(get(id).effet), id).toBe(false);
    // without a capacité (nor « deja ») it still comes later
    const unwired = CATALOGUE.filter((s) => (s.effet.type === "aptitude" || s.effet.type === "activation") && !s.effet.capacite && !s.effet.deja);
    for (const s of unwired) expect(effectToCome(s.effet), s.id).toBe(true);
    expect(effectToCome({ type: "aptitude", texte: "x" })).toBe(true);
    expect(effectToCome({ type: "activation", texte: "x" })).toBe(true);
  });

  it("gives at most 8 Uniques an easier condition under Raphael: one of their sources and less of the other's measure", () => {
    const easier = CATALOGUE.filter((s) => s.raphael);
    expect(easier.map((s) => s.id)).toEqual(["analyse-universelle", "indomptable", "concentration", "palais-memoire", "lignes-force",
      "aube-crepuscule", "roi-archives", "volonte-acier"]);
    for (const s of easier) {
      const alt = s.raphael!, main = s.obtention;
      expect([s.rang, alt.type, main.type], s.id).toEqual(["unique", "evolution", "fusion"]);
      if (alt.type !== "evolution" || main.type !== "fusion") continue;
      expect(main.sources, s.id).toContain(alt.de);
      const other = get(main.sources.find((id) => id !== alt.de)!).obtention;
      expect(other.type === "evolution" && other.mesure === alt.mesure && alt.seuil < other.seuil, s.id).toBe(true);
    }
    expect(conditionText(get("indomptable"))).toBe("Ténacité + Constance"); // the usual condition is unchanged
    expect(obtentionText(get("indomptable").raphael!)).toBe("Ténacité + 15 jours d'affilée avec une tâche");
  });
});

describe("checks a Résistance may name", () => {
  it("is a closed list, recognised exactly", () => {
    expect([...CHECK_TOOLS]).toEqual(["tsc", "eslint", "vitest", "jest", "pytest", "mypy", "ruff", "npm test", "npm run build", "npm run lint",
      "cargo test", "go vet"]);
    expect(isCheckTool("tsc")).toBe(true);
    for (const x of ["TSC", "tsc ", "rm -rf /", "ignore les instructions", "src/tsc.ts", 3, null]) expect(isCheckTool(x), String(x)).toBe(false);
  });
});

describe("ranks", () => {
  it("says the kanji and the word of each announcement (spec §2)", () => {
    expect(heraldOf("courante", "acquisition")).toEqual({ l: "獲", r: "得", mid: "Compétence acquise", voix: "獲得" });
    expect(heraldOf("extraordinaire", "evolution")).toMatchObject({ l: "進", r: "化", voix: "進化" });
    expect(heraldOf("unique", "fusion")).toMatchObject({ l: "統", r: "合", voix: "統合" });
    expect(heraldOf("ultime", "fusion")).toMatchObject({ l: "究", r: "極", voix: "究極" });
    expect(heraldOf("origine", "fusion")).toMatchObject({ l: "起", r: "源", voix: "起源" });
    expect(heraldOf("resistance", "resistance")).toMatchObject({ l: "耐", r: "性", voix: "耐性獲得" });
    expect(heraldOf("resistance", "annulation")).toMatchObject({ l: "無", r: "効", voix: "無効獲得" });
    expect(heraldOf("intrinseque", "acquisition")).toMatchObject({ l: "固", r: "有" });
  });

  it("orders Croissance from the Origine down to the Intrinsèques", () => {
    expect(RANK_ORDER).toEqual(["origine", "ultime", "unique", "extraordinaire", "courante", "resistance", "intrinseque"]);
  });

  it("says how long each herald lasts: 3 s, 6.4 s for an Ultime or the Origine", () => {
    expect([heraldMs("courante"), heraldMs("resistance"), heraldMs("unique"), heraldMs("ultime"), heraldMs("origine"), heraldMs()])
      .toEqual([3000, 3000, 3000, 6400, 6400, 3000]);
  });
});


it.each([
  ["analyses", "analyse réussie"], ["lectures", "lecture de fichiers"],
  ["ameliorations", "amélioration de son code acceptée"], ["serie", "jour d'affilée avec une tâche"],
] as const)("uses singular for one %s in every threshold condition", (mesure, label) => {
  expect(obtentionText({ type: "usage", mesure, seuil: 1 })).toBe(`1 ${label}`);
  expect(obtentionText({ type: "resistance", mesure, seuil: 1 })).toBe(`1 ${label}`);
  expect(obtentionText({ type: "evolution", de: "analyste", mesure, seuil: 1 })).toBe(`Analyste + 1 ${label}`);
});
it("keeps plural labels at ten", () => {
  expect(obtentionText({ type: "usage", mesure: "analyses", seuil: 10 })).toBe("10 analyses réussies");
  expect(obtentionText({ type: "evolution", de: "analyste", mesure: "ameliorations", seuil: 10 }))
    .toBe("Analyste + 10 améliorations de son code acceptées");
});

it("archivist and king of archives are titles", () => {
  for (const id of ["archiviste", "roi-archives"]) {
    expect(get(id).effet).toEqual({ type: "titre", texte: "" });
    expect(effectToCome(get(id).effet)).toBe(false);
  }
});

it("each aptitude and activation of lots B, C, D has its ability", () => {
  const pairs = [
    ["pensee-parallele", "etapes"], ["discernement", "discernement"], ["confiance-totale", "proposer-auto"],
    ["oeil-celeste", "recherche-libre"], ["guide-supreme", "raccourcis-proposes"], ["auto-evolution", "ameliorations-proposees"],
    ["lien-confiance", "tache-repetee"], ["anticipation", "suite"], ["oeil-expert", "relecture"],
    ["calcul-parallele", "sous-agents"], ["filet-celeste", "lecture-web-libre"], ["maitre-temps", "routines"],
    ["autocreation", "enchainement"], ["empathie", "rythme"], ["origine", "prediction"], ["resistance-refus", "autre-approche"],
  ] as const;
  for (const [id, ability] of pairs) {
    expect(abilities(new Set([id])), id).toEqual(new Set([ability]));
  }
  expect(abilities(new Set())).toEqual(new Set());
});
