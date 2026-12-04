import { accessSync, constants, statSync } from "node:fs";
import { createRequire } from "node:module";
import { isAbsolute, join } from "node:path";

// The user's own Claude Code CLI, for a build without the Agent SDK's bundled binary (npm run package:public).
// Pure lookup, no work at import time: the brain asks once, at its first query.

/** Where the Claude Code installers put `claude` (native installer, Homebrew, npm in /usr/local, legacy local install), then PATH. */
export function claudeCandidates(home: string, path: string | undefined): string[] {
  const usual = [join(home, ".local", "bin", "claude"), "/opt/homebrew/bin/claude", "/usr/local/bin/claude", join(home, ".claude", "local", "claude")];
  const fromPath = (path ?? "").split(":").filter((dir) => dir && isAbsolute(dir)).map((dir) => join(dir, "claude"));
  return [...new Set([...usual, ...fromPath])];
}

/** A regular file (symlinks followed) this user may run. */
export function isExecutableFile(path: string): boolean {
  try {
    if (!statSync(path).isFile()) return false;
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** The first `claude` that can run, or null when Claude Code is not installed. */
export function findClaude(o: { home: string; path: string | undefined; isExecutable?: (path: string) => boolean }): string | null {
  const check = o.isExecutable ?? isExecutableFile;
  for (const candidate of claudeCandidates(o.home, o.path)) {
    try {
      if (check(candidate)) return candidate;
    } catch {
      // unreadable: try the next one
    }
  }
  return null;
}

const localRequire = createRequire(import.meta.url);

/** The Agent SDK's platform binary package (the one the SDK itself resolves), or null when this build does not ship it. */
export function bundledClaude(resolve: (id: string) => string = localRequire.resolve,
  platform: string = process.platform, arch: string = process.arch): string | null {
  try {
    return resolve(`@anthropic-ai/claude-agent-sdk-${platform}-${arch}/claude`);
  } catch {
    return null;
  }
}
