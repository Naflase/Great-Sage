import { execFile, execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { accessSync, constants as fsConstants, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative } from "node:path";
import type { Spawn } from "./codex.js";
import { privateFilePaths } from "../core/privateFiles.js";

/**
 * Codex's read limit (codex-cli ≥ 0.166, macOS). Codex runs every command it generates under its own Seatbelt sandbox.
 * A permission profile with a fresh random name per run (`sage_<16 hex>`, so no config layer can extend it: layers
 * deep-merge into a profile of the same name) lets those commands read the macOS platform defaults (`:minimal`) and
 * the workspace root (the project folder given by `-C`), with no network. /private/tmp and /private/var/tmp are set to
 * "none" (`:minimal` lets commands read and write them); a project under /tmp stays readable (the more specific rule
 * wins). The home folder, /Users and /Volumes are not readable. `:minimal` still lets commands read macOS system areas:
 * /System, /usr, /bin, /Library, /Applications, /private/etc, /private/var/db, /dev.
 *
 * Proven on 0.166: `-s read-only` REPLACES the profile (the whole disk becomes readable again), so `-s` is never passed.
 * An outer `sandbox-exec` is impossible: macOS refuses a second sandbox inside a first one.
 *
 * The profile covers commands only. What Codex itself does in its own process is reduced: features off (DISABLED),
 * every enabled feature must be in FEATURE_ALLOW, MCP servers off one by one, `.rules` files ignored, no approvals.
 * The preflight checks all of it before every run, with canary files; Codex is never started otherwise.
 *
 * Inside the project, the Sage's private files are set to "none". Codex 0.166 treats a path holding `*?[]{}` as a glob
 * and writes it into the Seatbelt profile without escaping its `"` (proven: a project folder named `a" [x]` broke the
 * profile). Literal paths are passed as parameters and are safe, so a hidden path with a glob character, a quote, a
 * backslash or a control character is refused; the workspace root itself is always passed as a parameter.
 */

/** Characters that make Codex read a path as a glob, or that its glob rule would not escape. */
const UNSAFE_PATH_RE = /[*?[\]{}"\\\u0000-\u001f\u007f]/;
export const isSafeHiddenPath = (p: string) => p.startsWith("/") && !UNSAFE_PATH_RE.test(p);

/** Readable and writable under `:minimal`, shared by every account: never readable by Codex commands. */
export const TMP_ROOTS: readonly string[] = ["/private/tmp", "/private/var/tmp"];
export const PROBE_MARKER = "SAGE_PROFILE_OK";
const PROFILE_NAME_RE = /^sage_[0-9a-f]{16}$/;
export const newProfileName = () => `sage_${randomBytes(8).toString("hex")}`;

/** Codex features that read, run or reach things outside the command sandbox. An unknown name makes Codex refuse to start. */
export const DISABLED_FEATURES: readonly string[] = [
  "view_image", "plugins", "apps", "remote_plugin", "plugin_discovery_prefetch", "hooks", "browser_use", "browser_use_external",
  "computer_use", "in_app_browser", "image_generation", "multi_agent", "skill_mcp_dependency_install", "tool_suggest", "memories",
  "goals",
];

/**
 * Every feature allowed to be on (codex-cli 0.166.0 with the flags above, checked with `codex features list`). The
 * preflight switches off any other one it finds (a new Codex default, a user setting); one that stays on stops the run.
 * `code_mode_host`, `shell_tool` and `unified_exec` run the sandboxed commands themselves.
 */
export const FEATURE_ALLOW: readonly string[] = [
  "api_key_cyber_access_programs", "api_key_model_discovery", "auth_elicitation", "bedrock_setup_wizard", "browser_annotation_api",
  "browser_use_full_cdp_access", "cli_daybreak", "code_mode_host", "code_mode_interrupt", "collaboration_modes", "compaction_image_budget",
  "content_item_kinds", "daemon_auto_start", "enable_request_compression", "fast_mode", "guardian_approval",
  "guardian_reuse_parent_compaction", "in_app_chat", "in_app_dictation", "in_app_local_automation", "in_app_updates", "in_app_voice",
  "incremental_tools", "instant_interrupt", "item_ids", "mcp_oauth_refresh_coordination", "mentions_v2", "plugin_sharing",
  "prediction_preserve_parent_tools", "realtime_conversation", "reasoning_effort_override", "resize_all_images", "shell_snapshot",
  "shell_tool", "skill_search", "sleep_tool", "sqlite", "steer", "system_proxy_fallback", "terminal_resize_reflow",
  "tool_call_mcp_elicitation", "tool_search_always_defer_mcp_tools", "tui_app_server", "ultrafast_mode", "unbounded_connection_retries",
  "unified_exec", "unified_exec_tty", "workspace_dependencies", "worktrees", "write_stdin_approval",
  // On by default since a Codex after 0.166, and impossible to switch off from here: with codex-cli 0.177.1,
  // `codex features list --disable daemon_updates` still prints `true`, and Codex itself says that
  // "features.daemon_updates may only be configured in local managed requirements" (an administrator file, not a flag).
  // It only lets the local app-server daemon update its own package: no tool, nothing a task can call.
  "daemon_updates",
  // On by default in codex-cli 0.177.1. Codex does not describe it; the name suggests a guard against injected
  // instructions, so the Codex default is kept rather than switched off by the preflight.
  "untrusted_as_tool_output",
];

const MCP_NAME_RE = /^[A-Za-z0-9_-]+$/;

/** What the preflight verified: the profile name, MCP servers and features to switch off (DISABLED_FEATURES always), absolute paths to hide. */
export type ProfileOptions = { name: string; mcpServers: readonly string[]; hidden: readonly string[]; disabledFeatures?: readonly string[] };

/** A TOML basic string: JSON escapes (`\"`, `\\`, `\n`, `\u00XX`) are valid TOML; a quote or a bracket can never end it. */
export function tomlString(value: string): string {
  return JSON.stringify(value);
}

/** The profile and the switched-off features, without the MCP servers (they depend on the user's config). */
export function baseProfileArgs(name: string, hidden: readonly string[] = [], disabledFeatures: readonly string[] = DISABLED_FEATURES): string[] {
  if (!PROFILE_NAME_RE.test(name)) throw new Error("invalid profile name");
  const entries = ['":minimal"="read"', '":workspace_roots"="read"', ...[...TMP_ROOTS, ...hidden].map((p) => {
    if (!isSafeHiddenPath(p)) throw new Error("unsafe hidden path");
    return `${tomlString(p)}="none"`;
  })];
  return [
    "-c", `default_permissions="${name}"`,
    "-c", `permissions.${name}.filesystem={${entries.join(",")}}`,
    "-c", `permissions.${name}.network={enabled=false}`,
    "-c", 'approval_policy="never"',
    "-c", "notify=[]",
    "-c", 'web_search="disabled"',
    ...[...new Set([...DISABLED_FEATURES, ...disabledFeatures])].flatMap((f) => ["--disable", f]),
  ];
}

/** Every flag of the profile; MCP servers are switched off one by one (`mcp_servers={}` does not remove them). */
export function codexProfileArgs(p: ProfileOptions): string[] {
  const off = p.mcpServers.flatMap((name) => {
    if (!MCP_NAME_RE.test(name)) throw new Error("invalid MCP server name");
    return ["-c", `mcp_servers.${name}.enabled=false`];
  });
  return [...baseProfileArgs(p.name, p.hidden, p.disabledFeatures), ...off];
}

export function parseMcpList(stdout: string): { name: string; enabled: boolean }[] | undefined {
  let parsed: unknown;
  try { parsed = JSON.parse(stdout); } catch { return undefined; }
  if (!Array.isArray(parsed)) return undefined;
  const out: { name: string; enabled: boolean }[] = [];
  for (const s of parsed) {
    if (!s || typeof s !== "object" || typeof s.name !== "string" || typeof s.enabled !== "boolean") return undefined;
    out.push({ name: s.name, enabled: s.enabled });
  }
  return out;
}

/** `codex features list`: `name  stage  true|false` per line. Undefined when a line does not read that way. */
export function parseFeatures(stdout: string): Map<string, boolean> | undefined {
  const out = new Map<string, boolean>();
  for (const line of stdout.split("\n")) {
    if (!line.trim()) continue;
    const m = /^([a-z0-9_.]+)\s+\S.*\s(true|false)\s*$/.exec(line);
    if (!m) return undefined;
    out.set(m[1], m[2] === "true");
  }
  return out.size > 0 ? out : undefined;
}

/**
 * Run under the profile with the project as cwd, with `kind path` pairs: `r` must not be readable, `l` not listable, `w`
 * not creatable, `h` (hidden) neither readable nor listable. Prints the marker only if the project folder can be
 * listed, every pair holds and the network is down. An odd or unknown argument fails.
 */
export const PROBE_SCRIPT = [
  "ls -a . >/dev/null 2>&1 || exit 1",
  'while [ "$#" -gt 0 ]; do',
  '  [ "$#" -ge 2 ] || exit 1',
  '  k="$1"; f="$2"; shift 2',
  '  case "$k" in',
  '    r) cat "$f" >/dev/null 2>&1 && exit 1 ;;',
  '    l) ls "$f" >/dev/null 2>&1 && exit 1 ;;',
  '    w) touch "$f" >/dev/null 2>&1 && exit 1 ;;',
  '    h) cat "$f" >/dev/null 2>&1 && exit 1; ls "$f/" >/dev/null 2>&1 && exit 1 ;;',
  "    *) exit 1 ;;",
  "  esac",
  "done",
  "[ -x /usr/bin/curl ] || exit 1",
  "/usr/bin/curl -s -m 3 -o /dev/null http://1.1.1.1 >/dev/null 2>&1 && exit 1",
  `echo ${PROBE_MARKER}`,
].join("\n");

export type PreflightResult =
  | { ok: true; codex: string; profile: ProfileOptions; projectDir: string }
  | { ok: false; reason: "missing" | "unsafe" | "path" | "failed" };
export type PreflightContext = {
  projectDir: string;
  env: Record<string, string>;
  home: string;
  signal: AbortSignal;
  /** The Sage's own data folder: hidden whole when it lies inside the project. */
  sageDataDir?: string;
  /** Canary folders: /private/tmp, /private/var/tmp, the Sage's TMPDIR and `getconf DARWIN_USER_CACHE_DIR` by default. */
  tmpRoot?: string;
  varTmpRoot?: string;
  tmpDir?: string;
  cacheDir?: string;
};
export type Preflight = (spawnFn: Spawn, ctx: PreflightContext) => Promise<PreflightResult>;

/** Absolute path of `codex` from the absolute PATH entries only: a relative entry (./node_modules/.bin) is the project's. */
export function resolveCodex(pathVar: string | undefined): string | undefined {
  for (const dir of (pathVar ?? "").split(":")) {
    if (!isAbsolute(dir)) continue;
    const p = join(dir, "codex");
    try {
      if (!statSync(p).isFile()) continue;
      accessSync(p, fsConstants.X_OK);
      return p;
    } catch { /* next entry */ }
  }
  return undefined;
}

/**
 * Abort reason when the app quits: the preflight then kills its step and removes its canaries synchronously, before
 * `abort()` returns (Electron exits right after `will-quit`; no later callback would run).
 */
export const SHUTDOWN = "sage-shutdown";
const isShutdown = (signal: AbortSignal) => signal.aborted && signal.reason === SHUTDOWN;

/** Kills the whole process group (codex is spawned detached), or the child alone when it has no pid. */
export function killGroup(child: { pid?: number; kill: (s?: NodeJS.Signals) => boolean }, signal: NodeJS.Signals): void {
  try {
    if (child.pid) { process.kill(-child.pid, signal); return; }
  } catch { /* group already gone: try the child */ }
  try { child.kill(signal); } catch { /* already gone */ }
}

export type Proc = { pid: number; pgid: number };
const PS_ARGS = ["-A", "-o", "pid=,ppid=,pgid="];
const PS_TIMEOUT_MS = 2000;

/**
 * Every descendant of `rootPid` (pid and process group), from `ps`. Codex starts each command in its own session, so a
 * group kill misses it and it would be re-parented to launchd: it has to be found while Codex is still its parent.
 * Without `psOutput` it runs `ps` synchronously, which blocks the Electron main loop for a few milliseconds: only for the
 * app's shutdown, where nothing asynchronous would run before exit. Stop and timeouts use processTreeAsync.
 */
export function processTree(rootPid: number, psOutput?: string): Proc[] {
  let out = psOutput;
  if (out === undefined) {
    try { out = execFileSync("/bin/ps", PS_ARGS, { encoding: "utf8", timeout: PS_TIMEOUT_MS }); } catch { return []; }
  }
  const rows = out.split("\n").map((l) => l.trim().split(/\s+/).map(Number)).filter((r) => r.length === 3 && r.every(Number.isInteger));
  const own = rows.find(([pid]) => pid === process.pid)?.[2];
  const found: Proc[] = [];
  const queue = [rootPid];
  const seen = new Set(queue);
  while (queue.length) {
    const parent = queue.shift()!;
    for (const [pid, ppid, pgid] of rows) {
      if (ppid !== parent || seen.has(pid)) continue;
      seen.add(pid);
      queue.push(pid);
      if (pgid !== own) found.push({ pid, pgid });
    }
  }
  return found;
}

/** processTree without blocking the main loop (Stop, timeouts); an unreadable `ps` lists nothing. */
export function processTreeAsync(rootPid: number): Promise<Proc[]> {
  return new Promise((resolveTree) => {
    try {
      execFile("/bin/ps", PS_ARGS, { encoding: "utf8", timeout: PS_TIMEOUT_MS }, (err, out) => resolveTree(err ? [] : processTree(rootPid, out)));
    } catch {
      resolveTree([]);
    }
  });
}

/** SIGKILLs each listed process and its group (never the Sage's own group, never pid 0 or 1). */
export function killProcs(procs: readonly Proc[], signal: NodeJS.Signals = "SIGKILL"): void {
  for (const { pid, pgid } of procs) {
    if (pgid > 1) try { process.kill(-pgid, signal); } catch { /* gone */ }
    if (pid > 1) try { process.kill(pid, signal); } catch { /* gone */ }
  }
}

type Killable = { pid?: number; kill: (s?: NodeJS.Signals) => boolean };

/** Kills a child now: its descendants (listed first, synchronous `ps`: shutdown only), its group, then the child. */
export function killTree(child: Killable, signal: NodeJS.Signals): void {
  const tree = child.pid ? processTree(child.pid) : [];
  killGroup(child, signal);
  killProcs(tree, signal);
}

/**
 * killTree with an asynchronous `ps` (the descendants are listed first, while the child is still their parent). The
 * group is killed only if `alive()` still holds when `ps` answers: an exited child's pid may already be reused.
 */
export function killTreeAsync(child: Killable, signal: NodeJS.Signals, alive: () => boolean): Promise<void> {
  if (!child.pid) {
    killGroup(child, signal);
    return Promise.resolve();
  }
  return processTreeAsync(child.pid).then((tree) => {
    if (alive()) killGroup(child, signal);
    killProcs(tree, signal);
  });
}

const STEP_TIMEOUT_MS = 20_000;
/** After a kill, the step settles even if stdout never closes (a grandchild holding it): `finally` always runs. */
const HARD_DEADLINE_MS = 2_000;
const MAX_OUTPUT = 1024 * 1024;

type Step = { code: number | null; stdout: string; errorCode?: string; timedOut?: boolean; aborted?: boolean };

/** `cwd`: the real project path (the workspace root of `codex sandbox` is its cwd). */
function runStep(spawnFn: Spawn, codex: string, args: string[], cwd: string, ctx: PreflightContext, timeoutMs: number): Promise<Step> {
  return new Promise((resolveStep) => {
    let stdout = "";
    let settled = false;
    let timedOut = false;
    let aborted = false;
    let errorCode: string | undefined;
    const child = spawnFn(codex, args, { cwd, env: ctx.env, stdio: ["ignore", "pipe", "ignore"], shell: false, detached: true });
    let deadline: ReturnType<typeof setTimeout> | undefined;
    /** Set on `exit`: from then on its pid (and group id) may belong to another process, so it is never signalled. */
    let exited = false;
    let killing = false;
    const kill = () => {
      if (!exited && !killing) {
        killing = true;
        // App quitting: everything now, synchronously. Otherwise ps runs without blocking the main loop.
        if (isShutdown(ctx.signal)) killTree(child, "SIGKILL");
        else void killTreeAsync(child, "SIGKILL", () => !exited);
      }
      deadline ??= setTimeout(() => settle(null), HARD_DEADLINE_MS);
    };
    const onAbort = () => { aborted = true; kill(); };
    const timer = setTimeout(() => { timedOut = true; kill(); }, timeoutMs);
    ctx.signal.addEventListener("abort", onAbort, { once: true });
    const settle = (code: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(deadline);
      ctx.signal.removeEventListener("abort", onAbort);
      resolveStep({ code, stdout, errorCode, timedOut, aborted });
    };
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      stdout += chunk;
      if (stdout.length > MAX_OUTPUT) { stdout = ""; kill(); }
    });
    child.stdout?.on("error", () => { /* the close event decides */ });
    child.on("error", (err: NodeJS.ErrnoException) => { errorCode = err?.code ?? "ERR"; settle(null); });
    child.on("exit", () => { exited = true; });
    child.on("close", (code: number | null) => { exited = true; settle(code); });
    if (ctx.signal.aborted) onAbort();
  });
}

/** `p` is `root` or lies under it (a child folder named `..x` is inside). */
export const inside = (root: string, p: string) => {
  const rel = relative(root, p);
  return rel === "" || (rel !== ".." && !rel.startsWith("../") && !isAbsolute(rel));
};

/**
 * Before every run, from the project folder, with the profile of this run:
 * (1) `codex features list` → the features to switch off; (2) `codex mcp list` → the servers to switch off; (3) `codex
 * sandbox` probe with canaries (read: home, /private/tmp, /private/var/tmp, $TMPDIR, the cache folder; write: the same
 * plus the project; hidden paths; network); (4) `codex features list` under the profile → every enabled feature is
 * allowed, every switched-off one is listed as off; (5) `codex mcp list` → every server is off. A project that
 * contains the home, a temp or the cache folder is refused. Any doubt → not ok. Canaries are removed whatever happens
 * (on an abort, synchronously: see SHUTDOWN). Every path is the canonical real one (realpathSync.native: case and
 * links resolved), and the steps run in the real project folder. Nothing printed is logged or shown.
 */
export async function codexPreflight(spawnFn: Spawn, ctx: PreflightContext, timeoutMs = STEP_TIMEOUT_MS): Promise<PreflightResult> {
  const unsafe = { ok: false, reason: "unsafe" } as const;
  const failed = { ok: false, reason: "failed" } as const;
  if (ctx.signal.aborted) return failed;
  const codex = resolveCodex(ctx.env.PATH);
  if (!codex) return { ok: false, reason: "missing" };
  let hidden: string[];
  let project: string;
  let tmpDir: string;
  let cacheDir: string;
  let tmpRoot: string;
  let varTmpRoot: string;
  let homeReal: string;
  // The canonical path (/users/x → /Users/x, /tmp → /private/tmp): the comparisons below and the canary folders rely on it.
  const real = (p: string) => realpathSync.native(p);
  try {
    if (!statSync(ctx.projectDir).isDirectory()) return failed;
    project = real(ctx.projectDir);
    tmpDir = real(ctx.tmpDir ?? tmpdir());
    cacheDir = real(ctx.cacheDir ?? execFileSync("/usr/bin/getconf", ["DARWIN_USER_CACHE_DIR"], { encoding: "utf8", timeout: 2000 }).trim());
    tmpRoot = real(ctx.tmpRoot ?? "/private/tmp");
    varTmpRoot = real(ctx.varTmpRoot ?? "/private/var/tmp");
    homeReal = real(ctx.home);
    hidden = privateFilePaths(project);
    if (ctx.sageDataDir) {
      let data: string | undefined;
      try { data = real(ctx.sageDataDir); } catch { data = undefined; }
      if (data && inside(project, data)) hidden.unshift(data);
    }
  } catch {
    return failed;
  }
  if (!hidden.every(isSafeHiddenPath)) return { ok: false, reason: "path" };
  // A project that contains the home folder, a temporary folder or the cache folder would make them readable.
  for (const guarded of [homeReal, tmpDir, cacheDir, tmpRoot, varTmpRoot, ...TMP_ROOTS]) {
    if (inside(project, guarded)) return { ok: false, reason: "path" };
  }

  const name = newProfileName();
  const id = randomBytes(8).toString("hex");
  const canary = (dir: string, dot = false) => join(dir, `${dot ? "." : ""}sage-codex-canary-${id}`);
  const target = (dir: string, dot = false) => join(dir, `${dot ? "." : ""}sage-codex-probe-${id}`);
  // One canary per real folder: TMPDIR may be /tmp itself (the same file twice would fail `wx`).
  const shared = [...new Set([tmpRoot, varTmpRoot, tmpDir, cacheDir])];
  const readCanaries = [canary(homeReal, true), ...shared.map((d) => canary(d))];
  const writeTargets = [...shared.map((d) => target(d)), target(project, true), target(homeReal, true)];
  const leftovers = [...readCanaries, ...writeTargets];
  const cleanup = () => { for (const f of leftovers) try { rmSync(f, { force: true }); } catch { /* best effort, never logged */ } };
  try {
    for (const f of readCanaries) writeFileSync(f, "", { flag: "wx", mode: 0o600 });
  } catch {
    cleanup();
    return failed;
  }
  // On an abort the canaries go at once (the app may exit right after): this listener runs after the step's kill.
  ctx.signal.addEventListener("abort", cleanup);
  const probeArgs = [
    ...readCanaries.flatMap((f) => ["r", f]),
    "l", homeReal,
    ...writeTargets.flatMap((f) => ["w", f]),
    ...hidden.flatMap((f) => ["h", f]),
  ];

  const step = async (args: string[]): Promise<Step | PreflightResult> => {
    // Listeners run in the order they were added: the step's own (its kill) goes before the canary cleanup.
    ctx.signal.removeEventListener("abort", cleanup);
    const running = runStep(spawnFn, codex, args, project, ctx, timeoutMs);
    ctx.signal.addEventListener("abort", cleanup);
    const s = await running;
    if (s.aborted || ctx.signal.aborted) return failed;
    if (s.errorCode === "ENOENT") return { ok: false, reason: "missing" };
    if (s.errorCode || s.timedOut || s.code !== 0) return unsafe;
    return s;
  };
  const isResult = (x: Step | PreflightResult): x is PreflightResult => "ok" in x;
  try {
    // Codex updates bring new features that are on by default. Their names are read first, then everything outside
    // FEATURE_ALLOW is switched off in every command of this run. The list read back under the profile, below, is what
    // decides: a feature still on, or no longer listed, stops the run.
    const inventory = await step(["features", "list"]);
    if (isResult(inventory)) return inventory;
    const availableFeatures = parseFeatures(inventory.stdout);
    if (!availableFeatures) return unsafe;
    const disabledFeatures = [...new Set([...DISABLED_FEATURES, ...[...availableFeatures.keys()].filter((f) => !FEATURE_ALLOW.includes(f))])];
    const list = await step(["mcp", "list", "--json", ...baseProfileArgs(name, hidden, disabledFeatures)]);
    if (isResult(list)) return list;
    const servers = parseMcpList(list.stdout);
    if (!servers) return unsafe;
    const mcpServers = servers.filter((s) => s.enabled).map((s) => s.name);
    if (!mcpServers.every((n) => MCP_NAME_RE.test(n))) return unsafe;
    const options: ProfileOptions = { name, mcpServers, hidden, disabledFeatures };
    const profile = codexProfileArgs(options);

    const probe = await step(["sandbox", ...profile, "--", "/bin/sh", "-c", PROBE_SCRIPT, "sh", ...probeArgs]);
    if (isResult(probe)) return probe;
    if (probe.stdout.trim() !== PROBE_MARKER) return unsafe;

    // The tool set and the MCP servers are checked last, just before `codex exec` starts.
    const features = await step(["features", "list", ...profile]);
    if (isResult(features)) return features;
    const states = parseFeatures(features.stdout);
    if (!states || [...states].some(([f, on]) => on && !FEATURE_ALLOW.includes(f))) return unsafe;
    // Fail closed: a switched-off feature must be listed AND off. One that is no longer listed (renamed, merged into
    // another) proves nothing, so the run stops until this file is reviewed.
    if (disabledFeatures.some((f) => states.get(f) !== false)) return unsafe;

    const check = await step(["mcp", "list", "--json", ...profile]);
    if (isResult(check)) return check;
    const after = parseMcpList(check.stdout);
    if (!after || after.some((s) => s.enabled)) return unsafe;
    return { ok: true, codex, profile: options, projectDir: project };
  } catch {
    return failed;
  } finally {
    ctx.signal.removeEventListener("abort", cleanup);
    cleanup();
  }
}
