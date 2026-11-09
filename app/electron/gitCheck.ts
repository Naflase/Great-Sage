// How the hook command and the file watcher run `git check-ignore`: never through a shell, never for another repository,
// never running a command a project's .git/config names (an extracted archive can carry one).

/** core.fsmonitor would run a program at each index refresh (check-ignore runs it); hooksPath points every hook at nothing. */
export const HARDEN = ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null"];
export const checkIgnoreArgs = (rel: string): string[] => [...HARDEN, "check-ignore", "-q", "--", rel];
export const probeArgs: readonly string[] = [...HARDEN, "--version"];
export const GIT_TIMEOUT_MS = 800;

/**
 * The inherited environment without any GIT_* variable (GIT_DIR, GIT_WORK_TREE, GIT_INDEX_FILE, GIT_CONFIG*…: an agent
 * running inside a git hook or a worktree would point git at another repository), plus no optional locks, prompt or lazy fetch.
 */
export function gitEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(env)) if (!k.toUpperCase().startsWith("GIT_") && v !== undefined) out[k] = v;
  return { ...out, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", GIT_NO_LAZY_FETCH: "1" };
}
