import { existsSync, lstatSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { siteOf } from "../core/autonomy.js";
import { isSensitivePath } from "../core/beatRules.js";
import { privateAccessReason, privateFilePaths } from "../core/privateFiles.js";
import { type MessageKey, t } from "../core/i18n.js";
import type { Confirmation } from "./settings.js";

export type Mode = "analyse" | "execution";

export type Decision = { action: "allow" } | { action: "ask"; reason: string } | { action: "deny"; reason: string };

export const READ_ONLY_TOOLS = ["Read", "Glob", "Grep", "TodoWrite"] as const;
/** Exécution gets an explicit list: no scheduling, publishing, remote triggers, sub-agents or free-form questions. */
export const EXECUTION_TOOLS = [...READ_ONLY_TOOLS, "Edit", "Write", "NotebookEdit", "Bash", "TaskStop", "WebFetch",
  "WebSearch"] as const;
const READ_ONLY = new Set<string>(READ_ONLY_TOOLS);
const WRITE_TOOLS = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);
const NETWORK_TOOLS = new Set(["WebSearch", "WebFetch"]);
/** The Claude Agent SDK's subagent tool, and its older name. */
export const SUBAGENT_TOOLS = new Set(["Agent", "Task"]);

/**
 * Trust skills (lot C) switched on by the user: each one only turns the plain question for its own tool into « allow »,
 * after every other rule. Private files, Analyse, writes outside the project or to sensitive files and dangerous
 * commands keep their answer. Never applied to Codex nor to an improvement of the Sage's own code.
 */
export interface Grants { webSearch: boolean; webFetch: boolean; subagents: boolean }
export const NO_GRANTS: Grants = Object.freeze({ webSearch: false, webFetch: false, subagents: false });

/**
 * The Agent input keys a grant may let through (SDK AgentInput). Any other one is asked: `isolation` (a git worktree
 * writes to .git, a remote environment is out of this policy's reach), `mode`, `name`, `team_name` and any future key.
 */
const AGENT_KEYS = new Set(["description", "prompt", "subagent_type", "model", "run_in_background"]);

const plainSubagent = (tool: string, input: Record<string, unknown>): boolean =>
  SUBAGENT_TOOLS.has(tool) && Object.keys(input).every((k) => AGENT_KEYS.has(k));

/** The grant that would open `tool`, if any; only a strict `true` counts. */
function granted(tool: string, input: Record<string, unknown>, grants: Grants): boolean {
  if (tool === "WebSearch") return grants.webSearch === true;
  // Only an https page of a public name: http, localhost, an IP, file://, a one-label or a local-network name (.local, .lan…) keep the question.
  if (tool === "WebFetch") return grants.webFetch === true && typeof input.url === "string" && siteOf(input.url) !== null;
  return grants.subagents === true && plainSubagent(tool, input);
}

// Labels for the confirmation question. Safety does not rely on this list: see isSafeBash().
const RISKY: Array<[RegExp, MessageKey]> = [
  [/\brm\b|\brmdir\b|\bunlink\b|\bfind\b.*\s-(delete|exec)\b/, "policy.reason.rm"],
  [/\bgit\b.*\b(push|reset|rebase|clean|filter-branch|restore)\b|\bgit\b.*\bbranch\s+-D\b|\bgit\b.*\bcheckout\s+(--\s|\.)|\bgit\b.*\bstash\s+(drop|clear)\b|\bgit\b.*\bcommit\s+--amend\b/,
    "policy.reason.gitIrreversible"],
  [/\b(npm|pnpm|yarn|bun)\s+(install|i|ci|add|remove|uninstall|rm)\b|\bnpx\b|\bpip3?\s+(install|uninstall)\b|\bbrew\s+(install|uninstall|upgrade)\b|\buv\s+pip\s+install\b/,
    "policy.reason.install"],
  [/\bsudo\b|\bchmod\b|\bchown\b|\bcrontab\b/, "policy.reason.system"],
  [/\bmv\b|\bdd\b|\bmkfs\b|\btruncate\b|\bln\b/, "policy.reason.move"],
  [/\bkill(all)?\b|\bpkill\b|\bshutdown\b|\breboot\b/, "policy.reason.kill"],
  [/\b(curl|wget)\b[^|]*\|\s*(ba|z)?sh\b|\b(ba|z)?sh\s+<\(\s*(curl|wget)\b/, "policy.reason.script"],
  [/\b(curl|wget)\b/, "policy.reason.internet"],
  [/>{1,2}\s*(\/(?!dev\/null(\s|$))|~|"?\$HOME|\.\.)|\btee\b/, "policy.reason.writeOutside"],
];

export function riskyBash(command: string): string | null {
  for (const [re, reason] of RISKY) if (re.test(command)) return t(reason);
  return null;
}

// Still asked in "auto" mode and after « oui pour tout »: every pattern is checked, not only the first match.
const DANGER: Array<[RegExp, MessageKey]> = [
  ...RISKY.filter(([, reason]) => ["policy.reason.rm", "policy.reason.gitIrreversible", "policy.reason.system",
    "policy.reason.kill", "policy.reason.script", "policy.reason.writeOutside"].includes(reason)),
  [/\bdd\b|\bmkfs\b|\bdiskutil\b|\bshred\b/, "policy.reason.diskWipe"],
  [/\b(eval|exec)\b|\b(ba|z)?sh\s+-c\b|\bosascript\b/, "policy.reason.indirect"],
];

/** A path leaving the project in a command: absolute, home or parent (except /dev/null). */
function outsidePath(command: string): boolean {
  return command.split(/[\s=;&|<>()'"`]+/).some((t) => (t.startsWith("/") && t !== "/dev/null") || t.startsWith("~") || t.includes("$HOME")
    || t.split("/").includes(".."));
}

/**
 * An absolute path that is a whole word of the command and is written plainly, between quotes if it has a space: no
 * variable, escape, glob, brace or list (« : », « , »). Separators are the shell's own, not every Unicode space.
 */
const PLAIN_PATH = /(?<=^|(?<!\\)[ \t\n=;&|<>(])(?:(["'])(\/[\p{L}\p{N}_@%+./ -]+)\1|\/[\p{L}\p{N}_@%+./-]+)(?=$|[ \t\n;&|<>)])/gu;

/** Whether a plain absolute path really stays inside the project and is neither sensitive nor private. In doubt: false. */
function surelyInside(projectDir: string, path: string): boolean {
  try {
    // « .. » after a link means something else for the shell than for resolve(); a project that holds the home folder proves nothing.
    if (path.split("/").includes("..") || !isInside(projectDir, path) || isInside(projectDir, homedir())) return false;
    // Quotes may be misread (a comment, nested quotes): what follows a space is also judged as words of its own.
    if (outsidePath(path.split(" ").slice(1).join(" "))) return false;
    for (let p = path; p !== dirname(p); p = dirname(p)) {
      if (!existsSync(p) && lstatSync(p, { throwIfNoEntry: false })) return false; // a link to nowhere yet
    }
    const root = resolve(projectDir);
    if ([relative(root, path), relative(realish(root), realish(path))].some(isSensitivePath)) return false;
    return !privateFilePaths(dirname(path)).some((p) => existsSync(join(path, basename(p)))); // the folder of the app's private files
  } catch {
    return false;
  }
}

/** "auto" only. A variable or a substitution could complete an accepted path: then no absolute path is accepted (« $? » is a number). */
export function dangerousBash(command: string, projectDir: string): string | null {
  for (const [re, reason] of DANGER) if (re.test(command)) return t(reason);
  const rest = /`|\$(?!\?)/.test(command) ? command
    : command.replace(PLAIN_PATH, (word, _quote, quoted?: string) => (surelyInside(projectDir, quoted ?? word) ? "." : word));
  return outsidePath(rest) ? t("policy.reason.pathOutside") : null;
}

// "risque" only auto-allows known-safe shapes: no shell metacharacters, no path leaving the project.
const SHELL_META = /[;&|<>$`(){}\\\n\r~]/;
const ARGS = String.raw`( [\w@./:=,*?%+-]+)*`;
const SAFE_BASH: RegExp[] = [
  new RegExp(String.raw`^(npm|pnpm|yarn|bun) (test|run [\w:.-]+)${ARGS}$`),
  new RegExp(String.raw`^git (status|diff|log|show|blame)${ARGS}$`),
  /^git branch( --list| -a| -v| -vv)*$/,
  new RegExp(String.raw`^(ls|pwd|wc|head|tail|cat|rg|grep|tree|file|stat|du|which)${ARGS}$`),
  /^(python3?|node|npm|git|uv|cargo|go|tsc) --version$/,
  new RegExp(String.raw`^(pytest|python3? -m pytest|cargo (test|check)|go (test|vet)|make test)${ARGS}$`),
];

export function isSafeBash(command: string): boolean {
  const c = command.trim();
  if (!c || SHELL_META.test(c)) return false;
  if (c.split(/\s+/).some((t) => t.startsWith("/") || t.includes(".."))) return false;
  return SAFE_BASH.some((re) => re.test(c));
}

/** Real path of `p`, following symlinks of the deepest existing ancestor (the file itself may not exist yet). */
function realish(p: string): string {
  let existing = p;
  const rest: string[] = [];
  while (!existsSync(existing) && dirname(existing) !== existing) {
    rest.unshift(basename(existing));
    existing = dirname(existing);
  }
  const base = existsSync(existing) ? realpathSync(existing) : existing;
  return rest.length ? join(base, ...rest) : base;
}

export function isInside(projectDir: string, target: string): boolean {
  if (target.startsWith("~")) return false;
  const root = realish(resolve(projectDir));
  const rel = relative(root, realish(resolve(projectDir, target)));
  return rel === "" || (rel.split(sep)[0] !== ".." && !isAbsolute(rel));
}

// Files that change how git, Claude Code, MCP or the environment behave later.
// core/beatRules.ts SENSITIVE_PATH repeats these paths for heartbeats (no « \ » there): change both together.
const SENSITIVE = /(^|[\\/])(\.git|\.claude|\.husky)([\\/]|$)|(^|[\\/])\.mcp\.json$|(^|[\\/])\.env(\.[^\\/]*)?$|(^|[\\/])id_(rsa|dsa|ecdsa|ed25519)[^\\/]*$|(^|[\\/])\.htpasswd$|\.(p8|keychain(-db)?|tfstate|tfvars)$/;

function readTargets(tool: string, input: Record<string, unknown>): string[] {
  const targets = [input.file_path, input.path].filter((v): v is string => typeof v === "string" && v !== "");
  if (tool === "Glob" && typeof input.pattern === "string" && /^(\/|~)|\.\./.test(input.pattern)) {
    targets.push(input.pattern.replace(/[*?[{].*$/, "") || "/");
  }
  return targets;
}

export function decide(tool: string, input: Record<string, unknown>, mode: Mode, confirmation: Confirmation,
  projectDir: string, grants: Grants = NO_GRANTS): Decision {
  // The app's own private state (core/privateFiles.ts) is refused in every mode and at every confirmation level.
  const priv = privateAccessReason(tool, input, projectDir);
  if (priv) return { action: "deny", reason: priv };
  if (READ_ONLY.has(tool)) {
    if (readTargets(tool, input).some((t) => !isInside(projectDir, t))) {
      return { action: "ask", reason: t("policy.reason.readOutside") };
    }
    return { action: "allow" };
  }
  if (mode === "analyse") return { action: "deny", reason: t("policy.reason.analyse") };
  if (WRITE_TOOLS.has(tool)) {
    const target = String(input.file_path ?? input.notebook_path ?? "");
    if (!target || !isInside(projectDir, target)) return { action: "ask", reason: t("policy.reason.writeOutsideFolder") };
    if (SENSITIVE.test(relative(resolve(projectDir), resolve(projectDir, target)))) {
      return { action: "ask", reason: t("policy.reason.sensitive") };
    }
    return confirmation === "toujours" ? { action: "ask", reason: t("policy.reason.fileEdit") } : { action: "allow" };
  }
  if (tool === "Bash") {
    const command = String(input.command ?? "");
    if (confirmation === "auto") {
      const danger = dangerousBash(command, projectDir);
      return danger ? { action: "ask", reason: danger } : { action: "allow" };
    }
    const risk = riskyBash(command);
    if (risk) return { action: "ask", reason: risk };
    if (confirmation === "risque" && isSafeBash(command)) return { action: "allow" };
    return { action: "ask", reason: t(confirmation === "risque" ? "policy.reason.unknownCommand" : "policy.reason.command") };
  }
  // Last step: only the network and subagent questions below can be turned into « allow » by a grant.
  if (granted(tool, input, grants)) return { action: "allow" };
  if (NETWORK_TOOLS.has(tool)) return confirmation === "auto" ? { action: "allow" } : { action: "ask", reason: t("policy.reason.internet") };
  // TaskStop only reaches what this task started, and each call of a subagent comes back here. This does not offer the
  // Agent tool: task.ts lists it only with the user's grant.
  if (confirmation === "auto" && (tool === "TaskStop" || plainSubagent(tool, input))) return { action: "allow" };
  return { action: "ask", reason: t("policy.reason.tool", { tool }) };
}
