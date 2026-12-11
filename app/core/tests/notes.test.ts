import { describe, expect, it } from "vitest";
import {
  closeNote, EMPTY_NOTES, expireNotes, keepConfirms, nextExpiry, NOTE_MS, pushNote,
  WAITING_MAX, type Note, type NoteStack,
} from "../notes.js";

const note = (id: string, extra: Partial<Note> = {}): Note => ({
  id, jp: "", fr: id, important: false, at: 100, ...extra,
});
const stack = (...notes: Note[]): NoteStack => notes.reduce(pushNote, EMPTY_NOTES);
const ids = (notes: Note[]) => notes.map(n => n.id);
const important = (id: string) => note(id, { important: true });
const confirm = (id: string) => note(id, { confirm: { kind: "action", allowAll: true } });

describe("written notes", () => {
  it("bounds the waiting queue without evicting protected notes", () => {
    let s = stack(important("i1"), important("i2"), important("i3"));
    for (let i = 0; i < WAITING_MAX + 10; i++) s = pushNote(s, note(`o${i}`));
    expect(s.waiting).toHaveLength(WAITING_MAX);
    expect(s.waiting.every(n => n.important || n.confirm)).toBe(false);
    for (let i = 0; i < 10; i++) s = pushNote(s, confirm(`c${i}`));
    expect(s.waiting.filter(n => n.confirm)).toHaveLength(10);
    for (let i = 0; i < WAITING_MAX + 1; i++) s = pushNote(s, important(`i${i + 4}`));
    expect(s.waiting.filter(n => n.important)).toHaveLength(WAITING_MAX + 1);
    expect(s.waiting.filter(n => n.confirm)).toHaveLength(10);
  });
  it("an ordinary note leaves after 30 s, an important one stays", () => {
    const s = stack(note("o1"), important("i1"));
    expect(expireNotes(s, 30_099)).toEqual(s);
    expect(ids(expireNotes(s, 30_100).visible)).toEqual(["i1"]);
  });

  it("at most three visible; the oldest ordinary leaves first", () => {
    const s = stack(note("o1"), important("i1"), note("o2"), note("o3"));
    expect(ids(s.visible)).toEqual(["i1", "o2", "o3"]);
    expect(s.waiting).toEqual([]);
  });

  it("three important notes: a fourth waits and shows when one closes", () => {
    const s = stack(...["i1", "i2", "i3", "i4", "i5"].map(important));
    expect(ids(s.visible)).toEqual(["i1", "i2", "i3"]);
    expect(ids(s.waiting)).toEqual(["i4", "i5"]);
    const closed = closeNote(s, "i2", 100);
    expect(ids(closed.visible)).toEqual(["i1", "i3", "i4"]);
    expect(ids(closed.waiting)).toEqual(["i5"]);
  });

  it("queues an ordinary note behind three important notes until a place opens", () => {
    const s = stack(important("i1"), important("i2"), important("i3"), note("o1"));
    expect(ids(s.waiting)).toEqual(["o1"]);
    expect(ids(closeNote(s, "i1", 100).visible)).toEqual(["i2", "i3", "o1"]);
  });

  it("a confirmation note never disappears by time", () => {
    const s = stack(confirm("c1"));
    expect(expireNotes(s, 100 + 10 * NOTE_MS)).toEqual(s);
  });

  it("never evicts a confirmation, even without the important flag", () => {
    const s = stack(confirm("c1"), confirm("c2"), confirm("c3"), confirm("c4"), note("o1"));
    expect(ids(s.visible)).toEqual(["c1", "c2", "c3"]);
    expect(ids(s.waiting)).toEqual(["c4", "o1"]);
  });

  it("keepConfirms closes answered confirmations only", () => {
    const s = stack(confirm("c1"), important("i1"), confirm("c2"), confirm("c3"), note("o1"), confirm("c4"));
    const kept = keepConfirms(s, new Set(["c2", "c4"]), 100);
    expect(ids(kept.visible)).toEqual(["i1", "c2", "o1"]);
    expect(ids(kept.waiting)).toEqual(["c4"]);
  });

  it("same id replaces in place", () => {
    const s = stack(important("i1"), important("i2"), important("i3"), important("i4"), important("i5"));
    const visible = important("i2");
    visible.fr = "updated";
    const waiting = note("i4", { at: 500 });
    const replaced = pushNote(pushNote(s, visible), waiting);
    expect(replaced.visible).toEqual([s.visible[0], visible, s.visible[2]]);
    expect(replaced.waiting).toEqual([waiting, s.waiting[1]]);
  });

  it("nextExpiry is the earliest ordinary deadline, null without one", () => {
    expect(nextExpiry(EMPTY_NOTES)).toBeNull();
    expect(nextExpiry(stack(important("i1"), confirm("c1")))).toBeNull();
    expect(nextExpiry(stack(note("o1", { at: 500 }), note("o2"), confirm("c1")))).toBe(30_100);
    const queued = stack(important("i1"), important("i2"), important("i3"), note("o1"));
    expect(nextExpiry(queued)).toBeNull();
  });

  it("never expires or schedules a waiting ordinary note, even after 30 s", () => {
    const s = stack(important("i1"), important("i2"), important("i3"), note("o1"));
    const later = expireNotes(s, 100 + 10 * NOTE_MS);
    expect(later).toEqual(s);
    expect(nextExpiry(later)).toBeNull();
  });

  it("shows a queued ordinary note for a full 30 s after a place opens", () => {
    const s = stack(important("i1"), important("i2"), important("i3"), note("o1"));
    const now = 100 + 10 * NOTE_MS;
    const shown = closeNote(expireNotes(s, now), "i1", now);
    expect(ids(shown.visible)).toEqual(["i2", "i3", "o1"]);
    expect(shown.visible[2].at).toBe(now);
    expect(shown.waiting).toEqual([]);
    expect(nextExpiry(shown)).toBe(now + NOTE_MS);
    expect(expireNotes(shown, now + NOTE_MS - 1)).toEqual(shown);
    expect(ids(expireNotes(shown, now + NOTE_MS).visible)).toEqual(["i2", "i3"]);
  });

  it("starts the full display delay when keepConfirms promotes a waiting note", () => {
    const s = stack(confirm("c1"), important("i1"), important("i2"), note("o1"));
    const now = 100 + 10 * NOTE_MS;
    const shown = keepConfirms(s, new Set(), now);
    expect(ids(shown.visible)).toEqual(["i1", "i2", "o1"]);
    expect(shown.visible[2].at).toBe(now);
    expect(nextExpiry(shown)).toBe(now + NOTE_MS);
    expect(expireNotes(shown, now + NOTE_MS - 1)).toEqual(shown);
    expect(ids(expireNotes(shown, now + NOTE_MS).visible)).toEqual(["i1", "i2"]);
  });

  it("queues newcomers behind waiting notes after a visible important note becomes ordinary", () => {
    const s = stack(important("i1"), important("i2"), important("i3"), note("o1"));
    const replaced = pushNote(s, note("i2"));
    expect(ids(replaced.visible)).toEqual(["i1", "i2", "i3"]);
    const queued = pushNote(replaced, note("o2"));
    expect(queued.visible).toEqual(replaced.visible);
    expect(ids(queued.waiting)).toEqual(["o1", "o2"]);
    const shown = expireNotes(queued, 30_100);
    expect(ids(shown.visible)).toEqual(["i1", "i3", "o1"]);
    expect(ids(shown.waiting)).toEqual(["o2"]);
    expect(nextExpiry(shown)).toBe(60_100);
    expect(expireNotes(shown, 60_099)).toEqual(shown);
    const next = expireNotes(shown, 60_100);
    expect(ids(next.visible)).toEqual(["i1", "i3", "o2"]);
    expect(next.visible[2].at).toBe(60_100);
  });

  it("can close a waiting note and ignores an unknown id", () => {
    const s = stack(...["i1", "i2", "i3", "i4", "i5"].map(important));
    expect(ids(closeNote(s, "i4", 100).waiting)).toEqual(["i5"]);
    expect(closeNote(s, "missing", 100)).toEqual(s);
  });

  it("does not mutate its input, notes, or the empty stack", () => {
    const s = stack(confirm("c1"), important("i1"), important("i2"), note("o1"));
    for (const n of [...s.visible, ...s.waiting]) {
      if (n.confirm) Object.freeze(n.confirm);
      Object.freeze(n);
    }
    Object.freeze(s.visible);
    Object.freeze(s.waiting);
    Object.freeze(s);
    const before = structuredClone(s);
    pushNote(s, note("i1"));
    pushNote(s, important("i3"));
    closeNote(s, "c1", 30_100);
    expireNotes(s, 30_100);
    keepConfirms(s, new Set(), 30_100);
    nextExpiry(s);
    expect(s).toEqual(before);
    expect(EMPTY_NOTES).toEqual({ visible: [], waiting: [] });
  });
});
