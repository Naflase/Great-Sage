// The maintainer's data folder, data/coach/matchs/ (ignored by data/.gitignore): one identity-free StoredMatch per
// <id>.json.gz, the item prices of the patch, and a manifest. Written by coach-matches.ts, read by coach-train.ts.
// Directory 0o700, files 0o600, each written whole (temporary file, then rename) so an interrupted run leaves no half file.
import { chmodSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { isBuildRow, type BuildRow } from "../../core/coach/buildData.js";
import type { StoredMatch } from "../../core/coach/matchData.js";
import { completeIds, PLATFORMS, TIERS } from "./riotFetch.js";

export const DIR_MODE = 0o700; export const FILE_MODE = 0o600;
export const MATCH_FILE = /^([A-Z0-9]{2,6}_\d{1,15})\.json\.gz$/;
export const FILE_BYTES_MAX = 5 * 1024 * 1024;    // a gzipped stored match is tens of kilobytes; a larger file is not one
export const JSON_BYTES_MAX = 16 * 1024 * 1024;   // what a file may inflate to (matchData bounds a match to 20 000 events)
const PATCH = /^\d{1,3}\.\d{1,3}$/;
const META_TEXT = /^[\w.:-]{1,40}$/;

export interface Manifest { v: 1; platform: string; tier: string; patch: string; count: number; fetchedAt: string }
export interface Prices { patch: string; prices: Record<string, number>; consumables: number[]; completed?: number[] }

export const dataDir = (root: string): string => join(root, "data/coach/matchs");
export const buildsDir = (root: string): string => join(root, "data/coach/builds");

export function ensureDir(dir: string): void {
  mkdirSync(dir, { recursive: true, mode: DIR_MODE });
  chmodSync(dir, DIR_MODE);
}

function writeWhole(file: string, data: string | Buffer): void {
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, data, { mode: FILE_MODE });
  chmodSync(tmp, FILE_MODE);
  renameSync(tmp, file);
}

export function saveMatch(dir: string, m: StoredMatch): void {
  const name = `${m.id}.json.gz`;
  if (!MATCH_FILE.test(name)) throw new Error("saveMatch: the match id is not a match id");
  writeWhole(join(dir, name), gzipSync(JSON.stringify(m)));
}

export const savedIds = (dir: string): Set<string> => {
  const ids = new Set<string>();
  for (const f of readdirSync(dir)) { const m = MATCH_FILE.exec(f); if (m) ids.add(m[1]); }
  return ids;
};

export function saveManifest(dir: string, m: Manifest): void { writeWhole(join(dir, "manifest.json"), `${JSON.stringify(m, null, 2)}\n`); }

export function savePrices(dir: string, p: Prices): void {
  if (!PATCH.test(p.patch)) throw new Error("savePrices: bad patch");
  writeWhole(join(dir, `items-${p.patch}.json`), `${JSON.stringify(p)}\n`);
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const readJson = (file: string): unknown => { try { return JSON.parse(readFileSync(file, "utf8")); } catch { return undefined; } };

/** The manifest, or null when it is absent or off-shape. */
export function readManifest(dir: string): Manifest | null {
  const m = readJson(join(dir, "manifest.json"));
  if (!isObj(m) || m.v !== 1 || !Number.isSafeInteger(m.count) || (m.count as number) < 0) return null;
  const { platform, tier, patch, fetchedAt } = m;
  if (typeof platform !== "string" || !Object.hasOwn(PLATFORMS, platform) || typeof tier !== "string" || !(TIERS as readonly string[]).includes(tier)
    || typeof patch !== "string" || !PATCH.test(patch) || typeof fetchedAt !== "string" || !META_TEXT.test(fetchedAt)) return null;
  return { v: 1, platform, tier, patch, count: m.count as number, fetchedAt };
}

/** The prices file of `patch`, as the maps the training reads, or null when absent or off-shape. */
export function readPrices(dir: string, patch: string): { prices: Map<number, number>; consumables: Set<number> } | null {
  if (!PATCH.test(patch)) return null;
  const f = readJson(join(dir, `items-${patch}.json`));
  if (!isObj(f) || f.patch !== patch || !isObj(f.prices) || !Array.isArray(f.consumables)) return null;
  const prices = new Map<number, number>();
  for (const [id, v] of Object.entries(f.prices)) {
    if (!/^\d{1,6}$/.test(id) || typeof v !== "number" || !Number.isFinite(v) || v < 0) return null;
    prices.set(Number(id), v);
  }
  const consumables = new Set<number>();
  for (const id of f.consumables) {
    if (!Number.isSafeInteger(id) || (id as number) < 0) return null;
    consumables.add(id as number);
  }
  return { prices, consumables };
}

const PLAYERS = 10;
const isNumbers = (v: unknown): v is number[] => Array.isArray(v) && v.length === PLAYERS;

/** A cheap shape check of a stored match read back from disk: the training catches anything finer per game. */
export function looksStored(v: unknown): v is StoredMatch {
  return isObj(v) && v.v === 1 && typeof v.id === "string" && MATCH_FILE.test(`${v.id}.json.gz`) && typeof v.patch === "string"
    && (v.winner === "ORDER" || v.winner === "CHAOS") && Array.isArray(v.champions) && v.champions.length === PLAYERS
    && Array.isArray(v.teams) && v.teams.length === PLAYERS && Array.isArray(v.finalItems) && v.finalItems.length === PLAYERS
    && v.finalItems.every((x) => Array.isArray(x)) && Array.isArray(v.frames) && Array.isArray(v.events)
    && v.frames.every((f) => isObj(f) && Number.isFinite(f.at) && isNumbers(f.levels));
}

/** Every readable stored match of the folder, and how many files were not (corrupt, oversized, or inflating past the bound). */
export function readMatches(dir: string): { matches: StoredMatch[]; unreadable: number } {
  const matches: StoredMatch[] = [];
  let unreadable = 0;
  for (const f of readdirSync(dir).sort()) {
    const name = MATCH_FILE.exec(f);
    if (!name) continue;
    try {
      if (statSync(join(dir, f)).size > FILE_BYTES_MAX) { unreadable++; continue; }
      const m: unknown = JSON.parse(gunzipSync(readFileSync(join(dir, f)), { maxOutputLength: JSON_BYTES_MAX }).toString("utf8"));
      if (looksStored(m) && m.id === name[1]) matches.push(m); else unreadable++;
    } catch {
      unreadable++;
    }
  }
  return { matches, unreadable };
}

// ---- the build rows ---------------------------------------------------------------------------------------

const ROWS_PER_GAME = 10;

/**
 * The ten rows of one game as <id>.json.gz, mode 0600. An empty list is allowed: it says « seen, no row to keep »
 * (the game's rows could not be built), so the game is not fetched again for nothing.
 */
export function saveBuildRows(dir: string, id: string, rows: readonly BuildRow[]): void {
  const name = `${id}.json.gz`;
  if (!MATCH_FILE.test(name)) throw new Error("saveBuildRows: the match id is not a match id");
  if (rows.length !== 0 && rows.length !== ROWS_PER_GAME) throw new Error("saveBuildRows: a game has ten rows or none");
  writeWhole(join(dir, name), gzipSync(JSON.stringify({ v: 1, id, rows })));
}

/** The ids of the games whose build rows (or the mark that there are none) are in the folder. */
export const savedBuildIds = (dir: string): Set<string> => savedIds(dir);

/** The games that have both their match and their build rows (or the mark that there are none): what a walk need not fetch again. */
export const doneIds = (matchesDir: string, buildsFolder: string): Set<string> => completeIds(savedIds(matchesDir), savedBuildIds(buildsFolder));

/**
 * Every readable row of the folder, and how many files were not (corrupt, oversized, inflating past the bound, off-shape).
 * With `allowed`, only the files of those games are read: the others are counted in `leftOut`, unread (rows of a game
 * whose match file is gone, e.g. of an old patch, must not reach the table).
 */
export function readBuildRows(dir: string, allowed?: ReadonlySet<string>): { rows: BuildRow[]; unreadable: number; leftOut: number } {
  const rows: BuildRow[] = [];
  let unreadable = 0, leftOut = 0;
  for (const f of readdirSync(dir).sort()) {
    const name = MATCH_FILE.exec(f);
    if (!name) continue;
    if (allowed !== undefined && !allowed.has(name[1])) { leftOut++; continue; }
    try {
      if (statSync(join(dir, f)).size > FILE_BYTES_MAX) { unreadable++; continue; }
      const file: unknown = JSON.parse(gunzipSync(readFileSync(join(dir, f)), { maxOutputLength: JSON_BYTES_MAX }).toString("utf8"));
      if (isObj(file) && Reflect.ownKeys(file).length === 3 && file.v === 1 && file.id === name[1] && Array.isArray(file.rows)
        && (file.rows.length === 0 || file.rows.length === ROWS_PER_GAME) && file.rows.every(isBuildRow)) rows.push(...file.rows);
      else unreadable++;
    } catch {
      unreadable++;
    }
  }
  return { rows, unreadable, leftOut };
}

/** The completed items the prices file of `patch` lists, or null when it is absent, off-shape or written before the list existed. */
export function readCompleted(dir: string, patch: string): Set<number> | null {
  if (!PATCH.test(patch)) return null;
  const f = readJson(join(dir, `items-${patch}.json`));
  if (!isObj(f) || f.patch !== patch || !Array.isArray(f.completed)) return null;
  const ids = new Set<number>();
  for (const id of f.completed) {
    if (!Number.isSafeInteger(id) || (id as number) < 1 || (id as number) > 999_999) return null;
    ids.add(id as number);
  }
  return ids;
}
