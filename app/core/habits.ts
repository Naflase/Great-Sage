import { t } from "./i18n.js";
import { looksSecret } from "./learning.js";
import { norm } from "./quick.js";

/** Habits are only observed (spec mémoire §6): nothing is proposed or started from them. */
export interface Habit { libelle: string; fois: string[] }
export type Habits = Record<string, Habit>;
export interface HabitView { cle: string; libelle: string; fois: number }

export const HABIT_DAYS = 14;
export const HABIT_MIN = 3;
export const MAX_HABITS = 200;
const DAY = 24 * 60 * 60 * 1000;

export function habitOfTarget(target: string): { key: string; libelle: string } {
  if (target.startsWith("app:")) return { key: target, libelle: target.slice(4) };
  let host = target;
  try {
    host = new URL(target).host.replace(/^www\./, "");
  } catch {
    // not a URL: keep it as it is
  }
  return { key: `site:${host}`, libelle: host };
}

/** Bare answers are not requests: « oui », « d'accord »… never become a habit nor an emergent phrase. */
export const BARE_ANSWERS = new Set(["oui", "non", "ok", "okay", "stop", "merci", "go", "valide", "confirme", "annule", "d accord", "vas y", "fais le",
  "oui merci", "non merci", "ok merci", "c est bon"]);

/** null when the command must not be kept: it contains a secret, or it is only an answer. */
export function habitOfCommand(command: string): { key: string; libelle: string } | null {
  const key = norm(command);
  if (!key || looksSecret(command) || BARE_ANSWERS.has(key)) return null;
  return { key: `tache:${key}`, libelle: `« ${command.trim()} »` };
}

const recent = (fois: string[], now: Date) => fois.filter((d) => now.getTime() - new Date(d).getTime() <= HABIT_DAYS * DAY);

export function recordHabit(h: Habits, key: string, libelle: string, now: Date): Habits {
  const next: Habits = { ...h, [key]: { libelle, fois: [...recent(h[key]?.fois ?? [], now), now.toISOString()] } };
  const keys = Object.keys(next);
  if (keys.length <= MAX_HABITS) return next;
  const last = (k: string) => new Date(next[k].fois.at(-1) ?? 0).getTime();
  const oldest = keys.reduce((a, b) => (last(b) < last(a) ? b : a));
  delete next[oldest];
  return next;
}

function part(hour: number): string {
  return hour >= 5 && hour < 12 ? t("habits.morning") : hour >= 12 && hour < 18 ? t("habits.afternoon") : hour >= 18 && hour < 23 ? t("habits.evening") : t("habits.night");
}

/** « le matin · en semaine » when a moment clearly dominates, otherwise nothing. */
function moment(dates: Date[]): string {
  const parts = new Map<string, number>();
  for (const d of dates) parts.set(part(d.getHours()), (parts.get(part(d.getHours())) ?? 0) + 1);
  const [best, count] = [...parts].reduce((a, b) => (b[1] > a[1] ? b : a));
  const weekdays = dates.filter((d) => d.getDay() >= 1 && d.getDay() <= 5).length;
  const out: string[] = [];
  if (count / dates.length >= 0.6) out.push(best);
  if (weekdays / dates.length >= 0.8) out.push(t("habits.weekdays"));
  else if (weekdays / dates.length <= 0.2) out.push(t("habits.weekend"));
  return out.join(" · ");
}

export function habitsView(h: Habits, now: Date): HabitView[] {
  return Object.entries(h)
    .map(([cle, habit]) => ({ cle, libelle: habit.libelle, dates: recent(habit.fois, now).map((d) => new Date(d)) }))
    .filter((v) => v.dates.length >= HABIT_MIN)
    .map((v) => {
      const m = moment(v.dates);
      return { cle: v.cle, libelle: m ? `${v.libelle} · ${m}` : v.libelle, fois: v.dates.length };
    })
    .sort((a, b) => b.fois - a.fois);
}
