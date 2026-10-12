import { FRAMEWORKS, frameworksOf, familyOf, TEST_FILE } from "./languages.js";
import { actorOf, type Beat } from "./beats.js";
import { trancheOf } from "./emergent.js";
import { dayKey } from "./journal.js";
import type { Tranche } from "./skillTypes.js";

import { GAP_MS } from "./beatRules.js";

export { GAP_MS }; // moved to beatRules.ts: the hook command imports it without the growth and memory modules

/** All credited durations are seconds. */
export interface KeptTotals {
  total: number;
  frameworks?: Record<string, number>;
  langages: Record<string, number>;
  projets: Record<string, number>;
  agents?: Record<string, number>;
  agentsLangages?: Record<string, Record<string, number>>;
}

export interface DayTotals extends KeptTotals {
  frameworks: Record<string, number>;
  dossiers: Record<string, Record<string, number>>;
  tranches: Record<Tranche, number>;
  agents: Record<string, number>;
  agentsLangages: Record<string, Record<string, number>>;
}

export interface TimeSummary {
  total: number;
  semaine: number;
  frameworks: Record<string, { total: number; semaine: number }>;
  langages: Record<string, { total: number; semaine: number; agents?: Record<string, number> }>;
  agents?: Record<string, number>;
}

function addTo(rec: Record<string, number>, key: string, s: number): void {
  const value = (Object.hasOwn(rec, key) ? rec[key] : 0) + s;
  // Validated folder names can still be "__proto__"; define an own data property.
  if (key === "__proto__") Object.defineProperty(rec, key, { value, enumerable: true, writable: true, configurable: true });
  else rec[key] = value;
}

/** An own nested record even for keys like « constructor » (a plain `??=` would read Object.prototype). */
function inner(rec: Record<string, Record<string, number>>, key: string): Record<string, number> {
  if (!Object.hasOwn(rec, key)) Object.defineProperty(rec, key, { value: {}, enumerable: true, writable: true, configurable: true });
  return rec[key];
}

const emptyTotals = (): KeptTotals => ({ total: 0, langages: {}, projets: {}, frameworks: {}, agents: {}, agentsLangages: {} });

/** Credit each short gap to its earlier beat, including its local day and slot.
 * When freezing a prefix, include the first kept beat to close the last discarded gap.
 */
export function creditTotals(beats: Beat[], deps: Record<string, { noms: string[] }> = {}): Record<string, DayTotals> {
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
    const day = days[key] ??= { ...emptyTotals(), frameworks: {}, dossiers: {}, tranches: { nuit: 0, matin: 0, apresmidi: 0, soir: 0 }, agents: {}, agentsLangages: {} };
    const names = Object.hasOwn(deps, beat.project) ? deps[beat.project].noms : [];
    const family = familyOf(beat.language);
    for (const id of frameworksOf(names)) {
      if (family !== null && FRAMEWORKS.find(f => f.id === id)!.langs.includes(family)) addTo(day.frameworks, id, seconds);
    }
    day.total += seconds;
    addTo(day.langages, beat.language, seconds);
    addTo(day.projets, beat.project, seconds);
    const folders = day.dossiers[beat.project] ??= {};
    const slash = beat.file.lastIndexOf("/");
    addTo(folders, slash < 0 ? "." : beat.file.slice(0, slash), seconds);
    day.tranches[trancheOf(date)] += seconds;
    // Same seconds, already counted once in total: an agent opening the interval is told apart, never added again.
    if (actorOf(beat) === "agent") {
      addTo(day.agents, beat.editor, seconds);
      addTo(inner(day.agentsLangages, beat.language), beat.editor, seconds);
    }
  }
  return days;
}

export function keep(t: DayTotals): KeptTotals {
  return { total: t.total, langages: { ...t.langages }, projets: { ...t.projets }, frameworks: { ...t.frameworks }, agents: { ...t.agents },
    agentsLangages: Object.fromEntries(Object.entries(t.agentsLangages).map(([k, v]) => [k, { ...v }])) };
}

export function sumTotals(days: KeptTotals[]): KeptTotals {
  const sum = emptyTotals();
  for (const day of days) {
    sum.total += day.total;
    for (const [key, seconds] of Object.entries(day.frameworks ?? {})) addTo(sum.frameworks!, key, seconds);
    for (const [key, seconds] of Object.entries(day.langages)) addTo(sum.langages, key, seconds);
    for (const [key, seconds] of Object.entries(day.projets)) addTo(sum.projets, key, seconds);
    for (const [key, seconds] of Object.entries(day.agents ?? {})) addTo(sum.agents!, key, seconds);
    for (const [lang, tools] of Object.entries(day.agentsLangages ?? {})) {
      for (const [tool, seconds] of Object.entries(tools)) addTo(inner(sum.agentsLangages!, lang), tool, seconds);
    }
  }
  return sum;
}

/** Inclusive, local YYYY-MM-DD keys. */
export function dayRange(from: string, to: string, days: Record<string, KeptTotals>): KeptTotals {
  return sumTotals(Object.entries(days).filter(([key]) => key >= from && key <= to).map(([, day]) => day));
}

export function timeSummary(anciens: Record<string, KeptTotals>, beats: Beat[], now: Date, deps?: Record<string, { noms: string[] }>): TimeSummary {
  const raw = creditTotals(beats, deps);
  const start = new Date(now);
  start.setDate(start.getDate() - 6);
  const from = dayKey(start);
  const to = dayKey(now);
  const all = sumTotals([...Object.values(anciens), ...Object.values(raw)]);
  const week = sumTotals([dayRange(from, to, anciens), dayRange(from, to, raw)]);
  const agentsOf = (key: string): Record<string, number> => (Object.hasOwn(all.agentsLangages ?? {}, key) ? { ...all.agentsLangages![key] } : {});
  return {
    frameworks: Object.fromEntries(Object.entries(all.frameworks ?? {}).map(([key,total]) => [key,{total,semaine: week.frameworks?.[key] ?? 0}])),
    total: all.total,
    semaine: week.total,
    agents: { ...all.agents },
    langages: Object.fromEntries(Object.entries(all.langages).map(([key, total]) => [key, {
      total, semaine: Object.hasOwn(week.langages, key) ? week.langages[key] : 0, agents: agentsOf(key),
    }])),
  };
}

const folderOf = (file: string): string => file.includes("/") ? file.slice(0, file.lastIndexOf("/")) : ".";

/** Keep intervening beats: filtering first would bridge gaps across projects or languages. */
function visitCredits(beats: Beat[], visit: (beat: Beat, seconds: number) => void): void {
  const sorted = [...beats].sort((a, b) => a.time - b.time);
  for (let i = 0; i + 1 < sorted.length; i++) {
    const gap = sorted[i + 1].time - sorted[i].time;
    if (gap <= 0 || gap >= GAP_MS) continue;
    const seconds = Math.round(gap / 1000);
    if (seconds > 0) visit(sorted[i], seconds);
  }
}

export function languageFolders(beats: Beat[], project: string, family: string): Array<{ dir: string; s: number }> {
  const folders: Record<string, number> = {};
  visitCredits(beats, (beat, seconds) => {
    if (beat.project === project && familyOf(beat.language) === family) addTo(folders, folderOf(beat.file), seconds);
  });
  return Object.entries(folders).map(([dir, s]) => ({ dir, s })).sort((a, b) => b.s - a.s || a.dir.localeCompare(b.dir));
}

export function testFolders(beats: Beat[], project: string, family: string): string[] {
  const folders: Record<string, number> = {};
  for (const beat of beats) {
    if (beat.project === project && familyOf(beat.language) === family && TEST_FILE.test(beat.file)) addTo(folders, folderOf(beat.file), 1);
  }
  return Object.entries(folders).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([dir]) => dir);
}

export function projectLanguages(beats: Beat[], project: string, since: number): Array<{ family: string; s: number }> {
  const languages: Record<string, number> = {};
  visitCredits(beats, (beat, seconds) => {
    const family = familyOf(beat.language);
    if (beat.project === project && beat.time >= since && family !== null) addTo(languages, family, seconds);
  });
  return Object.entries(languages).map(([family, s]) => ({ family, s })).sort((a, b) => b.s - a.s || a.family.localeCompare(b.family));
}
