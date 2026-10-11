import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { privateAccessReason } from "../core/privateFiles.js";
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

// Labels for the confirmation question. Safety does not rely on this list: see isSafeBash().
const RISKY: Array<[RegExp, string]> = [
  [/\brm\b|\brmdir\b|\bunlink\b|\bfind\b.*\s-(delete|exec)\b/, "suppression de fichiers"],
  [/\bgit\b.*\b(push|reset|rebase|clean|filter-branch|restore)\b|\bgit\b.*\bbranch\s+-D\b|\bgit\b.*\bcheckout\s+(--\s|\.)|\bgit\b.*\bstash\s+(drop|clear)\b|\bgit\b.*\bcommit\s+--amend\b/,
    "opération git irréversible"],
  [/\b(npm|pnpm|yarn|bun)\s+(install|i|ci|add|remove|uninstall|rm)\b|\bnpx\b|\bpip3?\s+(install|uninstall)\b|\bbrew\s+(install|uninstall|upgrade)\b|\buv\s+pip\s+install\b/,
    "installation de paquets"],
  [/\bsudo\b|\bchmod\b|\bchown\b|\bcrontab\b/, "droits système"],
  [/\bmv\b|\bdd\b|\bmkfs\b|\btruncate\b|\bln\b/, "déplacement ou écrasement de fichiers"],
  [/\bkill(all)?\b|\bpkill\b|\bshutdown\b|\breboot\b/, "arrêt de processus ou du système"],
  [/\b(curl|wget)\b[^|]*\|\s*(ba|z)?sh\b|\b(ba|z)?sh\s+<\(\s*(curl|wget)\b/, "exécution d'un script téléchargé"],
  [/\b(curl|wget)\b/, "accès à internet"],
  [/>{1,2}\s*(\/(?!dev\/null(\s|$))|~|"?\$HOME|\.\.)|\btee\b/, "écriture hors du projet"],
];

export function riskyBash(command: string): string | null {
  for (const [re, reason] of RISKY) if (re.test(command)) return reason;
  return null;
}

// Still asked in "auto" mode and after « oui pour tout »: every pattern is checked, not only the first match.
const DANGER: Array<[RegExp, string]> = [
  ...RISKY.filter(([, reason]) => ["suppression de fichiers", "opération git irréversible", "droits système",
    "arrêt de processus ou du système", "exécution d'un script téléchargé", "écriture hors du projet"].includes(reason)),
  [/\bdd\b|\bmkfs\b|\bdiskutil\b|\bshred\b/, "écrasement de disque"],
  [/\b(eval|exec)\b|\b(ba|z)?sh\s+-c\b|\bosascript\b/, "commande indirecte"],
];

/** A path leaving the project in a command: absolute, home or parent (except /dev/null). */
function outsidePath(command: string): boolean {
  return command.split(/[\s=;&|<>()'"`]+/).some((t) => (t.startsWith("/") && t !== "/dev/null") || t.startsWith("~") || t.includes("$HOME")
    || t.split("/").includes(".."));
}

export function dangerousBash(command: string): string | null {
  for (const [re, reason] of DANGER) if (re.test(command)) return reason;
  return outsidePath(command) ? "chemin hors du projet" : null;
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
  projectDir: string): Decision {
  // The app's own private state (core/privateFiles.ts) is refused in every mode and at every confirmation level.
  const priv = privateAccessReason(tool, input, projectDir);
  if (priv) return { action: "deny", reason: priv };
  if (READ_ONLY.has(tool)) {
    if (readTargets(tool, input).some((t) => !isInside(projectDir, t))) {
      return { action: "ask", reason: "lecture hors du dossier du projet" };
    }
    return { action: "allow" };
  }
  if (mode === "analyse") return { action: "deny", reason: "Mode Analyse : lecture seule, aucune modification ni commande." };
  if (WRITE_TOOLS.has(tool)) {
    const target = String(input.file_path ?? input.notebook_path ?? "");
    if (!target || !isInside(projectDir, target)) return { action: "ask", reason: "écriture hors du dossier du projet" };
    if (SENSITIVE.test(relative(resolve(projectDir), resolve(projectDir, target)))) {
      return { action: "ask", reason: "fichier de configuration sensible" };
    }
    return confirmation === "toujours" ? { action: "ask", reason: "modification de fichier" } : { action: "allow" };
  }
  if (tool === "Bash") {
    const command = String(input.command ?? "");
    if (confirmation === "auto") {
      const danger = dangerousBash(command);
      return danger ? { action: "ask", reason: danger } : { action: "allow" };
    }
    const risk = riskyBash(command);
    if (risk) return { action: "ask", reason: risk };
    if (confirmation === "risque" && isSafeBash(command)) return { action: "allow" };
    return { action: "ask", reason: confirmation === "risque" ? "commande non reconnue comme sûre" : "exécution d'une commande" };
  }
  if (NETWORK_TOOLS.has(tool)) return confirmation === "auto" ? { action: "allow" } : { action: "ask", reason: "accès à internet" };
  return { action: "ask", reason: `outil ${tool}` };
}
