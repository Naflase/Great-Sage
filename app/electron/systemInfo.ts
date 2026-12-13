// Storage, battery and memory of this Mac, for a question asked to the Sage. Fixed commands, no shell, nothing from the
// phrase in them; only numbers come back.
import { execFile } from "node:child_process";
import { statfs } from "node:fs/promises";
import { homedir, totalmem } from "node:os";
import type { SystemAsk, SystemInfo } from "../core/systemInfo.js";

const TIMEOUT_MS = 2000;
export type Run = (cmd: "/usr/bin/pmset" | "/usr/bin/memory_pressure", args: string[]) => Promise<string>;

const run: Run = (cmd, args) => new Promise((resolve, reject) => {
  execFile(cmd, args, { shell: false, timeout: TIMEOUT_MS, killSignal: "SIGKILL", maxBuffer: 64 * 1024, encoding: "utf8",
    env: { PATH: "/usr/bin:/bin:/usr/sbin:/sbin", LANG: "en_US.UTF-8" } }, (err, out) => (err ? reject(err) : resolve(out)));
});

/** `pmset -g batt`. A desktop Mac lists no internal battery. */
export function parseBattery(out: string): SystemInfo | null {
  const percent = /InternalBattery[^\n]*?\t(\d{1,3})%/.exec(out)?.[1];
  if (percent !== undefined && Number(percent) <= 100) return { kind: "batterie", pourcent: Number(percent), branche: /'AC Power'/.test(out) };
  return /^Now drawing from/m.test(out) && !/InternalBattery/.test(out) ? { kind: "batterie", absente: true } : null;
}

/** `memory_pressure -Q`: the share of memory macOS can still give (os.freemem() ignores what it can take back). */
export function parseMemory(out: string, total: number): SystemInfo | null {
  const percent = Number(/free percentage:\s*(\d{1,3})%/.exec(out)?.[1] ?? NaN);
  return percent <= 100 ? { kind: "memoire", libre: total * percent / 100, total } : null;
}

/** Null when it cannot be read: the question then goes to the AI. Never rejects. */
export async function readSystem(ask: SystemAsk, exec: Run = run): Promise<SystemInfo | null> {
  try {
    if (ask === "batterie") return parseBattery(await exec("/usr/bin/pmset", ["-g", "batt"]));
    if (ask === "memoire") return parseMemory(await exec("/usr/bin/memory_pressure", ["-Q"]), totalmem());
    const s = await statfs(homedir());
    return { kind: "stockage", libre: s.bavail * s.bsize, total: s.blocks * s.bsize };
  } catch {
    return null;
  }
}
