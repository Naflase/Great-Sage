import type { Mode } from "../brain/policy.js";
import { opposite } from "./learning.js";

export interface JournalEntry {
  date: string;
  source: string;
  points: number;
}

export interface GrowthData {
  version: 1;
  points: number;
  journal: JournalEntry[];
  compteurs: { analyses: number; executions: number; confirmations: number; taches: number };
  fichiers: string[];
  competences: Array<{ id: string; date: string }>;
  preferences: Array<{ texte: string; date: string; origine?: "voix" | "auto" }>;
  raccourcis: Record<string, string>;
  evolution: string | null;
  /** When « non » was answered to the evolution offer (spec 4b §4.1): offered again 24 h later. */
  evolutionReportee: string | null;
}

export const EMPTY_GROWTH: GrowthData = {
  version: 1, points: 0, journal: [], compteurs: { analyses: 0, executions: 0, confirmations: 0, taches: 0 },
  fichiers: [], competences: [], preferences: [], raccourcis: {}, evolution: null, evolutionReportee: null,
};

export const POINTS = { fichier: 1, analyse: 10, execution: 25, preference: 50, competence: 100, apprentissage: 20 } as const;
export const JOURNAL_MAX = 500;

export interface SkillDef {
  id: string;
  nom: string;
  condition: string;
  met(d: GrowthData): boolean;
}

export const SKILLS: SkillDef[] = [
  { id: "analyste", nom: "解析者 · Analyste", condition: "10 analyses réussies", met: (d) => d.compteurs.analyses >= 10 },
  { id: "executant", nom: "実行者 · Exécutant", condition: "10 exécutions réussies", met: (d) => d.compteurs.executions >= 10 },
  { id: "prudence", nom: "慎重 · Prudence", condition: "10 confirmations répondues", met: (d) => d.compteurs.confirmations >= 10 },
  { id: "memoire", nom: "記憶者 · Mémoire", condition: "5 préférences apprises", met: (d) => d.preferences.length >= 5 },
  { id: "explorateur", nom: "探索者 · Explorateur", condition: "1 000 fichiers différents lus", met: (d) => d.fichiers.length >= 1000 },
  { id: "maitrise", nom: "熟練 · Maîtrise", condition: "100 tâches réussies", met: (d) => d.compteurs.taches >= 100 },
];

export const portalId = (name: string) => `portail:${name}`;
export const portalName = (name: string) => `開門 · ${name}`;

export type GrowthEvent = { type: "task"; mode: Mode; success: boolean; files: string[] } | { type: "confirmation" };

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
  unlocked: Array<{ id: string; nom: string }>;
}

const nothing = (data: GrowthData): Gain => ({ data, unlocked: [] });

function add(d: GrowthData, source: string, points: number, now: string): GrowthData {
  if (points <= 0) return d;
  return { ...d, points: d.points + points, journal: [...d.journal, { date: now, source, points }].slice(-JOURNAL_MAX) };
}

function grant(d: GrowthData, id: string, now: string): GrowthData {
  return add({ ...d, competences: [...d.competences, { id, date: now }] }, `compétence ${id}`, POINTS.competence, now);
}

/** Unlocks every skill whose condition is now met; the evolution itself is offered, never automatic (spec 4b §4.1). */
function settle(d: GrowthData, objectif: number, now: string, already: Gain["unlocked"] = []): Gain {
  let data = d;
  const unlocked = [...already];
  for (const s of SKILLS) {
    if (!data.competences.some((c) => c.id === s.id) && s.met(data)) {
      data = grant(data, s.id, now);
      unlocked.push({ id: s.id, nom: s.nom });
    }
  }
  return { data, unlocked };
}

export function record(d: GrowthData, e: GrowthEvent, objectif: number, now: string): Gain {
  if (e.type === "confirmation") {
    return settle({ ...d, compteurs: { ...d.compteurs, confirmations: d.compteurs.confirmations + 1 } }, objectif, now);
  }
  if (!e.success) return nothing(d); // a failed or partial task teaches nothing
  const known = new Set(d.fichiers);
  const fresh = [...new Set(e.files)].filter((f) => !known.has(f));
  const c = d.compteurs;
  let data: GrowthData = {
    ...d, fichiers: [...d.fichiers, ...fresh],
    compteurs: { ...c, taches: c.taches + 1, analyses: c.analyses + (e.mode === "analyse" ? 1 : 0),
      executions: c.executions + (e.mode === "execution" ? 1 : 0) },
  };
  data = add(data, "fichiers", fresh.length * POINTS.fichier, now);
  data = add(data, e.mode, e.mode === "analyse" ? POINTS.analyse : POINTS.execution, now);
  return settle(data, objectif, now);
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
  let data: GrowthData = { ...d, raccourcis: { ...d.raccourcis, [name]: target } };
  const id = portalId(name);
  const extra: Gain["unlocked"] = [];
  if (!data.competences.some((c) => c.id === id)) {
    data = grant(data, id, now);
    extra.push({ id, nom: portalName(name) });
  }
  return { ...settle(data, objectif, now, extra), added: true };
}

export interface SkillStatus {
  id: string;
  nom: string;
  condition: string;
  acquise: boolean;
}

export interface GrowthView {
  points: number;
  objectif: number;
  ratio: number;
  /** 0–3 by ratio (25 / 50 / 75 %), 4 once evolved. */
  stage: 0 | 1 | 2 | 3 | 4;
  evolved: boolean;
  /** the objective is reached and the Sage has not evolved yet: he can offer it */
  available: boolean;
  skills: SkillStatus[];
  preferences: string[];
  /** Last 10 gains, newest first. */
  journal: JournalEntry[];
}

export function growthView(d: GrowthData, objectif: number): GrowthView {
  const ratio = Math.min(1, d.points / objectif);
  const evolved = d.evolution !== null;
  const stage = evolved ? 4 : ratio >= 0.75 ? 3 : ratio >= 0.5 ? 2 : ratio >= 0.25 ? 1 : 0;
  const has = new Set(d.competences.map((c) => c.id));
  const usage = SKILLS.map((s) => ({ id: s.id, nom: s.nom, condition: s.condition, acquise: has.has(s.id) }));
  const portals = d.competences.filter((c) => c.id.startsWith("portail:"))
    .map((c) => ({ id: c.id, nom: portalName(c.id.slice("portail:".length)), condition: "raccourci ajouté", acquise: true }));
  return {
    points: d.points, objectif, ratio, stage, evolved, available: !evolved && d.points >= objectif, skills: [...usage, ...portals],
    preferences: d.preferences.map((p) => p.texte), journal: d.journal.slice(-10).reverse(),
  };
}
