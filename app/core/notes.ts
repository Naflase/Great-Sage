import type { PendingConfirm } from "./types.js";

export interface NoteConfirm { kind: PendingConfirm["kind"]; allowAll: boolean }
export interface Note {
  id: string;
  jp: string;
  fr: string;
  important: boolean;
  // Reset to the display time when promoted from waiting.
  at: number;
  confirm?: NoteConfirm;
}
export interface NoteStack { visible: Note[]; waiting: Note[] }

export const NOTE_MS = 30_000;
export const NOTE_MAX = 3;
export const WAITING_MAX = 20;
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
  if (s.waiting.length) {
    let waiting = [...s.waiting, n];
    const ordinaryCount = waiting.filter(ordinary).length;
    if (ordinaryCount > WAITING_MAX) {
      const dropIndex = waiting.findIndex(ordinary);
      waiting = waiting.filter((_, i) => i !== dropIndex);
    }
    return { ...s, waiting };
  }
  const oldest = s.visible.findIndex(ordinary);
  if (oldest < 0) return { ...s, waiting: [...s.waiting, n] };
  return { ...s, visible: [...s.visible.filter((_, i) => i !== oldest), n] };
}

function fillNotes({ visible, waiting }: NoteStack, now: number): NoteStack {
  const count = Math.min(NOTE_MAX - visible.length, waiting.length);
  const shown = waiting.slice(0, count).map(n => ({ ...n, at: now }));
  return { visible: [...visible, ...shown], waiting: waiting.slice(count) };
}

function retainNotes(s: NoteStack, keep: (n: Note) => boolean, now: number): NoteStack {
  return fillNotes({ visible: s.visible.filter(keep), waiting: s.waiting.filter(keep) }, now);
}

export function closeNote(s: NoteStack, id: string, now: number): NoteStack {
  return retainNotes(s, n => n.id !== id, now);
}

export function expireNotes(s: NoteStack, now: number): NoteStack {
  return fillNotes({
    visible: s.visible.filter(n => !ordinary(n) || n.at + NOTE_MS > now),
    waiting: s.waiting,
  }, now);
}

export function nextExpiry(s: NoteStack): number | null {
  let next: number | null = null;
  for (const n of s.visible) {
    if (ordinary(n)) next = Math.min(next ?? Infinity, n.at + NOTE_MS);
  }
  return next;
}

export function keepConfirms(s: NoteStack, open: ReadonlySet<string>, now: number): NoteStack {
  return retainNotes(s, n => !n.confirm || open.has(n.id), now);
}
