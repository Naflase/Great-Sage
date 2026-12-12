import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

/** Real path of `p`, following symlinks of the deepest existing ancestor (the file itself may not exist yet). */
export function realish(p: string): string {
  let existing = p;
  const rest: string[] = [];
  while (!existsSync(existing) && dirname(existing) !== existing) {
    rest.unshift(basename(existing));
    existing = dirname(existing);
  }
  const base = existsSync(existing) ? realpathSync(existing) : existing;
  return rest.length ? join(base, ...rest) : base;
}

export function isInside(projectDir: string, target: string): boolean {
  if (target.startsWith("~")) return false;
  const root = realish(resolve(projectDir));
  const rel = relative(root, realish(resolve(projectDir, target)));
  return rel === "" || (rel.split(sep)[0] !== ".." && !isAbsolute(rel));
}

// Files that change how git, Claude Code, MCP or the environment behave later.
// core/beatRules.ts SENSITIVE_PATH repeats these paths for heartbeats (no « \ » there): change both together.
export const SENSITIVE = /(^|[\\/])(\.git|\.claude|\.husky)([\\/]|$)|(^|[\\/])\.mcp\.json$|(^|[\\/])\.env(\.[^\\/]*)?$|(^|[\\/])id_(rsa|dsa|ecdsa|ed25519)[^\\/]*$|(^|[\\/])\.htpasswd$|\.(p8|keychain(-db)?|tfstate|tfvars)$/;
