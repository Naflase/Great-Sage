import * as nodeFs from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { type ProtectedRead, readProtected } from "../core/protectedStore.js";

/**
 * « Exporter mes données » (GDPR access and portability): ONE json file, written in a folder the user chose in a native
 * dialog (main only: the renderer never sends a path). The five protected files are read through the codec (decrypted),
 * the two plain ones as they are, settings.json reduced to its app/brain sections without keys, tokens or outside paths.
 * Never in the export: the Keychain key, the recovery file, the backup config, the beat token, any other userData file.
 */

export interface ExportSource {
  /** name inside the export (and the file's basename) */
  name: string;
  path: string;
  /** read through the codec (decrypt) */
  protected: boolean;
}

export interface ExportInput {
  sources: ExportSource[];
  settingsPath: string;
  /** project folder: absolute paths outside it are dropped from the settings */
  root: string;
}

export interface ExportDeps {
  now?: () => Date;
  readProtected?: (path: string) => ProtectedRead;
  fs?: Partial<Pick<typeof nodeFs, "readFileSync" | "lstatSync" | "writeFileSync" | "chmodSync" | "renameSync" | "rmSync">>;
}

export type ExportResult =
  | { ok: true; file: string; count: number; unreadable: string[] }
  | { ok: false; reason: "destination" | "ecriture" };

const SECRET_KEY = /key|token|secret|password|passwd|credential|cle\b|remote/i;

/** Drops secret-looking keys and string values that are absolute (or home) paths outside the project folder. */
export function sanitizeSettings(value: unknown, root: string): unknown {
  if (Array.isArray(value)) return value.map((v) => sanitizeSettings(v, root));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k !== "hotkey" && SECRET_KEY.test(k)) continue; // hotkey is a keyboard shortcut, not a secret
      if (typeof v === "string" && outside(v, root)) continue;
      out[k] = sanitizeSettings(v, root);
    }
    return out;
  }
  return value;
}

function outside(s: string, root: string): boolean {
  if (s.startsWith("~")) return true;
  if (!isAbsolute(s)) return false;
  const rel = relative(resolve(root), resolve(s));
  return rel === ".." || rel.startsWith("../") || isAbsolute(rel);
}

/** 2026-10-11-1405 in the local time of the Mac. */
export function exportFileName(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `grand-sage-export-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`;
}

export function buildExport(input: ExportInput, deps: ExportDeps = {}): { payload: Record<string, unknown>; count: number; unreadable: string[] } {
  const fs = { ...nodeFs, ...deps.fs };
  const readCodec = deps.readProtected ?? readProtected;
  const files: Record<string, unknown> = {};
  const unreadable: string[] = [];
  for (const s of input.sources) {
    let text: string | null = null;
    if (s.protected) {
      const r = readCodec(s.path);
      if (r.kind === "text") text = r.text;
      else if (r.kind !== "absent") unreadable.push(s.name);
    } else {
      try {
        text = fs.readFileSync(s.path, "utf8");
      } catch (e) {
        if ((e as { code?: unknown })?.code !== "ENOENT") unreadable.push(s.name);
      }
    }
    if (text === null) continue;
    try {
      files[s.name] = JSON.parse(text);
    } catch {
      unreadable.push(s.name);
    }
  }
  try {
    const all = JSON.parse(fs.readFileSync(input.settingsPath, "utf8")) as Record<string, unknown>;
    files.settings = sanitizeSettings({ app: all.app ?? {}, brain: all.brain ?? {} }, input.root);
  } catch {
    unreadable.push("settings.json");
  }
  const count = Object.keys(files).length;
  const now = (deps.now ?? (() => new Date()))();
  return { payload: { format: "grand-sage-export", version: 1, exportedAt: now.toISOString(), files, unreadable }, count, unreadable };
}

/** Builds the export and writes it atomically (tmp + rename, 0600) into `dir`; refuses a symlink or a non-directory. */
export function writeExport(dir: string, input: ExportInput, deps: ExportDeps = {}): ExportResult {
  const fs = { ...nodeFs, ...deps.fs };
  try {
    const st = fs.lstatSync(dir);
    if (st.isSymbolicLink() || !st.isDirectory()) return { ok: false, reason: "destination" };
  } catch {
    return { ok: false, reason: "destination" };
  }
  const now = (deps.now ?? (() => new Date()))();
  const file = join(dir, exportFileName(now));
  const tmp = `${file}.tmp`;
  try {
    try {
      if (fs.lstatSync(file).isSymbolicLink()) return { ok: false, reason: "destination" };
    } catch {
      // does not exist yet: the normal case
    }
    const { payload, count, unreadable } = buildExport(input, { ...deps, now: () => now });
    fs.rmSync(tmp, { force: true });
    fs.writeFileSync(tmp, `${JSON.stringify(payload, null, 2)}\n`, { encoding: "utf8", flag: "wx", mode: 0o600 });
    fs.chmodSync(tmp, 0o600);
    fs.renameSync(tmp, file);
    return { ok: true, file, count, unreadable };
  } catch {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      // the first error matters more
    }
    return { ok: false, reason: "ecriture" };
  }
}
