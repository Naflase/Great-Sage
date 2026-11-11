// League's own video setting, read to explain a blank coach after a game: in exclusive fullscreen no window can
// show over the game. Only the user's settings file is read (never game data); any doubt gives null, and null says nothing.
import { closeSync, openSync, readSync } from "node:fs";

/** To confirm on the user's Mac (plan 21, T17): the path and the meaning of WindowMode. */
export const GAME_CFG = "/Applications/League of Legends.app/Contents/LoL/Config/game.cfg";
const MAX_BYTES = 64 * 1024;

export function windowModeOf(cfg: string | null): "exclusive" | "other" | null {
  if (typeof cfg !== "string" || cfg.length > MAX_BYTES) return null;
  const m = /^[ \t]*WindowMode[ \t]*=[ \t]*(\d)[ \t]*\r?$/m.exec(cfg);
  if (!m) return null;
  return m[1] === "0" ? "exclusive" : m[1] === "1" || m[1] === "2" ? "other" : null;
}

/** At most MAX_BYTES read; a bigger file is not a game.cfg and gives null. */
function readSmall(path: string): string | null {
  let fd: number | null = null;
  try {
    fd = openSync(path, "r");
    const buf = Buffer.alloc(MAX_BYTES + 1);
    const n = readSync(fd, buf, 0, buf.length, 0);
    return n > MAX_BYTES ? null : buf.subarray(0, n).toString("utf8");
  } catch {
    return null;
  } finally {
    if (fd !== null) try { closeSync(fd); } catch { /* nothing to do */ }
  }
}

export function readWindowMode(read: (path: string) => string | null = readSmall): "exclusive" | "other" | null {
  try {
    return windowModeOf(read(GAME_CFG));
  } catch {
    return null;
  }
}
