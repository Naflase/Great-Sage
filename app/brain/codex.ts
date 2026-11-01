import { spawn as nodeSpawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { describeTool } from "./describe.js";
import type { BrainEvent, Summary, TaskOutcome } from "./events.js";
import { sageInstructions } from "./prompt.js";
import { type RunTaskOptions, SUMMARY_SCHEMA, type TaskHandle, parseSummary } from "./task.js";
import { t } from "../core/i18n.js";

/**
 * Codex provider: `codex exec --json` in a read-only sandbox (format: brain/tests/fixtures/codex-exec-schema.md).
 * Codex does not go through canUseTool, so the brain's privateFiles protection does not apply; the sandbox keeps it
 * read-only in the project folder. Nothing it prints (paths, file contents, error messages) reaches a log or an event
 * reason: only fixed i18n messages do.
 */
export type Spawn = typeof import("node:child_process").spawn;

const { notions: _notions, ...STRICT_PROPERTIES } = SUMMARY_SCHEMA.properties;

/** SUMMARY_SCHEMA without `notions`: Codex (strict structured output) requires every property to be required. */
export const CODEX_SUMMARY_SCHEMA = { ...SUMMARY_SCHEMA, properties: STRICT_PROPERTIES, required: [...SUMMARY_SCHEMA.required] };

const KILL_DELAY_MS = 2000;
/** Longest unterminated JSONL line kept in memory; beyond it the run is killed and fails. */
export const MAX_LINE_BYTES = 1024 * 1024;
const FALLBACK_JP = "告。処理が完了しました。";

export function codexArgs(o: RunTaskOptions, schemaFile: string): string[] {
  const instructions = sageInstructions("analyse", o.preferences ?? [], (o.now ?? (() => new Date()))(), o.memory ?? {}, o.aide ?? "direct");
  // The prompt is one argument and starts with the instructions: the demand can never be read as an option.
  const prompt = `${instructions}\n\n${o.command}`;
  return ["exec", "--json", "--skip-git-repo-check", "-s", "read-only", "--ephemeral",
    "--output-schema", schemaFile, "-C", o.settings.projectDir, prompt];
}

/** `/bin/zsh -lc 'ls -la'` → `ls -la` (Codex wraps every command in a login shell). */
function unwrapCommand(command: string): string {
  const m = /^\S*\/(?:z|ba)?sh -lc '([\s\S]*)'$/.exec(command);
  return m ? m[1].replace(/'\\''/g, "'") : command;
}

const PATH_RE = /(['"])((?:~\/|\/)[^'"]*)\1|(^|[\s=(])((?:~\/|\/)[^\s'"`;|&<>()]*)/g;

function scrubPath(p: string, projectDir: string): string {
  if (p === "/") return p;
  const abs = resolve(p.startsWith("~/") ? join(homedir(), p.slice(2)) : p);
  const rel = relative(resolve(projectDir), abs);
  if (rel === "") return ".";
  if (rel !== ".." && !rel.startsWith("../") && !isAbsolute(rel)) return rel;
  return `…/${basename(abs)}`;
}

/** Absolute and home paths of a command: relative inside the project, `…/<basename>` outside. Never a full path. */
export function scrubPaths(command: string, projectDir: string): string {
  return command.replace(PATH_RE, (_m, q?: string, quoted?: string, lead?: string, bare?: string) =>
    q !== undefined && quoted !== undefined
      ? `${q}${scrubPath(quoted, projectDir)}${q}`
      : `${lead ?? ""}${scrubPath(bare ?? "", projectDir)}`);
}

type Item = { id?: unknown; type?: unknown; text?: unknown; command?: unknown };

export function runCodexTask(o: RunTaskOptions, spawnFn: Spawn = nodeSpawn): TaskHandle {
  let finished = false;
  let stopped = false;
  let resolveDone!: (e: TaskOutcome) => void;
  const done = new Promise<TaskOutcome>((r) => { resolveDone = r; });
  let dir: string | undefined;
  let killTimer: ReturnType<typeof setTimeout> | undefined;
  let child: ReturnType<Spawn> | undefined;

  const emit = (e: BrainEvent) => {
    if (!finished) o.onEvent(e); // the terminal event is always the last one
  };
  const finish = (e: TaskOutcome) => {
    if (finished) return;
    emit(e);
    finished = true;
    if (dir) {
      try { rmSync(dir, { recursive: true, force: true }); } catch { /* best effort, never logged */ }
      dir = undefined;
    }
    resolveDone(e);
  };
  const fail = (key: "brain.provider.codexMissing" | "brain.provider.codexFailed") =>
    finish({ type: "failed", reason: t(key), retryable: false });

  let exited = false;
  let terminating = false;
  /** SIGTERM, then SIGKILL after KILL_DELAY_MS if the process is still there. */
  const terminate = () => {
    if (!child || exited || terminating) return;
    terminating = true;
    child.kill("SIGTERM");
    killTimer = setTimeout(() => { if (!exited) child?.kill("SIGKILL"); }, KILL_DELAY_MS);
  };

  const stop = () => {
    if (finished || stopped) return;
    stopped = true;
    if (!child) return finish({ type: "stopped" });
    terminate();
  };

  emit({ type: "mode", mode: "analyse" });

  let sawEvent = false;
  let malformed = false;
  let turnCompleted = false;
  let turnFailed = false;
  let finalText: string | undefined;
  const announced = new Set<unknown>();

  const announceCommand = (item: Item) => {
    if (announced.has(item.id) || typeof item.command !== "string") return;
    announced.add(item.id);
    // only the command line: never its output (aggregated_output)
    emit({ type: "tool", tool: "Bash", detail: describeTool("Bash", { command: scrubPaths(unwrapCommand(item.command), o.settings.projectDir) }, o.settings.projectDir) });
  };

  const onLine = (line: string) => {
    if (!line.trim()) return;
    let ev: { type?: unknown; item?: Item };
    try {
      ev = JSON.parse(line);
    } catch {
      malformed = true;
      return;
    }
    if (!ev || typeof ev !== "object") { malformed = true; return; }
    sawEvent = true;
    const item = ev.item && typeof ev.item === "object" ? ev.item : undefined;
    switch (ev.type) {
      case "item.started":
        if (item?.type === "command_execution") announceCommand(item);
        break;
      case "item.completed":
        if (item?.type === "command_execution") announceCommand(item); // a failed command does not end the turn
        else if (item?.type === "agent_message" && typeof item.text === "string") finalText = item.text;
        // item.type "error" is a non-fatal warning (e.g. an unsupported service tier)
        break;
      case "turn.completed":
        turnCompleted = true;
        break;
      case "turn.failed":
        turnFailed = true;
        break;
    }
  };

  /** Codex text is never copied into the summary: it may carry file contents or paths. */
  const summaryOf = (text: string): Summary => {
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch { parsed = undefined; }
    return parseSummary(parsed) ?? { status: "success", jp: FALLBACK_JP, fr: t("brain.task.done"), chips: [] };
  };

  try {
    dir = mkdtempSync(join(tmpdir(), "sage-codex-"));
    const schemaFile = join(dir, "schema.json");
    writeFileSync(schemaFile, JSON.stringify(CODEX_SUMMARY_SCHEMA), { mode: 0o600 });
    child = spawnFn("codex", codexArgs(o, schemaFile), { stdio: ["ignore", "pipe", "ignore"], shell: false });
  } catch {
    fail("brain.provider.codexFailed");
    return { done, stop };
  }

  let buffer = "";
  child.stdout?.setEncoding("utf8");
  child.stdout?.on("data", (chunk: string) => {
    if (finished) return;
    buffer += chunk;
    let nl: number;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      onLine(buffer.slice(0, nl));
      buffer = buffer.slice(nl + 1);
    }
    if (Buffer.byteLength(buffer) > MAX_LINE_BYTES) {
      buffer = "";
      fail("brain.provider.codexFailed");
      terminate();
    }
  });
  child.stdout?.on("error", () => { malformed = true; });

  child.on("error", (err: NodeJS.ErrnoException) => {
    if (stopped) return finish({ type: "stopped" });
    fail(err?.code === "ENOENT" ? "brain.provider.codexMissing" : "brain.provider.codexFailed");
  });

  child.on("close", (code: number | null, signal: NodeJS.Signals | null) => {
    exited = true;
    clearTimeout(killTimer);
    if (finished) return;
    if (buffer) { onLine(buffer); buffer = ""; } // a last line without newline (truncated output)
    if (stopped || signal) return finish({ type: "stopped" });
    if (turnFailed || malformed) return fail("brain.provider.codexFailed");
    if (code !== 0) return fail(sawEvent ? "brain.provider.codexFailed" : "brain.provider.codexMissing");
    if (!turnCompleted || finalText === undefined) return fail("brain.provider.codexFailed");
    finish({ type: "done", mode: "analyse", summary: summaryOf(finalText), estimatedCostUsd: 0 });
  });

  return { done, stop };
}
