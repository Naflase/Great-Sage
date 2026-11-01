import { realpathSync, statSync } from "node:fs";
import type { Spawn } from "./codex.js";
import { privateFilePaths } from "../core/privateFiles.js";

/**
 * Codex's read limit (codex-cli ≥ 0.166, macOS). Codex runs every command it generates under its own Seatbelt sandbox.
 * The permission profile "sage" lets those commands read the macOS platform defaults (`:minimal`: system libraries,
 * /etc, /dev…) and the workspace root (the project folder given by `-C`), and write nowhere. The home folder, /Users and
 * /Volumes are not readable.
 *
 * Proven on this version: `-s read-only` REPLACES the profile (the whole disk becomes readable again), so `-s` is never
 * passed. The profile wins over a `sandbox_mode` in the user's config.toml. An outer `sandbox-exec` is impossible: macOS
 * refuses a second sandbox inside a first one, and Codex then cannot run any command.
 *
 * The profile covers commands only. What Codex itself does in its own process (plugins, MCP servers, hooks, view_image,
 * the browser…) is switched off below; the preflight checks it before every run and refuses to start Codex otherwise.
 *
 * Inside the project, the Sage's private files (core/privateFiles.ts) are set to "none". Codex 0.166 treats a path
 * holding `*?[]{}` as a glob and writes it into the Seatbelt profile without escaping its `"` (proven: a project
 * folder named `a" [x]` broke the profile; a crafted name might change its rules, not tried). Literal paths are passed as parameters and
 * are safe. So a hidden path with a glob character, a quote, a backslash or a control character is refused (the run
 * fails closed); the workspace root itself is always passed as a parameter.
 */

/** Characters that make Codex read a path as a glob, or that its glob rule would not escape. */
const UNSAFE_PATH_RE = /[*?[\]{}"\\\u0000-\u001f\u007f]/;
export const isSafeHiddenPath = (p: string) => p.startsWith("/") && !UNSAFE_PATH_RE.test(p);

export const PERMISSION_PROFILE = "sage";
export const PROBE_MARKER = "SAGE_PROFILE_OK";

/**
 * Codex features that read, run or reach things outside the command sandbox. `code_mode_host` and `shell_tool` stay on:
 * they run the sandboxed commands themselves. An unknown name makes Codex refuse to start (fail closed).
 */
export const DISABLED_FEATURES: readonly string[] = [
  "view_image", "plugins", "apps", "remote_plugin", "plugin_discovery_prefetch", "hooks", "browser_use", "browser_use_external",
  "computer_use", "in_app_browser", "image_generation", "multi_agent", "skill_mcp_dependency_install", "tool_suggest", "memories",
];

const MCP_NAME_RE = /^[A-Za-z0-9_-]+$/;

/** What the preflight found: MCP servers to switch off, absolute paths to hide inside the project. */
export type ProfileOptions = { mcpServers: readonly string[]; hidden: readonly string[] };

/** A TOML basic string: JSON escapes (`\"`, `\\`, `\n`, `\u00XX`) are valid TOML; a quote or a bracket can never end it. */
export function tomlString(value: string): string {
  return JSON.stringify(value);
}

/** The profile and the switched-off features, without the MCP servers (they depend on the user's config). */
export function baseProfileArgs(hidden: readonly string[] = []): string[] {
  const entries = ['":minimal"="read"', '":workspace_roots"="read"', ...hidden.map((p) => {
    if (!isSafeHiddenPath(p)) throw new Error("unsafe hidden path");
    return `${tomlString(p)}="none"`;
  })];
  return [
    "-c", `default_permissions="${PERMISSION_PROFILE}"`,
    "-c", `permissions.${PERMISSION_PROFILE}.filesystem={${entries.join(",")}}`,
    "-c", "notify=[]",
    "-c", 'web_search="disabled"',
    ...DISABLED_FEATURES.flatMap((f) => ["--disable", f]),
  ];
}

/** Every flag of the profile; MCP servers are switched off one by one (`mcp_servers={}` does not remove them). */
export function codexProfileArgs(p: ProfileOptions): string[] {
  const off = p.mcpServers.flatMap((name) => {
    if (!MCP_NAME_RE.test(name)) throw new Error("invalid MCP server name");
    return ["-c", `mcp_servers.${name}.enabled=false`];
  });
  return [...baseProfileArgs(p.hidden), ...off];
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

/** Run under the profile with the project as cwd: prints the marker only if the project is readable and $1 (the home) is not. */
export const PROBE_SCRIPT = `ls -d . >/dev/null 2>&1 && ! ls "$1" >/dev/null 2>&1 && echo ${PROBE_MARKER}`;

export type PreflightResult = { ok: true; profile: ProfileOptions } | { ok: false; reason: "missing" | "unsafe" | "failed" };
export type PreflightContext = { projectDir: string; env: Record<string, string>; home: string; signal: AbortSignal };
export type Preflight = (spawnFn: Spawn, ctx: PreflightContext) => Promise<PreflightResult>;

const STEP_TIMEOUT_MS = 20_000;
const MAX_OUTPUT = 1024 * 1024;

type Step = { code: number | null; stdout: string; errorCode?: string; timedOut?: boolean; aborted?: boolean };

function runStep(spawnFn: Spawn, args: string[], ctx: PreflightContext, timeoutMs: number): Promise<Step> {
  return new Promise((resolveStep) => {
    let stdout = "";
    let settled = false;
    let timedOut = false;
    let aborted = false;
    let errorCode: string | undefined;
    const child = spawnFn("codex", args, { cwd: ctx.projectDir, env: ctx.env, stdio: ["ignore", "pipe", "ignore"], shell: false });
    const kill = () => { try { child.kill("SIGKILL"); } catch { /* already gone */ } };
    const onAbort = () => { aborted = true; kill(); };
    const timer = setTimeout(() => { timedOut = true; kill(); }, timeoutMs);
    ctx.signal.addEventListener("abort", onAbort, { once: true });
    const settle = (code: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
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
    child.on("close", (code: number | null) => settle(code));
    if (ctx.signal.aborted) onAbort();
  });
}

/**
 * Before every run: (1) list the MCP servers Codex would start, (2) run a probe under the exact profile from the project
 * folder and check the home folder is not readable, (3) check every MCP server is off with the overrides. Any doubt →
 * not ok: Codex is never started without a verified profile. Nothing these steps print is logged or shown.
 */
export async function codexPreflight(spawnFn: Spawn, ctx: PreflightContext, timeoutMs = STEP_TIMEOUT_MS): Promise<PreflightResult> {
  const unsafe = { ok: false, reason: "unsafe" } as const;
  const failed = { ok: false, reason: "failed" } as const;
  let hidden: string[];
  try {
    if (!statSync(ctx.projectDir).isDirectory()) return failed;
    hidden = privateFilePaths(realpathSync(ctx.projectDir));
  } catch {
    return failed;
  }
  if (!hidden.every(isSafeHiddenPath)) return unsafe;
  const step = async (args: string[]): Promise<Step | PreflightResult> => {
    const s = await runStep(spawnFn, args, ctx, timeoutMs);
    if (s.aborted || ctx.signal.aborted) return failed;
    if (s.errorCode === "ENOENT") return { ok: false, reason: "missing" };
    if (s.errorCode || s.timedOut || s.code !== 0) return unsafe;
    return s;
  };
  const isResult = (x: Step | PreflightResult): x is PreflightResult => "ok" in x;
  try {
    const list = await step(["mcp", "list", "--json", ...baseProfileArgs(hidden)]);
    if (isResult(list)) return list;
    const servers = parseMcpList(list.stdout);
    if (!servers) return unsafe;
    const mcpServers = servers.filter((s) => s.enabled).map((s) => s.name);
    if (!mcpServers.every((n) => MCP_NAME_RE.test(n))) return unsafe;
    const options: ProfileOptions = { mcpServers, hidden };
    const profile = codexProfileArgs(options);

    const probe = await step(["sandbox", ...profile, "--", "/bin/sh", "-c", PROBE_SCRIPT, "sh", ctx.home]);
    if (isResult(probe)) return probe;
    if (probe.stdout.trim() !== PROBE_MARKER) return unsafe;

    const check = await step(["mcp", "list", "--json", ...profile]);
    if (isResult(check)) return check;
    const after = parseMcpList(check.stdout);
    if (!after || after.some((s) => s.enabled)) return unsafe;
    return { ok: true, profile: options };
  } catch {
    return failed;
  }
}
