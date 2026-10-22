import type { LearnData, LearnProject, NotionState } from "./learnStore.js";
import { NOTIONS_MAX } from "./learnTypes.js";
import { dayKey } from "./rituals.js";
import { cleanNotionId } from "./untrusted.js";

function mark(p: LearnProject, ids: readonly string[], now: Date, action: "seen" | "review" | "understood"): LearnProject {
  const notions = { ...p.notions };
  const stamp = now.toISOString();
  for (const raw of ids) {
    const id = cleanNotionId(raw);
    if (!id) continue;
    const previous = Object.hasOwn(notions, id) ? notions[id] : undefined;
    if (!previous && Object.keys(notions).length >= NOTIONS_MAX) {
      const oldest = Object.entries(notions).filter(([, n]) => n.etat === "vue")
        .sort((a, b) => Date.parse(a[1].vue ?? "1970-01-01") - Date.parse(b[1].vue ?? "1970-01-01"))[0];
      if (!oldest) continue;
      delete notions[oldest[0]];
    }
    notions[id] = action === "review"
      ? { etat: "a_revoir", vue: previous?.vue ?? null, revoir: stamp }
      : { etat: previous?.etat === "a_revoir" && action === "seen" ? "a_revoir" : "vue", vue: stamp,
        revoir: action === "seen" ? previous?.revoir ?? null : null };
  }
  return { ...p, notions };
}

export function markSeen(p: LearnProject, notions: readonly string[], now: Date): LearnProject {
  return mark(p, notions, now, "seen");
}
export function markReview(p: LearnProject, notions: readonly string[], now: Date): LearnProject {
  return mark(p, notions, now, "review");
}
export function markUnderstood(p: LearnProject, notions: readonly string[], now: Date): LearnProject {
  return mark(p, notions, now, "understood");
}

export function pickReview(d: LearnData, hasCached: (notion: string) => boolean, now: number): { projet: string; notion: string } | null {
  const today = dayKey(now);
  if (d.revue.jour === today) return null;
  let selected: { projet: string; notion: string } | null = null;
  let oldest = Infinity;
  for (const [projet, p] of Object.entries(d.projets)) {
    for (const [notion, n] of Object.entries(p.notions)) {
      const at = Date.parse(n.revoir ?? "");
      if (cleanNotionId(notion) !== notion || n.etat !== "a_revoir" || !Number.isFinite(at)
        || at > now || dayKey(at) >= today || at >= oldest || !hasCached(notion)) continue;
      selected = { projet, notion };
      oldest = at;
    }
  }
  return selected;
}

export function reviewOffered(d: LearnData, now: number): LearnData {
  return { ...d, revue: { jour: dayKey(now) } };
}
export function notionLabel(id: string): string {
  return cleanNotionId(id)?.replace(/-/g, " ") ?? "";
}
export function summary(p: LearnProject): { vues: string[]; aRevoir: string[]; pasVues: string[] } {
  const result = { vues: [] as string[], aRevoir: [] as string[], pasVues: [] as string[] };
  const groups: Record<NotionState["etat"], keyof typeof result> = { vue: "vues", a_revoir: "aRevoir", pas_vue: "pasVues" };
  for (const [id, n] of Object.entries(p.notions)) {
    if (cleanNotionId(id) === id) result[groups[n.etat]].push(id);
  }
  return result;
}
