import { posix } from "node:path";
import { safeProject } from "./beatRules.js";

// The one policy that says whether a canonical folder may be credited as a project, shared by the hook command
// (agentBeat.locate, through agentBeatCli) and the file watcher. Pure: callers pass paths already resolved
// (realpath, the disk's own casing); the comparison is still case- and Unicode-form-insensitive, like APFS.

/** Folders of the home folder that are never a project, nor anything under them (keys, cloud credentials, app data, agents' own settings). */
export const PROTECTED_HOME_DIRS: ReadonlySet<string> = new Set([".ssh", ".aws", ".gnupg", ".config", "Library", ".claude", ".codex"]);

/** A folder as APFS compares it: case-insensitive, Unicode form insensitive, no trailing slash. */
export const foldPath = (p: string): string => posix.normalize(p).replace(/(.)\/+$/, "$1").normalize("NFC").toLowerCase();
export const sameDir = (a: string, b: string): boolean => foldPath(a) === foldPath(b);

const PROTECTED = new Set([...PROTECTED_HOME_DIRS].map((d) => d.toLowerCase()));

/**
 * A canonical project root: never «/», the home folder, a parent of it, a protected home folder or below, nor an unsafe
 * path (safeProject: SENSITIVE_DIR segments, secret- or order-looking segments). The root's NAME is judged like the
 * VS Code extension's projects (a repository may be called « secret-santa »); files inside keep the full SENSITIVE_PATH.
 */
export function rootAllowed(root: string, home: string): boolean {
  if (!root.startsWith("/") || !home.startsWith("/")) return false;
  const r = foldPath(root);
  const h = foldPath(home);
  if (h === "/" || r === "/") return false;
  if (r === h || h.startsWith(r + "/")) return false;
  if (r.startsWith(h + "/") && PROTECTED.has(r.slice(h.length + 1).split("/")[0])) return false;
  return safeProject(root);
}
