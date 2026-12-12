import type { TaskOutcome } from "./events.js";
import { type BrainSettings, DEFAULTS, loadBrainSettings } from "./settings.js";
import type { RunTaskOptions, TaskHandle } from "./task.js";
import { t } from "../core/i18n.js";

export const PROVIDERS = ["claude", "codex", "local"] as const;

export type ProviderId = (typeof PROVIDERS)[number];

export const isProvider = (v: unknown): v is ProviderId => PROVIDERS.includes(v as ProviderId);

/** Runs one task and reports it through the BrainEvent flow (runTask for Claude, runCodexTask for Codex). */
export type RunTask = (o: RunTaskOptions) => TaskHandle;

/**
 * The local AI is not there yet (plan 19 steps 3 and 4): its mode, then one clear failure that is never retried.
 * Emitted after run() returns, like a real runner: the caller holds the handle before the task ends.
 */
const localSoon: RunTask = (o) => {
  const outcome: TaskOutcome = { type: "failed", reason: t("brain.provider.localSoon"), retryable: false };
  const done = Promise.resolve().then(() => {
    o.onEvent({ type: "mode", mode: "analyse" });
    o.onEvent(outcome);
    return outcome;
  });
  return { done, stop: () => {} }; // nothing runs: nothing to stop, the failure still comes once
};

/**
 * The brain settings, or the defaults when settings.json cannot be read: a task still starts. Only `localSimple` is then off
 * (the user may have turned it off): in doubt, the main provider.
 */
export function loadBrainSettingsSafely(load: () => BrainSettings = loadBrainSettings): BrainSettings {
  try {
    return load();
  } catch {
    return { ...DEFAULTS, localSimple: false };
  }
}

/** Who runs the next task, read at each task; an unreadable settings.json keeps Claude. */
export function chosenProvider(load: () => BrainSettings = loadBrainSettings): ProviderId {
  return loadBrainSettingsSafely(load).provider;
}

/** The runner of the chosen provider; anything unknown falls back on Claude. */
export function pickRunner(provider: ProviderId, runners: { claude: RunTask; codex: RunTask }): RunTask {
  if (provider === "codex") return runners.codex;
  if (provider === "local") return localSoon;
  return runners.claude;
}
