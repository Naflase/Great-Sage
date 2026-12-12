import { looksLikePermission, looksSecret } from "./learning.js";

// Shared by the app (beat server, work store) and the editor extension: pure TypeScript, no Node or Electron import.

export const THROTTLE_MS = 120_000;
export const WRITE_THROTTLE_MS = 10_000;
export const FUTURE_MS = 120_000;
export const RETENTION_DAYS = 14;
export const MAX_BATCH = 50;
export const MAX_PATH = 300;
/** Two beats less than this apart are one stretch of work (credited to the first); also the window of an agent Stop beat. */
export const GAP_MS = 15 * 60_000;

// Same protected paths as brain/projectPaths.ts SENSITIVE (beats never contain « \ »), plus keys, credentials and secrets.
export const SENSITIVE_PATH = /(^|\/)(\.git|\.claude|\.husky|\.ssh|\.gnupg|\.aws|\.docker|\.kube)(\/|$)|(^|\/)\.mcp\.json$|(^|\/)\.env[^/]*(\/|$)|(^|\/)\.(netrc|npmrc|pypirc|pgpass|htpasswd)$|\.(pem|key|p8|p12|pfx|jks|keystore|kdbx|gpg|asc|keychain(-db)?|tfstate|tfvars)$|(^|\/)id_(rsa|dsa|ecdsa|ed25519)[^/]*$|(^|\/)onboarding\.json(\.[^/]*)?$|secret|credential/i;
// Protected folders: the only rule a project path is judged by (its name may say « secret » or « credentials »).
// Case-insensitive like macOS: « ~/.SSH » is « ~/.ssh ».
export const SENSITIVE_DIR = /(^|\/)(\.git|\.claude|\.husky|\.ssh|\.gnupg|\.aws|\.docker|\.kube)(\/|$)/i;
export const LANGUAGE_ID = /^[a-z0-9][a-z0-9+#._-]{0,31}$/;
export const BRANCH = /^[\w][\w./-]{0,99}$/;
export const EDITOR = /^[a-z][a-z0-9-]{0,19}$/;
/** Editor ids of the human side (extension, file watcher): an agent may not borrow them. */
export const RESERVED_EDITORS: ReadonlySet<string> = new Set(["vscode", "cursor", "vscodium", "fichiers"]);
export const DEP_NAME = /^[@a-z0-9][a-z0-9@._/-]{0,127}$/;

// Control characters (C0, DEL, C1), soft hyphen, zero-width and bidi marks, line / paragraph separators, word joiner, BOM.
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060\u2066-\u2069\ufeff]/;

const portablePath = (value: string): string => value.replace(/\\/g, "/");

export const isSensitivePath = (rel: string): boolean => SENSITIVE_PATH.test(portablePath(rel));

/** looksSecret one « / » segment at a time: on a whole path its base64 rule (which counts « / » as a character) trips on
 * camelCase folders with digits, and its « pin / password … digit » rules match across folders (« pin/PinInput2.tsx »).
 * Accepted cost: a base64 token containing « / » is split across segments and not caught; key formats and hex runs still are. */
export const secretPath = (p: string): boolean => portablePath(p).split("/").some(looksSecret);

/** A file name that reads like an order once - _ / . and camelCase humps are spaces (like emergent.ts clean). */
export const orderPath = (p: string): boolean =>
  looksLikePermission(portablePath(p)) || looksLikePermission(portablePath(p).replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[-_/.]+/g, " "));

/** A path relative to the project, inside it, never a protected file, a secret or an order. */
export function safeRelPath(rel: string): boolean {
  const path = portablePath(rel);
  if (!path || path.length > MAX_PATH || path.startsWith("/") || path.startsWith("~") || /^[a-z]:/i.test(path) || CONTROL.test(path)) return false;
  if (path.split("/").some((s) => s === "" || s === "." || s === "..")) return false;
  return !isSensitivePath(path) && !secretPath(path) && !orderPath(path);
}

/** An absolute project folder, not the root, with no empty, « . » or « .. » segment, no protected folder, no secret, no order. */
export function safeProject(abs: string): boolean {
  const path = portablePath(abs);
  const drive = /^[a-z]:\//i.test(path);
  if ((!path.startsWith("/") && !drive) || path === "/" || /^[a-z]:\/$/i.test(path) || path.length > MAX_PATH || CONTROL.test(path)) return false;
  const segments = drive ? path.slice(3).split("/") : path.slice(1).split("/");
  if (segments.some((s) => s === "" || s === "." || s === "..")) return false;
  return !SENSITIVE_DIR.test(path) && !secretPath(path) && !orderPath(path);
}
