import type { PendingConfirm } from "./types.js";

export interface NoteConfirm { kind: PendingConfirm["kind"]; allowAll: boolean }
export interface Note {
  id: string;
  jp: string;
  fr: string;
  important: boolean;
  at: number;
  confirm?: NoteConfirm;
}
export interface NoteStack { visible: Note[]; waiting: Note[] }

export const NOTE_MS = 30_000;
export const NOTE_MAX = 3;
export const EMPTY_NOTES: NoteStack = { visible: [], waiting: [] };

const ordinary = (n: Note): boolean => !n.important && !n.confirm;

export function pushNote(s: NoteStack, n: Note): NoteStack {
  if (s.visible.some(item => item.id === n.id)) {
    return { ...s, visible: s.visible.map(item => item.id === n.id ? n : item) };
  }
  if (s.waiting.some(item => item.id === n.id)) {
    return { ...s, waiting: s.waiting.map(item => item.id === n.id ? n : item) };
  }
  if (s.visible.length < NOTE_MAX) return { ...s, visible: [...s.visible, n] };
  const oldest = s.visible.findIndex(ordinary);
  if (oldest < 0) return { ...s, waiting: [...s.waiting, n] };
  return { ...s, visible: [...s.visible.filter((_, i) => i !== oldest), n] };
}

function retainNotes(s: NoteStack, keep: (n: Note) => boolean): NoteStack {
  const visible = s.visible.filter(keep);
  const waiting = s.waiting.filter(keep);
  const count = Math.min(NOTE_MAX - visible.length, waiting.length);
  return { visible: [...visible, ...waiting.slice(0, count)], waiting: waiting.slice(count) };
}

export function closeNote(s: NoteStack, id: string): NoteStack {
  return retainNotes(s, n => n.id !== id);
}

export function expireNotes(s: NoteStack, now: number): NoteStack {
  return retainNotes(s, n => !ordinary(n) || n.at + NOTE_MS > now);
}

export function nextExpiry(s: NoteStack): number | null {
  let next: number | null = null;
  for (const n of [...s.visible, ...s.waiting]) {
    if (ordinary(n)) next = Math.min(next ?? Infinity, n.at + NOTE_MS);
  }
  return next;
}

export function keepConfirms(s: NoteStack, open: ReadonlySet<string>): NoteStack {
  return retainNotes(s, n => !n.confirm || open.has(n.id));
}
