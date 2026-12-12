import { resolve } from "node:path";
import type { CanUseTool, HookCallback, SDKResultMessage } from "@anthropic-ai/claude-agent-sdk";
import { claudeQuery as sdkQuery } from "./claudeQuery.js";
import { type QueryFn, classifyMode } from "./classify.js";
import { type Confirmer, type PauseGate, withTimeout } from "./confirm.js";
import { describeTool, toolTarget } from "./describe.js";
import type { BrainEvent, Learned, Summary, TaskOutcome } from "./events.js";
import { type Decision, EXECUTION_TOOLS, type Grants, type Mode, NO_GRANTS, READ_ONLY_TOOLS, SUBAGENT_TOOLS, dangerousBash, decide } from "./policy.js";
import { type MemoryContext, sageInstructions } from "./prompt.js";
import type { BrainSettings, Confirmation } from "./settings.js";
import { plainShell } from "./shellEnv.js";
import { type MessageKey, t } from "../core/i18n.js";
import type { AideCode } from "../core/outputMode.js";
import { cleanLine, cleanNotions, cleanRelecture, SUITE_MAX } from "../core/untrusted.js";
import { stepLine } from "../core/afterTask.js";

export const SUMMARY_SCHEMA = {
  type: "object",
  properties: {
    status: { type: "string", enum: ["success", "failure"] },
    jp: { type: "string" },
    fr: { type: "string" },
    chips: { type: "array", items: { type: "string" }, maxItems: 4 },
    apprentissages: {
      type: "object",
      properties: {
        faits: { type: "array", items: { type: "string" }, maxItems: 2 },
        projet: { anyOf: [{ type: "string" }, { type: "null" }] },
        lecon: { anyOf: [{ type: "string" }, { type: "null" }] },
      },
      required: ["faits", "projet", "lecon"],
      additionalProperties: false,
    },
    // Optional, asked only in learning mode (shape given by the prompt). An empty schema accepts any value on purpose: a
    // malformed tag (2.5, null, a string) must never make the structured output retry and fail the user's task;
    // cleanNotions does all the filtering afterwards.
    notions: {},
    // Optional, asked only with the matching aptitude; permissive for the same reason as notions (cleaned afterwards).
    suite: {},
    relecture: {},
  },
  required: ["status", "jp", "fr", "chips", "apprentissages"],
  additionalProperties: false,
};

const FAILURES: Record<string, MessageKey> = {
  error_max_turns: "brain.task.maxTurns",
  error_during_execution: "brain.task.duringExecution",
  error_max_budget_usd: "brain.task.maxBudget",
  error_max_structured_output_retries: "brain.task.noSummary",
};

/** SDK results where another attempt can succeed; the others (budget, crash, no result) would fail the same way. */
const RETRYABLE = new Set(["error_max_turns", "error_during_execution", "error_max_structured_output_retries"]);

const FALLBACK_JP = "告。処理が完了しました。";

/** SDK plumbing (fills outputFormat), not a user-visible action. */
const INTERNAL_TOOLS = new Set(["StructuredOutput"]);

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Tolerant: a malformed learning section is dropped, never failing the task. */
export function parseLearned(value: unknown): Learned | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const faits = Array.isArray(v.faits) ? v.faits.map(text).filter((f): f is string => f !== null).slice(0, 2) : [];
  return { faits, projet: text(v.projet), lecon: text(v.lecon) };
}

/** Skills owned for this task (lot B): each one adds a prompt line and, for suite and relecture, a kept summary field. */
export interface Aptitudes { suite?: boolean; relecture?: boolean; etapes?: boolean; bref?: boolean; autreApproche?: boolean }

export function parseSummary(value: unknown, aptitudes: Aptitudes = {}): Summary | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (v.status !== "success" && v.status !== "failure") return null;
  if (typeof v.jp !== "string" || !v.jp.trim() || typeof v.fr !== "string" || !v.fr.trim()) return null;
  const chips = Array.isArray(v.chips) ? v.chips.filter((c): c is string => typeof c === "string").slice(0, 4) : [];
  const learned = parseLearned(v.apprentissages);
  const notions = cleanNotions(v.notions); // untrusted tags: validated before they leave the brain
  const suite = aptitudes.suite ? cleanLine(v.suite, SUITE_MAX) : null;
  const relecture = aptitudes.relecture ? cleanRelecture(v.relecture) : [];
  return { status: v.status, jp: v.jp, fr: v.fr, chips, ...(learned ? { apprentissages: learned } : {}),
    ...(notions.length ? { notions } : {}), ...(suite ? { suite } : {}), ...(relecture.length ? { relecture } : {}) };
}

export interface RunTaskOptions {
  command: string;
  settings: BrainSettings;
  confirmer: Confirmer;
  onEvent: (event: BrainEvent) => void;
  query?: QueryFn;
  classify?: (command: string, previous?: string) => Promise<Mode>;
  preferences?: string[];
  /** Continue an earlier conversation instead of starting a fresh session. */
  resume?: { sessionId: string; previous: string };
  now?: () => Date;
  /** What the Sage remembers of the project, its lessons and habits (app/core/knowledge.ts). */
  memory?: MemoryContext;
  /** Improvement of the Sage's own code: no installs, no git history changes, every edit confirmed. */
  restricted?: boolean;
  /** Mode of an earlier attempt of the same task: no new classification. */
  mode?: Mode;
  /** « oui pour tout » was answered in an earlier attempt of the same task. */
  acceptAll?: boolean;
  /** Time already spent since the last « continuer ? » answer before this resumed attempt. */
  longTaskElapsedMs?: number;
  /** While paused (a video in front), the confirmation delay is suspended and restarts from zero afterwards. */
  pause?: PauseGate;
  /** Coding help mode: "apprendre" adds the learning guidance and asks for notion tags; "direct" by default. */
  aide?: AideCode;
  /** Skills owned: extra prompt lines, kept summary fields and the refusal message (see Aptitudes). */
  aptitudes?: Aptitudes;
  /**
   * Effective trust grants (the user's switch AND the skill owned), computed by the caller; ignored when `restricted`.
   * Never read from `settings.grants` here: a switch left on after the skill is lost must not count.
   */
  grants?: Grants;
}

// Improvement tasks run in a scratch copy linked to the project's real node_modules and git repository.
const RESTRICTED_BASH = /\b(npm|pnpm|yarn|bun)\s+(install|i|ci|add|remove|uninstall|rm|update|link)\b|\bnpx\b|\bpip3?\s|\bbrew\s|\buv\s|\bgit\b.*\b(push|pull|fetch|merge|reset|rebase|remote|checkout|switch|worktree|branch|tag|config|clean|restore|stash)\b/;

export interface TaskHandle {
  done: Promise<TaskOutcome>;
  stop(): void;
  /**
   * App quitting: kills everything the task started before returning (no timer, no later callback: Electron exits
   * right after). Codex only: it runs detached and would outlive the app. Without it, the caller uses stop().
   */
  shutdown?(): void;
}

export function runTask(o: RunTaskOptions): TaskHandle {
  const run: QueryFn = o.query ?? sdkQuery;
  const abort = new AbortController();
  const confirm = withTimeout(o.confirmer, o.settings.confirmTimeoutMs, o.pause);
  // Confirmations still pending when the task ends are cancelled through this controller.
  const confirmAbort = new AbortController();
  let finished = false;
  const emit = (e: BrainEvent) => {
    if (!finished) o.onEvent(e); // the terminal event is always the last one
  };
  const finish = (e: TaskOutcome): TaskOutcome => {
    emit(e);
    finished = true;
    confirmAbort.abort();
    return e;
  };
  let stopped = false;
  let seq = 0;
  /** After « oui pour tout »: the rest of this task runs in "auto" (never for an improvement of the Sage's code). */
  let acceptAll = o.acceptAll === true && !o.restricted;
  /** The level in force right now. */
  const level = (): Confirmation => (o.restricted ? "toujours" : acceptAll ? "auto" : o.settings.confirmation);
  const grants: Grants = o.restricted ? NO_GRANTS : (o.grants ?? NO_GRANTS);

  const ask = async (kind: "action" | "continue", tool: string, detail: string, reason: string, auto = false) => {
    const id = `c${++seq}`;
    emit({ type: "confirm", id, kind, tool, detail, reason, auto: auto && !o.restricted });
    const answer = await confirm({ id, kind, tool, detail, reason }, AbortSignal.any([abort.signal, confirmAbort.signal]));
    if (answer === "all" && !o.restricted) acceptAll = true;
    const ok = answer !== false;
    emit({ type: "confirmed", id, ok });
    return ok;
  };

  const stop = () => {
    stopped = true;
    abort.abort();
  };

  const done = (async (): Promise<TaskOutcome> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let shell: ReturnType<typeof plainShell> | undefined;
    try {
      const classify = o.classify ?? ((c: string, p?: string) => classifyMode(c, run, o.settings.model, abort, p));
      const mode = o.mode ?? await classify(o.command, o.resume?.previous);
      if (stopped) return finish({ type: "stopped" });
      emit({ type: "mode", mode });

      // A subagent let through runs in the foreground (the SDK default is the background): it ends inside its task, so its
      // work is in the report and in the review, and none of its calls can arrive after « done ».
      const pinned = (tool: string, input: Record<string, unknown>) => (SUBAGENT_TOOLS.has(tool) ? { ...input, run_in_background: false } : input);
      const { projectDir } = o.settings;
      // Subagent calls are judged here too (the SDK forwards them, with their agent id): same rules, same grants.
      const judge = (tool: string, input: Record<string, unknown>, cwd = projectDir, at = level()): Decision =>
        o.restricted && tool === "Bash" && RESTRICTED_BASH.test(String(input.command ?? ""))
          ? { action: "deny", reason: t("brain.task.restricted") }
          : decide(tool, input, mode, at, projectDir, grants, cwd);
      const denied = (tool: string, input: Record<string, unknown>, reason: string) =>
        emit({ type: "denied", tool, detail: describeTool(tool, input, projectDir), reason });

      /** Decisions of the hook that need the user, by call: canUseTool asks, and does not decide a second time. */
      const decided = new Map<string, { d: Decision; cwd: string }>();
      // Claude Code runs by itself what it finds read-only in its folder, without canUseTool. This hook sees every call.
      // It never waits for the user: Claude Code gives a hook a limited time (then it refuses), and a pause has none.
      // An error must be answered « deny »: without an answer, the call would go ahead.
      const beforeTool: HookCallback = async (event) => {
        const answer = (permissionDecision: "allow" | "deny" | "ask", extra: object = {}) =>
          ({ hookSpecificOutput: { hookEventName: "PreToolUse" as const, permissionDecision, ...extra } });
        try {
          if (event.hook_event_name !== "PreToolUse" || INTERNAL_TOOLS.has(event.tool_name)) return {};
          const tool = event.tool_name;
          const input = event.tool_input as Record<string, unknown>;
          const { cwd } = event; // it follows the « cd » of the earlier commands
          const d = judge(tool, input, cwd);
          if (d.action === "allow") return answer("allow", { updatedInput: pinned(tool, input) });
          if (d.action === "deny") {
            denied(tool, input, d.reason);
            return answer("deny", { permissionDecisionReason: d.reason });
          }
          decided.set(event.tool_use_id, { d, cwd });
          // Below "auto", Claude Code still decides alone for a command that only looks around (ls, git status).
          if (tool === "Bash" && level() !== "auto" && !dangerousBash(String(input.command ?? ""), projectDir, cwd)) return {};
          return answer("ask", { permissionDecisionReason: d.reason });
        } catch {
          return answer("deny", { permissionDecisionReason: t("brain.task.unreadable") });
        }
      };

      const canUseTool: CanUseTool = async (toolName, input, options) => {
        const allow = { behavior: "allow" as const, updatedInput: pinned(toolName, input) };
        const { d, cwd } = decided.get(options.toolUseID) ?? { d: judge(toolName, input), cwd: projectDir };
        decided.delete(options.toolUseID);
        if (d.action === "allow") return allow;
        if (d.action === "deny") {
          denied(toolName, input, d.reason);
          return { behavior: "deny", message: d.reason };
        }
        // « tout accepter » may have been answered while this call waited
        const auto = !o.restricted && judge(toolName, input, cwd, "auto").action === "allow";
        if (acceptAll && auto) return allow;
        const ok = await ask("action", toolName, describeTool(toolName, input, projectDir), d.reason, auto);
        return ok ? allow : { behavior: "deny", message: t(o.aptitudes?.autreApproche ? "brain.task.refusedAlternative" : "brain.task.refused") };
      };

      const armLongTaskCheck = (delay = o.settings.longTaskMs) => {
        if (finished) return;
        timer = setTimeout(async () => {
          if (level() === "auto") return; // never left during a task: nothing to ask later; maxTurns and « stop » still bound it
          const keepGoing = await ask("continue", "", "", t("brain.task.longTask"));
          if (finished) return; // the task ended while the question was pending
          if (keepGoing) armLongTaskCheck();
          else stop();
        }, delay);
      };
      const elapsed = Number.isFinite(o.longTaskElapsedMs) ? Math.max(0, o.longTaskElapsedMs ?? 0) : 0;
      armLongTaskCheck(Math.max(0, o.settings.longTaskMs - elapsed));

      let result: SDKResultMessage | undefined;
      shell = plainShell();
      const messages = run({
        prompt: o.command,
        options: {
          cwd: o.settings.projectDir,
          env: shell.env,
          ...(o.settings.model ? { model: o.settings.model } : {}),
          maxTurns: o.settings.maxTurns,
          ...(o.resume ? { resume: o.resume.sessionId } : {}),
          abortController: abort,
          settingSources: [], // user "always allow" rules must not bypass the Sage's confirmation
          permissionMode: "default",
          canUseTool, // asks the user; no allowedTools: bare entries would skip this callback
          hooks: { PreToolUse: [{ hooks: [beforeTool] }] }, // every call meets decide() here
          // A subagent's tools are taken from this list (built-in agents: all of it, or less), and each of its calls
          // meets the hook: it can never do more than the task. No `agents` option: no definition with its own mode.
          tools: mode === "analyse" ? [...READ_ONLY_TOOLS] : [...EXECUTION_TOOLS, ...(grants.subagents === true ? ["Agent"] : [])],
          systemPrompt: { type: "preset", preset: "claude_code", append: sageInstructions(mode, o.preferences ?? [], (o.now ?? (() => new Date()))(), o.memory ?? {}, o.aide ?? "direct", "claude", o.aptitudes) },
          outputFormat: { type: "json_schema", schema: SUMMARY_SCHEMA },
        },
      });
      for await (const m of messages) {
        if (m.type === "assistant" && m.parent_tool_use_id === null) {
          for (const block of m.message.content) {
            if (block.type === "tool_use" && !INTERNAL_TOOLS.has(block.name)) {
              const input = block.input as Record<string, unknown>;
              const file = block.name === "Read" && typeof input.file_path === "string"
                ? resolve(o.settings.projectDir, input.file_path) : undefined;
              const target = toolTarget(block.name, input, o.settings.projectDir);
              const step = block.name === "TodoWrite" ? stepLine(input) : null;
              emit({ type: "tool", tool: block.name, detail: describeTool(block.name, input, o.settings.projectDir),
                ...(file ? { file } : {}), ...(target ? { target } : {}), ...(step ? { step } : {}) });
            }
          }
        } else if (m.type === "system" && m.subtype === "init") {
          // "none" = claude.ai subscription login; "ANTHROPIC_API_KEY" would bill the API instead
          emit({ type: "session", apiKeySource: m.apiKeySource, sessionId: m.session_id });
        } else if (m.type === "result") {
          result = m;
        }
      }

      if (stopped) return finish({ type: "stopped" });
      if (!result) return finish({ type: "failed", reason: t("brain.task.noResult"), retryable: false });
      if (result.subtype !== "success" || result.is_error) {
        return finish({ type: "failed", reason: t(FAILURES[result.subtype] ?? "brain.task.failed"), retryable: RETRYABLE.has(result.subtype) });
      }
      const summary = parseSummary(result.structured_output, o.aptitudes) ??
        { status: "success", jp: FALLBACK_JP, fr: result.result.slice(0, 300) || t("brain.task.done"), chips: [] };
      return finish({ type: "done", mode, summary, estimatedCostUsd: result.total_cost_usd });
    } catch (err) {
      if (stopped) return finish({ type: "stopped" });
      return finish({ type: "failed", reason: t("brain.task.error", { message: err instanceof Error ? err.message : String(err) }), retryable: false });
    } finally {
      finished = true;
      clearTimeout(timer);
      confirmAbort.abort();
      shell?.remove();
    }
  })();

  return { done, stop };
}
