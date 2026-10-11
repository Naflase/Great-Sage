import { execFile } from "node:child_process";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";

/**
 * Encrypted backup of data/*.json to a private GitHub repository.
 * The key never leaves this Mac (macOS Keychain); GitHub only sees an unreadable file.
 * One commit, rewritten at every backup: what was forgotten is not kept in any history.
 */

const MAGIC = Buffer.from("GSM1");
const FILE = "memoire.gsm";

export interface BackupOptions {
  dataDir: string;
  /** local clone of the backup repository (outside the project) */
  workDir: string;
  /** git@github.com:… or a local path (tests) */
  remote: string;
  /** SSH key limited to the backup repository (deploy key) */
  sshKey?: string;
  key: () => Promise<Buffer>;
}

export type BackupResult = { ok: true; files: string[] } | { ok: false; reason: string };

/** gzip(JSON) → AES-256-GCM: « GSM1 » · iv (12) · tag (16) · ciphertext. */
export function pack(files: Record<string, string>, key: Buffer): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(gzipSync(JSON.stringify(files))), cipher.final()]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), body]);
}

/** Throws on a wrong key or a modified file (GCM authentication). */
export function unpack(blob: Buffer, key: Buffer): Record<string, string> {
  if (!blob.subarray(0, 4).equals(MAGIC)) throw new Error("ce n'est pas une sauvegarde du Grand Sage");
  const decipher = createDecipheriv("aes-256-gcm", key, blob.subarray(4, 16));
  decipher.setAuthTag(blob.subarray(16, 32));
  const plain = Buffer.concat([decipher.update(blob.subarray(32)), decipher.final()]);
  const files = JSON.parse(gunzipSync(plain).toString("utf8")) as unknown;
  if (!files || typeof files !== "object") throw new Error("sauvegarde illisible");
  return Object.fromEntries(Object.entries(files).filter((e): e is [string, string] => typeof e[1] === "string"));
}

function run(cmd: string, args: string[], cwd: string, env?: NodeJS.ProcessEnv): Promise<{ code: number; out: string; buf: Buffer }> {
  return new Promise((resolve) => {
    execFile(cmd, args, { cwd, env: { ...process.env, ...env }, encoding: "buffer", maxBuffer: 50 * 1024 * 1024, timeout: 120_000 },
      (err, stdout, stderr) => {
        const code = err ? (typeof (err as { code?: unknown }).code === "number" ? (err as { code: number }).code : 1) : 0;
        resolve({ code, out: `${stdout.toString()}${stderr.toString()}`.trim(), buf: stdout });
      });
  });
}

const IDENT = ["-c", "user.name=Grand Sage", "-c", "user.email=grand-sage@localhost"];

async function repo(o: BackupOptions) {
  const env = o.sshKey ? { GIT_SSH_COMMAND: `ssh -i "${o.sshKey}" -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new` } : undefined;
  const git = (...args: string[]) => run("git", [...IDENT, ...args], o.workDir, env);
  mkdirSync(o.workDir, { recursive: true });
  if (!existsSync(join(o.workDir, ".git"))) {
    await git("init", "-q", "-b", "main");
    await git("remote", "add", "origin", o.remote);
  } else {
    await git("remote", "set-url", "origin", o.remote);
  }
  return git;
}

/**
 * Files that stay on this Mac: the user's name never leaves (onboarding spec §6). It now lives in identite.json
 * under userData, outside data/; both names are kept here as a second barrier.
 */
const LOCAL_ONLY = new Set(["onboarding.json", "identite.json"]);
const kept = (n: string) => n.endsWith(".json") && !LOCAL_ONLY.has(n);

/** The files the Sage keeps (spec: data/*.json, never versioned in the project). */
function dataFiles(dir: string): Record<string, string> {
  return Object.fromEntries(readdirSync(dir).filter(kept).sort().map((n) => [n, readFileSync(join(dir, n), "utf8")]));
}

export async function backup(o: BackupOptions): Promise<BackupResult> {
  try {
    const files = dataFiles(o.dataDir);
    if (!Object.keys(files).length) return { ok: false, reason: "rien à sauvegarder" };
    const git = await repo(o);
    writeFileSync(join(o.workDir, FILE), pack(files, await o.key()));
    await git("add", FILE);
    const hasHead = (await git("rev-parse", "--verify", "-q", "HEAD")).code === 0;
    const msg = `Sauvegarde chiffrée du ${new Date().toISOString().slice(0, 10)}`;
    const c = await git("commit", "-q", ...(hasHead ? ["--amend"] : []), "-m", msg);
    if (c.code !== 0) return { ok: false, reason: `commit impossible : ${c.out.slice(0, 200)}` };
    await git("reflog", "expire", "--expire=now", "--all");
    await git("gc", "-q", "--prune=now");
    const p = await git("push", "-q", "--force", "origin", "main");
    if (p.code !== 0) return { ok: false, reason: `envoi impossible : ${p.out.slice(0, 200)}` };
    return { ok: true, files: Object.keys(files) };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : String(e) };
  }
}

/** Replaces data/*.json by the backup; the current files go to data/avant-restauration-<date>/ first. */
export async function restore(o: BackupOptions): Promise<BackupResult> {
  try {
    const git = await repo(o);
    const f = await git("fetch", "-q", "origin", "main");
    if (f.code !== 0) return { ok: false, reason: "aucune sauvegarde trouvée" };
    const blob = await git("show", `FETCH_HEAD:${FILE}`);
    if (blob.code !== 0) return { ok: false, reason: "aucune sauvegarde trouvée" };
    const files = unpack(blob.buf, await o.key()); // a wrong key throws here, before anything is touched
    const current = readdirSync(o.dataDir).filter(kept);
    if (current.length) {
      const aside = join(o.dataDir, `avant-restauration-${new Date().toISOString().replace(/[:.]/g, "-")}`);
      mkdirSync(aside);
      for (const n of current) renameSync(join(o.dataDir, n), join(aside, n));
    }
    const names = Object.keys(files).filter((n) => /^[\w.-]+\.json$/.test(n) && kept(n)).sort(); // never a path outside data/
    for (const n of names) writeFileSync(join(o.dataDir, n), files[n]);
    return { ok: true, files: names };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : String(e) };
  }
}

const SERVICE = "Grand Sage — sauvegarde";

/** The key lives in the macOS Keychain; created at the first backup. */
export function keychainKey(): () => Promise<Buffer> {
  return async () => {
    const found = await run("security", ["find-generic-password", "-s", SERVICE, "-a", "memoire", "-w"], "/");
    const hex = found.code === 0 ? found.out.trim() : "";
    if (/^[0-9a-f]{64}$/.test(hex)) return Buffer.from(hex, "hex");
    const fresh = randomBytes(32).toString("hex");
    const add = await run("security", ["add-generic-password", "-U", "-s", SERVICE, "-a", "memoire", "-w", fresh], "/");
    if (add.code !== 0) throw new Error("clé de sauvegarde impossible à créer dans le Trousseau");
    return Buffer.from(fresh, "hex");
  };
}

export const BACKUP_EVERY_MS = 24 * 60 * 60 * 1000;

export function backupDue(last: string | null, now: Date): boolean {
  const t = last ? Date.parse(last) : NaN;
  return Number.isNaN(t) || now.getTime() - t >= BACKUP_EVERY_MS;
}

export interface BackupConfig { remote: string; derniere: string | null }

/** userData/sauvegarde/config.json; missing or damaged = backups off. */
export function loadBackupConfig(dir: string): BackupConfig | null {
  try {
    const c = JSON.parse(readFileSync(join(dir, "config.json"), "utf8")) as Partial<BackupConfig>;
    if (typeof c.remote !== "string" || !c.remote) return null;
    return { remote: c.remote, derniere: typeof c.derniere === "string" ? c.derniere : null };
  } catch {
    return null;
  }
}

export function saveBackupConfig(dir: string, c: BackupConfig): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "config.json"), `${JSON.stringify(c, null, 2)}\n`);
}
