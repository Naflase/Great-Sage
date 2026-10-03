import { execFile } from "node:child_process";
import { BRANCH, orderPath, secretPath } from "../../../app/core/beatRules.js";

export type Exec = (cmd: string, args: string[], cwd: string) => Promise<{ code: number; out: string }>;

const IGNORE_MS = 5 * 60_000;
const BRANCH_MS = 60_000;
const MAX_CACHE = 2_000;
/** On every git version: a repository's core.fsmonitor would otherwise run as a command on a plain check-ignore.
 * Empty, not « false »: older git reads core.fsmonitor as a hook path, where « false » would be a command name. */
const SAFE = ["-c", "core.fsmonitor="];

/**
 * Runs git directly (execFile, never a shell) with a 2 s timeout. A spawn failure or a timeout gives code -1.
 * core.fsmonitor is also forced off through the environment (Git adds the leading `-c` too): a repository's config
 * must never make these read-only queries run a command.
 */
export const defaultExec: Exec = (cmd, args, cwd) => new Promise((resolve) => {
  execFile(cmd, args, {
    cwd, timeout: 2_000, maxBuffer: 64 * 1024, windowsHide: true, shell: false,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0", GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.fsmonitor", GIT_CONFIG_VALUE_0: "" },
  }, (error, stdout) => {
    if (!error) return resolve({ code: 0, out: String(stdout) });
    const code = (error as { code?: unknown }).code;
    resolve({ code: typeof code === "number" && !error.killed ? code : -1, out: "" });
  });
});

function remember<V>(cache: Map<string, { at: number; value: V }>, key: string, at: number, value: V): V {
  cache.delete(key);
  cache.set(key, { at, value });
  if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value!);
  return value;
}

export class Git {
  private readonly ignoredCache = new Map<string, { at: number; value: boolean }>();
  private readonly branchCache = new Map<string, { at: number; value: string | null }>();

  constructor(private readonly exec: Exec, private readonly now: () => number) {}

  /** git check-ignore: exit 0 = ignored, 1 = not ignored, 128 = not a repository (not ignored); any other outcome = ignored. */
  async ignored(folder: string, rel: string): Promise<boolean> {
    const key = `${folder}\n${rel}`;
    const hit = this.ignoredCache.get(key);
    if (hit && this.now() - hit.at < IGNORE_MS) return hit.value;
    let value = true;
    try {
      const { code } = await this.exec("git", [...SAFE, "check-ignore", "-q", "--", rel], folder);
      value = code !== 1 && code !== 128;
    } catch {
      value = true;
    }
    return remember(this.ignoredCache, key, this.now(), value);
  }

  async branch(folder: string): Promise<string | null> {
    const hit = this.branchCache.get(folder);
    if (hit && this.now() - hit.at < BRANCH_MS) return hit.value;
    let value: string | null = null;
    try {
      const { code, out } = await this.exec("git", [...SAFE, "rev-parse", "--abbrev-ref", "HEAD"], folder);
      const name = out.trim();
      if (code === 0 && BRANCH.test(name) && !secretPath(name) && !orderPath(name)) value = name;
    } catch {
      value = null;
    }
    return remember(this.branchCache, folder, this.now(), value);
  }
}
