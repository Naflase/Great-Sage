import { execFile } from "node:child_process";
import { basename, dirname, join } from "node:path";
import { BRANCH, orderPath, secretPath } from "../../../app/core/beatRules.js";

export type Exec = (cmd: string, args: string[], cwd: string) => Promise<{ code: number; out: string; err?: string }>;

const IGNORE_MS = 5 * 60_000;
const BRANCH_MS = 60_000;
const MAX_CACHE = 2_000;
/** On every git version: a repository's core.fsmonitor would otherwise run as a command on a plain check-ignore.
 * Empty, not « false »: older git reads core.fsmonitor as a hook path, where « false » would be a command name. */
const SAFE = ["-c", "core.fsmonitor="];
/** git's own words (LC_ALL=C below) when no repository holds the folder. A broken gitfile (« not a git repository: <path> »)
 * or « dubious ownership » do not match: they are repositories git refuses to read, so their files count as ignored. */
const NOT_A_REPO = /not a git repository \(or any of the parent directories\)/i;
/** The project's repository saying the path belongs to one of its submodules (LC_ALL=C). */
const IN_SUBMODULE = /^fatal: Pathspec '.*' is in submodule '/m;

/**
 * Runs git directly (execFile, never a shell) with a 2 s timeout. A spawn failure or a timeout gives code -1.
 * core.fsmonitor is also forced off through the environment (Git adds the leading `-c` too): a repository's config
 * must never make these read-only queries run a command. LC_ALL=C keeps git's messages untranslated.
 */
export const defaultExec: Exec = (cmd, args, cwd) => new Promise((resolve) => {
  execFile(cmd, args, {
    cwd, timeout: 2_000, maxBuffer: 64 * 1024, windowsHide: true, shell: false,
    env: { ...process.env, LC_ALL: "C", GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0", GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.fsmonitor", GIT_CONFIG_VALUE_0: "" },
  }, (error, stdout, stderr) => {
    if (!error) return resolve({ code: 0, out: String(stdout), err: String(stderr) });
    const code = (error as { code?: unknown }).code;
    resolve({ code: typeof code === "number" && !error.killed ? code : -1, out: "", err: String(stderr ?? "") });
  });
});

/** Answers kept for a while, plus the answers in flight: concurrent callers share one git process. */
interface Cache<V> { done: Map<string, { at: number; value: V }>; pending: Map<string, Promise<V>> }
const cache = <V>(): Cache<V> => ({ done: new Map(), pending: new Map() });

function remember<V>(cache: Cache<V>["done"], key: string, at: number, value: V): V {
  cache.delete(key);
  cache.set(key, { at, value });
  if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value!);
  return value;
}

export class Git {
  private readonly ignoredCache = cache<boolean>();
  private readonly repoCache = cache<boolean>();
  private readonly branchCache = cache<string | null>();

  constructor(private readonly exec: Exec, private readonly now: () => number) {}

  private cached<V>(c: Cache<V>, key: string, ttl: number, compute: () => Promise<V>): Promise<V> {
    const hit = c.done.get(key);
    if (hit && this.now() - hit.at < ttl) return Promise.resolve(hit.value);
    const inFlight = c.pending.get(key);
    if (inFlight) return inFlight;
    const p = compute().then((value) => remember(c.done, key, this.now(), value)).finally(() => c.pending.delete(key));
    c.pending.set(key, p);
    return p;
  }

  /**
   * Fails closed, on both repositories that may hold the file. First the project's (cwd = workspace folder, path = rel):
   * its .gitignore covers a nested clone in an ignored vendor/. Then, when the file is deeper, its own folder's
   * (cwd = dirname, path = basename): a submodule's .gitignore applies there. Ignored as soon as one says so or fails;
   * « not ignored » only when every query says exit 1 or 128 with no repository at all. The project's query may only
   * defer — never clear — when git says the path is in one of its submodules: the submodule's own query then decides.
   */
  ignored(folder: string, rel: string): Promise<boolean> {
    const file = join(folder, rel);
    const dir = dirname(file);
    return this.cached(this.ignoredCache, file, IGNORE_MS, async () => {
      const root = await this.ignoredFrom(folder, rel);
      if (root === true || dir === folder) return root !== false;
      return (await this.ignoredFrom(dir, basename(file))) !== false;
    });
  }

  /**
   * One check-ignore: exit 0 = ignored, 1 = not, 128 = not only outside any repository, « in submodule » = the
   * submodule's own query must decide; anything else = ignored.
   */
  private async ignoredFrom(cwd: string, path: string): Promise<boolean | "submodule"> {
    try {
      const { code, err } = await this.exec("git", [...SAFE, "check-ignore", "-q", "--", path], cwd);
      if (code === 0) return true;
      if (code === 1) return false;
      if (code === 128 && IN_SUBMODULE.test(err ?? "")) return "submodule";
      if (code === 128) return this.inRepo(cwd);
      return true;
    } catch {
      return true;
    }
  }

  /** false only when git says no repository holds the folder; true (a repository, or unknown) otherwise. */
  private inRepo(dir: string): Promise<boolean> {
    return this.cached(this.repoCache, dir, IGNORE_MS, async () => {
      try {
        const { code, err } = await this.exec("git", [...SAFE, "rev-parse", "--is-inside-work-tree"], dir);
        return !(code === 128 && NOT_A_REPO.test(err ?? ""));
      } catch {
        return true;
      }
    });
  }

  branch(folder: string): Promise<string | null> {
    return this.cached(this.branchCache, folder, BRANCH_MS, async () => {
      try {
        const { code, out } = await this.exec("git", [...SAFE, "rev-parse", "--abbrev-ref", "HEAD"], folder);
        const name = out.trim();
        if (code === 0 && BRANCH.test(name) && !secretPath(name) && !orderPath(name)) return name;
      } catch {
        // no branch
      }
      return null;
    });
  }
}
