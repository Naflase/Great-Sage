import { t } from "./i18n.js";
import { LANGUAGE_ID, safeRelPath } from "./beatRules.js";
import { addPoints, POINTS, type GrowthData } from "./growth.js";
import type { WorkData } from "./work.js";
import { isCheckTool, type CodeSkill, type CheckTool } from "./skillTypes.js";
import {
  acceptNaming,
  activeEmergents,
  dataLines,
  isClean,
  NO_PHRASE,
  type Naming,
  type Made,
} from "./emergent.js";
import {
  LANGUAGES,
  FRAMEWORKS,
  familyOf,
  labelOf,
  frameworksOf,
  levelOf,
  rankOfLevel,
  duree,
  EVOLUTION_LEVEL,
  FUSION_LEVEL,
} from "./languages.js";
import { languageFolders, testFolders, timeSummary, projectLanguages } from "./workTime.js";
import { CATALOGUE, displayName } from "./catalogue.js";
import { owned } from "./obtention.js";
import { clip } from "./learning.js";
import type { Motif } from "./ranks.js";
export interface CodeInput {
  langages: Record<string, { total: number; semaine: number }>;
  frameworks: Record<string, { total: number; semaine: number }>;
  projets: Record<string, string[]>;
  optionFrameworks: boolean;
}
const definition = (cle: string) => (Object.hasOwn(LANGUAGES, cle) ? LANGUAGES[cle] : undefined);
const active = (d: GrowthData) => d.langages.filter((s) => !s.remplacee);
const label = (sujet: string, cle: string) =>
  sujet === "framework" ? (FRAMEWORKS.find((f) => f.id === cle)?.label ?? labelOf(cle)) : labelOf(cle);
const known = (sujet: string, cle: string) =>
  sujet === "framework"
    ? FRAMEWORKS.some((f) => f.id === cle)
    : LANGUAGE_ID.test(cle) && familyOf(cle) !== null && isClean(cle);
export function codeInput(w: WorkData, now: Date): CodeInput {
  const summary = timeSummary(w.anciens, w.battements, now, w.dependances);
  const merged = new Map<string, { total: number; semaine: number }>();
  for (const [id, t] of Object.entries(summary.langages)) {
    const family = familyOf(id);
    if (family === null || !known("langage", family)) continue;
    const old = merged.get(family) ?? { total: 0, semaine: 0 };
    merged.set(family, { total: old.total + t.total, semaine: old.semaine + t.semaine });
  }
  const projects = [...new Set(w.battements.map((b) => b.project))];
  const projets: Record<string, string[]> = Object.create(null);
  for (const p of projects)
    for (const { family, s } of projectLanguages(w.battements, p, now.getTime() - 7 * 86400000))
      if (s >= 3600) (projets[family] ??= []).push(p);
  return {
    langages: Object.fromEntries(merged),
    frameworks: summary.frameworks,
    projets,
    optionFrameworks: Object.values(w.dependances).some((d) => d.noms.length > 0),
  };
}
export function updateLevels(d: GrowthData, i: CodeInput): GrowthData {
  let changed = false;
  const langages = d.langages.map((s) => {
    if (s.remplacee) return s;
    const n = levelOf((s.sujet === "framework" ? i.frameworks : i.langages)[s.cle]?.total ?? 0);
    if (n <= s.niveau) return s;
    changed = true;
    return { ...s, niveau: n };
  });
  return changed ? { ...d, langages } : d;
}
export type CodeNamingRequest =
  | {
      kind: "code-creation";
      sujet: "langage" | "framework";
      cle: string;
      niveau: number;
      lignes: string[];
      consigne: string;
    }
  | { kind: "code-evolution"; id: string; niveau: number; lignes: string[]; consigne: string }
  | { kind: "code-fusion"; id: string; partenaire: string; lignes: string[]; consigne: string };
const safeName = (s: { kanji: string; nom: string }) => {
  const n = displayName(s);
  return isClean(n) && !/[\/\\\r\n]/.test(n) ? n : t("languageSkills.partner");
};
const lines = (
  sujet: string,
  cle: string,
  niveau: number,
  total: number,
  partner?: { kanji: string; nom: string },
) =>
  dataLines([
    t("brain.data.type", { type: t(partner ? "brain.code.fusion" : sujet === "framework" ? "brain.code.framework" : "brain.code.language") }),
    t("brain.data.language", { language: label(sujet, cle) }),
    t("brain.data.level", { level: String(niveau) }),
    t("brain.data.time", { time: duree(total) }),
    ...(partner ? [t("brain.data.with", { partner: safeName(partner) })] : []),
  ]);
const partnerOf = (d: GrowthData, id: string) =>
  id.startsWith("catalogue:")
    ? CATALOGUE.find((s) => s.id === id.slice(10))
    : (active(d).find((s) => s.id === id) ?? activeEmergents(d).find((s) => s.id === id));
export function nextCodeNaming(d: GrowthData, i: CodeInput, now: Date): CodeNamingRequest | null {
  const skills = active(d);
  for (const s of skills)
    if (s.rang === "courante" && s.niveau >= EVOLUTION_LEVEL)
      return {
        kind: "code-evolution",
        id: s.id,
        niveau: s.niveau,
        lignes: lines(
          s.sujet,
          s.cle,
          s.niveau,
          (s.sujet === "framework" ? i.frameworks : i.langages)[s.cle]?.total ?? 0,
        ),
        consigne: NO_PHRASE,
      };
  for (const s of skills) {
    const partenaire = fusionPartner(d, i, s, now);
    if (partenaire)
      return {
        kind: "code-fusion",
        id: s.id,
        partenaire,
        lignes: lines(s.sujet, s.cle, s.niveau, i.langages[s.cle]?.total ?? 0, partnerOf(d, partenaire)),
        consigne: NO_PHRASE,
      };
  }
  for (const sujet of ["langage", "framework"] as const) {
    if (sujet === "framework" && !i.optionFrameworks) continue;
    const totals = sujet === "langage" ? i.langages : i.frameworks;
    for (const [cle, t] of Object.entries(totals).sort(
      (a, b) => b[1].total - a[1].total || a[0].localeCompare(b[0]),
    )) {
      const niveau = levelOf(t.total);
      if (
        niveau < 1 ||
        !known(sujet, cle) ||
        d.langages.some((s) => s.id === `${sujet}:${cle}` || (s.sujet === "fusion" && s.cle === cle))
      )
        continue;
      return {
        kind: "code-creation",
        sujet,
        cle,
        niveau,
        lignes: lines(sujet, cle, niveau, t.total),
        consigne: NO_PHRASE,
      };
    }
  }
  return null;
}
export function codeFallback(req: CodeNamingRequest, d: GrowthData): Naming {
  const s = req.kind === "code-creation" ? req : d.langages.find((s) => s.id === req.id);
  const l = s ? label("sujet" in s ? s.sujet : "langage", s.cle) : t("languageSkills.language");
  return {
    kanji: req.kind === "code-creation" ? "熟練" : req.kind === "code-evolution" ? "達人" : "統合",
    nom: clip(
      req.kind === "code-creation"
        ? t("languageSkills.practice", { language: l })
        : req.kind === "code-evolution"
          ? t("languageSkills.master", { language: l })
          : t("languageSkills.fusionName", { language: l, partner: partnerOf(d, req.partenaire)?.nom ?? t("languageSkills.partner") }),
      32,
    ),
    description: clip(t("languageSkills.practiceDescription", { language: l }), 140),
    phrase: null,
  };
}
function acquire(d: GrowthData, s: CodeSkill, motif: Motif, now: Date): NonNullable<Made> {
  const data = addPoints(d, `compétence ${displayName(s)}`, POINTS.competence, now.toISOString());
  return { data, acquisition: { id: s.id, nom: displayName(s), rang: s.rang, motif, aVenir: false } };
}
export function createCodeSkill(
  d: GrowthData,
  req: Extract<CodeNamingRequest, { kind: "code-creation" }>,
  naming: Naming | null,
  i: CodeInput,
  now: Date,
): Made {
  const niveau = levelOf((req.sujet === "framework" ? i.frameworks : i.langages)[req.cle]?.total ?? 0);
  const id = `${req.sujet}:${req.cle}`;
  if (
    niveau < 1 ||
    !known(req.sujet, req.cle) ||
    (req.sujet === "framework" && !i.optionFrameworks) ||
    d.langages.some((s) => s.id === id || (s.sujet === "fusion" && s.cle === req.cle))
  )
    return null;
  const n = acceptNaming(naming) ?? codeFallback(req, d);
  const s: CodeSkill = {
    id,
    sujet: req.sujet,
    cle: req.cle,
    rang: rankOfLevel(niveau),
    niveau,
    kanji: n.kanji,
    nom: n.nom,
    description: n.description,
    date: now.toISOString(),
  };
  return acquire({ ...d, langages: [...d.langages, s] }, s, "acquisition", now);
}
export function evolveCodeSkill(d: GrowthData, id: string, naming: Naming | null, now: Date): Made {
  const old = active(d).find((s) => s.id === id);
  if (!old || old.rang !== "courante" || old.niveau < EVOLUTION_LEVEL) return null;
  const n =
    acceptNaming(naming) ??
    codeFallback({ kind: "code-evolution", id, niveau: old.niveau, lignes: [], consigne: NO_PHRASE }, d);
  const s = {
    ...old,
    rang: "extraordinaire" as const,
    kanji: n.kanji,
    nom: n.nom,
    description: n.description,
    date: now.toISOString(),
  };
  return acquire(
    {
      ...d,
      langages: d.langages.map((x) => (x.id === id ? s : x)),
      historique: [...d.historique, { date: now.toISOString(), type: "evolution", de: [id], vers: id }],
    },
    s,
    "evolution",
    now,
  );
}
const recent = (dates: string[], now: Date) =>
  dates.filter((x) => Date.parse(x) >= now.getTime() - 7 * 86400000 && Date.parse(x) <= now.getTime());
export function fusionPartner(d: GrowthData, i: CodeInput, lang: CodeSkill, now: Date): string | null {
  if (
    lang.sujet !== "langage" ||
    lang.remplacee ||
    lang.niveau < FUSION_LEVEL ||
    d.langages.some((s) => s.sujet === "fusion" && s.cle === lang.cle)
  )
    return null;
  const def = definition(lang.cle);
  if (!def) return null;
  const fw = active(d).find(
    (s) =>
      s.sujet === "framework" &&
      s.rang === "extraordinaire" &&
      FRAMEWORKS.some((f) => f.id === s.cle && f.langs.includes(lang.cle)),
  );
  if (fw) return fw.id;
  const tests = CATALOGUE.find((s) => s.n === 93);
  if (
    def.tests.length &&
    tests &&
    owned(d).has(tests.id) &&
    !d.competences.find((s) => s.id === tests.id)?.remplacee
  )
    return `catalogue:${tests.id}`;
  const resistance = activeEmergents(d).find(
    (s) => s.type === "resistance" && isCheckTool(s.outil) && def.tests.includes(s.outil),
  );
  if (resistance) return resistance.id;
  return (
    activeEmergents(d).find(
      (s) =>
        s.type === "zone" &&
        s.rang === "extraordinaire" &&
        i.projets[lang.cle]?.includes(s.projet) &&
        recent(s.usages, now).length >= 3 &&
        s.signatures.some((k) => def.exts.includes(k.slice(k.lastIndexOf(":") + 1))),
    )?.id ?? null
  );
}
const cleanNote = (note: string) => note.split(/\s[—:;]\s/).every(isClean) && isClean(note);
export function fuseCodeSkill(
  d: GrowthData,
  id: string,
  partenaire: string,
  naming: Naming | null,
  now: Date,
): Made {
  const lang = active(d).find((s) => s.id === id),
    partner = partnerOf(d, partenaire);
  if (
    !lang ||
    lang.sujet !== "langage" ||
    lang.niveau < FUSION_LEVEL ||
    !partner ||
    d.langages.some((s) => s.sujet === "fusion" && s.cle === lang.cle)
  )
    return null;
  const def = definition(lang.cle);
  if (!def) return null;
  const code = active(d).find((s) => s.id === partenaire),
    em = activeEmergents(d).find((s) => s.id === partenaire);
  const catalogue =
    partenaire === `catalogue:${CATALOGUE.find((s) => s.n === 93)?.id}` &&
    owned(d).has(partenaire.slice(10)) &&
    !d.competences.find((s) => s.id === partenaire.slice(10))?.remplacee;
  const framework =
    code?.sujet === "framework" &&
    code.rang === "extraordinaire" &&
    FRAMEWORKS.some((f) => f.id === code.cle && f.langs.includes(lang.cle));
  const test = em?.type === "resistance" && isCheckTool(em.outil) && def.tests.includes(em.outil);
  const zone =
    em?.type === "zone" &&
    em.rang === "extraordinaire" &&
    recent(em.usages, now).length >= 3 &&
    em.signatures.some((k) => def.exts.includes(k.slice(k.lastIndexOf(":") + 1)));
  if (!framework && !test && !(catalogue && def.tests.length) && !zone) return null;
  const used = [
    ...d.langages.flatMap((s) => [s.id, ...(s.sources ?? []), s.remplacee ?? ""]),
    ...d.emergentes.flatMap((s) => [s.id, ...(s.sources ?? []), s.remplacee ?? ""]),
    ...d.historique.flatMap((h) => [...h.de, h.vers]),
  ];
  const next = `fusion:${Math.max(0, ...used.map((id) => Number(/^fusion:(\d+)$/.exec(id)?.[1] ?? 0))) + 1}`;
  const n =
    acceptNaming(naming) ??
    codeFallback({ kind: "code-fusion", id, partenaire, lignes: [], consigne: NO_PHRASE }, d);
  const outil = catalogue ? def.tests[0] : test ? em!.outil : undefined;
  const memoire = em?.memoire ? (filteredNote(em.memoire) ?? undefined) : undefined;
  const s: CodeSkill = {
    id: next,
    sujet: "fusion",
    cle: lang.cle,
    rang: "unique",
    niveau: lang.niveau,
    kanji: n.kanji,
    nom: n.nom,
    description: n.description,
    date: now.toISOString(),
    sources: [id, partenaire],
    ...(isCheckTool(outil) ? { outil } : {}),
    ...(memoire ? { memoire } : {}),
  };
  return acquire(
    {
      ...d,
      langages: [
        ...d.langages.map((x) => (x.id === id || x.id === partenaire ? { ...x, remplacee: next } : x)),
        s,
      ],
      emergentes: d.emergentes.map((x) => (x.id === partenaire ? { ...x, remplacee: next } : x)),
      competences: d.competences.map((x) =>
        `catalogue:${x.id}` === partenaire ? { ...x, remplacee: next } : x,
      ),
      historique: [
        ...d.historique,
        { date: now.toISOString(), type: "fusion", de: [id, partenaire], vers: next },
      ],
    },
    s,
    "fusion",
    now,
  );
}

const filteredNote = (note: string): string | null => {
  const kept = note
    .split(/\s[—:;]\s/)
    // Keep clean names intact; recover safe siblings from contaminated legacy lists.
    .flatMap(part => isClean(part) ? [part] : part.split(/,\s/))
    .filter(isClean)
    .join(" ; ");
  return kept && cleanNote(kept) ? kept : null;
};
const recentBeats = (w: WorkData, now: Date) =>
  w.battements.filter((b) => b.time >= now.getTime() - 14 * 86400000 && b.time <= now.getTime());
export function touchedLanguages(
  d: GrowthData,
  w: WorkData,
  projet: string,
  command: string,
  now: Date,
): string[] {
  const skills = active(d).filter((s) => s.sujet !== "framework" && known("langage", s.cle));
  const words = command
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\b[a-z]['’](?=[a-z])/g, "")
    .split(/[^a-z0-9+#]+/)
    .filter(Boolean);
  const named = skills
    .filter((s) =>
      (definition(s.cle)?.aliases ?? [s.cle])
        .concat((definition(s.cle)?.exts ?? []).map((e) => e.slice(1)))
        .some((a) => words.includes(a)),
    )
    .map((s) => s.cle);
  const top = projectLanguages(recentBeats(w, now), projet, now.getTime() - 14 * 86400000)[0];
  if (top && top.s >= 3600 && skills.some((s) => s.cle === top.family)) named.push(top.family);
  return [...new Set(named)].slice(0, 2);
}
export function languageNote(
  d: GrowthData,
  w: WorkData,
  projet: string,
  family: string,
  now: Date,
): string | null {
  const skill = active(d).find((s) => s.sujet !== "framework" && s.cle === family);
  const def = definition(family) ?? { label: labelOf(family), tests: [] };
  if (!skill || !known("langage", family)) return null;
  const beats = recentBeats(w, now);
  const deps = Object.hasOwn(w.dependances, projet) ? w.dependances[projet].noms : [];
  const testDirs = testFolders(beats, projet, family).filter(f => safeRelPath(f) && isClean(f));
  const dirs = languageFolders(beats, projet, family)
    .map((f) => f.dir)
    .filter(f => safeRelPath(f) && isClean(f) && !testDirs.includes(f))
    .slice(0, 3);
  const fws = FRAMEWORKS.filter((f) => frameworksOf(deps).includes(f.id) && f.langs.includes(family))
    .map((f) => f.label)
    .filter(isClean);
  const tests = [
    ...new Set([
      ...testDirs.slice(0, 2),
      ...def.tests.filter((t) => deps.includes(t)),
    ]),
  ];
  const parts = [
    ...(dirs.length ? [t("brain.code.folders", { list: dirs.join(", ") })] : []),
    ...(fws.length ? [t("brain.code.frameworks", { list: fws.join(", ") })] : []),
    ...(tests.length ? [t("brain.code.tests", { list: tests.join(", ") })] : []),
  ];
  const inherited = skill.sujet === "fusion" && skill.memoire ? filteredNote(skill.memoire) : null;
  const note = clip(
    `${t("brain.code.note", { language: def.label, level: String(skill.niveau) })}${parts.length ? ` — ${parts.join(" ; ")}` : ""}.${inherited ? ` ${inherited}` : ""}`,
    400,
  );
  return cleanNote(note) ? note : null;
}
export function languageMemory(
  d: GrowthData,
  w: WorkData,
  projet: string,
  command: string,
  now: Date,
): string[] {
  return touchedLanguages(d, w, projet, command, now)
    .map((f) => languageNote(d, w, projet, f, now))
    .filter((n): n is string => n !== null);
}
export function codeReminders(d: GrowthData, w: WorkData, projet: string, now: Date): CheckTool[] {
  const families = new Set(
    projectLanguages(recentBeats(w, now), projet, now.getTime() - 14 * 86400000)
      .filter((f) => f.s >= 3600)
      .map((f) => f.family),
  );
  return [
    ...new Set(
      active(d)
        .filter((s) => s.sujet === "fusion" && families.has(s.cle))
        .map((s) => s.outil)
        .filter(isCheckTool),
    ),
  ];
}
