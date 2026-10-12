import { actorOf, type Beat } from "./beats.js";
import { t } from "./i18n.js";

export type AgentMenuKey = "agentClaude" | "agentCodex" | "agentGenerique" | "agentsPause" | "surveillance";
/**
 * Per agent: connected or not, null when not installed, "manuel" when its config cannot be written (link, invalid file):
 * to wire by hand; "rafraichir" when our entries point to another app path: Connect refreshes them.
 */
export type AgentState = boolean | null | "manuel" | "rafraichir";
export interface AgentsStatus { claude: AgentState; codex: AgentState; pause: boolean; surveillance: { projet: string; actif: boolean } | null }
export interface AgentsPort { status(): AgentsStatus; act(key: AgentMenuKey): void }

/** Display name of a tool id (editor field of an agent beat). */
export function agentLabel(id: string): string {
  if (id === "claude-code") return "Claude Code";
  if (id === "codex") return "Codex";
  if (id === "generique") return t("agents.generic");
  return id;
}

/** « Pause des agents »: agent beats are dropped on arrival, human beats are not touched. */
export const dropPausedAgents = (beats: Beat[], paused: boolean): Beat[] => (paused ? beats.filter((b) => actorOf(b) !== "agent") : beats);
