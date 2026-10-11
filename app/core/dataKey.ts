import { execFile } from "node:child_process";
import { createCipheriv, createDecipheriv, randomBytes, scrypt } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { encryptedCopies, hasEncryptedData, keyOpensData } from "./secureFile.js";

/**
 * Custody of the 32-byte data key (encryption at rest, see secureFile.ts).
 *
 * The key lives in the macOS Keychain. A copy wrapped by a recovery phrase sits in userData/cle-secours.json so that a lost or
 * reset Keychain (new Mac, reinstall) does not mean lost data. The phrase is shown to the user once and never stored.
 * Rules: never log or echo a key, a phrase or the `security` output; never mint a new key when one may already exist
 * (a recovery file is present, or the Keychain answered anything but « not found »); never fall back to a weaker key.
 */

export const DATA_KEY_SERVICE = "Grand Sage — données";
export const DATA_KEY_ACCOUNT = "cle";

/** Same shape as backup.ts `run`: resolves with the exit code and stdout, never rejects on a non-zero exit. */
export type Runner = (cmd: string, args: string[]) => Promise<{ code: number; out: string }>;

export interface DataKeyDeps {
  run: Runner;
  /** userData/cle-secours.json */
  recoveryFile: string;
  /** True when encrypted data files exist: an empty Keychain then means a lost key, never a first launch. */
  encryptedDataExists?: () => boolean;
}

/** The Keychain item is gone while data encrypted with it may exist. recoverable: the recovery file is there (ask the phrase). */
export class DataKeyLostError extends Error {
  constructor(readonly recoverable: boolean, message: string) {
    super(message);
    this.name = "DataKeyLostError";
  }
}

/** `security` exit code for errSecItemNotFound. */
const NOT_FOUND = 44;
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const PHRASE_BYTES = 20;
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const WRAP_AAD = Buffer.from("Grand Sage cle-secours v1");

export const defaultRunner: Runner = (cmd, args) =>
  new Promise((resolve) => {
    execFile(cmd, args, { encoding: "utf8", timeout: 30_000 }, (err, stdout) => {
      const code = err ? (typeof (err as { code?: unknown }).code === "number" ? (err as { code: number }).code : 1) : 0;
      resolve({ code, out: stdout ?? "" }); // stderr is dropped: nothing from `security` reaches a message
    });
  });

/** 20 bytes → 32 Crockford base32 characters, as 8 groups of 4 joined by « - ». */
export function encodeRecoveryPhrase(bytes: Buffer): string {
  if (bytes.length !== PHRASE_BYTES) throw new Error("phrase de secours : 20 octets attendus");
  let bits = 0;
  let acc = 0;
  let out = "";
  for (const b of bytes) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += CROCKFORD[(acc >> bits) & 31];
    }
    acc &= (1 << bits) - 1;
  }
  return out.match(/.{4}/g)!.join("-");
}

/** Uppercase, I/L → 1, O → 0, dashes and spaces removed. */
export function normaliseRecoveryPhrase(phrase: string): string {
  return phrase.toUpperCase().replace(/[\s-]+/g, "").replace(/[IL]/g, "1").replace(/O/g, "0");
}

const WRONG_PHRASE = "phrase de secours incorrecte";

function canonicalPhrase(phrase: string): string {
  const n = normaliseRecoveryPhrase(phrase);
  if (n.length !== 32 || [...n].some((c) => !CROCKFORD.includes(c))) throw new Error(`${WRONG_PHRASE} : 32 caractères attendus`);
  return n;
}

function kek(canonical: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(canonical, salt, 32, SCRYPT, (err, k) => (err ? reject(new Error("dérivation de la phrase de secours impossible")) : resolve(k)));
  });
}

function writePrivate(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const tmp = `${path}.tmp`;
  try {
    rmSync(tmp, { force: true });
    writeFileSync(tmp, text, { encoding: "utf8", flag: "wx", mode: 0o600 });
    renameSync(tmp, path);
  } catch {
    try {
      rmSync(tmp, { force: true });
    } catch {
      // ignore
    }
    throw new Error("fichier de secours impossible à écrire");
  }
}

function checkKey(key: Buffer): void {
  if (key.length !== 32) throw new Error("la clé des données doit faire 32 octets");
}

/** Wraps the key with a fresh phrase into deps.recoveryFile; returns the phrase, to be shown once. */
export async function createRecovery(key: Buffer, deps: DataKeyDeps): Promise<{ phrase: string }> {
  checkKey(key);
  const raw = randomBytes(PHRASE_BYTES);
  const phrase = encodeRecoveryPhrase(raw);
  raw.fill(0);
  const salt = randomBytes(16);
  const k = await kek(normaliseRecoveryPhrase(phrase), salt);
  try {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", k, iv);
    cipher.setAAD(WRAP_AAD);
    const wrapped = Buffer.concat([cipher.update(key), cipher.final()]);
    const file = { v: 1, salt: salt.toString("base64"), iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), wrapped: wrapped.toString("base64") };
    writePrivate(deps.recoveryFile, `${JSON.stringify(file, null, 2)}\n`);
  } finally {
    k.fill(0);
  }
  return { phrase };
}

interface RecoveryFile { v: 1; salt: Buffer; iv: Buffer; tag: Buffer; wrapped: Buffer }

function loadRecovery(path: string): RecoveryFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new Error("fichier de secours absent ou illisible");
  }
  const o = parsed as Record<string, unknown>;
  const b = (v: unknown, len: number): Buffer | null => {
    if (typeof v !== "string") return null;
    const buf = Buffer.from(v, "base64");
    return buf.length === len ? buf : null;
  };
  const salt = b(o?.salt, 16);
  const iv = b(o?.iv, 12);
  const tag = b(o?.tag, 16);
  const wrapped = b(o?.wrapped, 32);
  if (o?.v !== 1 || !salt || !iv || !tag || !wrapped) throw new Error("fichier de secours illisible");
  return { v: 1, salt, iv, tag, wrapped };
}

/** The key back from the phrase; throws « phrase de secours incorrecte » on a wrong phrase. */
export async function recoverKey(phrase: string, deps: DataKeyDeps): Promise<Buffer> {
  const canonical = canonicalPhrase(phrase);
  const f = loadRecovery(deps.recoveryFile);
  const k = await kek(canonical, f.salt);
  try {
    const decipher = createDecipheriv("aes-256-gcm", k, f.iv, { authTagLength: 16 });
    decipher.setAAD(WRAP_AAD);
    decipher.setAuthTag(f.tag);
    return Buffer.concat([decipher.update(f.wrapped), decipher.final()]);
  } catch {
    throw new Error(WRONG_PHRASE);
  } finally {
    k.fill(0);
  }
}

const KEYCHAIN = (what: string) => new Error(`Trousseau macOS : ${what} (le Grand Sage ne chiffre pas avec une clé de remplacement)`);

async function call(deps: DataKeyDeps, args: string[]): Promise<{ code: number; out: string }> {
  try {
    return await deps.run("security", args);
  } catch {
    throw KEYCHAIN("commande « security » indisponible");
  }
}

/** Puts a recovered key back in the Keychain (overwrites the item). */
export async function restoreKeyToKeychain(key: Buffer, deps: DataKeyDeps): Promise<void> {
  checkKey(key);
  const r = await call(deps, ["add-generic-password", "-U", "-s", DATA_KEY_SERVICE, "-a", DATA_KEY_ACCOUNT, "-w", key.toString("hex")]);
  if (r.code !== 0) throw KEYCHAIN("clé des données impossible à enregistrer");
}

/**
 * The data key, created on first use. `phrase` is non-null only on that first call: show it to the user once, then drop it.
 * An empty Keychain next to an existing recovery file is a lost key, not a first launch: the user must type the phrase.
 */
export async function getDataKey(deps: DataKeyDeps): Promise<{ key: Buffer; phrase: string | null }> {
  const found = await call(deps, ["find-generic-password", "-s", DATA_KEY_SERVICE, "-a", DATA_KEY_ACCOUNT, "-w"]);
  if (found.code === 0) {
    const hex = found.out.trim();
    if (!/^[0-9a-f]{64}$/.test(hex)) throw KEYCHAIN("la clé des données enregistrée est abîmée");
    return { key: Buffer.from(hex, "hex"), phrase: null };
  }
  if (found.code !== NOT_FOUND) throw KEYCHAIN("clé des données inaccessible (Trousseau verrouillé ou accès refusé)");
  if (existsSync(deps.recoveryFile)) {
    throw new DataKeyLostError(true, KEYCHAIN("la clé des données a disparu ; saisis ta phrase de secours pour la retrouver").message);
  }
  if (deps.encryptedDataExists?.()) {
    throw new DataKeyLostError(false, KEYCHAIN("la clé des données a disparu et le fichier de secours est absent ; les données chiffrées restent illisibles").message);
  }
  const key = randomBytes(32);
  const { phrase } = await createRecovery(key, deps); // written first: a key is never in use without its recovery copy
  const add = await call(deps, ["add-generic-password", "-s", DATA_KEY_SERVICE, "-a", DATA_KEY_ACCOUNT, "-w", key.toString("hex")]);
  if (add.code !== 0) {
    rmSync(deps.recoveryFile, { force: true }); // that key was never stored: its recovery copy would block the next attempt
    throw KEYCHAIN("clé des données impossible à créer");
  }
  return { key, phrase };
}

export type DataKeyPlan =
  /** phrase: show it once (then write the marker); replaced: a phrase shown before no longer works */
  | { kind: "ready"; key: Buffer; phrase: string | null; replaced: boolean }
  /** ask the phrase: the Keychain item is gone ("perdue") or holds a key that opens none of the data here ("differente") */
  | { kind: "recover"; reason: "perdue" | "differente" };

/**
 * Start-up decision around getDataKey. A Keychain key is first checked against the envelopes present (files and their copies set
 * aside): a key that opens none of them is never wrapped into cle-secours.json, which may hold the only copy of the right key.
 * A missing recovery file is recreated (new phrase); a phrase never acknowledged (no marker) is replaced. The marker is removed
 * BEFORE a new recovery file is written, so a crash in between can never leave a phrase that was never shown.
 * Throws a French error when the Sage must stop (Keychain refused, mismatch without a recovery file, recovery file not writable).
 */
export async function prepareDataKey(deps: Omit<DataKeyDeps, "encryptedDataExists"> & { dataFiles: readonly string[]; notedMarker: string }): Promise<DataKeyPlan> {
  const copies = encryptedCopies(deps.dataFiles);
  let got: { key: Buffer; phrase: string | null };
  try {
    got = await getDataKey({ ...deps, encryptedDataExists: () => hasEncryptedData(deps.dataFiles) });
  } catch (e) {
    if (e instanceof DataKeyLostError && e.recoverable) return { kind: "recover", reason: "perdue" };
    throw e;
  }
  if (got.phrase) return { kind: "ready", key: got.key, phrase: got.phrase, replaced: false };
  const check = keyOpensData(got.key, copies);
  if (check === "refused") {
    got.key.fill(0);
    if (existsSync(deps.recoveryFile)) return { kind: "recover", reason: "differente" };
    throw KEYCHAIN("la clé du Trousseau ne correspond pas aux données chiffrées et le fichier de secours est absent ; rien n'a été modifié");
  }
  const fileThere = existsSync(deps.recoveryFile);
  const noted = existsSync(deps.notedMarker);
  // "unknown" (an unreadable file, nothing opened): the key is not proven, so an existing recovery file is never replaced
  if ((fileThere && noted) || (check === "unknown" && fileThere)) return { kind: "ready", key: got.key, phrase: null, replaced: false };
  try {
    rmSync(deps.notedMarker, { force: true });
    const { phrase } = await createRecovery(got.key, deps);
    return { kind: "ready", key: got.key, phrase, replaced: fileThere || noted };
  } catch (e) {
    got.key.fill(0);
    throw e;
  }
}
