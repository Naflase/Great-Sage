import { t } from "./i18n.js";
import { existsSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";

/**
 * Files of the app's own state that the brain (Claude tasks) may neither read nor write: the first-launch store holds the name the user
 * gave, which must never reach a prompt (spec §6). Name only: a Grep over source code that talks about it stays fine.
 */
const PRIVATE_NAME = /^onboarding\.json(\.(tmp|corrompu-.*))?$/i;
const TOKEN_SPLIT = /[\s"'`=;&|()<>,:]+/;
/** Where the store lives under the project (data/, next to the other saves). */
const PRIVATE_FILE = join("data", "onboarding.json");

/**
 * Absolute paths of the private files of a project, for a sandbox that hides them (Codex): the store and its temp file
 * whether or not they exist, plus every existing variant (`.corrompu-…`). Literal paths only, never a glob.
 */
export function privateFilePaths(projectDir: string): string[] {
  const dir = join(resolve(projectDir), "data");
  const names = new Set(["onboarding.json", "onboarding.json.tmp"]);
  try {
    for (const name of readdirSync(dir)) if (PRIVATE_NAME.test(name)) names.add(name);
  } catch { /* no data/ folder: only the fixed names */ }
  return [...names].sort().map((n) => join(dir, n));
}

/** True when a path, a glob or a whole command names one of the private files (any folder, any quoting). */
export function mentionsPrivateFile(text: string): boolean {
  return text.split(TOKEN_SPLIT).some((t) => PRIVATE_NAME.test(t.split(/[\\/]/).pop() ?? ""));
}

/** ripgrep-like glob → does it select the private file? (`*.ts` no, `*.json` and `data/**` yes). */
export function globSelectsPrivate(glob: string): boolean {
  const body = glob.replace(/[.+^$|\\()]/g, "\\$&")
    .replace(/\*\*\/?/g, "\u0000").replace(/\*/g, "[^/]*").replace(/\u0000/g, "(?:.*/)?")
    .replace(/\?/g, "[^/]")
    .replace(/\{([^{}]*)\}/g, (_m, alts: string) => `(?:${alts.split(",").join("|")})`)
    .replace(/\[!/g, "[^");
  try {
    return new RegExp(`^(?:.*/)?${body}$`).test("data/onboarding.json") || new RegExp(`^${body}$`).test("onboarding.json");
  } catch {
    return true; // an unreadable glob is refused rather than trusted
  }
}

const FIELDS = ["file_path", "path", "notebook_path"] as const;

/**
 * Why a tool call must be refused because of a private state file, or null. Covers Read/Edit/Write (file_path), Grep and Glob
 * (path, glob, pattern), Bash (any token naming the file) and a Grep rooted above the file with no narrowing glob or type.
 */
export function privateAccessReason(tool: string, input: Record<string, unknown>, projectDir: string, cwd: string = projectDir): string | null {
  const refuse = t("privateFiles.refuse");
  const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
  for (const f of FIELDS) {
    const v = str(input[f]);
    if (v && mentionsPrivateFile(v)) return refuse;
  }
  if (tool === "Bash") {
    const c = str(input.command);
    return c && mentionsPrivateFile(c) ? refuse : null;
  }
  if (tool === "Glob") {
    const p = str(input.pattern);
    return p && mentionsPrivateFile(p) ? refuse : null;
  }
  if (tool === "Grep") {
    const g = str(input.glob);
    if (g && mentionsPrivateFile(g)) return refuse;
    const root = resolve(cwd, str(input.path) ?? ".");
    const file = join(resolve(projectDir), PRIVATE_FILE);
    const above = !relative(root, file).startsWith("..");
    if (above && existsSync(file) && !str(input.type) && !(g !== null && !globSelectsPrivate(g))) {
      return t("privateFiles.narrowSearch");
    }
  }
  return null;
}
