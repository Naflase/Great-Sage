// The lessons store (plan 24): userData/coach-lessons.json, read once per launch at its first use, then held in
// memory; every write goes to disk through writeAtomic (0600, never through a symlink). Deleting the file forgets the
// points, also in memory (R23); a first read that failed for another reason than a missing file writes nothing that
// launch, so points this launch could not see are never replaced. Nothing is logged here.
import { lstatSync } from "node:fs";
import {
  lessonsFor, lessonsText, LESSONS_FILE_MAX_BYTES, NO_LESSONS, parseLessons, withLessons, type LessonsFile,
} from "../../core/coach/lessons.js";
import type { LessonKind } from "../../core/coach/postgame.js";
import { readSmall, writeAtomic } from "./smallFile.js";

export const LESSONS_FILE = "coach-lessons.json";
export interface LessonStore {
  /** The champion's points on `day`; never throws ([]). */
  read(champion: string, day: string): LessonKind[];
  /**
   * The champion's points kept for `day`, with the kinds of `keep` (this game could not judge them, R27) its entry
   * held: true once on disk; false when refused or not written (the memory copy kept).
   */
  write(champion: string, points: readonly LessonKind[], day: string, keep?: readonly LessonKind[]): boolean;
}

const missing = (e: unknown): boolean => typeof e === "object" && e !== null && (e as { code?: unknown }).code === "ENOENT";

export function lessonFile(path: string): LessonStore {
  let held: LessonsFile | null = null;
  let onDisk = false;    // the memory copy is the file's: read from it, or written to it
  let blocked = false;   // the first read failed, not for a missing file: no write this launch
  /** The file the memory came from is no longer there: the user deleted it. */
  const deleted = (): boolean => {
    try {
      lstatSync(path);
      return false;
    } catch (e) {
      return missing(e);
    }
  };
  const present = (): boolean => {
    try {
      lstatSync(path);
      return true;
    } catch {
      return false;
    }
  };
  const load = (): LessonsFile => {
    if (held === null) {
      try {
        // A content the read refuses (not a regular file, over the bound, not the format) reads as none, like a parse
        // refusal: the next write replaces it.
        held = parseLessons(readSmall(path, LESSONS_FILE_MAX_BYTES));
        onDisk = true;
      } catch (e) {
        held = NO_LESSONS;
        blocked = !missing(e);   // EACCES, EMFILE, …: the file may hold points this launch cannot see
      }
    }
    if (onDisk && deleted()) {
      held = NO_LESSONS;
      onDisk = false;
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
    write(champion, points, day, keep = []) {
      try {
        // A file put back during this launch, after the memory came from a missing or deleted one: read and merged
        // before the write replaces it. A content the read refuses keeps the memory copy (the write replaces it).
        if (!onDisk && !blocked && held !== null && present()) {
          try {
            held = parseLessons(readSmall(path, LESSONS_FILE_MAX_BYTES));
            onDisk = true;
          } catch { /* unreadable: the memory copy stays */ }
        }
        const current = load();
        const next = withLessons(current, champion, points, day, keep);
        if (next === current) return false;   // a champion key or a day the format refuses: nothing written
        held = next;   // kept even when the disk refuses: the reminder still works in this launch
        if (blocked) return false;
        writeAtomic(path, lessonsText(next));
        onDisk = true;
        return true;
      } catch {
        return false;
      }
    },
  };
}
