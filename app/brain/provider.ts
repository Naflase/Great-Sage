import type { TaskOutcome } from "./events.js";
import type { RunTaskOptions, TaskHandle } from "./task.js";
import { t } from "../core/i18n.js";

export const PROVIDERS = ["claude", "codex", "local"] as const;

export type ProviderId = (typeof PROVIDERS)[number];

export const isProvider = (v: unknown): v is ProviderId => PROVIDERS.includes(v as ProviderId);

/** Runs one task and reports it through the BrainEvent flow (runTask for Claude, runCodexTask for Codex). */
export type RunTask = (o: RunTaskOptions) => TaskHandle;

/** The local AI is not there yet (plan 19 steps 3 and 4): its mode, then one clear failure that is never retried. */
const localSoon: RunTask = (o) => {
  const outcome: TaskOutcome = { type: "failed", reason: t("brain.provider.localSoon"), retryable: false };
  o.onEvent({ type: "mode", mode: "analyse" });
  o.onEvent(outcome);
  return { done: Promise.resolve(outcome), stop: () => {} }; // already over: nothing to stop
};

/** The runner of the chosen provider; anything unknown falls back on Claude. */
export function pickRunner(provider: ProviderId, runners: { claude: RunTask; codex: RunTask }): RunTask {
  if (provider === "codex") return runners.codex;
  if (provider === "local") return localSoon;
  return runners.claude;
}
