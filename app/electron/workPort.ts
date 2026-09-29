import type { Beat, Dependencies } from "../core/beats.js";
import { addBeats, setDependencies, type WorkData } from "../core/work.js";
import { loadWork, saveWork } from "../core/workStore.js";
import type { BeatServer } from "./beatServer.js";

/** What the rest of the Sage reads of the working time (plan 13 builds on it). */
export interface WorkPort {
  data(): WorkData;
  readonly warning: string | null;
}

export interface WorkHolderOptions {
  /** Delay between the first unsaved change and its save (default 30 s). */
  saveDelayMs?: number;
  now?: () => number;
  onChanged?: () => void;
  /** A save that failed; the data stays unsaved and is tried again at the next save. */
  onError?: (e: unknown) => void;
}

/**
 * The working time in memory, saved to its file at most `saveDelayMs` after a change (beats arrive often:
 * one write per change would be wasteful) and at once on `flush()` (quit, before a backup or a restore).
 */
export class WorkHolder implements WorkPort {
  readonly warning: string | null;
  private current: WorkData;
  private dirty = false;
  /** Set by discard(): nothing is kept or written any more (the app is reloading after a restore). */
  private closed = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly delay: number;
  private readonly now: () => number;

  constructor(private readonly file: string, private readonly opts: WorkHolderOptions = {}) {
    this.delay = opts.saveDelayMs ?? 30_000;
    this.now = opts.now ?? Date.now;
    const loaded = loadWork(file, new Date(this.now()));
    this.current = loaded.data;
    this.warning = loaded.warning;
  }

  data(): WorkData {
    return this.current;
  }

  /** Returns how many beats were kept (duplicates and throttled beats are not). */
  beats(b: Beat[]): number {
    if (this.closed) return 0;
    const r = addBeats(this.current, b, new Date(this.now()));
    if (r.kept === 0) return 0;
    this.current = r.data;
    this.changed();
    return r.kept;
  }

  dependencies(d: Dependencies): void {
    if (this.closed) return;
    this.current = setDependencies(this.current, d, new Date(this.now()));
    this.changed();
  }

  /** Saves now if something is unsaved. Never throws: it runs on quit. */
  flush(): void {
    this.cancel();
    if (this.closed || !this.dirty) return;
    try {
      saveWork(this.file, this.current);
      this.dirty = false;
    } catch (e) {
      this.opts.onError?.(e);
    }
  }

  /**
   * Forgets the unsaved changes and stops for good: after a restore, neither a late beat nor the quit
   * may write the old working time over the restored file.
   */
  discard(): void {
    this.cancel();
    this.dirty = false;
    this.closed = true;
  }

  private changed(): void {
    this.dirty = true;
    this.timer ??= setTimeout(() => {
      this.timer = null;
      this.flush();
    }, this.delay);
    this.opts.onChanged?.();
  }

  private cancel(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}

/** A heartbeat server that cannot start (token file unwritable, no port) never stops the Sage: it runs without it. */
export async function startBeatsSafely(start: () => Promise<BeatServer>, log: (line: string) => void): Promise<BeatServer | null> {
  try {
    return await start();
  } catch (e) {
    log(`[battements] serveur impossible : ${e instanceof Error ? e.message : String(e)}\n`);
    return null;
  }
}
