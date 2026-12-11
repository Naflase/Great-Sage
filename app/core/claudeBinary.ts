import { accessSync, constants, statSync } from "node:fs";
import { createRequire } from "node:module";
import { posix, win32 } from "node:path";

// The user's own Claude Code CLI, for a build without the Agent SDK's bundled binary (npm run package:public).
// Pure lookup, no work at import time: the brain asks once, at its first query.

/** Where the Claude Code installers put `claude` (native installer, Homebrew, npm in /usr/local, legacy local install), then PATH. */
export function claudeCandidates(home: string, path: string | undefined, platform: NodeJS.Platform = process.platform): string[] {
  const executable = platform === "win32" ? "claude.exe" : "claude";
  const joinPath = platform === "win32" ? win32.join : posix.join;
  const absolute = platform === "win32" ? win32.isAbsolute : posix.isAbsolute;
  const usual = platform === "win32"
    ? [joinPath(home, ".local", "bin", executable)]
    : [joinPath(home, ".local", "bin", executable), "/opt/homebrew/bin/claude", "/usr/local/bin/claude", joinPath(home, ".claude", "local", "claude")];
  const separator = platform === "win32" ? ";" : ":";
  const fromPath = (path ?? "").split(separator).filter((dir) => dir && absolute(dir)).map((dir) => joinPath(dir, executable));
  return [...new Set([...usual, ...fromPath])];
}

/** A regular file (symlinks followed) this user may run. */
export function isExecutableFile(path: string, platform: NodeJS.Platform = process.platform): boolean {
  try {
    if (!statSync(path).isFile()) return false;
    if (platform === "win32") return path.toLowerCase().endsWith(".exe");
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** The first `claude` that can run, or null when Claude Code is not installed. */
export function findClaude(o: { home: string; path: string | undefined; platform?: NodeJS.Platform; isExecutable?: (path: string) => boolean }): string | null {
  const check = o.isExecutable ?? isExecutableFile;
  for (const candidate of claudeCandidates(o.home, o.path, o.platform)) {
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
