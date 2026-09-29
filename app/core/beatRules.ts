import { looksLikePermission, looksSecret } from "./learning.js";

// Shared by the app (beat server, work store) and the editor extension: pure TypeScript, no Node or Electron import.

export const THROTTLE_MS = 120_000;
export const WRITE_THROTTLE_MS = 10_000;
export const FUTURE_MS = 120_000;
export const RETENTION_DAYS = 14;
export const MAX_BATCH = 50;
export const MAX_PATH = 300;

// Same protected paths as brain/policy.ts SENSITIVE (beats never contain « \ »), plus keys, credentials and secrets.
export const SENSITIVE_PATH = /(^|\/)(\.git|\.claude|\.husky|\.ssh|\.gnupg|\.aws|\.docker|\.kube)(\/|$)|(^|\/)\.mcp\.json$|(^|\/)\.env[^/]*(\/|$)|(^|\/)\.(netrc|npmrc|pypirc|pgpass)$|\.(pem|key|p12|pfx|jks|keystore|kdbx|gpg|asc)$|(^|\/)id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$|secret|credential/i;
export const LANGUAGE_ID = /^[a-z0-9][a-z0-9+#._-]{0,31}$/;
export const BRANCH = /^[\w][\w./-]{0,99}$/;
export const EDITOR = /^[a-z][a-z0-9-]{0,19}$/;
export const DEP_NAME = /^[@a-z0-9][a-z0-9@._/-]{0,127}$/;

const CONTROL = /[\u0000-\u001f\u007f]/;

export const isSensitivePath = (rel: string): boolean => SENSITIVE_PATH.test(rel);

/** looksSecret's base64 rule counts « / » as a character, so a whole path of camelCase folders with digits would trip it:
 * with « / » read as a space, the base64 rule sees one segment at a time and the key formats still see the whole path. */
export const secretPath = (p: string): boolean => looksSecret(p.replace(/\//g, " "));

/** A file name that reads like an order once - _ / . and camelCase humps are spaces (like emergent.ts clean). */
const orderPath = (p: string): boolean =>
  looksLikePermission(p) || looksLikePermission(p.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[-_/.]+/g, " "));

/** A path relative to the project, inside it, never a protected file, a secret or an order. */
export function safeRelPath(rel: string): boolean {
  if (!rel || rel.length > MAX_PATH || rel.startsWith("/") || rel.startsWith("~") || rel.includes("\\") || CONTROL.test(rel)) return false;
  if (rel.split("/").some((s) => s === "" || s === "." || s === "..")) return false;
  return !isSensitivePath(rel) && !secretPath(rel) && !orderPath(rel);
}

/** An absolute project folder, not the root, with no « . » or « .. » segment and no secret. */
export function safeProject(abs: string): boolean {
  if (!abs.startsWith("/") || abs === "/" || abs.length > MAX_PATH || abs.includes("\\") || CONTROL.test(abs)) return false;
  if (abs.split("/").some((s) => s === "." || s === "..")) return false;
  return !secretPath(abs);
}
