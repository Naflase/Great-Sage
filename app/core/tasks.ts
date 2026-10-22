import { norm } from "./quick.js";
import { cleanTaskText, cleanTitle } from "./untrusted.js";

export { TASK_TEXT_MAX } from "./untrusted.js";
export const TASKS_PER_SOURCE = 50;
export const AUTO_STRIKES_MAX = 3;

export type TaskSource = "fichier" | "dictee" | "todo";
export interface Task { id: string; texte: string; source: TaskSource }
export interface Strike { id: string; commit: string; at: string; auto: boolean }

const STOP_WORDS = new Set([
  "avec", "dans", "pour", "sans", "sous", "sur", "les", "des", "une", "aux", "est", "etre", "que", "qui",
  "and", "are", "for", "from", "into", "that", "the", "these", "this", "those", "with", "without",
]);

export function parseTaskFile(text: string): Task[] {
  const out: Task[] = [];
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*[-*] \[ \]\s+(.+)$/.exec(line);
    const texte = match ? cleanTaskText(match[1]) : null;
    if (texte !== null) out.push({ id: norm(texte), texte, source: "fichier" });
    if (out.length === TASKS_PER_SOURCE) break;
  }
  return out;
}

export function parseTodoLines(grepOut: string): Task[] {
  const out: Task[] = [];
  for (const line of grepOut.split(/\r?\n/)) {
    const content = /^.+?:\d+:(.*)$/.exec(line)?.[1];
    const match = content ? /\bTODO(?::|\([^)]*\):?|(?= ))\s*(.*)$/.exec(content) : null;
    const texte = match ? cleanTaskText(match[1]) : null;
    if (texte !== null) out.push({ id: norm(texte), texte, source: "todo" });
    if (out.length === TASKS_PER_SOURCE) break;
  }
  return out;
}

export function openTasks(sources: { fichier: Task[]; dictees: Task[]; todo: Task[] }, strikes: Strike[]): Task[] {
  const struck = new Set(strikes.map((s) => s.id));
  const ids = new Set<string>();
  const texts = new Set<string>();
  const out: Task[] = [];
  for (const task of [...sources.fichier, ...sources.dictees, ...sources.todo]) {
    const identity = norm(task.texte);
    if (struck.has(task.id) || struck.has(identity) || ids.has(task.id) || texts.has(identity)) continue;
    ids.add(task.id);
    texts.add(identity);
    out.push(task);
  }
  return out;
}

export function nextTask(open: Task[]): Task | null {
  return open[0] ?? null;
}

export function strikesFrom(open: Task[], commits: { hash: string; sujet: string }[], refused: Set<string>, now: string): Strike[] {
  const subjects = commits.map((c) => ({ hash: c.hash, sujet: norm(cleanTitle(c.sujet) ?? "") }));
  const out: Strike[] = [];
  const struck = new Set<string>();
  for (const task of open) {
    if (struck.has(task.id)) continue;
    const text = norm(cleanTaskText(task.texte) ?? "");
    if (text === "") continue;
    const words = text.split(" ");
    const significant = [...new Set(words.filter((w) => /^\p{L}{4,}$/u.test(w) && !STOP_WORDS.has(w)))];
    const commit = subjects.find((c) => {
      if (refused.has(`${task.id}|${c.hash}`)) return false;
      // A lone word is too vague, even when it occurs verbatim in a subject.
      if (words.length > 1 && ` ${c.sujet} `.includes(` ${text} `)) return true;
      const subjectWords = new Set(c.sujet.split(" "));
      return significant.length >= 2 && significant.every((w) => subjectWords.has(w));
    });
    if (!commit) continue;
    out.push({ id: task.id, commit: commit.hash, at: now, auto: true });
    struck.add(task.id);
    if (out.length === AUTO_STRIKES_MAX) break;
  }
  return out;
}
