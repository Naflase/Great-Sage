import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { t } from "../core/i18n.js";
import { HARDEN, gitEnv } from "./gitCheck.js";

/** Result of one command: the app never throws on a failing git or test run. */
function sh(cmd: string, args: string[], cwd: string, timeoutMs = 600_000, env?: NodeJS.ProcessEnv): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    execFile(cmd, args, { cwd, timeout: timeoutMs, maxBuffer: 20 * 1024 * 1024, ...(env ? { env } : {}) }, (err, stdout, stderr) => {
      const code = err ? (typeof (err as { code?: unknown }).code === "number" ? (err as { code: number }).code : 1) : 0;
      resolve({ code, out: `${stdout}${stderr}` });
    });
  });
}

// Files an improvement may never change: the user's local settings and data, what configures git, Claude Code, MCP,
// hooks or the environment (as in the permission policy), and the dependencies (installed from the real project).
const FORBIDDEN = (f: string) => f === "settings.json" || f.startsWith("data/") || /(^|\/)package(-lock)?\.json$/.test(f)
  || /(^|\/)(\.git[^/]*|\.claude|\.husky)(\/|$)|(^|\/)\.mcp\.json$|(^|\/)\.env(\.[^/]*)?$/.test(f);
const SANDBOX = "/usr/bin/sandbox-exec";
const quote = (p: string) => `"${p.replace(/["\\]/g, "\\$&")}"`;
export const IDENT = ["-c", "user.name=Grand Sage", "-c", "user.email=grand-sage@localhost"];
/** The branch every improvement starts from and fast-forwards into (Auto-évolution commits its lines there too). */
export const IMPROVE_BRANCH = "main";
const GIT_MS = 120_000;
/** An improvement's id (a suggestion id from the data file) and so its branch: a plain name, never an option or a path. */
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const BRANCH = /^sage\/amelioration-[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

function checkName(cmd: string, args: string[]): string {
  if (cmd === "npx" && args[0] === "vitest") return t("improve.check.tests");
  if (cmd === "npx" && args[0] === "tsc") return t("improve.check.types");
  return t("improve.check.generic");
}

export interface ImprovePort {
  prepare(id: string): Promise<string>;
  verify(dir: string): Promise<{ ok: boolean; reason: string }>;
  diff(dir: string): Promise<string>;
  accept(dir: string, ligne: string | null): Promise<{ ok: boolean; reason: string }>;
  discard(dir: string): Promise<void>;
  publish(): Promise<{ ok: boolean; reason: string }>;
  /** Removes every copy and branch left by an earlier run (crash, quit during an improvement). */
  cleanupAll(): Promise<void>;
}

/** Spec 3c §5: a git worktree outside the project, tests by the app, --ff-only merge only after « Accepter ». */
export function makeImprover(o: {
  repo: string; base: string; checks?: Array<[string, string[]]>;
  /** Where the checks may write besides the copy itself (caches, temporary files); no network at all. */
  sandboxAllow?: string[];
}): ImprovePort {
  const checks = o.checks ?? [["npx", ["vitest", "run"]], ["npx", ["tsc", "--noEmit"]]];
  const modules = join(o.repo, "app", "node_modules");
  const allow = o.sandboxAllow ?? ["/dev", "/private/tmp", "/private/var/folders", join(modules, ".vite"), join(modules, ".vitest")];
  // No shell, no hook or fsmonitor of the repository, no inherited GIT_* (GIT_DIR, GIT_WORK_TREE…), bounded in time.
  const git = (cwd: string, ...args: string[]) => sh("git", [...HARDEN, ...args], cwd, GIT_MS, gitEnv());
  const branchOf = (dir: string) => {
    const b = `sage/amelioration-${basename(dir)}`;
    if (!BRANCH.test(b)) throw new Error(t("improve.reason.badId"));
    return b;
  };
  const verified = new Map<string, string>(); // copy → commit that passed the checks
  /** The files the copy changed; null when git failed (every caller then refuses). */
  const changed = async (dir: string) => {
    const r = await git(dir, "diff", "--name-only", "--no-renames", "main...HEAD", "--");
    return r.code === 0 ? r.out.split("\n").map((f) => f.trim()).filter(Boolean) : null;
  };
  const dirty = async (dir: string) => {
    const r = await git(dir, "status", "--porcelain");
    return r.code === 0 ? r.out.split("\n").map((l) => l.slice(3).trim()).filter((f) => f && f !== "app/node_modules") : ["?"];
  };
  const head = async (dir: string) => (await git(dir, "rev-parse", "HEAD")).out.trim();

  // The tests were written by Claude: they run with no network and may only write inside the copy.
  const sandboxed = (cmd: string, args: string[], dir: string) => {
    const paths = [realpathSync(dir), ...allow.filter(existsSync).map((p) => realpathSync(p))];
    const profile = `(version 1)(allow default)(deny network*)(deny file-write*)(allow file-write* ${paths.map((p) => `(subpath ${quote(p)})`).join(" ")})`;
    return sh(SANDBOX, ["-p", profile, cmd, ...args], join(dir, "app"));
  };

  return {
    async prepare(id) {
      mkdirSync(o.base, { recursive: true });
      if (!ID.test(id)) throw new Error(t("improve.reason.badId"));
      const dir = join(o.base, id);
      const r = await git(o.repo, "worktree", "add", "-b", branchOf(dir), "--", dir, IMPROVE_BRANCH);
      if (r.code !== 0) throw new Error(t("improve.reason.prepareFailed"));
      if (existsSync(modules) && existsSync(join(dir, "app")) && !existsSync(join(dir, "app", "node_modules"))) {
        try { symlinkSync(modules, join(dir, "app", "node_modules"), "dir"); } catch { /* the checks will say what is missing */ }
      }
      return dir;
    },

    async verify(dir) {
      verified.delete(dir);
      if ((await dirty(dir)).length) {
        const c = await git(dir, ...IDENT, "add", "-A", "--", ".", ":!app/node_modules");
        if (c.code === 0) await git(dir, ...IDENT, "commit", "-qm", t("improve.commitMessage"));
      }
      if ((await dirty(dir)).length) return { ok: false, reason: t("improve.reason.cannotSave") };
      const files = await changed(dir);
      if (files === null) return { ok: false, reason: t("improve.reason.cannotSave") };
      if (!files.length) return { ok: false, reason: t("improve.reason.noChange") };
      const forbidden = files.find(FORBIDDEN);
      if (forbidden) return { ok: false, reason: t("improve.reason.forbidden", { file: forbidden }) };
      if (!existsSync(SANDBOX)) return { ok: false, reason: t("improve.reason.noSandbox") };
      const tested = await head(dir);
      for (const [cmd, args] of checks) {
        const r = await sandboxed(cmd, args, dir);
        if (r.code !== 0) return { ok: false, reason: t("improve.reason.stepFailed", { check: checkName(cmd, args) }) };
      }
      if ((await dirty(dir)).length || (await head(dir)) !== tested) return { ok: false, reason: t("improve.reason.copyChangedDuringTests") };
      verified.set(dir, tested);
      return { ok: true, reason: "" };
    },

    async diff(dir) {
      const stat = (await git(dir, "diff", "--stat", "main...HEAD", "--")).out;
      const full = (await git(dir, "diff", "main...HEAD", "--")).out;
      const diff = `${stat}\n${full}`;
      return diff.length > 60_000 ? `${diff.slice(0, 60_000)}${t("improve.diffCut")}` : diff;
    },

    async accept(dir, ligne) {
      if ((await git(o.repo, "rev-parse", "--abbrev-ref", "HEAD")).out.trim() !== IMPROVE_BRANCH) {
        return { ok: false, reason: t("improve.reason.notOnMain") };
      }
      // Only what passed the checks is merged: nothing edited or committed afterwards.
      if (!verified.has(dir) || (await dirty(dir)).length || (await head(dir)) !== verified.get(dir)) {
        return { ok: false, reason: t("improve.reason.copyChangedSinceTests") };
      }
      if (ligne) {
        const md = join(dir, "docs", "ameliorations.md");
        if (existsSync(md)) {
          const text = readFileSync(md, "utf8");
          const done = text.replace(`- [ ] ${ligne}`, `- [x] ${ligne}`);
          if (done !== text) {
            writeFileSync(md, done);
            const c = await git(dir, ...IDENT, "commit", "-q", "-m", t("improve.docsCommitMessage", { line: ligne.slice(0, 60) }), "--", "docs/ameliorations.md");
            if (c.code !== 0) return { ok: false, reason: t("improve.reason.mergeFailed") };
          }
        }
      }
      const files = await changed(dir);
      if (files === null) return { ok: false, reason: t("improve.reason.cannotSave") };
      const forbidden = files.find(FORBIDDEN);
      if (forbidden) return { ok: false, reason: t("improve.reason.forbidden", { file: forbidden }) };
      const m = await git(o.repo, "merge", "--ff-only", "--", branchOf(dir));
      if (m.code !== 0) return { ok: false, reason: t("improve.reason.mergeFailed") };
      await this.discard(dir);
      return { ok: true, reason: "" };
    },

    async discard(dir) {
      verified.delete(dir);
      if (!BRANCH.test(`sage/amelioration-${basename(dir)}`)) return; // not a copy this improver made
      await git(o.repo, "worktree", "remove", "--force", "--", dir); // our own scratch copy, never the user's tree
      await git(o.repo, "worktree", "prune");
      await git(o.repo, "branch", "-D", "--", branchOf(dir));
    },

    async cleanupAll() {
      if (existsSync(o.base)) for (const id of readdirSync(o.base)) await this.discard(join(o.base, id));
      await git(o.repo, "worktree", "prune");
      const branches = (await git(o.repo, "for-each-ref", "--format=%(refname:short)", "refs/heads/sage/")).out.split("\n")
        .map((b) => b.trim()).filter((b) => BRANCH.test(b));
      for (const b of branches) await git(o.repo, "branch", "-D", "--", b);
      if (existsSync(o.base)) for (const id of readdirSync(o.base)) rmSync(join(o.base, id), { recursive: true, force: true });
    },

    async publish() {
      const r = await git(o.repo, "push", "origin", "main");
      return r.code === 0 ? { ok: true, reason: "" } : { ok: false, reason: t("improve.reason.publishFailed") };
    },
  };
}
