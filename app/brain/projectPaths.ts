import { existsSync, realpathSync } from "node:fs";
import { SENSITIVE_FILE } from "../core/sensitiveFiles.js";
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

/** Whether a path names a sensitive file of the project, by its own name or by what its links lead to. */
export function isSensitive(projectDir: string, target: string): boolean {
  const path = resolve(projectDir, target);
  return SENSITIVE_FILE.test(relative(resolve(projectDir), path)) || SENSITIVE_FILE.test(relative(realish(resolve(projectDir)), realish(path)));
}
