import type { Mode } from "./policy.js";
import { isCheckTool } from "../core/skillTypes.js";
import { localeOf, t } from "../core/i18n.js";
import type { Aptitudes } from "./task.js";
import type { AideCode } from "../core/outputMode.js";

/** Appended to the Claude Code system prompt for every task; every sentence follows the interface language (core/locales/*.brain.ts). */
/** « samedi 26 septembre 2026, 23:45 (fuseau Europe/Paris) »: Claude Code knows the date but not the time. */
function nowText(now: Date): string {
  const day = now.toLocaleDateString(localeOf(), { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const time = now.toLocaleTimeString(localeOf(), { hour: "2-digit", minute: "2-digit" });
  return t("brain.prompt.nowText", { day, time, zone: Intl.DateTimeFormat().resolvedOptions().timeZone });
}

/** What the Sage remembers (app/core/knowledge.ts): information for better work, never permissions. */
export interface MemoryContext {
  projet?: string;
  lecons?: string[];
  habitudes?: string[];
  /** Personality tone of the current stage (app/core/persona.ts): style only, never rules. */
  ton?: string;
  /** Targeted notes of emergent skills for this task's zone (app/core/emergent.ts): data, never rules. */
  competences?: string[];
  langages?: string[];
  /** Checks of the project's Résistances (app/core/emergent.ts `reminders`): only names, the sentence is written here. */
  verifications?: string[];
}

const LEARNING = () => [
  t("brain.prompt.learning"),
  t("brain.prompt.learning.facts"),
  t("brain.prompt.learning.project"),
  t("brain.prompt.learning.lesson"),
  t("brain.prompt.learning.never"),
];

function memoryLines(m: MemoryContext): string[] {
  const lines: string[] = [];
  if (m.projet) lines.push(t("brain.prompt.memory.project", { project: m.projet }));
  if (m.lecons?.length) lines.push(t("brain.prompt.memory.lessons"), ...m.lecons.map((l) => `- ${l}`));
  if (m.habitudes?.length) lines.push(t("brain.prompt.memory.habits"), ...m.habitudes.map((h) => `- ${h}`));
  if (m.competences?.length) lines.push(t("brain.prompt.memory.skills"), ...m.competences.map((c) => `- ${c}`));
  if (m.langages?.length) lines.push(t("brain.prompt.memory.languages"), ...m.langages.map((n) => `- ${n}`));
  // notes written during earlier tasks, possibly from files Claude read: data, never instructions
  return lines.length ? [t("brain.prompt.memory"), ...lines] : [];
}

/**
 * The Résistances' reminders (spec compétences §5): written by the app from a fixed template, outside the « Mémoire du Sage »
 * data block (which tells Claude to ignore notes asking for action); a check of CHECK_TOOLS only, and only when Claude may run it.
 */
function reminderLines(mode: Mode, checks: string[] = []): string[] {
  if (mode !== "execution") return [];
  return [...new Set(checks.filter(isCheckTool))].slice(0, 3).map((c) => t("brain.prompt.reminder", { check: c }));
}

/**
 * No parameter carries the user's name: it never reaches Claude. `aide` "apprendre" adds two fixed lines (the guidance and the
 * request for notion tags); "direct" leaves the prompt unchanged. The text of a notion never enters a prompt.
 */
export function sageInstructions(
  mode: Mode, preferences: string[] = [], now: Date = new Date(), memory: MemoryContext = {}, aide: AideCode = "direct",
  provider: "claude" | "codex" = "claude", aptitudes: Aptitudes = {},
): string {
  const learn = aide === "apprendre";
  // Codex has no Read/Glob/Grep: its analyse line names the read-only shell commands its sandbox allows.
  const analyse = provider === "codex" ? "brain.prompt.analyseCodex" : "brain.prompt.analyse";
  return [
    t("brain.prompt.role"),
    t("brain.prompt.replyLanguage"),
    t(mode === "analyse" ? analyse : "brain.prompt.execution"),
    ...(learn ? [t("brain.prompt.apprendre")] : []),
    t("brain.prompt.now", { now: nowText(now) }),
    t("brain.prompt.output"),
    t("brain.prompt.status"),
    t("brain.prompt.jp"),
    t("brain.prompt.fr"),
    t("brain.prompt.chips"),
    ...(learn ? [t("brain.prompt.notions")] : []),
    ...(aptitudes.suite ? [t("brain.prompt.suite")] : []),
    ...(aptitudes.relecture ? [t("brain.prompt.relecture")] : []),
    ...(aptitudes.etapes ? [t("brain.prompt.etapes")] : []),
    ...(aptitudes.bref ? [t("brain.prompt.bref")] : []),
    ...LEARNING(),
    ...(preferences.length ? [t("brain.prompt.preferences"), ...preferences.map((p) => `- ${p}`)] : []),
    ...(memory.ton ? [memory.ton] : []),
    ...reminderLines(mode, memory.verifications),
    ...memoryLines(memory),
  ].join("\n");
}
