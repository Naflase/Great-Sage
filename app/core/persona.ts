import { t } from "./i18n.js";
import type { JournalData } from "./journal.js";

/** The Sage's tone matures with growth (spec conscience §4); facts, rules and permissions never change. */
export type Stage = "froid" | "attentif" | "raphael";

export function stageOf(g: { ratio: number; evolved: boolean } | null): Stage {
  if (g?.evolved) return "raphael";
  return (g?.ratio ?? 0) >= 0.5 ? "attentif" : "froid";
}

const TONES: Record<Stage, string> = {
  froid: "froid, factuel, très bref, sans familiarité",
  attentif: "plus nuancé et attentif à ce que fait l'utilisateur, toujours concis",
  raphael: "posé, bienveillant et sûr de toi, comme un conseiller sage",
};

export const toneLine = (s: Stage) => `Ton : ${TONES[s]} (cela ne change ni les faits ni les règles).`;

/** Inner state shown on the orb only (spec conscience §5); Claude never receives it. */
export type Mood = "preoccupe" | "curieux" | "satisfait" | "repos";
export const MOOD_LABELS: Record<Mood, string> = { get preoccupe() { return t("persona.concerned"); }, get curieux() { return t("persona.curious"); }, get satisfait() { return t("persona.satisfied"); }, get repos() { return t("persona.rest"); } };
const WINDOW = 2 * 60 * 60 * 1000;

export function moodOf(j: JournalData, growthJournal: Array<{ date: string; source: string; points: number }>, now: Date): Mood {
  const recent = (d: string) => {
    const t = new Date(d).getTime();
    return t <= now.getTime() && now.getTime() - t <= WINDOW;
  };
  const tasks = j.entries.filter((e) => e.type === "tache" && recent(e.date));
  const failed = tasks.filter((e) => e.issue === "echouee").length;
  if (failed >= 2) return "preoccupe";
  const newFiles = growthJournal.filter((g) => g.source === "fichiers" && recent(g.date)).reduce((n, g) => n + g.points, 0);
  if (j.entries.some((e) => e.type === "projet" && recent(e.date)) || newFiles >= 20) return "curieux";
  if (failed === 0 && tasks.filter((e) => e.issue === "reussie").length >= 3) return "satisfait";
  return "repos";
}
