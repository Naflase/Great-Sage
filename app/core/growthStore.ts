import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { EMPTY_GROWTH, type GrowthData } from "./growth.js";
import { bonuses } from "./bonuses.js";
import { capFacts } from "./memoryLimits.js";
import { isClean } from "./emergent.js";
import { looksSecret } from "./learning.js";
import { COUNTER_KEYS, type Counters, type CodeSkill, EMPTY_COUNTERS, type EmergentEffect, type EmergentSkill, type SignatureData, type SignatureType,
  type Tranche, isCheckTool } from "./skillTypes.js";

// Same rule as settings.json shortcuts: only an https site or an app name.
const SAFE_TARGET = /^https:\/\/\S+$|^app:[\w .-]+$/;
const list = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const strings = (v: unknown): string[] => list<unknown>(v).filter((x): x is string => typeof x === "string");
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null);
const whole = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null);
/** A stored text is kept only if it is a short string without anything that looks like a secret. */
const text = (v: unknown, max: number): string | undefined =>
  typeof v === "string" && v.trim() !== "" && v.length <= max && !looksSecret(v) ? v : undefined;
const RANGS = new Set(["courante", "extraordinaire", "unique", "resistance"]);
const TYPES = new Set(["action", "zone", "moment", "resistance", "alternance"]);
const EFFETS = new Set(["raccourci", "memoire", "conseil", "rappel"]);
const TRANCHES = new Set(["nuit", "matin", "apresmidi", "soir"]);

function counters(v: unknown): Counters {
  const r = obj(v) ?? {};
  const c = { ...EMPTY_COUNTERS };
  for (const k of COUNTER_KEYS) c[k] = whole(r[k]) ?? 0;
  return c;
}

function serie(v: unknown): GrowthData["serie"] {
  const r = obj(v);
  return r ? { dernier: typeof r.dernier === "string" ? r.dernier : null, jours: whole(r.jours) ?? 0, max: whole(r.max) ?? 0 }
    : { dernier: null, jours: 0, max: 0 };
}

function competences(v: unknown): GrowthData["competences"] {
  return list<unknown>(v).flatMap((x) => {
    const r = obj(x);
    // a skill with a broken date is still owned: dropping it would announce it again
    if (!r || typeof r.id !== "string" || r.id === "") return [];
    return [{ id: r.id, date: typeof r.date === "string" ? r.date : "", ...(typeof r.remplacee === "string" ? { remplacee: r.remplacee } : {}) }];
  });
}

function historique(v: unknown): GrowthData["historique"] {
  return list<unknown>(v).flatMap((x) => {
    const r = obj(x);
    if (!r || typeof r.date !== "string" || (r.type !== "evolution" && r.type !== "fusion") || typeof r.vers !== "string") return [];
    return [{ date: r.date, type: r.type, de: strings(r.de), vers: r.vers }];
  });
}

const tranche = (v: unknown) => (TRANCHES.has(String(v)) ? { tranche: v as Tranche } : {});
const weekend = (v: unknown) => (typeof v === "boolean" ? { weekend: v } : {});

function emergent(v: unknown): EmergentSkill | null {
  const r = obj(v);
  if (!r) return null;
  const kanji = text(r.kanji, 12), nom = text(r.nom, 40), signatures = strings(r.signatures);
  if (typeof r.id !== "string" || !/^em:\d+$/.test(r.id) || !kanji || !nom || !RANGS.has(String(r.rang)) || !TYPES.has(String(r.type))
    || typeof r.projet !== "string" || typeof r.date !== "string" || !signatures.length) return null;
  const phrase = text(r.phrase, 60), commande = text(r.commande, 200), memoire = text(r.memoire, 600), conseil = text(r.conseil, 200);
  const motsCles = strings(r.motsCles), sources = strings(r.sources);
  const outil = isCheckTool(r.outil) ? r.outil : undefined; // a reminder only ever names a check of the closed list
  // an effect whose data was dropped (a secret, a broken file, a check outside the list) is dropped too
  const effets = strings(r.effets).filter((x): x is EmergentEffect => EFFETS.has(x))
    .filter((x) => (x === "raccourci" ? Boolean(phrase && commande) : x === "memoire" ? Boolean(memoire) : x === "rappel" ? Boolean(outil)
      : Boolean(conseil)));
  return {
    id: r.id, rang: r.rang as EmergentSkill["rang"], kanji, nom, description: text(r.description, 160) ?? "", type: r.type as SignatureType,
    effets, signatures, projet: r.projet, date: r.date, fois: whole(r.fois) ?? 0, usages: strings(r.usages),
    ...(sources.length ? { sources } : {}), ...(typeof r.remplacee === "string" ? { remplacee: r.remplacee } : {}),
    ...(phrase ? { phrase } : {}), ...(commande ? { commande } : {}), ...(memoire ? { memoire } : {}),
    ...(motsCles.length ? { motsCles } : {}), ...(conseil ? { conseil } : {}), ...(outil ? { outil } : {}), ...tranche(r.tranche),
    ...weekend(r.weekend),
  };
}

/** Code skills loaded from a hand-edited progression must not become permissions or executable checks. */
function codeSkills(v: unknown): CodeSkill[] {
  const seen = new Set<string>();
  return list<unknown>(v).flatMap(x => {
    const r = obj(x);
    if (!r || typeof r.id !== "string" || !/^(?:(?:langage|framework):[a-z0-9+#._-]{1,32}|fusion:\d+)$/.test(r.id) || seen.has(r.id)) return [];
    if (!["langage", "framework", "fusion"].includes(String(r.sujet)) || !r.id.startsWith(`${r.sujet}:`)
      || typeof r.cle !== "string" || !/^[a-z0-9][a-z0-9+#._-]{0,31}$/.test(r.cle) || !isClean(r.cle)
      || !["courante", "extraordinaire", "unique"].includes(String(r.rang))
      || !Number.isSafeInteger(r.niveau) || (r.niveau as number) < 1) return [];
    const kanji = text(r.kanji, 12), nom = text(r.nom, 40);
    if (!kanji || !nom || !isClean(nom)) return [];
    const description = text(r.description, 160), memoire = text(r.memoire, 600);
    const sources = strings(r.sources).filter(isClean);
    seen.add(r.id);
    return [{ id: r.id, sujet: r.sujet as CodeSkill["sujet"], cle: r.cle, rang: r.rang as CodeSkill["rang"], niveau: r.niveau as number,
      kanji, nom, description: description && isClean(description) ? description : "", date: typeof r.date === "string" ? r.date : "",
      ...(sources.length ? { sources } : {}), ...(typeof r.remplacee === "string" ? { remplacee: r.remplacee } : {}),
      ...(isCheckTool(r.outil) ? { outil: r.outil } : {}), ...(memoire && isClean(memoire) ? { memoire } : {}) }];
  });
}

function signatures(v: unknown): Record<string, SignatureData> {
  const entries: Array<[string, SignatureData]> = [];
  for (const [key, x] of Object.entries(obj(v) ?? {})) {
    const r = obj(x);
    if (!r || !TYPES.has(String(r.type)) || typeof r.projet !== "string" || typeof r.libelle !== "string" || looksSecret(r.libelle)) continue;
    const dates = strings(r.dates);
    if (!dates.length) continue;
    const clean = (k: string) => strings(r[k]).filter((s) => !looksSecret(s));
    const commande = text(r.commande, 200), outil = isCheckTool(r.outil) ? r.outil : undefined;
    const fichiers = clean("fichiers"), commandes = clean("commandes"), motsCles = clean("motsCles");
    const dossier = text(r.dossier, 200);
    const testsDans = strings(r.testsDans).filter(isClean).slice(0, 3);
    const battus = [...new Set(strings(r.battus).filter(s => /^\d{4}-\d{2}-\d{2}$/.test(s)))].slice(-14);
    entries.push([key, { ...(dossier && isClean(dossier) ? { dossier } : {}), ...(testsDans.length ? { testsDans } : {}), ...(battus.length ? { battus } : {}), type: r.type as SignatureType, projet: r.projet, dates, libelle: r.libelle,
      ...(commande ? { commande } : {}), ...(fichiers.length ? { fichiers } : {}), ...(commandes.length ? { commandes } : {}),
      ...(motsCles.length ? { motsCles } : {}), ...tranche(r.tranche), ...weekend(r.weekend), ...(outil ? { outil } : {}) }]);
  }
  return Object.fromEntries(entries); // own properties only: a « __proto__ » key cannot change the prototype
}

function coerce(raw: unknown): GrowthData | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, any>;
  if (r.version !== 1 || typeof r.points !== "number") return null;
  const raccourcis = r.raccourcis && typeof r.raccourcis === "object"
    ? Object.fromEntries(Object.entries(r.raccourcis).filter((e): e is [string, string] => typeof e[1] === "string" && SAFE_TARGET.test(e[1])))
    : {};
  return {
    ...EMPTY_GROWTH, points: r.points, journal: list(r.journal), compteurs: counters(r.compteurs),
    fichiers: list(r.fichiers), competences: competences(r.competences), preferences: list<unknown>(r.preferences).flatMap((p) => {
      const v = obj(p);
      if (!v || typeof v.texte !== "string" || typeof v.date !== "string" || looksSecret(v.texte)) return [];
      return [{ texte: v.texte, date: v.date, ...(v.origine === "auto" || v.origine === "voix" ? { origine: v.origine } : {}) }];
    }), raccourcis,
    evolution: typeof r.evolution === "string" ? r.evolution : null,
    evolutionReportee: typeof r.evolutionReportee === "string" && !Number.isNaN(Date.parse(r.evolutionReportee)) ? r.evolutionReportee : null,
    projets: strings(r.projets), serie: serie(r.serie), historique: historique(r.historique),
    emergentes: list<unknown>(r.emergentes).map(emergent).filter((e): e is EmergentSkill => e !== null),
    signatures: signatures(r.signatures),
    langages: codeSkills(r.langages), pointsCode: Number.isSafeInteger(r.pointsCode) && r.pointsCode >= 0 ? r.pointsCode : 0,
    derniereEmergente: typeof r.derniereEmergente === "string" ? r.derniereEmergente : null,
    dernierConseil: typeof r.dernierConseil === "string" ? r.dernierConseil : null,
  };
}

/** Never deletes anything: an unreadable file is renamed aside and a fresh progression starts. */
export function loadGrowth(path: string, now: Date = new Date()): { data: GrowthData; warning: string | null } {
  if (!existsSync(path)) return { data: structuredClone(EMPTY_GROWTH), warning: null };
  try {
    const data = coerce(JSON.parse(readFileSync(path, "utf8")));
    if (data) return { data: capFacts(data, bonuses(data).faits), warning: null };
  } catch {
    // unreadable JSON: handled below
  }
  const aside = `${path}.corrompu-${now.toISOString().replace(/[:.]/g, "-")}`;
  try {
    renameSync(path, aside);
  } catch { // read-only data folder: start empty, the damaged file is left as it is
    return { data: structuredClone(EMPTY_GROWTH), warning: `Progression illisible ; impossible de le mettre de côté (dossier en lecture seule) : ${basename(path)} est laissé tel quel.` };
  }
  return { data: structuredClone(EMPTY_GROWTH), warning: `Progression illisible, mise de côté dans ${basename(aside)}.` };
}

/** Temporary file then rename, so an interruption never leaves a half-written progression. */
export function saveGrowth(path: string, data: GrowthData): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n");
  renameSync(tmp, path);
}
