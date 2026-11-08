import { spawn as nodeSpawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { describeTool } from "./describe.js";
import type { BrainEvent, Summary, TaskOutcome } from "./events.js";
import { sageInstructions } from "./prompt.js";
import { type RunTaskOptions, SUMMARY_SCHEMA, type TaskHandle, parseSummary } from "./task.js";
import { t } from "../core/i18n.js";
import { searchPath } from "../core/providers.js";
import {
  type Preflight, type Proc, type ProfileOptions, SHUTDOWN, codexPreflight, codexProfileArgs, killGroup, killProcs, processTree, processTreeAsync,
} from "./codexProfile.js";
import { ROOT } from "./settings.js";

/**
 * Codex provider: `codex exec --json` under a per-task permission profile (codexProfile.ts; format:
 * brain/tests/fixtures/codex-exec-schema.md). The commands Codex runs can read the project folder and the macOS system
 * files only, and write nowhere; a preflight verifies the profile before every run, and Codex is never started without
 * it. Codex does not go through canUseTool: inside the project, only the Sage's private files are hidden (by the profile).
 * The trust grants (`o.grants`, `settings.grants`) are ignored on purpose: Codex stays read-only and offline.
 * Nothing it prints (paths, file contents, error messages) reaches a log or an event reason: only fixed i18n messages do.
 */
export type Spawn = typeof import("node:child_process").spawn;

const { notions: _notions, suite: _suite, relecture: _relecture, ...STRICT_PROPERTIES } = SUMMARY_SCHEMA.properties;

/** SUMMARY_SCHEMA without `notions`: Codex (strict structured output) requires every property to be required. */
export const CODEX_SUMMARY_SCHEMA = { ...SUMMARY_SCHEMA, properties: STRICT_PROPERTIES, required: [...SUMMARY_SCHEMA.required] };

const KILL_DELAY_MS = 2000;
/** Longest unterminated JSONL line kept in memory; beyond it the run is killed and fails. */
export const MAX_LINE_BYTES = 1024 * 1024;
const FALLBACK_JP = "告。処理が完了しました。";

/** `profile`: what the preflight verified (MCP servers to switch off, private files to hide). */
export function codexArgs(o: RunTaskOptions, schemaFile: string, profile: ProfileOptions, projectDir = o.settings.projectDir): string[] {
  const instructions = sageInstructions("analyse", o.preferences ?? [], (o.now ?? (() => new Date()))(), o.memory ?? {}, o.aide ?? "direct", "codex");
  // The prompt is one argument and starts with the instructions: the demand can never be read as an option.
  const prompt = `${instructions}\n\n${o.command}`;
  // Never `-s`: it would replace the permission profile.
  // `--ignore-rules`: no user or project `.rules` file may approve a command.
  return ["exec", "--json", "--skip-git-repo-check", "--ignore-rules", ...codexProfileArgs(profile), "--ephemeral",
    "--output-schema", schemaFile, "-C", projectDir, prompt];
}

/** `/bin/zsh -lc 'ls -la'` → `ls -la` (Codex wraps every command in a login shell). */
function unwrapCommand(command: string): string {
  const m = /^\S*\/(?:z|ba)?sh -lc '([\s\S]*)'$/.exec(command);
  return m ? m[1].replace(/'\\''/g, "'") : command;
}

function scrubPath(p: string, projectDir: string): string {
  if (/^\/+$/.test(p)) return p;
  if (p.startsWith("~") && !(p === "~" || p.startsWith("~/"))) {
    // ~user/…: another account's home, never shown
    const i = p.indexOf("/");
    return i < 0 ? "…" : `…/${basename(p.slice(i)) || "…"}`;
  }
  const relativeInput = !p.startsWith("/") && !p.startsWith("~");
  const abs = p === "~" ? homedir() : p.startsWith("~/") ? join(homedir(), p.slice(2)) : resolve(projectDir, p);
  const rel = relative(resolve(projectDir), abs);
  const inside = rel === "" || (rel !== ".." && !rel.startsWith("../") && !isAbsolute(rel));
  if (inside && relativeInput) return p; // a project-relative path stays as written
  if (rel === "") return ".";
  if (inside) return rel;
  return `…/${basename(abs)}`;
}

const QUOTES = new Set(["'", '"', "`"]);
/** Separators everywhere (also inside quotes: `sed 's#/etc/passwd#x#'`, `file:///etc/passwd`, `--file=/x`). */
const ALWAYS_SEP = new Set(["=", "#", ":", ","]);
/** Separators outside quotes only: a quoted path may hold spaces. */
const UNQUOTED_SEP = new Set([" ", "\t", "\n", "\r", ";", "|", "&", "<", ">", "(", ")"]);

/**
 * Every token (split on spaces, quotes, `=`, `#`, `:`, `,` and shell operators) that contains `/` or starts with `~`
 * is a path: relative inside the project, `…/<basename>` outside. Never a full path.
 */
export function scrubPaths(command: string, projectDir: string): string {
  let out = "";
  let token = "";
  let quote: string | undefined;
  const flush = () => {
    if (token && (token.includes("/") || token.startsWith("~"))) out += scrubPath(token, projectDir);
    else out += token;
    token = "";
  };
  for (const ch of command) {
    const isQuote = QUOTES.has(ch) && (quote === undefined || quote === ch);
    if (isQuote || ALWAYS_SEP.has(ch) || (quote === undefined && UNQUOTED_SEP.has(ch))) {
      flush();
      out += ch;
      if (isQuote) quote = quote === undefined ? ch : undefined;
    } else {
      token += ch;
    }
  }
  flush();
  return out;
}

/**
 * The only variables Codex receives (plus LC_*): enough to run the CLI (`#!/usr/bin/env node`) and to find the ChatGPT
 * session it keeps under $CODEX_HOME (default ~/.codex). No API key, token, secret or cloud credential of the Sage.
 */
export const CODEX_ENV_ALLOW: readonly string[] = ["PATH", "HOME", "USER", "LOGNAME", "SHELL", "LANG", "TERM", "TMPDIR", "CODEX_HOME"];
const SENSITIVE_RE = /KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|AUTH/i;

export function codexEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) {
    if (typeof v !== "string" || SENSITIVE_RE.test(k)) continue;
    if (CODEX_ENV_ALLOW.includes(k) || /^LC_[A-Z]+$/.test(k)) out[k] = v;
  }
  // Absolute entries only: a relative one (./node_modules/.bin) would let the project choose `codex` or `node`.
  out.PATH = searchPath(out.PATH, out.HOME ?? homedir()).split(":").filter((d) => isAbsolute(d)).join(":");
  return out;
}

const REASON_KEY = {
  missing: "brain.provider.codexMissing",
  unsafe: "brain.provider.codexUnsafe",
  path: "brain.provider.codexProjectPath",
  failed: "brain.provider.codexFailed",
} as const;

type Item = { id?: unknown; type?: unknown; text?: unknown; command?: unknown };

export function runCodexTask(o: RunTaskOptions, spawnFn: Spawn = nodeSpawn, preflight: Preflight = codexPreflight): TaskHandle {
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
  const fail = (key: (typeof REASON_KEY)[keyof typeof REASON_KEY]) =>
    finish({ type: "failed", reason: t(key), retryable: false });

  /** Set on Codex's `exit`: from then on its pid (and group id) may belong to another process, so neither is signalled. */
  let exited = false;
  let terminating = false;
  let shutDown = false;
  /** Codex's descendants, listed before the first signal (each command runs in its own session). */
  let tree: Proc[] = [];
  /**
   * SIGINT to Codex's group: Codex then ends the commands it started (each runs in its own session, out of reach of a
   * group signal). After KILL_DELAY_MS: SIGKILL to the group, and to every descendant listed before the first signal
   * and again now (a command Codex failed to end would otherwise be re-parented to launchd and keep running).
   * `ps` runs asynchronously (never blocks the Electron main loop); the descendants are listed before each signal.
   */
  const terminate = () => {
    if (!child || exited || terminating) return;
    terminating = true;
    const c = child;
    const backstop = () => {
      killTimer = undefined;
      const last = (late: Proc[]) => {
        if (shutDown) return; // shutdown() already killed everything
        if (!exited) killGroup(c, "SIGKILL");
        killProcs([...tree, ...late]);
      };
      if (c.pid && !exited) void processTreeAsync(c.pid).then(last);
      else last([]);
    };
    const begin = (listed: Proc[]) => {
      if (shutDown) return;
      tree = listed;
      if (!exited) killGroup(c, "SIGINT");
      killTimer = setTimeout(backstop, KILL_DELAY_MS); // also when Codex exited meanwhile: the listed commands may outlive it
      killTimer.unref?.();
    };
    if (c.pid) void processTreeAsync(c.pid).then(begin);
    else begin([]);
  };

  const checking = new AbortController();
  const stop = () => {
    if (finished || stopped) return;
    stopped = true;
    checking.abort();
    if (!child) return finish({ type: "stopped" });
    terminate();
  };

  /**
   * App quitting (TaskHandle.shutdown): everything now, before returning. The preflight is aborted with SHUTDOWN (it
   * kills its step and removes its canaries synchronously); Codex's group and every descendant get SIGKILL, with no
   * delay. `ps` runs synchronously here on purpose: Electron exits right after, so no callback or timer would run.
   */
  const shutdown = () => {
    if (shutDown) return;
    shutDown = true;
    stopped = true;
    checking.abort(SHUTDOWN);
    clearTimeout(killTimer);
    killTimer = undefined;
    if (child && !exited) {
      const late = child.pid ? processTree(child.pid) : [];
      killGroup(child, "SIGKILL");
      killProcs([...tree, ...late]);
    } else {
      killProcs(tree); // Codex is gone; commands listed by an earlier stop may not be
    }
    finish({ type: "stopped" });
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

  const env = codexEnv(process.env);
  /** Starts `codex exec` with the profile the preflight verified. Only called after a verified profile. */
  const launch = (codex: string, profile: ProfileOptions, projectDir: string) => {
    try {
      dir = mkdtempSync(join(tmpdir(), "sage-codex-"));
      const schemaFile = join(dir, "schema.json");
      writeFileSync(schemaFile, JSON.stringify(CODEX_SUMMARY_SCHEMA), { mode: 0o600 });
      // The absolute path the preflight resolved and checked; its own process group, killed whole.
      // projectDir: the real path the preflight checked (a symlink swapped since then changes nothing).
      child = spawnFn(codex, codexArgs(o, schemaFile, profile, projectDir),
        { cwd: projectDir, stdio: ["ignore", "pipe", "ignore"], shell: false, env, detached: true });
    } catch {
      fail("brain.provider.codexFailed");
      return;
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

    child.on("exit", () => { exited = true; });
    child.on("close", (code: number | null, signal: NodeJS.Signals | null) => {
      exited = true;
      // killTimer is kept: its SIGKILL of the listed descendants is the backstop for commands that outlive Codex.
      if (finished) return;
      if (buffer) { onLine(buffer); buffer = ""; } // a last line without newline (truncated output)
      if (stopped || signal) return finish({ type: "stopped" });
      if (turnFailed || malformed) return fail("brain.provider.codexFailed");
      if (code !== 0) return fail(sawEvent ? "brain.provider.codexFailed" : "brain.provider.codexMissing");
      if (!turnCompleted || finalText === undefined) return fail("brain.provider.codexFailed");
      finish({ type: "done", mode: "analyse", summary: summaryOf(finalText), estimatedCostUsd: 0 });
    });
  };

  // Fail closed: no verified profile, no Codex.
  Promise.resolve().then(() => finished ? undefined : preflight(spawnFn,
    { projectDir: o.settings.projectDir, env, home: homedir(), signal: checking.signal, sageDataDir: join(ROOT, "data") })).then((r) => {
    if (finished || !r) return;
    if (stopped) return finish({ type: "stopped" });
    if (!r.ok) return fail(REASON_KEY[r.reason]);
    launch(r.codex, r.profile, r.projectDir);
  }, () => fail("brain.provider.codexFailed"));

  return { done, stop, shutdown };
}
