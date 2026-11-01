import { renameSync, rmSync } from "node:fs";
import { readProtected, writeProtected } from "./protectedStore.js";
import { dataCodec, encryptedCopies, makeCodec, setDataCodec, type DataCodec } from "./secureFile.js";
import { cleanAnimation, cleanRoadmap } from "./learnProtocol.js";
import { fingerprint } from "./learnExtract.js";
import { cleanNotionId, cleanShort } from "./untrusted.js";
import { CACHE_ENTRY_MAX_CHARS, CACHE_MAX, CACHE_TTL_DAYS, GOAL_MAX, NOTIONS_MAX, PLUS_TARD_MAX, PROJECTS_MAX, SHOW_CODE_MAX_LINES, LINE_MAX_CHARS, type Animation, type Language, type Niveau, type NotionEtat, type ProjectMode, type Roadmap } from "./learnTypes.js";
import type { Strike } from "./tasks.js";

export interface NotionState { etat: NotionEtat; vue: string | null; revoir: string | null }
export interface LearnProject {
  mode: ProjectMode | null; annonce: string | null; plusTard: number; dernierPlusTard: string | null;
  objectifDemande: string | null; niveau: Niveau | null; feuille: Roadmap | null;
  notions: Record<string, NotionState>; rayures: Strike[]; refusees: string[];
  /** « Oui pour tout »: the Sage reads a file it asks for in this project without asking again (revocable). */
  lireTout?: true;
}
export interface LearnData { version: 1; projets: Record<string, LearnProject>; revue: { jour: string | null } }
export interface CacheEntry { animation: Animation; vu: string; code: string[] | null; lignes: number }
export interface ExplainCache { version: 1; entrees: Record<string, CacheEntry> }
export const EMPTY_LEARN: LearnData = { version: 1, projets: {}, revue: { jour: null } };
export const EMPTY_CACHE: ExplainCache = { version: 1, entrees: {} };
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const array = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
const safeKey = (v: string) => v.length > 0 && v.length <= 4096 && !(v in Object.prototype) && !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(v);
const stepId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(v) && !(v in Object.prototype);
/** A refused step: its id, or `${id}|${commit hash}` (strikesFrom never strikes it again with that commit). */
const refused = (v: unknown): v is string => {
  if (typeof v !== "string") return false;
  const [id, commit, ...rest] = v.split("|");
  return rest.length === 0 && stepId(id) && (commit === undefined || /^[0-9a-f]{7,40}$/.test(commit));
};
const iso = (v: unknown): string | null => typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(v) && Number.isFinite(Date.parse(v)) ? v : null;
const day = (v: unknown): string | null => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v ? v : null;

function project(raw: Record<string, unknown>): LearnProject {
  const notions: Record<string, NotionState> = {};
  for (const [key, v] of Object.entries(object(raw.notions) ? raw.notions : {})) {
    const id = cleanNotionId(key);
    if (!id || !object(v) || !["vue", "a_revoir", "pas_vue"].includes(String(v.etat))) continue;
    notions[id] = { etat: v.etat as NotionEtat, vue: iso(v.vue), revoir: iso(v.revoir) };
    if (Object.keys(notions).length >= NOTIONS_MAX) break;
  }
  const rayures: Strike[] = [];
  for (const v of array(raw.rayures)) {
    if (!object(v) || !stepId(v.id) || typeof v.commit !== "string" || !/^[A-Za-z0-9]{1,128}$/.test(v.commit) || !iso(v.at) || typeof v.auto !== "boolean") continue;
    rayures.push({ id: v.id, commit: v.commit, at: v.at as string, auto: v.auto });
  }
  return {
    mode: raw.mode === "apprendre" || raw.mode === "direct" || raw.mode === "non" ? raw.mode : null,
    annonce: iso(raw.annonce), plusTard: typeof raw.plusTard === "number" && Number.isSafeInteger(raw.plusTard) ? Math.max(0, Math.min(PLUS_TARD_MAX, raw.plusTard)) : 0,
    dernierPlusTard: day(raw.dernierPlusTard) ?? iso(raw.dernierPlusTard), objectifDemande: cleanShort(raw.objectifDemande, GOAL_MAX),
    niveau: raw.niveau === "debutant" || raw.niveau === "intermediaire" ? raw.niveau : null,
    feuille: cleanRoadmap(raw.feuille, 1), notions, rayures: rayures.slice(-200), refusees: [...new Set(array(raw.refusees).filter(refused))].slice(-200),
    ...(raw.lireTout === true ? { lireTout: true as const } : {}),
  };
}
function cleanLearn(raw: unknown): LearnData | null {
  if (!object(raw) || raw.version !== 1) return null;
  const projets = Object.entries(object(raw.projets) ? raw.projets : {}).filter(([k, v]) => safeKey(k) && object(v))
    .map(([k, v]) => [k, project(v as Record<string, unknown>)] as const)
    .sort((a, b) => (Date.parse(b[1].annonce ?? "") || 0) - (Date.parse(a[1].annonce ?? "") || 0)).slice(0, PROJECTS_MAX);
  return { version: 1, projets: Object.fromEntries(projets), revue: { jour: day(object(raw.revue) ? raw.revue.jour : null) } };
}
function cleanEntry(raw: unknown): CacheEntry | null {
  if (!object(raw) || !object(raw.animation) || !iso(raw.vu) || JSON.stringify(raw).length > CACHE_ENTRY_MAX_CHARS) return null;
  const { cle, empreinte } = raw.animation;
  if (typeof cle !== "string" || typeof empreinte !== "string" || typeof raw.lignes !== "number") return null;
  const animation = cleanAnimation(raw.animation, { cle, empreinte, lignes: raw.lignes });
  if (!animation) return null;
  const code = Array.isArray(raw.code) && raw.code.length <= SHOW_CODE_MAX_LINES && raw.code.every(v => typeof v === "string" && v.length <= LINE_MAX_CHARS)
    ? raw.code as string[] : null;
  return { animation, vu: raw.vu as string, code, lignes: raw.lignes };
}
const fresh = (e: CacheEntry, now: Date) => now.getTime() - Date.parse(e.vu) < CACHE_TTL_DAYS * 86400000;
function cleanCache(raw: unknown, now = new Date()): ExplainCache | null {
  if (!object(raw) || raw.version !== 1) return null;
  const entries: [string, CacheEntry][] = [];
  for (const [k, v] of Object.entries(object(raw.entrees) ? raw.entrees : {})) {
    if (!safeKey(k)) continue;
    const e = cleanEntry(v);
    if (e && fresh(e, now)) entries.push([k, e]);
  }
  entries.sort((a, b) => Date.parse(b[1].vu) - Date.parse(a[1].vu));
  return { version: 1, entrees: Object.fromEntries(entries.slice(0, CACHE_MAX)) };
}
export function cacheKey(projet: string, empreinte: string, lignes: readonly string[], niveau: Niveau, langue: Language): string {
  return [projet, empreinte, fingerprint(lignes.join("\n")), niveau, langue].join("|");
}
export function cacheGet(c: ExplainCache, key: string, now: Date): CacheEntry | null {
  if (!Object.hasOwn(c.entrees, key)) return null;
  const e = cleanEntry(c.entrees[key]);
  return e && fresh(e, now) ? e : null;
}
export function cachePut(c: ExplainCache, key: string, e: CacheEntry, now: Date): ExplainCache {
  if (!safeKey(key) || !cleanEntry(e)) return c;
  return cleanCache({ version: 1, entrees: { ...c.entrees, [key]: e } }, now) ?? structuredClone(EMPTY_CACHE);
}
export function forProject(c: ExplainCache, projet: string): string[] {
  return Object.keys(c.entrees).filter(k => {
    const parts = k.split("|");
    return parts.length >= 5 && parts.slice(0, -4).join("|") === projet;
  });
}

class Store<T> {
  private readonly codec: DataCodec | undefined;
  constructor(private readonly file: string, private readonly empty: T, private readonly clean: (raw: unknown) => T | null, key?: Buffer) {
    this.codec = key === undefined ? undefined : makeCodec(key);
  }
  private withCodec<R>(run: () => R): R {
    const previous = dataCodec();
    if (this.codec) setDataCodec(this.codec);
    try { return run(); } finally { if (this.codec) setDataCodec(previous); }
  }
  load(): T {
    return this.withCodec(() => {
      const read = readProtected(this.file);
      if (read.kind === "absent" || read.kind === "locked") return structuredClone(this.empty);
      try {
        const d = read.kind === "text" ? this.clean(JSON.parse(read.text)) : null;
        if (d) return d;
      } catch { /* damaged schema is set aside */ }
      try { renameSync(this.file, `${this.file}.corrompu-${new Date().toISOString().replace(/[:.]/g, "-")}`); } catch { /* leave unreadable data untouched */ }
      return structuredClone(this.empty);
    });
  }
  save(d: T): void {
    this.withCodec(() => {
      if (readProtected(this.file).kind === "locked") return;
      writeProtected(this.file, JSON.stringify(this.clean(d) ?? structuredClone(this.empty), null, 2) + "\n");
    });
  }
  forget(): boolean {
    return this.withCodec(() => {
      if (readProtected(this.file).kind === "locked") return false;
      let ok = true;
      for (const p of encryptedCopies([this.file])) {
        try { rmSync(p, { force: true }); } catch { ok = false; }
      }
      return ok;
    });
  }
}
export class LearnStore extends Store<LearnData> {
  constructor(file: string, key?: Buffer) { super(file, EMPTY_LEARN, cleanLearn, key); }
}
export class CacheStore extends Store<ExplainCache> {
  constructor(file: string, key?: Buffer) { super(file, EMPTY_CACHE, cleanCache, key); }
}
