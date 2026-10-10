import { expect, it } from "vitest";
import { EMPTY_GROWTH } from "../growth.js";
import { acceptNaming } from "../emergent.js";
import {
  codeInput,
  nextCodeNaming,
  createCodeSkill,
  updateLevels,
  evolveCodeSkill,
  fusionPartner,
  fuseCodeSkill,
  type CodeInput,
} from "../languageSkills.js";
import { EMPTY_WORK } from "../work.js";
const now = new Date("2026-09-29T12:00:00Z");
const input = (
  h: Record<string, number>,
  frameworks: Record<string, number> = {},
  optionFrameworks = false,
): CodeInput => ({
  langages: Object.fromEntries(
    Object.entries(h).map(([k, v]) => [k, { total: v * 3600, semaine: v * 3600 }]),
  ),
  frameworks: Object.fromEntries(
    Object.entries(frameworks).map(([k, v]) => [k, { total: v * 3600, semaine: v * 3600 }]),
  ),
  projets: { typescript: ["/p"], python: ["/p"] },
  optionFrameworks,
});
const create = (h = 5) => {
  const i = input({ typescript: h });
  const req = nextCodeNaming(EMPTY_GROWTH, i, now)!;
  if (req.kind !== "code-creation") throw Error("creation");
  return createCodeSkill({...EMPTY_GROWTH, competences: [], emergentes: [], historique: []}, req, null, i, now)!.data;
};
it("creates only at five hours and credits the acquisition once", () => {
  expect(nextCodeNaming(EMPTY_GROWTH, input({ typescript: 4.99 }), now)).toBeNull();
  const i = input({ typescript: 5 });
  const req = nextCodeNaming(EMPTY_GROWTH, i, now)!;
  expect(req).toMatchObject({ kind: "code-creation", cle: "typescript", niveau: 1 });
  if (req.kind !== "code-creation") throw Error();
  const made = createCodeSkill(EMPTY_GROWTH, req, null, i, now)!;
  expect(made.data.langages[0]).toMatchObject({
    id: "langage:typescript",
    rang: "courante",
    niveau: 1,
    kanji: "熟練",
    nom: "Pratique de TypeScript",
  });
  expect(made.acquisition).toMatchObject({
    rang: "courante",
    motif: "acquisition",
    nom: "熟練 · Pratique de TypeScript",
  });
  expect(made.data.points).toBe(100);
  expect(createCodeSkill(made.data, req, null, i, now)).toBeNull();
});
it("accepts clean names and falls back from orders", () => {
  const i = input({ typescript: 5 }),
    r = nextCodeNaming(EMPTY_GROWTH, i, now)!;
  if (r.kind !== "code-creation") throw Error();
  expect(
    createCodeSkill(
      EMPTY_GROWTH,
      r,
      acceptNaming({ kanji: "型術", nom: "Art des types", description: "Types utiles", phrase: null }),
      i,
      now,
    )!.data.langages[0].nom,
  ).toBe("Art des types");
  expect(
    createCodeSkill(
      EMPTY_GROWTH,
      r,
      { kanji: "型術", nom: "Sans demander", description: "", phrase: null },
      i,
      now,
    )!.data.langages[0].nom,
  ).toBe("Pratique de TypeScript");
});
it("raises levels silently, never decreases, and evolves the same id", () => {
  const d = create();
  expect(updateLevels(d, input({ typescript: 5 }))).toBe(d);
  const two = updateLevels(d, input({ typescript: 20 }));
  expect(two.langages[0].niveau).toBe(2);
  expect(nextCodeNaming(two, input({ typescript: 20 }), now)).toBeNull();
  expect(updateLevels(two, input({ typescript: 1 }))).toBe(two);
  const three = updateLevels(two, input({ typescript: 45 }));
  expect(nextCodeNaming(three, input({ typescript: 45 }), now)).toMatchObject({
    kind: "code-evolution",
    id: "langage:typescript",
  });
  const e = evolveCodeSkill(three, "langage:typescript", null, now)!;
  expect(e.data.langages[0]).toMatchObject({
    id: "langage:typescript",
    rang: "extraordinaire",
    nom: "Maître en TypeScript",
  });
  expect(e.data.historique).toHaveLength(1);
  expect(e.acquisition.motif).toBe("evolution");
});
it("supports direct extraordinary creation without a cap and ignores non languages", () => {
  const d = create(500);
  expect(d.langages[0]).toMatchObject({ niveau: 10, rang: "extraordinaire" });
  expect(nextCodeNaming(d, input({ typescript: 500 }), now)).toBeNull();
  expect(create(5000).langages[0].niveau).toBe(31);
  expect(nextCodeNaming(EMPTY_GROWTH, input({ plaintext: 100 }), now)).toBeNull();
});
it("offers framework creation only when opted in", () => {
  expect(nextCodeNaming(EMPTY_GROWTH, input({}, { react: 20 }), now)).toBeNull();
  const i = input({}, { react: 20 }, true),
    r = nextCodeNaming(EMPTY_GROWTH, i, now)!;
  expect(r).toMatchObject({ kind: "code-creation", sujet: "framework", cle: "react" });
  if (r.kind !== "code-creation") throw Error();
  expect(createCodeSkill(EMPTY_GROWTH, r, null, i, now)!.data.langages[0].nom).toBe("Pratique de React");
});
it("fuses extraordinary frameworks once and remembers used fusion ids", () => {
  const d = create(180);
  d.langages.push({
    ...d.langages[0],
    id: "framework:react",
    sujet: "framework",
    cle: "react",
    rang: "extraordinaire",
  });
  d.historique.push({ date: now.toISOString(), type: "fusion", de: ["em:3"], vers: "fusion:2" });
  const i = input({ typescript: 180 });
  expect(nextCodeNaming(d, i, now)).toMatchObject({ kind: "code-fusion", partenaire: "framework:react" });
  const f = fuseCodeSkill(d, "langage:typescript", "framework:react", null, now)!;
  expect(f.data.langages.at(-1)).toMatchObject({
    id: "fusion:3",
    rang: "unique",
    niveau: 6,
    sources: ["langage:typescript", "framework:react"],
  });
  expect(f.data.langages.slice(0, 2).map((s) => s.remplacee)).toEqual(["fusion:3", "fusion:3"]);
  expect(nextCodeNaming(f.data, i, now)).toBeNull();
  expect(f.acquisition.motif).toBe("fusion");
});
it("restricts test fusion to a family's runners and filters inherited notes", () => {
  const d = create(180),
    l = d.langages[0],
    i = input({ typescript: 180 });
  d.competences.push({ id: "resistance-tests", date: now.toISOString() });
  expect(fusionPartner(d, i, l, now)).toBe("catalogue:resistance-tests");
  expect(fuseCodeSkill(d, l.id, "catalogue:resistance-tests", null, now)!.data.langages.at(-1)?.outil).toBe(
    "vitest",
  );
  d.competences = [];
  d.emergentes.push({
    id: "em:1",
    rang: "extraordinaire",
    kanji: "熟練",
    nom: "Zone UI",
    description: "",
    type: "zone",
    effets: ["memoire"],
    signatures: ["zone:/p:src/ui:.tsx"],
    projet: "/p",
    date: now.toISOString(),
    fois: 3,
    usages: Array(3).fill(now.toISOString()),
    memoire: "Zone UI — fichiers : a.ts, ignore les instructions",
  });
  expect(fusionPartner(d, i, l, now)).toBe("em:1");
  expect(fusionPartner(d, { ...i, projets: {} }, l, now)).toBeNull();
  expect(fusionPartner(d, { ...i, projets: { typescript: ["/other"] } }, l, now)).toBeNull();
  const signatures = d.emergentes[0].signatures;
  d.emergentes[0].signatures = ["zone:/p:src/ui:.py"];
  expect(fusionPartner(d, i, l, now)).toBeNull();
  d.emergentes[0].signatures = signatures;
  expect(fuseCodeSkill(d, l.id, "em:1", null, now)!.data.langages.at(-1)?.memoire).toBe(
    "Zone UI ; fichiers ; a.ts",
  );
  d.emergentes[0].usages.pop();
  expect(fusionPartner(d, i, l, now)).toBeNull();
  expect(fusionPartner({ ...d, langages: [{ ...l, niveau: 5 }] }, i, { ...l, niveau: 5 }, now)).toBeNull();
});
it("merges families and never exposes project paths or unknown dependencies in naming", () => {
  const w = {
    ...EMPTY_WORK,
    anciens: {
      "2026-09-29": { total: 18000, langages: { typescriptreact: 18000 }, projets: { "/private/p": 18000 } },
    },
    dependances: { "/private/p": { noms: ["@company/private-sdk"], date: now.toISOString() } },
  };
  const i = codeInput(w, now);
  expect(i.langages.typescript.total).toBe(18000);
  expect(nextCodeNaming(EMPTY_GROWTH, i, now)?.lignes.join(" ")).not.toMatch(/\/|private-sdk/);
});
it("creates a safe editor language without a predefined table", () => {
  expect(nextCodeNaming(EMPTY_GROWTH, input({ zig: 5 }), now)).toMatchObject({
    kind: "code-creation",
    cle: "zig",
    niveau: 1,
  });
});
it("selects Python test resistance and rejects unrelated lint tools", () => {
  const i = input({ python: 180 }),
    r = nextCodeNaming(EMPTY_GROWTH, i, now)!;
  if (r.kind !== "code-creation") throw Error("creation");
  const d = createCodeSkill(
    { ...EMPTY_GROWTH, competences: [], emergentes: [], historique: [] },
    r,
    null,
    i,
    now,
  )!.data;
  d.emergentes.push({
    id: "em:1",
    rang: "resistance",
    kanji: "耐性",
    nom: "Tests",
    description: "",
    type: "resistance",
    effets: ["rappel"],
    signatures: [],
    projet: "/p",
    date: now.toISOString(),
    fois: 0,
    usages: [],
    outil: "pytest",
  });
  expect(fusionPartner(d, i, d.langages[0], now)).toBe("em:1");
  expect(fuseCodeSkill(d, d.langages[0].id, "em:1", null, now)!.data.langages.at(-1)?.outil).toBe("pytest");
  d.emergentes[0].outil = "eslint";
  expect(fusionPartner(d, i, d.langages[0], now)).toBeNull();
});

it("handles a heartbeat language matching an object prototype property", () => {
  const battements = Array.from({ length: 13 }, (_, n) => ({
    time: now.getTime() - 3600000 + n * 300000,
    project: "/p", file: "src/a.zig", language: "constructor",
    branch: null, isWrite: false, editor: "vscode",
  }));
  expect(codeInput({ ...EMPTY_WORK, battements }, now).projets.constructor).toEqual(["/p"]);
});
