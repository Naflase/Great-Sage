// Pure decisions taken after a task: which aptitudes to ask for, the work rhythm, the step line, the next-step offer.
import type { Ability } from "./catalogue.js";
import type { Aptitudes } from "../brain/task.js";
import type { Summary } from "../brain/events.js";
import { RELECTURE_ITEM_MAX, SUITE_MAX, cleanLine } from "./untrusted.js";
import { t } from "./i18n.js";

export { SUITE_MAX };
export const STEPS_MIN = 3;
export const BRIEF_WINDOW_MS = 10 * 60_000;
export const BRIEF_STARTS = 4;
export const BRIEF_HOUR = 23;
const TITLE_MAX = 60;

/** Text with no angle bracket left (cleanLine only removes closed pairs). */
function plain(v: unknown, max: number): string | null {
  const s = cleanLine(v, max * 2);
  if (s === null) return null;
  return cleanLine(s.replace(/[<>]/g, ""), max);
}

export function aptitudesFor(can: ReadonlySet<Ability>, rythme: "court" | "normal"): Aptitudes {
  const a: Aptitudes = {};
  if (can.has("suite") || can.has("prediction")) a.suite = true;
  if (can.has("relecture")) a.relecture = true;
  if (can.has("etapes")) a.etapes = true;
  if (can.has("rythme") && rythme === "court") a.bref = true;
  if (can.has("autre-approche")) a.autreApproche = true;
  return a;
}

export function rhythm(starts: readonly number[], cuts: number, now: Date): "court" | "normal" {
  const t = now.getTime();
  const recent = starts.filter((s) => s <= t && t - s <= BRIEF_WINDOW_MS).length;
  const h = now.getHours();
  return recent >= BRIEF_STARTS || cuts >= 2 || h >= BRIEF_HOUR || h < 5 ? "court" : "normal";
}

export function stepLine(todos: unknown): { k: number; n: number; titre: string } | null {
  const list = (todos as { todos?: unknown } | null)?.todos;
  if (!Array.isArray(list) || list.length < STEPS_MIN) return null;
  const k = list.findIndex((x) => (x as { status?: unknown } | null)?.status === "in_progress");
  if (k < 0) return null;
  const titre = plain((list[k] as { content?: unknown }).content, TITLE_MAX);
  return titre ? { k: k + 1, n: list.length, titre } : null;
}

export function nextStepOffer(summary: Summary, can: ReadonlySet<Ability>, mine: boolean): string | null {
  if (!mine || summary.status !== "success" || !summary.suite) return null;
  if (!can.has("prediction") && !can.has("suite")) return null;
  return plain(summary.suite, SUITE_MAX);
}

/** The task starts still inside the rhythm window, with this one: the list stays bounded. */
export function recentStarts(starts: readonly number[], now: number): number[] {
  return [...starts.filter((s) => s <= now && now - s <= BRIEF_WINDOW_MS), now];
}

/** What a user's task asks the brain for (undefined: no aptitude, today's behaviour). `cuts`: suggestions' coupures (ISO). */
export function taskAptitudes(can: ReadonlySet<Ability>, starts: readonly number[], cuts: readonly string[], now: Date): Aptitudes | undefined {
  const t0 = now.getTime();
  const recentCuts = cuts.filter((c) => { const at = Date.parse(c); return at <= t0 && t0 - at <= BRIEF_WINDOW_MS; }).length;
  const a = aptitudesFor(can, rhythm(starts, recentCuts, now));
  return Object.keys(a).length ? a : undefined;
}

/** The step line shown during a task (Pensée parallèle only). */
export function stepText(can: ReadonlySet<Ability>, step: { k: number; n: number; titre: string } | undefined): string | null {
  if (!step || !can.has("etapes")) return null;
  const titre = plain(step.titre, TITLE_MAX);
  return titre ? t("afterTask.step", { k: step.k, n: step.n, titre }) : null;
}

/** The report's chips with the self-review findings (Œil d'expert) after them. */
export function withReview(summary: Summary, can: ReadonlySet<Ability>): Summary {
  if (!can.has("relecture") || !summary.relecture?.length) return summary;
  const items = summary.relecture.map((r) => plain(r, RELECTURE_ITEM_MAX)).filter((r): r is string => r !== null);
  return items.length ? { ...summary, chips: [...summary.chips, ...items.map((item) => t("afterTask.review", { item }))] } : summary;
}
