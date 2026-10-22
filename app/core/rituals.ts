import type { Moment } from "./moments.js";

export type RitualKind = "bonjour" | "rebonjour" | "soir" | "nuit" | "reprise";
export type Level = "simple" | "aurore" | "aube";
export interface RitualStamps { bonjour: string | null; rebonjour: number | null; soir: string | null; nuit: number | null; question: string | null; reprise: Record<string, string> }
export interface DayHabits { usualEnd: number | null; worksEvening: boolean }
export type HabitQuestion = "meteo" | "actus" | "soir";

export const DAY_START_HOUR = 5;
export const GREETING_UNTIL_HOUR = 12;
export const REBONJOUR_GAP_MS = 2 * 3600_000;
export const SLEEP_MIN_MS = 15 * 60_000;
export const NIGHT_REPEAT_MS = 90 * 60_000;
export const ACTIVE_MS = 10 * 60_000;
export const HABIT_WINDOW_DAYS = 14;
export const HABIT_MIN_DAYS = 5;
export const EVENING_SHARE = 0.5;
export const EVENING_LEAD_MS = 15 * 60_000;

export function dayKey(at: number): string {
  const date = new Date(at);
  if (date.getHours() < DAY_START_HOUR) date.setDate(date.getDate() - 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function onMoment(m: Moment, s: RitualStamps): "bonjour" | "rebonjour" | null {
  if (s.bonjour !== dayKey(m.at)) return "bonjour";
  if (m.kind !== "retour" || (m.absentMs !== null && m.absentMs < SLEEP_MIN_MS)) return null;
  return s.rebonjour === null || m.at - s.rebonjour >= REBONJOUR_GAP_MS ? "rebonjour" : null;
}

export function greetingStillValid(dayOfGreeting: string, now: number): boolean {
  const hour = new Date(now).getHours();
  return dayOfGreeting === dayKey(now) && hour >= DAY_START_HOUR && hour < GREETING_UNTIL_HOUR;
}

/** Minutes on the ritual day, so activity after midnight follows the evening. */
function dayMinutes(at: number): number {
  const date = new Date(at);
  return ((date.getHours() - DAY_START_HOUR + 24) % 24) * 60 + date.getMinutes() + date.getSeconds() / 60;
}

export function dayHabits(activity: number[], now: number): DayHabits {
  const start = new Date(now);
  if (start.getHours() < DAY_START_HOUR) start.setDate(start.getDate() - 1);
  start.setHours(DAY_START_HOUR, 0, 0, 0);
  start.setDate(start.getDate() - HABIT_WINDOW_DAYS + 1);
  const days = new Map<string, { end: number; evening: boolean }>();
  for (const at of activity) {
    if (!Number.isFinite(at) || at < start.getTime() || at > now) continue;
    const key = dayKey(at);
    const day = days.get(key) ?? { end: 0, evening: false };
    day.end = Math.max(day.end, dayMinutes(at));
    const hour = new Date(at).getHours();
    day.evening ||= hour >= 18 && hour <= 23;
    days.set(key, day);
  }
  const ends = [...days.values()].map((day) => day.end).sort((a, b) => a - b);
  const middle = Math.floor(ends.length / 2);
  const usualEnd = ends.length < HABIT_MIN_DAYS ? null
    : ends.length % 2 ? ends[middle] : (ends[middle - 1] + ends[middle]) / 2;
  const worksEvening = days.size >= HABIT_MIN_DAYS && [...days.values()].filter((day) => day.evening).length / days.size >= EVENING_SHARE;
  return { usualEnd, worksEvening };
}

function recentlyActive(lastActive: number | null, now: number): boolean {
  return lastActive !== null && lastActive <= now && now - lastActive <= ACTIVE_MS;
}

export function nightDue(h: DayHabits, lastActive: number | null, s: RitualStamps, now: number): boolean {
  const hour = new Date(now).getHours();
  if (hour >= DAY_START_HOUR && hour < 22) return false;
  if (!recentlyActive(lastActive, now) || (s.nuit !== null && now - s.nuit < NIGHT_REPEAT_MS)) return false;
  if (h.usualEnd !== null) return dayMinutes(now) > h.usualEnd;
  return hour < DAY_START_HOUR;
}

export function eveningDue(h: DayHabits, lastActive: number | null, s: RitualStamps, enabled: boolean, now: number): boolean {
  const hour = new Date(now).getHours();
  const inWindow = hour >= 18 || (hour < DAY_START_HOUR && h.usualEnd !== null && h.usualEnd >= (24 - DAY_START_HOUR) * 60);
  return enabled && h.worksEvening && h.usualEnd !== null && recentlyActive(lastActive, now)
    && inWindow && !nightDue(h, lastActive, s, now)
    && s.soir !== dayKey(now) && dayMinutes(now) >= h.usualEnd - EVENING_LEAD_MS / 60_000;
}

export function repriseDue(project: string, s: RitualStamps, now: number): boolean {
  return s.reprise[project] !== dayKey(now);
}

export function nextQuestion(asked: HabitQuestion[], h: DayHabits, s: RitualStamps, now: number): HabitQuestion | null {
  if (s.question === dayKey(now)) return null;
  const questions: HabitQuestion[] = ["meteo", "actus", ...(h.worksEvening ? ["soir" as const] : [])];
  return questions.find((question) => !asked.includes(question)) ?? null;
}
