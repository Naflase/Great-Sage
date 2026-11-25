// The lessons file's format (plan 24): per champion key, the day of its last game and the kinds of points to work on.
// No identity, no number, no game id, no result. Bounded to LESSON_CHAMPIONS_MAX champions and LESSON_MAX_AGE_DAYS
// days. Pure: the caller gives the day; anything read that does not fit the format is dropped, never thrown.
import { buildKey } from "./buildTable.js";
import { LESSON_ORDER, LESSONS_MAX, type LessonKind } from "./postgame.js";

export const LESSON_CHAMPIONS_MAX = 40; export const LESSON_MAX_AGE_DAYS = 60; export const LESSONS_FILE_MAX_BYTES = 8192;
export interface LessonEntry { day: string; points: LessonKind[] }
export interface LessonsFile { v: 1; champions: Record<string, LessonEntry> }
export const NO_LESSONS: LessonsFile = Object.freeze({ v: 1, champions: Object.freeze({}) }) as LessonsFile;

// A key never holds a capital, a space or an underscore, so `__proto__` and its kin are never keys.
const KEY = /^[a-z0-9]{1,30}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MS_PER_DAY = 86_400_000;

const two = (n: number): string => String(n).padStart(2, "0");
/** The local date, YYYY-MM-DD. */
export function dayOf(d: Date): string {
  return `${String(d.getFullYear()).padStart(4, "0")}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** The day as a count of days, or null when it is not a real YYYY-MM-DD date. */
function dayNumber(day: unknown): number | null {
  if (typeof day !== "string" || !DAY.test(day)) return null;
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const at = new Date(Date.UTC(y, m - 1, d));
  if (at.getUTCFullYear() !== y || at.getUTCMonth() !== m - 1 || at.getUTCDate() !== d) return null;
  return at.getTime() / MS_PER_DAY;
}

/** Days from `from` to `to`, or null when either is not a day. */
function ageOf(from: string, to: string): number | null {
  const a = dayNumber(from);
  const b = dayNumber(to);
  return a === null || b === null ? null : b - a;
}

const keyOf = (champion: string): string | null => {
  const k = typeof champion === "string" ? buildKey(champion) : "";
  return KEY.test(k) ? k : null;
};

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The entry, its points in LESSON_ORDER, or null when it does not fit the format exactly. */
function entryOf(v: unknown): LessonEntry | null {
  if (!isPlainObject(v)) return null;
  const keys = Object.keys(v);
  if (keys.length !== 2 || !Object.hasOwn(v, "day") || !Object.hasOwn(v, "points")) return null;
  const { day, points } = v;
  if (dayNumber(day) === null || !Array.isArray(points)) return null;
  if (points.length < 1 || points.length > LESSONS_MAX || new Set(points).size !== points.length) return null;
  if (!points.every((p) => (LESSON_ORDER as readonly unknown[]).includes(p))) return null;
  return { day: day as string, points: LESSON_ORDER.filter((k) => points.includes(k)) };
}

/** The newest `LESSON_CHAMPIONS_MAX` entries by day, ties in the given order; the given order kept. */
function newest(entries: Array<[string, LessonEntry]>): LessonsFile {
  const kept = new Set(
    entries.map((e, i) => ({ e, i, n: dayNumber(e[1].day)! }))
      .sort((a, b) => b.n - a.n || a.i - b.i)
      .slice(0, LESSON_CHAMPIONS_MAX)
      .map((x) => x.i),
  );
  const champions: Record<string, LessonEntry> = {};
  entries.forEach(([k, e], i) => { if (kept.has(i)) champions[k] = e; });   // keys passed KEY: never __proto__
  return { v: 1, champions };
}

/** The file read from `text`: never throws; a bad whole file is NO_LESSONS, a bad entry is dropped alone. */
export function parseLessons(text: string | null): LessonsFile {
  if (typeof text !== "string") return NO_LESSONS;
  let o: unknown;
  try {
    o = JSON.parse(text);
  } catch {
    return NO_LESSONS;
  }
  if (!isPlainObject(o) || !Object.hasOwn(o, "v") || o.v !== 1 || !Object.hasOwn(o, "champions")) return NO_LESSONS;
  const champions = o.champions;
  if (!isPlainObject(champions)) return NO_LESSONS;
  const entries: Array<[string, LessonEntry]> = [];
  for (const k of Object.keys(champions)) {
    if (!KEY.test(k)) continue;
    const e = entryOf(champions[k]);
    if (e !== null) entries.push([k, e]);
  }
  return newest(entries);
}

/**
 * A copy where `champion` has `day` and `points`, plus the kinds of `keep` its entry held (kinds this game could not
 * judge, R27; this game's points first, at most LESSONS_MAX; nothing from an entry older than LESSON_MAX_AGE_DAYS);
 * nothing left: its entry removed, the old points forgotten. Entries older than LESSON_MAX_AGE_DAYS or dated after
 * `day` removed, then the newest LESSON_CHAMPIONS_MAX kept (the entry written first, so it wins a tie). A champion key
 * or a day the format refuses: `f` itself, unchanged.
 */
export function withLessons(f: LessonsFile, champion: string, points: readonly LessonKind[], day: string, keep: readonly LessonKind[] = []): LessonsFile {
  const key = keyOf(champion);
  if (key === null || dayNumber(day) === null) return f;
  const fresh = LESSON_ORDER.filter((k) => points.includes(k));
  const held = lessonsFor(f, key, day).filter((k) => keep.includes(k) && !fresh.includes(k));
  const chosen = [...fresh, ...held].slice(0, LESSONS_MAX);
  const kept = LESSON_ORDER.filter((k) => chosen.includes(k));
  const entries: Array<[string, LessonEntry]> = kept.length > 0 ? [[key, { day, points: kept }]] : [];
  for (const [k, e] of Object.entries(f.champions)) {
    if (k === key) continue;
    const age = ageOf(e.day, day);
    if (age !== null && age >= 0 && age <= LESSON_MAX_AGE_DAYS) entries.push([k, { day: e.day, points: [...e.points] }]);
  }
  return newest(entries);
}

/** The champion's points when its entry is 0..LESSON_MAX_AGE_DAYS days old on `day`, else []. */
export function lessonsFor(f: LessonsFile, champion: string, day: string): LessonKind[] {
  const key = keyOf(champion);
  if (key === null || !Object.hasOwn(f.champions, key)) return [];
  const e = f.champions[key]!;
  const age = ageOf(e.day, day);
  return age !== null && age >= 0 && age <= LESSON_MAX_AGE_DAYS ? [...e.points] : [];
}

/**
 * The file's text. Bound: an entry is at most 90 bytes (`"<30 characters>":{"day":"YYYY-MM-DD","points":["deaths",
 * "cs","vision"]},` is 88), so 40 entries and the 22 bytes around them stay well below LESSONS_FILE_MAX_BYTES.
 */
export function lessonsText(f: LessonsFile): string {
  return JSON.stringify(f);
}
