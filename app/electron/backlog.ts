import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, lstatSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { backlogText } from "../core/autonomy.js";
import { t } from "../core/i18n.js";
import { HARDEN, gitEnv } from "./gitCheck.js";
import { IDENT, IMPROVE_BRANCH } from "./improve.js";

const BACKLOG = "docs/ameliorations.md";
const GIT_MS = 10_000;

/**
 * Appends « - [ ] texte » to `file` on its own line. The text is cleaned again (one line, no brackets, bounded) and
 * refused when nothing survives; written to a temp file then renamed, so a crash never leaves half a file. The temp name
 * is new each time (a temp left by a crash never blocks, and is never followed: `wx`); a `file` that is a symbolic link is
 * refused, never written through nor replaced.
 */
export function writeBacklogLine(file: string, texte: string): void {
  const line = backlogText(texte);
  if (line === null) throw new Error(t("autonomy.lineEmpty"));
  let link = false;
  try { link = !lstatSync(file).isFile(); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; }
  if (link) throw new Error(t("autonomy.backlog.link"));
  const before = existsSync(file) ? readFileSync(file, "utf8") : "";
  const tmp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  try {
    writeFileSync(tmp, `${before}${before === "" || before.endsWith("\n") ? "" : "\n"}- [ ] ${line}\n`, { flag: "wx" });
    renameSync(tmp, file);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

/** One git call: fixed arguments, no shell, no hook or fsmonitor of the repository, bounded in time. Never throws. */
function git(cwd: string, args: string[]): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    execFile("git", [...HARDEN, ...args], { cwd, env: gitEnv(), timeout: GIT_MS, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ code: err ? 1 : 0, out: `${stdout}${stderr}` });
    });
  });
}

/**
 * Auto-évolution (I-1): the line is written to `repo`/docs/ameliorations.md and committed at once on the branch the
 * improvements merge into, with only that file, so the next improvement still fast-forwards and its copy sees the line.
 * Refused, with nothing written, when `repo` is not the top of a git repository, HEAD is not on that branch, or the
 * file already has uncommitted changes (the user's own), or the file or docs/ is a symbolic link. Appends run one after
 * the other (two at once would both pass the checks, then the second would find the first one's line uncommitted).
 * Never throws.
 */
export function appendBacklog(repo: string, texte: string): Promise<{ ok: boolean; reason: string }> {
  const run = queue.then(() => appendNow(repo, texte))
    .catch((e) => ({ ok: false, reason: e instanceof Error ? e.message : String(e) }));
  queue = run.catch(() => {});
  return run;
}
let queue: Promise<unknown> = Promise.resolve();

async function appendNow(repo: string, texte: string): Promise<{ ok: boolean; reason: string }> {
  const fail = (reason: string) => ({ ok: false, reason });
  const line = backlogText(texte);
  if (line === null) return fail(t("autonomy.lineEmpty"));
  const top = await git(repo, ["rev-parse", "--show-toplevel"]);
  let same = false;
  try { same = top.code === 0 && realpathSync(top.out.trim()) === realpathSync(repo); } catch { /* not a repository */ }
  if (!same) return fail(t("autonomy.backlog.notRepo"));
  const branch = await git(repo, ["symbolic-ref", "-q", "--short", "HEAD"]);
  if (branch.code !== 0 || branch.out.trim() !== IMPROVE_BRANCH) return fail(t("autonomy.backlog.notOnBranch", { branch: IMPROVE_BRANCH }));
  const status = await git(repo, ["status", "--porcelain", "--untracked-files=all", "--", BACKLOG]);
  if (status.code !== 0 || status.out.trim() !== "") return fail(t("autonomy.backlog.dirty"));

  const file = join(repo, BACKLOG);
  let inside = false;
  try { inside = realpathSync(dirname(file)) === join(realpathSync(repo), dirname(BACKLOG)); }
  catch { try { lstatSync(dirname(file)); } catch { inside = true; } } // no docs/ at all (not even a dangling link): the write says so
  if (!inside) return fail(t("autonomy.backlog.link"));
  const existed = existsSync(file);
  const before = existed ? readFileSync(file, "utf8") : "";
  try { writeBacklogLine(file, texte); } catch (e) { return fail(e instanceof Error ? e.message : String(e)); }
  const add = await git(repo, ["add", "--", BACKLOG]);
  const commit = add.code === 0
    ? await git(repo, [...IDENT, "commit", "-q", "-m", t("autonomy.backlog.commitMessage", { line: line.slice(0, 60) }), "--", BACKLOG])
    : add;
  if (commit.code === 0) return { ok: true, reason: "" };
  // Put everything back as it was: the file, and its entry in the index.
  if (existed) writeFileSync(file, before);
  else rmSync(file, { force: true });
  await git(repo, ["reset", "-q", "--", BACKLOG]);
  return fail(t("autonomy.backlog.commitFailed"));
}
