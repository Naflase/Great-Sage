import { t, formatCount, type MessageKey } from "./i18n.js";
import { familyOf, labelOf } from "./languages.js";
import { agentLabel } from "./agents.js";
import type { TimeSummary } from "./workTime.js";
import type { CodeSkill } from "./skillTypes.js";
import { RANK_ORDER, RANK_TITLES, RAPHAEL_RANKS, type Rank } from "./ranks.js";
import { bonuses } from "./bonuses.js";
import type { Mode } from "../brain/policy.js";
import { BIRTH_IDS, CATALOGUE, birthCatalogueId, displayName, effectToCome } from "./catalogue.js";
import type { BirthSkillId } from "./onboarding.js";
import { dayKey } from "./journal.js";
import { localizedSkillEffect, localizedSkillName } from "./skillText.js";
import { opposite } from "./learning.js";
import { type SkillSheet, catalogueSheet, ownSheet } from "./skillSheet.js";
import { type Acquisition, absorbed, acquisitionOf, newlyMet, owned } from "./obtention.js";
import { type CounterKey, type Counters, EMPTY_COUNTERS, type EmergentEffect, type EmergentSkill, type SignatureData, type ToolUse } from "./skillTypes.js";

export interface JournalEntry {
  date: string;
  source: string;
  points: number;
}

export interface GrowthData {
  version: 1;
  langages: CodeSkill[];
  pointsCode: number;
  points: number;
  journal: JournalEntry[];
  compteurs: Counters;
  fichiers: string[];
  /** Earned catalogue skills and portals; `remplacee` = absorbed by an evolution or a fusion (still owned). */
  competences: Array<{ id: string; date: string; remplacee?: string }>;
  preferences: Array<{ texte: string; date: string; origine?: "voix" | "auto" }>;
  raccourcis: Record<string, string>;
  evolution: string | null;
  /** When « non » was answered to the evolution offer (spec 4b §4.1): offered again 24 h later. */
  evolutionReportee: string | null;
  /** Projects where a task succeeded (Pionnier). */
  projets: string[];
  /** Days in a row with a successful task (local days). */
  serie: { dernier: string | null; jours: number; max: number };
  historique: Array<{ date: string; type: "evolution" | "fusion"; de: string[]; vers: string }>;
  emergentes: EmergentSkill[];
  signatures: Record<string, SignatureData>;
  /** Local day of the last new emergent skill: at most one a day (spec §5). */
  derniereEmergente: string | null;
  /** Local day of the last advice given: at most one a day. */
  dernierConseil: string | null;
}

export const EMPTY_GROWTH: GrowthData = {
  version: 1, langages: [], pointsCode: 0, points: 0, journal: [], compteurs: { ...EMPTY_COUNTERS }, fichiers: [], competences: [], preferences: [], raccourcis: {},
  evolution: null, evolutionReportee: null, projets: [], serie: { dernier: null, jours: 0, max: 0 }, historique: [], emergentes: [],
  signatures: {}, derniereEmergente: null, dernierConseil: null,
};

export const POINTS = { fichier: 1, analyse: 10, execution: 25, preference: 50, competence: 100, apprentissage: 20 } as const;
export const JOURNAL_MAX = 500;
const MAX_ACQUISITION_PASSES = 12;

export const portalId = (name: string) => `portail:${name}`;
export const portalName = (name: string) => `開門 · ${name}`;

export type TaskEvent = {
  type: "task"; mode: Mode; success: boolean; files: string[];
  /** tool calls of every attempt (counters by tool) */
  tools?: ToolUse[];
  /** local time of the end of the task (time slots, days in a row) */
  at?: Date;
  projet?: string;
  attempts?: number;
  /** an attempt failed on tests, then the task succeeded */
  testsRepares?: boolean;
};
export type GrowthEvent = TaskEvent | { type: "confirmation" };

export const EVOLUTION_DELAY_MS = 24 * 60 * 60 * 1000;

/** The objective is reached and the offer is not postponed (spec 4b §4.1). */
export function evolutionOffered(d: GrowthData, objectif: number, now: Date): boolean {
  if (d.evolution || d.points < objectif) return false;
  return !d.evolutionReportee || now.getTime() - Date.parse(d.evolutionReportee) >= EVOLUTION_DELAY_MS;
}

export const evolve = (d: GrowthData, now: string): GrowthData => (d.evolution ? d : { ...d, evolution: now, evolutionReportee: null });
export const postponeEvolution = (d: GrowthData, now: string): GrowthData => ({ ...d, evolutionReportee: now });

export interface Gain {
  data: GrowthData;
  unlocked: Acquisition[];
}

const nothing = (data: GrowthData): Gain => ({ data, unlocked: [] });

function add(d: GrowthData, source: string, points: number, now: string): GrowthData {
  if (points <= 0) return d;
  const earned = Math.round(points * bonuses(d).points); // Expert, Volonté d'acier
  return { ...d, points: d.points + earned, journal: [...d.journal, { date: now, source, points: earned }].slice(-JOURNAL_MAX) };
}

/** Points for an emergent skill (core/emergent.ts), with the same bonus and journal. */
export const addPoints = add;

/** A skill's readable name for « Derniers gains » (never its internal id); undefined for an id nobody knows. */
function skillLabel(d: GrowthData, id: string): string | undefined {
  if (id.startsWith("portail:")) return portalName(id.slice("portail:".length));
  const s = CATALOGUE.find((x) => x.id === id) ?? d.emergentes.find((e) => e.id === id) ?? d.langages.find((e) => e.id === id);
  return s && displayName(s);
}

function grant(d: GrowthData, id: string, now: string): GrowthData {
  return add({ ...d, competences: [...d.competences, { id, date: now }] }, `compétence ${skillLabel(d, id) ?? id}`, POINTS.competence, now);
}

/**
 * Obtains every catalogue skill whose condition is now met, pass after pass (an evolution can follow its Courante),
 * in the order they will be announced. The evolution into Raphael stays offered, never automatic (spec 4b §4.1).
 */
function settle(d: GrowthData, _objectif: number, now: string, already: Acquisition[] = []): Gain {
  let data = d;
  const unlocked = [...already];
  for (let pass = 0; pass < MAX_ACQUISITION_PASSES; pass++) {
    const found = newlyMet(data);
    if (!found.length) break;
    for (const s of found) {
      const had = owned(data);
      data = grant(data, s.id, now);
      const from = absorbed(s).filter((id) => had.has(id)); // what it really absorbs (a Raphael condition needs one source only)
      const hidden = new Set(data.competences.filter((c) => from.includes(c.id) && !c.remplacee).map((c) => c.id));
      if (hidden.size) data = { ...data, competences: data.competences.map((c) => (hidden.has(c.id) && !c.remplacee ? { ...c, remplacee: s.id } : c)) };
      if (s.obtention.type === "evolution" || s.obtention.type === "fusion") {
        data = { ...data, historique: [...data.historique, { date: now, type: s.obtention.type, de: from, vers: s.id }] };
      }
      unlocked.push(acquisitionOf(s));
    }
  }
  return { data, unlocked };
}

/** Birth skills that exclude each other: one duration, one moment of the day (onboarding.ts awardBirthSkills). */
const BIRTH_GROUPS: ReadonlyArray<readonly BirthSkillId[]> = [
  ["eveil-eclair", "eveil-mesure", "eveil-patient"], ["aube", "plein-jour", "crepuscule", "nuit"],
];

/**
 * Gives the birth skills of the onboarding (plan 14 T2), dated `now`. Idempotent: an owned one keeps its date; only the 11 birth ids
 * are accepted (anything else, e.g. from the onboarding window, is ignored), at most one per group; no points, nothing else changes.
 */
export function grantBirthSkills(d: GrowthData, ids: readonly BirthSkillId[], now: string): GrowthData {
  if (!Array.isArray(ids)) return d;
  const has = new Set(d.competences.map((c) => c.id));
  const added: GrowthData["competences"] = [];
  for (const id of ids) {
    if (!(BIRTH_IDS as unknown[]).includes(id)) continue;
    const group = BIRTH_GROUPS.find((g) => g.includes(id)) ?? [id];
    if (group.some((x) => has.has(birthCatalogueId(x)))) continue;
    has.add(birthCatalogueId(id));
    added.push({ id: birthCatalogueId(id), date: now });
  }
  return added.length ? { ...d, competences: [...d.competences, ...added] } : d;
}

/** Start-up check (spec §3: « à chaque fin de tâche et au démarrage »). */
export const settleNow = (d: GrowthData, objectif: number, now: string): Gain => settle(d, objectif, now);

const TOOL_COUNTERS: Record<string, CounterKey> = {
  Read: "lectures", Grep: "recherchesCode", Glob: "recherchesCode", Bash: "commandes", WebFetch: "pagesWeb", WebSearch: "recherchesWeb",
};
const WRITE_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);

function taskCounters(c: Counters, e: TaskEvent): Counters {
  const next: Counters = { ...c, taches: c.taches + 1, analyses: c.analyses + (e.mode === "analyse" ? 1 : 0),
    executions: c.executions + (e.mode === "execution" ? 1 : 0) };
  const written = new Set<string>();
  for (const t of e.tools ?? []) {
    const k = Object.hasOwn(TOOL_COUNTERS, t.tool) ? TOOL_COUNTERS[t.tool] : undefined;
    if (k) next[k]++;
    const file = t.target ?? t.detail;
    if (WRITE_TOOLS.has(t.tool) && file) written.add(file);
  }
  next.fichiersModifies += written.size; // a file edited twice in a task is one file
  const h = e.at?.getHours(); // time slots only when the caller gives the local time (the orchestrator always does)
  if (h !== undefined && h >= 5 && h < 8) next.tachesAube++;
  if (h !== undefined && h < 5) next.tachesNuit++;
  if ((e.attempts ?? 1) > 1) next.reprisesReussies++;
  if (e.testsRepares) next.testsRougesVerts++;
  return next;
}

function streak(s: GrowthData["serie"], at: Date): GrowthData["serie"] {
  const day = dayKey(at);
  if (s.dernier === day) return s;
  const before = new Date(at);
  before.setDate(before.getDate() - 1);
  const jours = s.dernier === dayKey(before) ? s.jours + 1 : 1;
  return { dernier: day, jours, max: Math.max(s.max, jours) };
}

export function record(d: GrowthData, e: GrowthEvent, objectif: number, now: string): Gain {
  if (e.type === "confirmation") {
    return settle({ ...d, compteurs: { ...d.compteurs, confirmations: d.compteurs.confirmations + 1 } }, objectif, now);
  }
  if (!e.success) return nothing(d); // a failed or partial task teaches nothing
  const known = new Set(d.fichiers);
  const fresh = [...new Set(e.files)].filter((f) => !known.has(f));
  let data: GrowthData = {
    ...d, fichiers: [...d.fichiers, ...fresh], compteurs: taskCounters(d.compteurs, e), serie: e.at ? streak(d.serie, e.at) : d.serie,
    projets: e.projet && !d.projets.includes(e.projet) ? [...d.projets, e.projet] : d.projets,
  };
  data = add(data, "fichiers", fresh.length * POINTS.fichier, now);
  data = add(data, e.mode, e.mode === "analyse" ? POINTS.analyse : POINTS.execution, now);
  return settle(data, objectif, now);
}

/** One more of a counter kept outside tasks (menu opened, time asked, backup…), then the catalogue is checked. */
export function count(d: GrowthData, key: CounterKey, n: number, objectif: number, now: string): Gain {
  if (!(n > 0)) return nothing(d);
  return settle({ ...d, compteurs: { ...d.compteurs, [key]: d.compteurs[key] + n } }, objectif, now);
}

const key = (t: string) =>
  t.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export function learn(d: GrowthData, texte: string, objectif: number, now: string): Gain & { added: boolean } {
  const t = texte.trim().replace(/[.!]+$/, "");
  if (!t || d.preferences.some((p) => key(p.texte) === key(t))) return { ...nothing(d), added: false };
  const kept = d.preferences.filter((p) => !opposite(p.texte, t)); // dictating the opposite replaces the older fact
  const data = add({ ...d, preferences: [...kept, { texte: t, date: now }] }, "préférence", POINTS.preference, now);
  return { ...settle(data, objectif, now), added: true };
}

/** A fact Claude noticed by itself (spec mémoire §4): marked "auto", worth less than a dictated one. */
export function learnAuto(d: GrowthData, texte: string, objectif: number, now: string): Gain & { added: boolean } {
  const t = texte.trim().replace(/[.!]+$/, "");
  if (!t || d.preferences.some((p) => key(p.texte) === key(t))) return { ...nothing(d), added: false };
  const data = add({ ...d, preferences: [...d.preferences, { texte: t, date: now, origine: "auto" as const }] },
    "apprentissage", POINTS.apprentissage, now);
  return { ...settle(data, objectif, now), added: true };
}

export function reward(d: GrowthData, source: string, points: number, objectif: number, now: string): Gain {
  return settle(add(d, source, points, now), objectif, now);
}

/** Only newly observed ten-minute units earn points; repeated batches never reward twice. */
export function codePoints(d: GrowthData, totalSeconds: number, objectif: number, now: string): Gain {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return nothing(d);
  const units = Math.floor(totalSeconds / 600);
  if (units <= d.pointsCode) return nothing(d);
  return reward({ ...d, pointsCode: units }, "temps de code", units - d.pointsCode, objectif, now);
}

/** Removes the preference sharing the most words (3+ letters) with `texte`; points are kept. */
export function forget(d: GrowthData, texte: string): { data: GrowthData; removed: string | null } {
  const words = new Set(key(texte).split(" ").filter((w) => w.length >= 3));
  let best = -1;
  let score = 0;
  d.preferences.forEach((p, i) => {
    const s = key(p.texte).split(" ").filter((w) => words.has(w)).length;
    if (s > score) [best, score] = [i, s];
  });
  if (best < 0) return { data: d, removed: null };
  return { data: { ...d, preferences: d.preferences.filter((_, i) => i !== best) }, removed: d.preferences[best].texte };
}

export function addShortcut(d: GrowthData, name: string, target: string, objectif: number, now: string): Gain & { added: boolean } {
  if (d.raccourcis[name] === target) return { ...nothing(d), added: false };
  const fresh = !Object.hasOwn(d.raccourcis, name);
  let data: GrowthData = { ...d, raccourcis: { ...d.raccourcis, [name]: target },
    compteurs: fresh ? { ...d.compteurs, raccourcisAjoutes: d.compteurs.raccourcisAjoutes + 1 } : d.compteurs };
  const id = portalId(name);
  const extra: Acquisition[] = [];
  if (!data.competences.some((c) => c.id === id)) {
    data = grant(data, id, now);
    extra.push({ id, nom: portalName(name), rang: "courante", motif: "acquisition", aVenir: false });
  }
  return { ...settle(data, objectif, now, extra), added: true };
}

/** One owned skill as Croissance shows it (spec §6): kanji, name, effect, date; never renamed nor removed. `fiche`: its sheet (core/skillSheet.ts). */
export interface SkillCard { niveau?: number; id: string; kanji: string; nom: string; effet: string; date: string | null; emergente: boolean; aVenir: boolean; fiche: SkillSheet }
export interface RankGroup { rang: Rank; titre: string; skills: SkillCard[] }

export interface CodeView {
  semaine: number;
  total: number;
  langages: Array<{ cle: string; label: string; semaine: number; total: number; niveau: number | null;
    agentsTotal: number; agents: Array<{ outil: string; label: string; total: number }> }>;
}

export interface GrowthView {
  code: CodeView | null;
  points: number;
  objectif: number;
  ratio: number;
  /** 0–3 by ratio (25 / 50 / 75 %), 4 once evolved. */
  stage: 0 | 1 | 2 | 3 | 4;
  evolved: boolean;
  /** the objective is reached and the Sage has not evolved yet: he can offer it */
  available: boolean;
  /** Owned skills by rank, from the Origine down; absorbed ones are hidden (they stay in the history). Nothing of what is coming. */
  rangs: RankGroup[];
  preferences: string[];
  /** Last 10 gains, newest first. */
  journal: JournalEntry[];
}

const EMERGENT_EFFECTS: Record<EmergentEffect, string> = { get raccourci() { return t("growth.voiceShortcut"); }, get memoire() { return t("growth.targetedMemory"); }, get conseil() { return t("growth.advice"); }, get rappel() { return t("growth.claudeReminder"); } };

function cards(d: GrowthData): Array<SkillCard & { rang: Rank }> {
  const has = owned(d);
  const stored = new Map(d.competences.map((c) => [c.id, c]));
  const out: Array<SkillCard & { rang: Rank }> = [];
  for (const s of CATALOGUE) {
    if (!has.has(s.id) || stored.get(s.id)?.remplacee) continue;
    if (s.id === "grand-sage" && d.evolution) continue; // the Grand Sage became Raphael
    if (RAPHAEL_RANKS.has(s.rang) && !d.evolution) continue; // nothing of what is coming, whatever the data says
    const aVenir = effectToCome(s.effet);
    const texte = localizedSkillEffect(s.id, s.effet.texte) || t("growth.title");
    out.push({ id: s.id, kanji: s.kanji, nom: s.id === "grand-sage" ? t("app.name") : localizedSkillName(s.id, s.nom), rang: s.rang, date: stored.get(s.id)?.date || (s.id === "raphael" ? d.evolution : null),
      emergente: false, aVenir, effet: aVenir ? t("growth.futureEffect", { text: texte }) : texte, fiche: catalogueSheet(s, d, has) });
  }
  for (const c of d.competences.filter((x) => x.id.startsWith("portail:") && !x.remplacee)) {
    const name = c.id.slice("portail:".length);
    const effet = t("growth.shortcut", { name: name });
    out.push({ id: c.id, kanji: "開門", nom: name, rang: "courante", date: c.date || null, emergente: false, aVenir: false, effet,
      fiche: ownSheet("other", effet, t("ui.growth.sheet.portal")) });
  }
  for (const e of d.emergentes.filter((x) => !x.remplacee)) {
    const effets = e.effets.map((k) => (k === "raccourci" && e.phrase ? t("growth.spokenShortcut", { phrase: e.phrase }) : EMERGENT_EFFECTS[k])).join(", ");
    out.push({ id: e.id, kanji: e.kanji, nom: e.nom, rang: e.rang, date: e.date || null, emergente: true, aVenir: false, effet: effets || t("growth.title"),
      fiche: ownSheet("emergent", effets, e.description || t("ui.growth.sheet.emergentBorn")) });
  }
  for (const s of d.langages.filter(x => !x.remplacee)) {
    const effet = t("growth.codeEffect", { reminder: s.outil ? t("growth.codeReminder") : "", level: formatCount(s.niveau) });
    out.push({ id: s.id, kanji: s.kanji, nom: s.id === "grand-sage" ? t("app.name") : s.nom, rang: s.rang, date: s.date || null, emergente: false, aVenir: false,
      niveau: s.niveau, effet, fiche: ownSheet("other", effet, s.description || t("ui.growth.sheet.code")) });
  }
  return out;
}

function codeView(d: GrowthData, code?: TimeSummary): CodeView | null {
  if (!code || code.total <= 0) return null;
  const families = new Map<string, { total: number; semaine: number; agents: Record<string, number> }>();
  for (const [id, time] of Object.entries(code.langages)) {
    const family = familyOf(id);
    if (family === null) continue;
    const prev = families.get(family) ?? { total: 0, semaine: 0, agents: {} };
    const agents = { ...prev.agents };
    for (const [tool, s] of Object.entries(time.agents ?? {})) agents[tool] = (Object.hasOwn(agents, tool) ? agents[tool] : 0) + s;
    families.set(family, { total: prev.total + time.total, semaine: prev.semaine + time.semaine, agents });
  }
  return { total: code.total, semaine: code.semaine,
    langages: [...families].filter(([, t]) => t.total >= 60).sort((a, b) => b[1].total - a[1].total || a[0].localeCompare(b[0])).slice(0, 8)
      .map(([cle, t]) => {
        const agents = Object.entries(t.agents).filter(([, s]) => s >= 60).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
          .map(([outil, total]) => ({ outil, label: agentLabel(outil), total }));
        return { cle, label: labelOf(cle), total: t.total, semaine: t.semaine, agentsTotal: agents.reduce((s, a) => s + a.total, 0), agents,
          niveau: d.langages.find((s) => !s.remplacee && s.sujet !== "framework" && s.cle === cle)?.niveau ?? null };
      }) };
}

/** Gains stored before the readable names (« compétence em:1 ») are shown with the skill's name. */
const readable = (d: GrowthData) => (j: JournalEntry): JournalEntry => {
  const id = /^compétence (.+)$/.exec(j.source)?.[1];
  const label = id === undefined ? undefined : skillLabel(d, id);
  if (id !== undefined) return { ...j, source: t("growth.skillSource", { name: label ?? id }) };
  const sources: Record<string, MessageKey> = {
    fichiers: "growth.source.files", analyse: "growth.source.analysis", execution: "growth.source.execution",
    "préférence": "growth.source.preference", apprentissage: "growth.source.learning",
    "leçon": "growth.source.lesson", "temps de code": "growth.source.codeTime",
  };
  return Object.hasOwn(sources, j.source) ? { ...j, source: t(sources[j.source]) } : j;
};

export function growthView(d: GrowthData, objectif: number, code?: TimeSummary): GrowthView {
  const ratio = Math.min(1, d.points / objectif);
  const evolved = d.evolution !== null;
  const stage = evolved ? 4 : ratio >= 0.75 ? 3 : ratio >= 0.5 ? 2 : ratio >= 0.25 ? 1 : 0;
  const all = cards(d);
  const rangs = RANK_ORDER.map((rang) => ({ rang, titre: RANK_TITLES[rang],
    skills: all.filter((c) => c.rang === rang).sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "")).map(({ rang: _r, ...card }) => card) }))
    .filter((g) => g.skills.length);
  return {
    code: codeView(d, code), points: d.points, objectif, ratio, stage, evolved, available: !evolved && d.points >= objectif, rangs,
    preferences: d.preferences.map((p) => p.texte), journal: d.journal.slice(-10).reverse().map(readable(d)),
  };
}
