import { isSafeBash } from "./policy.js";

/** Requests the local AI may answer (a proposal the owner confirms; see the plan 25 gate G1). */
export const SIMPLE_INTENTS = ["heure", "meteo", "wifi", "fichiers", "terminal"] as const;
export type SimpleIntent = (typeof SIMPLE_INTENTS)[number];
/** Everything else goes to the main provider. `code` is code or any modification (files, git, system). */
export const MAIN_KINDS = ["code", "design", "analyse", "autre"] as const;
export type MainKind = (typeof MAIN_KINDS)[number];
export type Intent = SimpleIntent | MainKind;

export const isSimpleIntent = (v: unknown): v is SimpleIntent => (SIMPLE_INTENTS as readonly unknown[]).includes(v);

export const ROUTE_MAX_CHARS = 160;
export const ROUTE_EXAMPLES_MIN = 20;

/** Intents answered by running a read-only command. */
export const COMMAND_INTENTS: ReadonlySet<SimpleIntent> = new Set<SimpleIntent>(["fichiers", "terminal"]);

// Test runners pass isSafeBash() but run project code: not « read only ».
const RUNS_PROJECT_CODE = /^(?:(?:npm|pnpm|yarn|bun) (?:test|run)\b|pytest\b|python3? -m pytest\b|cargo (?:test|check)\b|go (?:test|vet)\b|make test\b)/;

// Named by the spec (§10.1) but unknown to isSafeBash(), which stays the policy of the agents. Exact read-only commands:
// `networksetup -set…` changes the network, `df <path>` would read outside the project, and `networksetup -getairportnetwork`
// says « not associated » on macOS 27 while the Wi-Fi is connected.
const READS_SYSTEM: ReadonlySet<string> = new Set(["df", "df -h", "networksetup -listallhardwareports"]);

/** v1 local command: read only, a known safe shape that runs no project code. */
export function isLocalCommand(command: string): boolean {
  const c = command.trim();
  return READS_SYSTEM.has(c) || (isSafeBash(c) && !RUNS_PROJECT_CODE.test(c));
}
