// The lessons store (plan 24): userData/coach-lessons.json, read once per launch at its first use, then held in
// memory; every write goes to disk through writeAtomic (0600, never through a symlink). Nothing is logged here.
import {
  lessonsFor, lessonsText, LESSONS_FILE_MAX_BYTES, NO_LESSONS, parseLessons, withLessons, type LessonsFile,
} from "../../core/coach/lessons.js";
import type { LessonKind } from "../../core/coach/postgame.js";
import { readSmall, writeAtomic } from "./smallFile.js";

export const LESSONS_FILE = "coach-lessons.json";
export interface LessonStore {
  /** The champion's points on `day`; never throws ([]). */
  read(champion: string, day: string): LessonKind[];
  /** The champion's points kept for `day`: true once on disk; false when refused or not written (the memory copy kept). */
  write(champion: string, points: readonly LessonKind[], day: string): boolean;
}

export function lessonFile(path: string): LessonStore {
  let held: LessonsFile | null = null;
  const load = (): LessonsFile => {
    if (held === null) {
      try {
        held = parseLessons(readSmall(path, LESSONS_FILE_MAX_BYTES));
      } catch {
        held = NO_LESSONS;   // missing or unreadable
      }
    }
    return held;
  };
  return {
    read(champion, day) {
      try {
        return lessonsFor(load(), champion, day);
      } catch {
        return [];
      }
    },
    write(champion, points, day) {
      try {
        const current = load();
        const next = withLessons(current, champion, points, day);
        if (next === current) return false;   // a champion key or a day the format refuses: nothing written
        held = next;   // kept even when the disk refuses: the reminder still works in this launch
        writeAtomic(path, lessonsText(next));
        return true;
      } catch {
        return false;
      }
    },
  };
}
