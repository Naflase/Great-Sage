import type { Beat, Dependencies } from "./beats.js";
import { RETENTION_DAYS, THROTTLE_MS, WRITE_THROTTLE_MS } from "./beatRules.js";
import { creditTotals, keep, sumTotals, type KeptTotals } from "./workTime.js";

export interface WorkData {
  version: 1;
  battements: Beat[];
  anciens: Record<string, KeptTotals>;
  dependances: Record<string, { noms: string[]; date: string }>;
}

export const EMPTY_WORK: WorkData = { version: 1, battements: [], anciens: {}, dependances: {} };
export const MAX_BEATS = 30_000;

/** Freeze discarded beats, using the first kept beat to close the last discarded gap. */
export function prune(d: WorkData, now: Date): WorkData {
  const cutoff = new Date(now.getTime() - RETENTION_DAYS * 86_400_000);
  cutoff.setHours(0, 0, 0, 0);
  const sorted = [...d.battements].sort((a, b) => a.time - b.time);
  let count = 0;
  while (count < sorted.length && sorted[count].time < cutoff.getTime()) count++;
  count = Math.max(count, sorted.length - MAX_BEATS);
  const anciens = { ...d.anciens };
  for (const [day, totals] of Object.entries(creditTotals(count > 0 ? sorted.slice(0, count + 1) : [], d.dependances))) {
    const frozen = keep(totals);
    anciens[day] = Object.hasOwn(anciens, day) ? sumTotals([anciens[day], frozen]) : frozen;
  }
  return { ...d, battements: sorted.slice(count), anciens };
}

/**
 * Per-project/file throttling. A write is throttled only against earlier writes (10 s), so a save right after an edit
 * is kept; any other beat waits 2 min after any beat. Existing beats always survive.
 */
export function addBeats(d: WorkData, beats: Beat[], now: Date): { data: WorkData; kept: number } {
  const key = (b: Beat): string => JSON.stringify([b.project, b.file]);
  const identity = (b: Beat): string => JSON.stringify([b.project, b.file, b.time]);
  const seen = new Set(d.battements.map(identity));
  const latest = new Map<string, number>();
  const latestWrite = new Map<string, number>();
  const events = d.battements.map(beat => ({ beat, existing: true }))
    .concat(beats.map(beat => ({ beat, existing: false })))
    .sort((a, b) => a.beat.time - b.beat.time || Number(b.existing) - Number(a.existing));
  const battements: Beat[] = [];
  let kept = 0;
  for (const { beat, existing } of events) {
    const k = key(beat);
    const previous = beat.isWrite ? latestWrite.get(k) : latest.get(k);
    if (!existing) {
      if (seen.has(identity(beat))) continue;
      if (previous !== undefined && beat.time - previous < (beat.isWrite ? WRITE_THROTTLE_MS : THROTTLE_MS)) continue;
      kept++;
      seen.add(identity(beat));
    }
    battements.push(beat);
    latest.set(k, beat.time);
    if (beat.isWrite) latestWrite.set(k, beat.time);
  }
  return { data: prune({ ...d, battements }, now), kept };
}

export function setDependencies(d: WorkData, dep: Dependencies, now: Date): WorkData {
  const dependances = { ...d.dependances };
  if (!dep.actif || dep.noms.length === 0) delete dependances[dep.project];
  else dependances[dep.project] = { noms: [...dep.noms], date: now.toISOString() };
  return { ...d, dependances };
}
