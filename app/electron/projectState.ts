import { execFile } from "node:child_process";
import * as nativeFs from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { parseTaskFile, parseTodoLines, TASKS_PER_SOURCE, type Task } from "../core/tasks.js";
import { cleanTaskText } from "../core/untrusted.js";
import { gitEnv } from "./gitCheck.js";

export interface ProjectSnapshot {
  fichier: Task[];
  todo: Task[];
  git: { modifies: number | null; dernier: { sujet: string; quand: string } | null } | null;
  commits: { hash: string; sujet: string }[];
}
export type ExecFn = (file: string, args: string[], opts: {
  cwd: string; env: NodeJS.ProcessEnv; timeout: number; maxBuffer: number;
}) => Promise<string>;

export const GIT_TIMEOUT_MS = 1_500;
const TASK_FILE_MAX_BYTES = 65_536;
const COMMITS_MAX = 50;
const MAX_BUFFER = 1_048_576;
const HARDEN = ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "--no-lazy-fetch"];
type ProjectFs = Pick<typeof nativeFs, "readFile" | "realpath" | "stat">;

const run: ExecFn = (file, args, opts) => new Promise((resolve, reject) => {
  execFile(file, args, { ...opts, encoding: "utf8" }, (error, stdout) => {
    if (error) reject(error); else resolve(stdout);
  });
});

async function readTasks(dir: string, root: string, fs: ProjectFs): Promise<Task[]> {
  for (const name of ["TODO.md", "TASKS.md", "todo.md", "tasks.md"]) {
    let file: string;
    try { file = await fs.realpath(join(dir, name)); }
    catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT") continue;
      if (code === "EACCES" || code === "EPERM") throw error;
      return [];
    }
    // Resolve before reading, and read the resolved path rather than following the leaf link again.
    const rel = relative(root, file);
    if (isAbsolute(rel) || rel === ".." || rel.startsWith(`..${sep}`)) return [];
    try {
      const info = await fs.stat(file);
      if (!info.isFile() || info.size > TASK_FILE_MAX_BYTES) return [];
      const bytes = await fs.readFile(file);
      if (bytes.byteLength > TASK_FILE_MAX_BYTES || bytes.includes(0)) return [];
      return parseTaskFile(bytes.toString("utf8"));
    } catch { return []; }
  }
  return [];
}

function modifiedCount(status: string): number {
  const entries = status.split("\0");
  let count = 0;
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (entry === "") continue;
    count++;
    // Porcelain -z gives renames and copies a second, NUL-delimited path.
    if (/[RC]/.test(entry.slice(0, 2))) i++;
  }
  return count;
}

function hasRepositoryFilter(config: string): boolean {
  // --show-scope -z emits alternating scope and key\nvalue fields.
  const fields = config.split("\0");
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const key = fields[i + 1].split("\n", 1)[0];
    if ((fields[i] === "local" || fields[i] === "worktree") && /^filter\..+\.(clean|smudge|process)$/i.test(key)) return true;
  }
  return false;
}

export async function snapshot(dir: string, exec: ExecFn = run, fs: ProjectFs = nativeFs): Promise<ProjectSnapshot | null> {
  try {
    const info = await fs.stat(dir);
    if (!info.isDirectory() || (info.mode & 0o444) === 0) return null;
    const root = await fs.realpath(dir);
    const result: ProjectSnapshot = { fichier: await readTasks(dir, root, fs), todo: [], git: null, commits: [] };
    const git = async (args: string[], keepPartial = false): Promise<string | null> => {
      try {
        return await exec("git", [...HARDEN, ...args], { cwd: dir, env: gitEnv(), timeout: GIT_TIMEOUT_MS, maxBuffer: MAX_BUFFER });
      } catch (error) {
        const stdout = keepPartial && error && typeof error === "object" ? (error as { stdout?: unknown }).stdout : null;
        return typeof stdout === "string" ? stdout : null;
      }
    };
    const config = await git(["config", "--list", "--show-scope", "-z"]);
    // Repository filters can execute programs during status; user-installed filters are allowed.
    const status = config !== null && !hasRepositoryFilter(config)
      ? await git(["status", "--porcelain=v1", "-z", "--ignore-submodules=all"])
      : null;
    const latest = await git(["log", "-1", "--no-show-signature", "--format=%s%x1f%cr"]);
    if (status !== null || latest !== null) {
      result.git = { modifies: status === null ? null : modifiedCount(status), dernier: null };
      if (latest !== null) {
        const separator = latest.lastIndexOf("\x1f");
        const sujet = separator < 0 ? null : cleanTaskText(latest.slice(0, separator));
        const quand = separator < 0 ? null : cleanTaskText(latest.slice(separator + 1));
        if (sujet !== null && quand !== null) result.git.dernier = { sujet, quand };
      }
      const history = await git(["log", "-n", "50", "--no-show-signature", "--since=14.days", "--format=%H%x1f%s"]);
      for (const line of (history ?? "").split(/\r?\n/).slice(0, COMMITS_MAX)) {
        const separator = line.indexOf("\x1f");
        if (separator < 0) continue;
        const hash = line.slice(0, separator);
        const sujet = cleanTaskText(line.slice(separator + 1));
        if (/^[0-9a-f]{40,64}$/i.test(hash) && sujet !== null) result.commits.push({ hash, sujet });
      }
      const todos = await git(["grep", "-n", "-I", "-E", "TODO[:( ]", "--", "."], true);
      result.todo = parseTodoLines((todos ?? "").split(/\r?\n/).slice(0, TASKS_PER_SOURCE).join("\n"));
    }
    const final = await fs.stat(dir);
    return final.isDirectory() && (final.mode & 0o444) !== 0 ? result : null;
  } catch { return null; }
}
