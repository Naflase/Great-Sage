import type { MemoryContext } from "../brain/prompt.js";
import type { Learned } from "../brain/events.js";
import { type Gain, type GrowthData, learnAuto, reward } from "./growth.js";
import { habitsView } from "./habits.js";
import { filterLearned, negated, opposite } from "./learning.js";
import { EMPTY_MEMORY, type MemoryData } from "./memoryStore.js";

export const MAX_FAITS = 100;
export const MAX_LECONS = 50;
export const MAX_PROJETS = 30;

/** What one task taught, so that « oublie ça » can take it back. */
export interface LearnedRecord {
  faits: string[];
  lecon: string | null;
  projet: { dir: string; before: string | null } | null;
}

function merge(a: Gain, b: Gain): Gain {
  return { data: b.data, unlocked: [...a.unlocked, ...b.unlocked] };
}

/** Oldest auto-learned facts leave first; dictated preferences are kept. */
function capFacts(d: GrowthData, max: number): GrowthData {
  const prefs = [...d.preferences];
  while (prefs.length > max) {
    const i = prefs.findIndex((p) => p.origine === "auto");
    if (i < 0) break;
    prefs.splice(i, 1);
  }
  return prefs.length === d.preferences.length ? d : { ...d, preferences: prefs };
}

/** `limits`: facts and lessons kept, raised by skills (Mémoire étendue, Palais de mémoire…). */
export function learnFrom(mem: MemoryData, growth: GrowthData, raw: Learned, projectDir: string, objectif: number, now: string,
  limits: { faits: number; lecons: number } = { faits: MAX_FAITS, lecons: MAX_LECONS }):
  { memory: MemoryData; gain: Gain; record: LearnedRecord | null } {
  const f = filterLearned(raw, { faits: growth.preferences.map((p) => p.texte), lecons: mem.lecons.map((l) => l.texte) });
  let gain: Gain = { data: growth, unlocked: [] };
  const faits: string[] = [];
  for (const fact of f.faits) {
    const against = gain.data.preferences.filter((p) => opposite(p.texte, fact));
    if (against.some((p) => p.origine !== "auto")) continue; // what the user dictated wins over what Claude noticed
    if (against.length) { // a noticed fact that changed: the newer one replaces the older
      gain = { ...gain, data: { ...gain.data, preferences: gain.data.preferences.filter((p) => !against.includes(p)) } };
    }
    const r = learnAuto(gain.data, fact, objectif, now);
    if (r.added) { faits.push(r.data.preferences.at(-1)!.texte); gain = merge(gain, r); } // as stored (final period removed)
  }
  if (faits.length) gain = { ...gain, data: capFacts(gain.data, limits.faits) };
  let memory = mem;
  if (f.lecon) {
    memory = { ...memory, lecons: [...memory.lecons, { texte: f.lecon, projet: projectDir, date: now }].slice(-limits.lecons) };
    gain = merge(gain, reward(gain.data, "leçon", 20, objectif, now));
  }
  let projet: LearnedRecord["projet"] = null;
  if (f.projet && f.projet !== memory.projets[projectDir]?.resume) {
    projet = { dir: projectDir, before: memory.projets[projectDir]?.resume ?? null };
    const entries = Object.entries({ ...memory.projets, [projectDir]: { resume: f.projet, maj: now } })
      .sort((a, b) => a[1].maj.localeCompare(b[1].maj)).slice(-MAX_PROJETS);
    memory = { ...memory, projets: Object.fromEntries(entries) };
  }
  const record = faits.length || f.lecon || projet ? { faits, lecon: f.lecon, projet } : null;
  return { memory, gain, record };
}

export function undoLearning(mem: MemoryData, growth: GrowthData, rec: LearnedRecord): { memory: MemoryData; growth: GrowthData } {
  const g = { ...growth, preferences: growth.preferences.filter((p) => !(p.origine === "auto" && rec.faits.includes(p.texte))) };
  let lecons = mem.lecons;
  if (rec.lecon) {
    const i = lecons.map((l) => l.texte).lastIndexOf(rec.lecon);
    if (i >= 0) lecons = lecons.filter((_, k) => k !== i);
  }
  const projets = { ...mem.projets };
  if (rec.projet) {
    if (rec.projet.before === null) delete projets[rec.projet.dir];
    else projets[rec.projet.dir] = { ...projets[rec.projet.dir], resume: rec.projet.before };
  }
  return { memory: { ...mem, lecons, projets }, growth: g };
}

const words = (t: string) => t.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ")
  .split(" ").filter((w) => w.length >= 3);

export function forgetLesson(mem: MemoryData, texte: string): { memory: MemoryData; removed: string | null } {
  const wanted = new Set(words(texte));
  let best = -1, score = 0;
  mem.lecons.forEach((l, i) => {
    const s = words(l.texte).filter((w) => wanted.has(w)).length;
    if (s > score) [best, score] = [i, s];
  });
  if (best < 0) return { memory: mem, removed: null };
  return { memory: { ...mem, lecons: mem.lecons.filter((_, i) => i !== best) }, removed: mem.lecons[best].texte };
}

/** « oublie que … »: the best match among facts and lessons, only if most of its words were said. */
export function forgetClosest(mem: MemoryData, growth: GrowthData, texte: string):
  { memory: MemoryData; growth: GrowthData; removed: string | null } {
  const wanted = new Set(words(texte));
  const score = (t: string) => {
    const w = words(t);
    return w.length ? w.filter((x) => wanted.has(x)).length / w.length : 0;
  };
  let best: { kind: "fait" | "lecon"; index: number; score: number } | null = null;
  growth.preferences.forEach((p, index) => {
    if (negated(p.texte) !== negated(texte)) return; // « oublie que je n'utilise plus pnpm » never removes « utilise pnpm »
    const s = score(p.texte);
    if (s >= 0.5 && (!best || s > best.score)) best = { kind: "fait", index, score: s };
  });
  mem.lecons.forEach((l, index) => {
    const s = score(l.texte);
    if (s >= 0.5 && (!best || s > best.score)) best = { kind: "lecon", index, score: s };
  });
  const found = best as { kind: "fait" | "lecon"; index: number } | null;
  if (!found) return { memory: mem, growth, removed: null };
  if (found.kind === "fait") {
    return { memory: mem, growth: { ...growth, preferences: growth.preferences.filter((_, i) => i !== found.index) },
      removed: growth.preferences[found.index].texte };
  }
  return { memory: { ...mem, lecons: mem.lecons.filter((_, i) => i !== found.index) }, growth, removed: mem.lecons[found.index].texte };
}

export function memoryContext(mem: MemoryData, projectDir: string, now: Date): MemoryContext {
  const here = mem.lecons.filter((l) => l.projet === projectDir).reverse();
  const general = mem.lecons.filter((l) => l.projet === null).reverse();
  const projet = mem.projets[projectDir]?.resume;
  return {
    ...(projet ? { projet } : {}),
    lecons: [...here, ...general].slice(0, 10).map((l) => l.texte),
    habitudes: habitsView(mem.habitudes, now).slice(0, 5).map((h) => `${h.libelle} (${h.fois} fois en 14 jours)`),
  };
}

export type MemoryKind = "fait" | "projet" | "lecon" | "habitude";

export interface MemoryView {
  faits: Array<{ id: string; texte: string; auto: boolean }>;
  projets: Array<{ id: string; resume: string }>;
  lecons: Array<{ id: string; texte: string; projet: string | null }>;
  habitudes: Array<{ id: string; libelle: string; fois: number }>;
  /** The Sage's inner state, in words (spec conscience §5). */
  etat?: string;
}

export function memoryView(mem: MemoryData, growth: GrowthData, now: Date): MemoryView {
  return {
    faits: growth.preferences.map((p) => ({ id: p.texte, texte: p.texte, auto: p.origine === "auto" })),
    projets: Object.entries(mem.projets).map(([id, p]) => ({ id, resume: p.resume })),
    lecons: mem.lecons.map((l) => ({ id: l.texte, texte: l.texte, projet: l.projet })),
    habitudes: habitsView(mem.habitudes, now).map((h) => ({ id: h.cle, libelle: h.libelle, fois: h.fois })),
  };
}

export function forgetItem(mem: MemoryData, growth: GrowthData, kind: MemoryKind, id: string): { memory: MemoryData; growth: GrowthData } {
  switch (kind) {
    case "fait":
      return { memory: mem, growth: growth.preferences.some((p) => p.texte === id)
        ? { ...growth, preferences: growth.preferences.filter((p) => p.texte !== id) } : growth };
    case "projet": {
      if (!Object.hasOwn(mem.projets, id)) return { memory: mem, growth };
      const projets = { ...mem.projets };
      delete projets[id];
      return { memory: { ...mem, projets }, growth };
    }
    case "lecon":
      return { memory: mem.lecons.some((l) => l.texte === id) ? { ...mem, lecons: mem.lecons.filter((l) => l.texte !== id) } : mem, growth };
    case "habitude": {
      if (!Object.hasOwn(mem.habitudes, id)) return { memory: mem, growth };
      const habitudes = { ...mem.habitudes };
      delete habitudes[id];
      return { memory: { ...mem, habitudes }, growth };
    }
  }
}

/** « Tout oublier »: memory and preferences go; points and skills already earned stay. */
export function forgetAll(mem: MemoryData, growth: GrowthData): { memory: MemoryData; growth: GrowthData } {
  return { memory: structuredClone(EMPTY_MEMORY), growth: { ...growth, preferences: [] } };
}
