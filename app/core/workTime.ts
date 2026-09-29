import type { Beat } from "./beats.js";
import { trancheOf } from "./emergent.js";
import { dayKey } from "./journal.js";
import type { Tranche } from "./skillTypes.js";

export const GAP_MS = 15 * 60_000;

/** All credited durations are seconds. */
export interface KeptTotals {
  total: number;
  langages: Record<string, number>;
  projets: Record<string, number>;
}

export interface DayTotals extends KeptTotals {
  dossiers: Record<string, Record<string, number>>;
  tranches: Record<Tranche, number>;
}

export interface TimeSummary {
  total: number;
  semaine: number;
  langages: Record<string, { total: number; semaine: number }>;
}

function addTo(rec: Record<string, number>, key: string, s: number): void {
  const value = (Object.hasOwn(rec, key) ? rec[key] : 0) + s;
  // Validated folder names can still be "__proto__"; define an own data property.
  if (key === "__proto__") Object.defineProperty(rec, key, { value, enumerable: true, writable: true, configurable: true });
  else rec[key] = value;
}

const emptyTotals = (): KeptTotals => ({ total: 0, langages: {}, projets: {} });

/** Credit each short gap to its earlier beat, including its local day and slot.
 * When freezing a prefix, include the first kept beat to close the last discarded gap.
 */
export function creditTotals(beats: Beat[]): Record<string, DayTotals> {
  const sorted = [...beats].sort((a, b) => a.time - b.time);
  const days: Record<string, DayTotals> = {};
  for (let i = 0; i + 1 < sorted.length; i++) {
    const beat = sorted[i];
    const gap = sorted[i + 1].time - beat.time;
    if (gap <= 0 || gap >= GAP_MS) continue;
    const seconds = Math.round(gap / 1000);
    if (seconds === 0) continue;
    const date = new Date(beat.time);
    const key = dayKey(date);
    const day = days[key] ??= { ...emptyTotals(), dossiers: {}, tranches: { nuit: 0, matin: 0, apresmidi: 0, soir: 0 } };
    day.total += seconds;
    addTo(day.langages, beat.language, seconds);
    addTo(day.projets, beat.project, seconds);
    const folders = day.dossiers[beat.project] ??= {};
    const slash = beat.file.lastIndexOf("/");
    addTo(folders, slash < 0 ? "." : beat.file.slice(0, slash), seconds);
    day.tranches[trancheOf(date)] += seconds;
  }
  return days;
}

export function keep(t: DayTotals): KeptTotals {
  return { total: t.total, langages: { ...t.langages }, projets: { ...t.projets } };
}

export function sumTotals(days: KeptTotals[]): KeptTotals {
  const sum = emptyTotals();
  for (const day of days) {
    sum.total += day.total;
    for (const [key, seconds] of Object.entries(day.langages)) addTo(sum.langages, key, seconds);
    for (const [key, seconds] of Object.entries(day.projets)) addTo(sum.projets, key, seconds);
  }
  return sum;
}

/** Inclusive, local YYYY-MM-DD keys. */
export function dayRange(from: string, to: string, days: Record<string, KeptTotals>): KeptTotals {
  return sumTotals(Object.entries(days).filter(([key]) => key >= from && key <= to).map(([, day]) => day));
}

export function timeSummary(anciens: Record<string, KeptTotals>, beats: Beat[], now: Date): TimeSummary {
  const raw = creditTotals(beats);
  const start = new Date(now);
  start.setDate(start.getDate() - 6);
  const from = dayKey(start);
  const to = dayKey(now);
  const all = sumTotals([...Object.values(anciens), ...Object.values(raw)]);
  const week = sumTotals([dayRange(from, to, anciens), dayRange(from, to, raw)]);
  return {
    total: all.total,
    semaine: week.total,
    langages: Object.fromEntries(Object.entries(all.langages).map(([key, total]) => [key, {
      total, semaine: Object.hasOwn(week.langages, key) ? week.langages[key] : 0,
    }])),
  };
}
