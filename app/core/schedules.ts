import { norm } from "./quick.js";
import { cleanLine } from "./untrusted.js";

/** One routine the user asked for (« chaque lundi à 9 h, ouvre mon mail »). `jours`: 0-6, Sunday = 0. */
export interface Schedule { id: string; jours: number[]; heure: number; minute: number; commande: string; execution: boolean; derniere: string | null }
export type ParsedSchedule = Omit<Schedule, "id" | "execution" | "derniere">;

export const SCHEDULES_MAX = 10;
export const SCHEDULE_TEXT_MAX = 120;

const DAYS: Record<string, number> = {
  dimanche: 0, lundi: 1, mardi: 2, mercredi: 3, jeudi: 4, vendredi: 5, samedi: 6,
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
};
const ALL = [0, 1, 2, 3, 4, 5, 6];
const WEEK = [1, 2, 3, 4, 5];
const DAY = "(?:dimanche|lundi|mardi|mercredi|jeudi|vendredi|samedi|sunday|monday|tuesday|wednesday|thursday|friday|saturday)s?";
const LIST = `${DAY}(?:\\s*,\\s*${DAY})*(?:\\s+(?:et|and)\\s+${DAY})?`;
// Group 1: a day list; otherwise the recurrence word decides.
const WHEN = new RegExp(`^\\s*(?:(?:chaque|every|each)\\s+(?:(${LIST})|(jour|day)|(weekday))|(tous\\s+les\\s+jours)|(en\\s+semaine)|(weekdays)|tous\\s+les\\s+(${LIST}))\\s*`, "i");
const AT = "(?:(?:[\\u00e0a]|at)\\s+)?";
const TIME = new RegExp(`^${AT}(?:(midi|noon)|(\\d{1,2})\\s*(?:heures?|h)(?:\\s*(\\d{2}))?|(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)|(\\d{1,2}):(\\d{2})|(\\d{1,2})\\s+o['\u2019]\\s?clock)(?![\\p{L}\\p{N}:])`, "iu");

const dayList = (text: string): number[] =>
  [...new Set(text.toLowerCase().match(/[a-z]+/g)?.map(w => DAYS[w.replace(/s$/, "")]).filter(d => d !== undefined) ?? [])].sort();

/** « chaque lundi à 9 h, … », « tous les jours à 18 h 30 … », « every Monday at 9am, … »; null when day, time or command is missing or out of range. */
export function parseSchedule(text: string): ParsedSchedule | null {
  const when = WHEN.exec(text);
  if (!when) return null;
  const jours = when[1] ?? when[7] ? dayList((when[1] ?? when[7])!) : when[5] || when[3] || when[6] ? WEEK : ALL;
  if (!jours.length) return null;
  const rest = text.slice(when[0].length);
  const m = TIME.exec(rest);
  if (!m) return null;
  let heure: number, minute: number;
  if (m[1]) { heure = 12; minute = 0; }
  else if (m[2] !== undefined) { heure = +m[2]; minute = m[3] ? +m[3] : 0; }
  else if (m[4] !== undefined) {
    const h = +m[4];
    if (h < 1 || h > 12) return null;
    heure = (h % 12) + (m[6].toLowerCase() === "pm" ? 12 : 0); minute = m[5] ? +m[5] : 0;
  } else if (m[7] !== undefined) { heure = +m[7]; minute = +m[8]; }
  else { heure = +m[9]; minute = 0; }
  if (heure > 23 || minute > 59) return null;
  const body = rest.slice(m[0].length).replace(/^[\s,;:.\-–—]+/, "").replace(/^(?:et\s+|and\s+|alors\s+|then\s+)/i, "").trim();
  if (Array.from(body).length > SCHEDULE_TEXT_MAX) return null;
  const commande = cleanLine(body, SCHEDULE_TEXT_MAX);
  return commande === null ? null : { jours, heure, minute, commande };
}

const slot = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()} ${d.getHours()}:${d.getMinutes()}`;

/**
 * Routines whose weekday and hour:minute are `now` (local time) and that did not already run in this local minute.
 * No catch-up: a 9:00 routine checked at 9:05 is not due. Comparing local fields means the repeated hour of the
 * autumn clock change does not run a routine twice, and a skipped spring hour is never made up.
 */
export function dueSchedules(list: readonly Schedule[], now: Date): Schedule[] {
  return list.filter(s => {
    if (!s.jours.includes(now.getDay()) || s.heure !== now.getHours() || s.minute !== now.getMinutes()) return false;
    const last = s.derniere === null ? NaN : Date.parse(s.derniere);
    return !(Number.isFinite(last) && slot(new Date(last)) === slot(now));
  });
}

/** Adds a parsed routine (id derived from `now` in base 36, made unique); "plein" at SCHEDULES_MAX. `execution` defaults to false. */
export function addSchedule(list: readonly Schedule[], s: ParsedSchedule & { execution?: boolean }, now: Date): Schedule[] | "plein" {
  if (list.length >= SCHEDULES_MAX) return "plein";
  const base = `r${now.getTime().toString(36)}`;
  let id = base;
  for (let n = 2; list.some(x => x.id === id); n++) id = `${base}${n}`;
  return [...list, { id, jours: [...s.jours], heure: s.heure, minute: s.minute, commande: s.commande, execution: s.execution === true, derniere: null }];
}

export const removeSchedule = (list: readonly Schedule[], id: string): Schedule[] => list.filter(s => s.id !== id);

const RANKS: Record<string, number> = {
  un: 1, une: 1, premier: 1, premiere: 1, one: 1, first: 1, deux: 2, deuxieme: 2, seconde: 2, two: 2, second: 2,
  trois: 3, troisieme: 3, three: 3, third: 3, quatre: 4, quatrieme: 4, four: 4, fourth: 4, cinq: 5, cinquieme: 5, five: 5, fifth: 5,
};

/** The routine a phrase names: its rank in the list (« 2 », « la deuxième »), else its command (whole, or a part of 4+ letters). */
export function findSchedule(list: readonly Schedule[], ref: string): Schedule | null {
  const n = norm(ref).replace(/^(?:la|le|l|the)\s+/, "").replace(/^(?:numero|number|no|n)\s+/, "");
  if (!n) return null;
  const rank = /^\d{1,2}$/.test(n) ? +n : RANKS[n];
  if (rank !== undefined) return list[rank - 1] ?? null;
  return list.find(s => norm(s.commande) === n) ?? (n.length >= 4 ? list.find(s => norm(s.commande).includes(n)) ?? null : null);
}
