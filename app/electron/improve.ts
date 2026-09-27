import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Result of one command: the app never throws on a failing git or test run. */
function sh(cmd: string, args: string[], cwd: string, timeoutMs = 600_000): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    execFile(cmd, args, { cwd, timeout: timeoutMs, maxBuffer: 20 * 1024 * 1024 }, (err, stdout, stderr) => {
      const code = err ? (typeof (err as { code?: unknown }).code === "number" ? (err as { code: number }).code : 1) : 0;
      resolve({ code, out: `${stdout}${stderr}` });
    });
  });
}

const FORBIDDEN = (f: string) => f === ".gitignore" || f === "settings.json" || f.startsWith("data/");
const IDENT = ["-c", "user.name=Grand Sage", "-c", "user.email=grand-sage@localhost"];

export interface ImprovePort {
  prepare(id: string): Promise<string>;
  verify(dir: string): Promise<{ ok: boolean; reason: string }>;
  diff(dir: string): Promise<string>;
  accept(dir: string, ligne: string | null): Promise<{ ok: boolean; reason: string }>;
  discard(dir: string): Promise<void>;
  publish(): Promise<{ ok: boolean; reason: string }>;
}

/** Spec 3c §5: a git worktree outside the project, tests by the app, --ff-only merge only after « Accepter ». */
export function makeImprover(o: { repo: string; base: string; checks?: Array<[string, string[]]> }): ImprovePort {
  const checks = o.checks ?? [["npx", ["vitest", "run"]], ["npx", ["tsc", "--noEmit"]]];
  const git = (cwd: string, ...args: string[]) => sh("git", args, cwd);
  const branchOf = async (dir: string) => (await git(dir, "rev-parse", "--abbrev-ref", "HEAD")).out.trim();

  return {
    async prepare(id) {
      mkdirSync(o.base, { recursive: true });
      const dir = join(o.base, id);
      const r = await git(o.repo, "worktree", "add", "-b", `sage/amelioration-${id}`, dir, "main");
      if (r.code !== 0) throw new Error(`copie impossible : ${r.out.trim().slice(0, 200)}`);
      const modules = join(o.repo, "app", "node_modules");
      if (existsSync(modules) && existsSync(join(dir, "app")) && !existsSync(join(dir, "app", "node_modules"))) {
        symlinkSync(modules, join(dir, "app", "node_modules"), "dir");
      }
      return dir;
    },

    async verify(dir) {
      const dirty = (await git(dir, "status", "--porcelain")).out.split("\n").map((l) => l.slice(3).trim()).filter(Boolean)
        .filter((f) => f !== "app/node_modules");
      if (dirty.length) {
        const c = await git(dir, ...IDENT, "add", "-A", "--", ".", ":!app/node_modules");
        if (c.code === 0) await git(dir, ...IDENT, "commit", "-qm", "Amélioration du Grand Sage");
      }
      const files = (await git(dir, "diff", "--name-only", "main...HEAD")).out.split("\n").map((f) => f.trim()).filter(Boolean);
      if (!files.length) return { ok: false, reason: "aucun changement" };
      const forbidden = files.find(FORBIDDEN);
      if (forbidden) return { ok: false, reason: `fichier interdit modifié : ${forbidden}` };
      for (const [cmd, args] of checks) {
        const r = await sh(cmd, args, join(dir, "app"));
        if (r.code !== 0) return { ok: false, reason: `échec de ${[cmd, ...args].join(" ")} : ${r.out.trim().slice(-300)}` };
      }
      return { ok: true, reason: "" };
    },

    async diff(dir) {
      const stat = (await git(dir, "diff", "--stat", "main...HEAD")).out;
      const full = (await git(dir, "diff", "main...HEAD")).out;
      return `${stat}\n${full}`.slice(0, 60_000);
    },

    async accept(dir, ligne) {
      if ((await git(o.repo, "rev-parse", "--abbrev-ref", "HEAD")).out.trim() !== "main") {
        return { ok: false, reason: "le dépôt n'est pas sur main" };
      }
      if (ligne) {
        const md = join(dir, "docs", "ameliorations.md");
        if (existsSync(md)) {
          const text = readFileSync(md, "utf8");
          const done = text.replace(`- [ ] ${ligne}`, `- [x] ${ligne}`);
          if (done !== text) {
            writeFileSync(md, done);
            await git(dir, ...IDENT, "commit", "-qam", `docs: amélioration faite — ${ligne.slice(0, 60)}`);
          }
        }
      }
      const branch = await branchOf(dir);
      const m = await git(o.repo, "merge", "--ff-only", branch);
      if (m.code !== 0) return { ok: false, reason: `fusion impossible (main a bougé ?) : ${m.out.trim().slice(0, 200)}` };
      await this.discard(dir);
      return { ok: true, reason: "" };
    },

    async discard(dir) {
      const branch = existsSync(dir) ? await branchOf(dir) : "";
      await git(o.repo, "worktree", "remove", "--force", dir); // our own scratch copy, never the user's tree
      await git(o.repo, "worktree", "prune");
      if (branch.startsWith("sage/amelioration-")) await git(o.repo, "branch", "-D", branch);
    },

    async publish() {
      const r = await git(o.repo, "push", "origin", "main");
      return r.code === 0 ? { ok: true, reason: "" } : { ok: false, reason: r.out.trim().slice(0, 200) };
    },
  };
}
