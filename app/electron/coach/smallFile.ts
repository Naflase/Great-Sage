// The coach's small private files (the rune page id, the lessons): read only from a regular file, never through a
// symlink and never past a byte bound; written 0600 to <path>.tmp opened O_EXCL | O_NOFOLLOW, fsynced, then renamed.
import { closeSync, constants, fstatSync, fsyncSync, lstatSync, openSync, readSync, renameSync, rmSync, writeSync } from "node:fs";

/** At most `maxBytes` of a regular file (never through a symlink), or null when larger or not a file; throws when missing. */
export function readSmall(path: string, maxBytes: number): string | null {
  if (!lstatSync(path).isFile()) return null;
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (!fstatSync(fd).isFile()) return null;
    const buf = Buffer.alloc(maxBytes + 1);
    let n = 0;
    while (n < buf.length) {
      const got = readSync(fd, buf, n, buf.length - n, n);
      if (got === 0) break;
      n += got;
    }
    return n > maxBytes ? null : buf.subarray(0, n).toString("utf8");
  } finally {
    closeSync(fd);
  }
}

/** Whether <path>.tmp can be created next to `path`, leaving nothing behind. */
export function canWrite(path: string): boolean {
  const tmp = `${path}.tmp`;
  try {
    rmSync(tmp, { force: true });   // a leftover, even a symlink: the link goes, never its target
    closeSync(openSync(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW, 0o600));
    rmSync(tmp, { force: true });
    return true;
  } catch {
    return false;
  }
}

/** `text` written whole to `path`, 0600, atomically; throws on failure, leaving no <path>.tmp behind. */
export function writeAtomic(path: string, text: string): void {
  const tmp = `${path}.tmp`;
  rmSync(tmp, { force: true });   // a leftover, even a symlink: the link goes, never its target
  const fd = openSync(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
  try {
    try {
      const buf = Buffer.from(text, "utf8");
      let n = 0;
      while (n < buf.length) n += writeSync(fd, buf, n, buf.length - n);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tmp, path);   // replaces a symlink at `path` itself, never its target
  } catch (e) {
    try { rmSync(tmp, { force: true }); } catch { /* the first failure is the one thrown */ }
    throw e;
  }
}
