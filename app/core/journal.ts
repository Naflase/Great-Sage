import { t, plural, formatCount, formatDate } from "./i18n.js";
import { clip, looksSecret } from "./learning.js";
import type { Line } from "./lines.js";

/** What the Sage lived (spec conscience §2): local, never versioned, data only. */
export type EntryType = "tache" | "appris" | "oubli" | "competence" | "evolution" | "projet" | "remarque";
export const ENTRY_TYPES: EntryType[] = ["tache", "appris", "oubli", "competence", "evolution", "projet", "remarque"];

export interface JournalEntry {
  date: string;
  /** Start of a task, when known; lets session remarks distinguish work from pauses. */
  debut?: string;
  type: EntryType;
  texte: string;
  projet?: string;
  issue?: "reussie" | "echouee" | "arretee";
  /** attempts of the task, when it took more than one (spec réessai §3) */
  tentatives?: number;
  /** the user accepted every step of this task (lot C: a repeated task may run without asking) */
  toutAccepte?: true;
}

/** When the last remark was made, and which types were already used today. */
export interface RemarkLog { derniere: string | null; jour: string; types: string[]; pending?: Array<{ type: "echecs" | "cap"; n: number; date: string }> }

export interface JournalData { version: 1; entries: JournalEntry[]; remarques: RemarkLog }

export const EMPTY_JOURNAL: JournalData = { version: 1, entries: [], remarques: { derniere: null, jour: "", types: [] } };
export const JOURNAL_DAYS = 90;
export const MAX_ENTRIES = 2000;
const DAY = 24 * 60 * 60 * 1000;

export const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Persisted redaction markers are protocol values; translate only their displayed representation. */
export const MASKED_COMMAND = "(commande masquée)";
const FORGOTTEN = "(oublié)";

export function commandText(command: string): string {
  return looksSecret(command) ? MASKED_COMMAND : clip(command, 80);
}

export function addEntry(j: JournalData, e: Omit<JournalEntry, "date">, now: Date): JournalData {
  const cutoff = now.getTime() - JOURNAL_DAYS * DAY;
  const kept = j.entries.filter((x) => new Date(x.date).getTime() >= cutoff);
  return { ...j, entries: [...kept, { ...e, date: now.toISOString() }].slice(-MAX_ENTRIES) };
}

export function hasRecentProject(j: JournalData, project: string, now: Date): boolean {
  const cutoff = now.getTime() - JOURNAL_DAYS * DAY;
  return j.entries.some((entry) => {
    const at = Date.parse(entry.date);
    return entry.type === "projet" && entry.texte === project && at >= cutoff && at <= now.getTime();
  });
}

export type Period = "aujourdhui" | "hier" | "semaine";

export function entriesFor(j: JournalData, period: Period, now: Date): JournalEntry[] {
  // calendar days, not 24-hour blocks: a clock change makes a day 23 or 25 hours long
  const midnight = (daysBack: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysBack).getTime();
  const start = midnight(0);
  const [from, to] = period === "aujourdhui" ? [start, Infinity] : period === "hier" ? [midnight(1), start] : [midnight(6), Infinity];
  return j.entries.filter((e) => {
    const t = new Date(e.date).getTime();
    return t >= from && t < to && t <= now.getTime() + 60_000;
  });
}

const LABELS: Record<EntryType, string> = {
  get tache() { return t("journal.task"); }, get appris() { return t("journal.learned"); },
  get oubli() { return t("journal.forgotten"); }, get competence() { return t("journal.skill"); },
  get evolution() { return t("journal.evolution"); }, get projet() { return t("journal.project"); },
  get remarque() { return t("journal.remark"); },
};
const ISSUES = {
  get reussie() { return t("journal.success"); }, get echouee() { return t("journal.failure"); },
  get arretee() { return t("journal.stopped"); },
};

/** « 09:05 tâche échouée : « analyse ce projet » » — a line of data for the narration. */
export function describeEntry(e: JournalEntry): string {
  const d = new Date(e.date);
  const time = formatDate(d, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const what = e.type === "tache" && e.issue ? `${LABELS.tache} ${ISSUES[e.issue]}` : LABELS[e.type];
  const text = e.texte.split(" ; ").map(part => part === MASKED_COMMAND ? t("journal.maskedCommand") : part === FORGOTTEN ? t("journal.forgottenMarker") : part).join(" ; ");
  return t("journal.describe", { time, what, text });
}

const KANJI = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];
const jpCount = (n: number) => (n <= 10 ? KANJI[n] : String(n));
const WHEN_FR: Record<Period, string> = {
  get aujourdhui() { return t("journal.today"); }, get hier() { return t("journal.yesterday"); },
  get semaine() { return t("journal.week"); },
};
const WHEN_JP: Record<Period, string> = { aujourdhui: "今日", hier: "昨日", semaine: "今週" };


/** Fallback when Claude cannot narrate: counts only. */
export function localSummary(entries: JournalEntry[], period: Period): Line {
  const tasks = entries.filter((e) => e.type === "tache");
  const failed = tasks.filter((e) => e.issue === "echouee").length;
  const learned = entries.filter((e) => e.type === "appris").length;
  if (!tasks.length && !learned) return { jp: "告。特筆すべき出来事はありません。", fr: t("journal.nothingNotable", { period: WHEN_FR[period] }) };
  const head = WHEN_FR[period].charAt(0).toUpperCase() + WHEN_FR[period].slice(1);
  const fails = failed ? ` (${plural(failed, { one: t("journal.failuresOne", { n: formatCount(failed) }), other: t("journal.failuresOther", { n: formatCount(failed) }) })})` : "";
  return {
    jp: `告。${WHEN_JP[period]}は${jpCount(tasks.length)}件のタスクを行いました。`,
    fr: t("journal.summary", { period: head, tasks: plural(tasks.length, { one: t("journal.tasksOne", { n: formatCount(tasks.length) }), other: t("journal.tasksOther", { n: formatCount(tasks.length) }) }), failures: fails, learned: plural(learned, { one: t("journal.thingsOne", { n: formatCount(learned) }), other: t("journal.thingsOther", { n: formatCount(learned) }) }) }),
  };
}

/** « Oublie »: what was forgotten leaves the journal too (spec conscience §2, review fix). */
export function forgetInJournal(j: JournalData, texts: string[] | "tout"): JournalData {
  const entries = j.entries.map((e) => {
    if (e.type !== "appris") return e;
    if (texts === "tout") return { ...e, texte: FORGOTTEN };
    const parts = e.texte.split(" ; ").map((p) => (texts.some((t) => t && (p === t || p.includes(t))) ? FORGOTTEN : p));
    return { ...e, texte: parts.join(" ; ") };
  });
  return { ...j, entries };
}
