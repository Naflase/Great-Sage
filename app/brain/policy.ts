import { isAbsolute, relative, resolve, sep } from "node:path";
import type { Confirmation } from "./settings.js";

export type Mode = "analyse" | "execution";

export type Decision = { action: "allow" } | { action: "ask"; reason: string } | { action: "deny"; reason: string };

export const READ_ONLY_TOOLS = ["Read", "Glob", "Grep", "LS", "TodoWrite"] as const;
const READ_ONLY = new Set<string>(READ_ONLY_TOOLS);
const WRITE_TOOLS = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);
const NETWORK_TOOLS = new Set(["WebSearch", "WebFetch"]);

// Spec §5 "risque": deletion, irreversible git, package installs, system rights, writes outside the project.
const RISKY: Array<[RegExp, string]> = [
  [/\brm\b|\brmdir\b|\bunlink\b/, "suppression de fichiers"],
  [/\bgit\s+(push|reset|rebase|clean|filter-branch)\b|\bgit\s+branch\s+-D\b|\bgit\s+checkout\s+--\s|\bgit\s+commit\s+--amend\b/,
    "opération git irréversible"],
  [/\b(npm|pnpm|yarn|bun)\s+(install|i|add|remove|uninstall|rm)\b|\bpip3?\s+(install|uninstall)\b|\bbrew\s+(install|uninstall|upgrade)\b|\buv\s+pip\s+install\b/,
    "installation de paquets"],
  [/\bsudo\b|\bchmod\b|\bchown\b/, "droits système"],
  [/\bmv\b|\bdd\b|\bmkfs\b|\btruncate\b/, "déplacement ou écrasement de fichiers"],
  [/\bkill(all)?\b|\bpkill\b|\bshutdown\b|\breboot\b/, "arrêt de processus ou du système"],
  [/\b(curl|wget)\b[^|]*\|\s*(ba|z)?sh\b/, "exécution d'un script téléchargé"],
  [/>{1,2}\s*(\/(?!dev\/null)|~)/, "écriture hors du projet"],
];

export function riskyBash(command: string): string | null {
  for (const [re, reason] of RISKY) if (re.test(command)) return reason;
  return null;
}

export function isInside(projectDir: string, target: string): boolean {
  const root = resolve(projectDir);
  const rel = relative(root, resolve(root, target));
  return rel === "" || (rel.split(sep)[0] !== ".." && !isAbsolute(rel));
}

export function decide(tool: string, input: Record<string, unknown>, mode: Mode, confirmation: Confirmation,
  projectDir: string): Decision {
  if (READ_ONLY.has(tool)) return { action: "allow" };
  if (mode === "analyse") return { action: "deny", reason: "Mode Analyse : lecture seule, aucune modification ni commande." };
  if (WRITE_TOOLS.has(tool)) {
    const target = String(input.file_path ?? input.notebook_path ?? "");
    if (!target || !isInside(projectDir, target)) return { action: "ask", reason: "écriture hors du dossier du projet" };
    return confirmation === "toujours" ? { action: "ask", reason: "modification de fichier" } : { action: "allow" };
  }
  if (tool === "Bash") {
    const risk = riskyBash(String(input.command ?? ""));
    if (risk) return { action: "ask", reason: risk };
    return confirmation === "toujours" ? { action: "ask", reason: "exécution d'une commande" } : { action: "allow" };
  }
  if (NETWORK_TOOLS.has(tool)) {
    return confirmation === "toujours" ? { action: "ask", reason: "accès à internet" } : { action: "allow" };
  }
  return { action: "ask", reason: `outil ${tool}` };
}
