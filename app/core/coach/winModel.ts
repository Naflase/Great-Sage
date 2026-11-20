// The win model: a logistic regression on seventeen scoreboard features whose weights move linearly
// with game time between knots. One formula (winProbability) serves the chip, the messages and the
// curve. Weights come only through loadWinModel, which never throws and refuses anything off-shape.
import type { GameSnapshot, Team } from "./liveData.js";
import { objectiveState } from "./objectives.js";
import { CHAMPIONS } from "./champions.js";

export const FEATURES = ["side", "gold", "kills", "levels", "turrets", "inhibs", "dragons", "soul", "barons",
  "baronBuff", "elderBuff", "heralds", "grubs", "atakhan", "front", "carry", "mixed"] as const;
export type Feature = (typeof FEATURES)[number];
export const BARON_BUFF_S = 180; export const ELDER_BUFF_S = 150;
export const P_MIN = 0.01; export const P_MAX = 0.99; export const WEIGHT_MAX = 10; export const KNOTS_MAX = 12;
export interface Bucket { from: number; to: number | null; n: number; ece: number; accuracy: number }  // game seconds [from, to)
export interface Calibration { games: number; rows: number; logLoss: number; brier: number; ece: number;
  early: number;   // mean |p − 0.5| before 3:00
  late: number;    // accuracy from 20:00
  buckets: Bucket[] }
export const SHIP = { minGames: 300, logLoss: 0.693, ece: 0.03, bucketMin: 200, bucketEce: 0.05, early: 0.06, lateAccuracy: 0.70 } as const;
export interface ModelMeta { patch: string | null; platform: string | null; tier: string | null; games: number; trainedAt: string | null }
export interface WinWeightsFile { v: 1; placeholder: boolean; meta: ModelMeta; knots: number[]; features: Feature[];
  weights: Record<Feature, number[]>; calibration: Calibration | null }
export interface WinModel { placeholder: boolean; knots: readonly number[]; rows: readonly (readonly number[])[];  // rows[j]: FEATURES[j] at each knot
  meta: ModelMeta; calibration: Calibration | null }

const TIME_MAX = 14_400;
const META_TEXT = /^[\w.:-]{1,40}$/;

const other = (t: Team): Team => (t === "ORDER" ? "CHAOS" : "ORDER");
const sign = (team: Team | null, mine: Team): number => (team === mine ? 1 : team === null ? 0 : -1);

/** FEATURES order, each « mine − theirs », so the CHAOS view is the ORDER view negated. */
export function winFeatures(s: GameSnapshot): number[] {
  const mine = s.players[s.me].team;
  const theirs = other(mine);
  const ob = objectiveState(s);
  const sum = (team: Team, of: (p: GameSnapshot["players"][number]) => number): number =>
    s.players.reduce((n, p) => (p.team === team ? n + of(p) : n), 0);
  const diff = (of: (p: GameSnapshot["players"][number]) => number): number => sum(mine, of) - sum(theirs, of);
  const known = (champion: string) => (Object.hasOwn(CHAMPIONS, champion) ? CHAMPIONS[champion] : null);
  const family = (f: "front" | "carry") => diff((p) => (known(p.champion)?.family === f ? 1 : 0));
  const mixedOf = (team: Team): number =>
    Math.min(sum(team, (p) => (known(p.champion)?.damage === "ap" ? 1 : 0)), sum(team, (p) => (known(p.champion)?.damage === "ad" ? 1 : 0)));
  const countEvents = (kind: "HeraldKill" | "HordeKill" | "AtakhanKill"): number =>
    s.events.reduce((n, e) => (e.kind === kind ? n + sign(e.team, mine) : n), 0);
  let baron: Team | null = null, elder: Team | null = null;
  for (const e of s.events) {
    const age = s.time - e.at;   // a kill later than the snapshot gives no buff
    if (e.kind === "BaronKill" && e.team !== null && age >= 0 && age < BARON_BUFF_S) baron = e.team;
    if (e.kind === "DragonKill" && e.dragon === "Elder" && e.team !== null && age >= 0 && age < ELDER_BUFF_S) elder = e.team;
  }
  const inhibsDown = (team: Team): number => ob.inhibs.filter((i) => i.side === team).length;
  return [
    mine === "ORDER" ? 1 : -1,
    diff((p) => p.itemValue) / 1000,
    diff((p) => p.kills),
    diff((p) => p.level),
    ob.turretsLost[theirs] - ob.turretsLost[mine],
    inhibsDown(theirs) - inhibsDown(mine),
    ob.dragons[mine] - ob.dragons[theirs],
    sign(ob.soul, mine),
    ob.barons[mine] - ob.barons[theirs],
    sign(baron, mine),
    sign(elder, mine),
    countEvents("HeraldKill"),
    countEvents("HordeKill"),
    countEvents("AtakhanKill"),
    family("front"),
    family("carry"),
    mixedOf(mine) - mixedOf(theirs),
  ];
}

/** The weight of one feature at `time`: linear between knots, flat before the first and after the last. */
export function weightAt(row: readonly number[], knots: readonly number[], time: number): number {
  const k = knots.length;
  if (time <= knots[0]) return row[0];
  if (time >= knots[k - 1]) return row[k - 1];
  let i = 0;
  while (time > knots[i + 1]) i++;
  return row[i] + ((time - knots[i]) / (knots[i + 1] - knots[i])) * (row[i + 1] - row[i]);
}

/** The active player's team wins, in [P_MIN, P_MAX]. No intercept: the side feature carries the blue-side edge. */
export function winProbability(m: WinModel, s: GameSnapshot): number {
  const x = winFeatures(s);
  let z = 0;
  for (let j = 0; j < x.length; j++) z += weightAt(m.rows[j], m.knots, s.time) * x[j];
  return Math.min(P_MAX, Math.max(P_MIN, 1 / (1 + Math.exp(-z))));
}

export function percentOf(m: WinModel, s: GameSnapshot): number {
  return Math.round(100 * winProbability(m, s));
}

/** A calibration good enough to ship (spec: « un modèle mal calibré n'est pas livré »). */
export function shippable(c: Calibration): boolean {
  return c.games >= SHIP.minGames && c.logLoss < SHIP.logLoss && c.ece <= SHIP.ece
    && c.buckets.every((b) => b.n < SHIP.bucketMin || b.ece <= SHIP.bucketEce)
    && c.early <= SHIP.early && c.late >= SHIP.lateAccuracy;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const own = (o: Obj, k: string): unknown => (Object.hasOwn(o, k) ? o[k] : undefined);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const count = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const metaText = (v: unknown): v is string | null => v === null || (typeof v === "string" && META_TEXT.test(v));

function readKnots(v: unknown): number[] | null {
  if (!Array.isArray(v) || v.length < 2 || v.length > KNOTS_MAX) return null;
  const knots = [...v];
  if (!knots.every((k) => Number.isSafeInteger(k)) || knots[0] !== 0 || knots[knots.length - 1] > TIME_MAX) return null;
  return knots.every((k, i) => i === 0 || k > knots[i - 1]) ? knots : null;
}

function readRows(v: unknown, length: number): number[][] | null {
  if (!isObj(v) || Object.keys(v).length !== FEATURES.length) return null;
  const rows: number[][] = [];
  for (const name of FEATURES) {
    const raw = own(v, name);
    const row = Array.isArray(raw) ? [...raw] : null;   // the copy turns holes into undefined
    if (row === null || row.length !== length || !row.every((w) => finite(w) && Math.abs(w) <= WEIGHT_MAX)) return null;
    rows.push(row);
  }
  return rows;
}

function readMeta(v: unknown): ModelMeta | null {
  if (!isObj(v)) return null;
  const patch = own(v, "patch"), platform = own(v, "platform"), tier = own(v, "tier"), games = own(v, "games"), trainedAt = own(v, "trainedAt");
  if (!metaText(patch) || !metaText(platform) || !metaText(tier) || !metaText(trainedAt) || !count(games)) return null;
  return { patch, platform, tier, games, trainedAt };
}

function readBucket(v: unknown): Bucket | null {
  if (!isObj(v)) return null;
  const from = own(v, "from"), to = own(v, "to"), n = own(v, "n"), ece = own(v, "ece"), accuracy = own(v, "accuracy");
  if (!finite(from) || !(to === null || finite(to)) || !finite(n) || !finite(ece) || !finite(accuracy)) return null;
  return { from, to, n, ece, accuracy };
}

/** null stays null; undefined (missing or off-shape) means refused. */
function readCalibration(v: unknown): Calibration | null | undefined {
  if (v === null) return null;
  if (!isObj(v)) return undefined;
  const nums = ["games", "rows", "logLoss", "brier", "ece", "early", "late"] as const;
  const got: Partial<Record<(typeof nums)[number], number>> = {};
  for (const k of nums) {
    const x = own(v, k);
    if (!finite(x)) return undefined;
    got[k] = x;
  }
  const raw = own(v, "buckets");
  if (!Array.isArray(raw)) return undefined;
  const buckets: Bucket[] = [];
  for (const b of [...raw]) {
    const bucket = readBucket(b);
    if (bucket === null) return undefined;
    buckets.push(bucket);
  }
  return { ...(got as Record<(typeof nums)[number], number>), buckets };
}

function read(raw: unknown): WinModel | null {
  if (!isObj(raw) || own(raw, "v") !== 1) return null;
  const placeholder = own(raw, "placeholder");
  if (typeof placeholder !== "boolean") return null;
  const knots = readKnots(own(raw, "knots"));
  const features = own(raw, "features");
  if (knots === null || !Array.isArray(features) || features.length !== FEATURES.length || !FEATURES.every((f, i) => features[i] === f)) return null;
  const rows = readRows(own(raw, "weights"), knots.length);
  const meta = readMeta(own(raw, "meta"));
  const calibration = readCalibration(own(raw, "calibration"));
  if (rows === null || meta === null || calibration === undefined) return null;
  if (!placeholder && (calibration === null || !shippable(calibration))) return null;
  return { placeholder, knots, rows, meta, calibration };
}

/** A checked model, or null for anything off-shape; never throws. */
export function loadWinModel(raw: unknown): WinModel | null {
  try {
    return read(raw);
  } catch {
    return null;
  }
}

/** null for no model, and for the placeholder unless allowed (fake mode only). */
export function usableModel(m: WinModel | null, o: { allowPlaceholder: boolean }): WinModel | null {
  if (m === null || (m.placeholder && !o.allowPlaceholder)) return null;
  return m;
}
