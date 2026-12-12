import { t } from "./i18n.js";
import { existsSync, readdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative, resolve } from "node:path";

/**
 * Files of the app's own state that the brain (Claude tasks) may neither read nor write: the first-launch store holds the name the user
 * gave, which must never reach a prompt (spec §6). Name only: a Grep over source code that talks about it stays fine.
 */
const PRIVATE_NAME = /^onboarding\.json(\.(tmp|corrompu-.*))?$/i;
const TOKEN_SPLIT = /[\s"'`=;&|()<>,:]+/;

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

/** Whether one ripgrep glob selects the file, wherever the search starts. Braces are spread first: « *.{ts,json} » is two globs. */
function globSelects(glob: string, file: string): boolean {
  if (glob.includes("\\")) return true; // in doubt it is refused, like every return true below
  const forms = [glob];
  for (let i = 0; i < forms.length; i++) {
    for (let m; (m = /\{([^{}]*)\}/.exec(forms[i]));) {
      const [first, ...others] = m[1].split(",").map((part) => forms[i].slice(0, m!.index) + part + forms[i].slice(m!.index + m![0].length));
      forms[i] = first;
      forms.push(...others);
      if (forms.length > 200) return true;
    }
    if (/[{}]/.test(forms[i])) return true;
  }
  // « [a-z] » is read « ? », « *? » is « * » and « **/**/ » is « **/ »: a little wider than they are, and no glob takes for ever.
  const toRegExp = (form: string) => form.replace(/^\//, "").replace(/\[[!^]?\]?[^\]]*\]/g, "?").replace(/([*?]*\*\*[*?]*\/)+/g, "**/")
    .replace(/([*?]+)(\/?)|[.+^$|()[\]]/g, (c, wild?: string, slash = "") =>
      !wild ? `\\${c}` : wild.includes("**") ? (slash ? "(?:.*/)?" : ".*") : (wild.includes("*") ? "[^/]*" : "[^/]".repeat(wild.length)) + slash);
  return forms.some((form) => new RegExp(`(?:^|/)${toRegExp(form)}$`, "i").test(file));
}

/** Whether a Grep that reaches the file opens it. Like the tool, which cuts the globs at spaces and commas, and like ripgrep: a glob wins over the type, and « !… » alone keeps all the rest. */
function grepSelects(glob: string | null, type: string | null, file: string): boolean {
  if (glob && glob.length > 1_000) return true;
  const globs = (glob ?? "").split(/\s+/).flatMap((g) => (/\{.*\}/.test(g) ? g : g.split(","))).filter((g) => g && !g.startsWith("!"));
  return globs.length ? globs.some((g) => globSelects(g, file)) : !type || /^(json|all)$/.test(type);
}

/** The path the disk knows: links followed, and the real case of the names. */
function realPath(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    return path;
  }
}

const FIELDS = ["file_path", "path", "notebook_path"] as const;

/**
 * Why a tool call must be refused because of a private state file, or null. Covers Read/Edit/Write (file_path), Grep and Glob
 * (path, glob, pattern), Bash (any token naming the file) and a Grep rooted above the file that would open it.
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
    const path = (str(input.path) ?? str(input.file_path) ?? "").trim();
    const root = realPath(resolve(cwd, path.replace(/^~(?=\/|$)/, homedir())));
    const opened = privateFilePaths(projectDir).filter((f) => existsSync(f)).map(realPath);
    if (opened.some((f) => !relative(root, f).startsWith("..") && grepSelects(g, str(input.type), f))) return t("privateFiles.narrowSearch");
  }
  return null;
}
