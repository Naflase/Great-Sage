import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import * as nodeFs from "node:fs";
import { basename, dirname, join } from "node:path";

/**
 * Encryption at rest for the Sage's data files.
 *
 * Envelope: the magic line `SAGE-ENC1\n`, then base64 of iv (12) · tag (16) · ciphertext, AES-256-GCM.
 * The file's basename is the additional authenticated data: a ciphertext moved from memoire.json to journal.json fails to open.
 *
 * Threat model: someone who gets a copy of the files (a stolen disk, a backup, Time Machine, a sync folder, another app reading
 * userData) but not the Keychain item. Out of scope: code running as the user with Keychain access, and an attacker who puts back
 * an OLDER envelope of the same file (rollback) or a plaintext file (legacy text is accepted on purpose, for migration).
 */

const MAGIC = "SAGE-ENC1\n";
const IV = 12;
const TAG = 16;
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

export class SecureFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SecureFileError";
  }
}

export interface DataCodec {
  /** name = the file's basename, bound to the ciphertext */
  encode(name: string, plain: string): string;
  decode(name: string, stored: string): string;
}

export function isEncrypted(stored: string): boolean {
  return stored.startsWith(MAGIC);
}

/** No key: text stays text. An envelope is never handed over as if it were text (a store would read it as damaged and replace it). */
export const PLAIN_CODEC: DataCodec = {
  encode: (_name, plain) => plain,
  decode: (name, stored) => {
    if (isEncrypted(stored)) throw new SecureFileError(`${name} est chiffré, mais la clé des données n'est pas disponible`);
    return stored;
  },
};

function checkName(name: string): Buffer {
  if (!name) throw new SecureFileError("nom de fichier manquant pour le chiffrement");
  return Buffer.from(name, "utf8");
}

export function makeCodec(key: Buffer): DataCodec {
  if (key.length !== 32) throw new SecureFileError("la clé des données doit faire 32 octets");
  const k = Buffer.from(key); // own copy: the caller may zero its buffer
  return {
    encode(name, plain) {
      const aad = checkName(name);
      const iv = randomBytes(IV);
      const cipher = createCipheriv("aes-256-gcm", k, iv);
      cipher.setAAD(aad);
      const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
      return MAGIC + Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
    },
    decode(name, stored) {
      if (!isEncrypted(stored)) return stored; // legacy plaintext, read as is
      const aad = checkName(name);
      const refused = () => new SecureFileError(`${name} ne peut pas être déchiffré : clé incorrecte ou fichier modifié`);
      const b64 = stored.slice(MAGIC.length).trim();
      if (!BASE64.test(b64)) throw refused();
      const blob = Buffer.from(b64, "base64");
      if (blob.length < IV + TAG) throw refused();
      let plain: Buffer;
      try {
        const decipher = createDecipheriv("aes-256-gcm", k, blob.subarray(0, IV), { authTagLength: TAG });
        decipher.setAAD(aad);
        decipher.setAuthTag(blob.subarray(IV, IV + TAG));
        plain = Buffer.concat([decipher.update(blob.subarray(IV + TAG)), decipher.final()]); // final() verifies the tag
      } catch {
        throw refused(); // nothing decrypted is ever returned before the tag is checked
      }
      const text = plain.toString("utf8");
      plain.fill(0);
      return text;
    },
  };
}

let current: DataCodec = PLAIN_CODEC;

/** Set once the data key is known; stores read and write through it. */
export function setDataCodec(c: DataCodec): void {
  current = c;
}

export function dataCodec(): DataCodec {
  return current;
}

type Fs = Pick<typeof nodeFs, "readFileSync" | "writeFileSync" | "renameSync" | "chmodSync" | "mkdirSync" | "rmSync">;

export interface DataDeps {
  fs?: Partial<Fs>;
  codec?: DataCodec;
  /** 0600 file in a 0700 folder even when the codec writes plain text (identite.json without a key, in tests) */
  private?: boolean;
}

/** The personal-data files encrypted at rest (by basename). Not croissance.json, onboarding.json or the settings. */
export const PROTECTED_DATA_FILES: readonly string[] = ["memoire.json", "journal.json", "travail.json", "suggestions.json", "identite.json"];

const fsOf = (deps: DataDeps): Fs => ({
  readFileSync: nodeFs.readFileSync,
  writeFileSync: nodeFs.writeFileSync,
  renameSync: nodeFs.renameSync,
  chmodSync: nodeFs.chmodSync,
  mkdirSync: nodeFs.mkdirSync,
  rmSync: nodeFs.rmSync,
  ...deps.fs,
});

/** Reads a data file through the codec. fs errors (ENOENT…) pass through unchanged; a refused envelope throws SecureFileError. */
export function readData(path: string, deps: DataDeps = {}): string {
  const fs = fsOf(deps);
  return (deps.codec ?? current).decode(basename(path), fs.readFileSync(path, "utf8"));
}

/** Atomic write (temp file + rename) through the codec; an encrypted file is 0600. */
export function writeData(path: string, text: string, deps: DataDeps = {}): void {
  const fs = fsOf(deps);
  const stored = (deps.codec ?? current).encode(basename(path), text);
  const secret = deps.private === true || isEncrypted(stored);
  fs.mkdirSync(dirname(path), { recursive: true, ...(secret ? { mode: 0o700 } : {}) });
  const tmp = `${path}.tmp`;
  try {
    // a leftover temp file (or a symlink planted there) is removed, then created fresh and exclusively: the ciphertext never sits
    // in a file with looser permissions, and never goes through a link
    fs.rmSync(tmp, { force: true });
    fs.writeFileSync(tmp, stored, { encoding: "utf8", flag: "wx", ...(secret ? { mode: 0o600 } : {}) });
    if (secret) fs.chmodSync(tmp, 0o600); // umask can only remove bits; this makes the mode explicit
    fs.renameSync(tmp, path);
  } catch (e) {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      // the original error matters more
    }
    throw e;
  }
}

const isMissing = (e: unknown) => (e as { code?: unknown })?.code === "ENOENT";

const ASIDE = /\.corrompu-[^/]*$/;

/**
 * The files themselves plus the copies the Sage set aside: `<name>.corrompu-*` next to each file (damaged JSON inside a valid
 * envelope) and `avant-restauration-<date>/<name>` in its folder (before a restore). Those copies are still bound to `<name>`.
 */
export function encryptedCopies(paths: readonly string[]): string[] {
  const out = [...paths];
  for (const p of paths) {
    const dir = dirname(p);
    const name = basename(p);
    let entries: string[];
    try {
      entries = nodeFs.readdirSync(dir);
    } catch {
      continue; // no folder: no copies
    }
    for (const e of entries) {
      if (e.startsWith(`${name}.corrompu-`)) out.push(join(dir, e));
      else if (e.startsWith("avant-restauration-")) {
        const inner = join(dir, e, name);
        if (nodeFs.existsSync(inner)) out.push(inner);
      }
    }
  }
  return [...new Set(out)];
}

/** The name an envelope is bound to: `memoire.json.corrompu-…` was written as memoire.json. */
const boundName = (path: string) => basename(path).replace(ASIDE, "");

/**
 * True when one of these files, or a copy set aside from it (encryptedCopies), holds an envelope: used to never mint a new
 * key over encrypted data. Unreadable = true.
 */
export function hasEncryptedData(paths: readonly string[], deps: DataDeps = {}): boolean {
  const fs = fsOf(deps);
  return encryptedCopies(paths).some((p) => {
    try {
      return isEncrypted(fs.readFileSync(p, "utf8"));
    } catch (e) {
      return !isMissing(e); // a file we cannot even read may be encrypted: assume it is
    }
  });
}

/**
 * Does this key open the encrypted data that is actually here? "opens": at least one envelope opens; "refused": every envelope
 * present refuses it; "unknown": no envelope opened or refused, but a file could not be read; "none": no envelope at all.
 * Plain and absent files prove nothing about the key.
 */
export function keyOpensData(key: Buffer, paths: readonly string[], deps: DataDeps = {}): "opens" | "refused" | "unknown" | "none" {
  const fs = fsOf(deps);
  const codec = makeCodec(key);
  let refused = 0;
  let unreadable = 0;
  for (const p of paths) {
    let stored: string;
    try {
      stored = fs.readFileSync(p, "utf8");
    } catch (e) {
      if (!isMissing(e)) unreadable++;
      continue;
    }
    if (!isEncrypted(stored)) continue;
    try {
      codec.decode(boundName(p), stored);
      return "opens";
    } catch {
      refused++;
    }
  }
  return refused > 0 ? "refused" : unreadable > 0 ? "unknown" : "none";
}

export interface MigrationReport {
  /** plain files now encrypted */
  encrypted: number;
  /** already encrypted (or absent): nothing done */
  unchanged: number;
  /** plain files that are not JSON: left as they are for the store's own damaged-file handling */
  left: number;
  /** verification or write failed: the original is untouched */
  failed: number;
}

/**
 * One-time move of plaintext files to the envelope, at start-up, after setDataCodec. Per file: read, encode to
 * <name>.chiffre.tmp (bound to the ORIGINAL name), read the temp file back, decode, compare with the original text,
 * check the original did not change meanwhile, and only then rename over it. Any failure removes the temp file and
 * leaves the original byte-identical. No plaintext copy is kept. Idempotent: an encrypted file is never touched.
 */
export function encryptAtRest(paths: readonly string[], deps: DataDeps = {}): MigrationReport {
  const fs = fsOf(deps);
  const codec = deps.codec ?? current;
  const report: MigrationReport = { encrypted: 0, unchanged: 0, left: 0, failed: 0 };
  if (!isEncrypted(codec.encode("probe", ""))) {
    report.unchanged = paths.length; // no key: nothing can be encrypted
    return report;
  }
  for (const path of paths) {
    let raw: string;
    try {
      raw = fs.readFileSync(path, "utf8");
    } catch (e) {
      if (isMissing(e)) report.unchanged++;
      else report.failed++;
      continue;
    }
    if (isEncrypted(raw)) {
      report.unchanged++;
      continue;
    }
    try {
      JSON.parse(raw);
    } catch {
      report.left++; // damaged: the store sets it aside as before, readable
      continue;
    }
    const name = basename(path);
    const bound: DataCodec = { encode: (_n, plain) => codec.encode(name, plain), decode: (_n, stored) => codec.decode(name, stored) };
    const tmp = `${path}.chiffre.tmp`;
    try {
      writeData(tmp, raw, { fs: deps.fs, codec: bound });
      const stored = fs.readFileSync(tmp, "utf8");
      if (!isEncrypted(stored) || codec.decode(name, stored) !== raw) throw new SecureFileError("vérification du chiffrement impossible");
      if (fs.readFileSync(path, "utf8") !== raw) throw new SecureFileError("fichier modifié pendant le chiffrement");
      fs.renameSync(tmp, path);
      report.encrypted++;
    } catch {
      try {
        fs.rmSync(tmp, { force: true });
      } catch {
        // the original is intact either way
      }
      report.failed++;
    }
  }
  return report;
}
