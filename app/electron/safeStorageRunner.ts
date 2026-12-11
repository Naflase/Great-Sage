import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { mkdirSync, renameSync, rmSync } from "node:fs";
import type { Runner } from "../core/dataKey.js";

interface SafeStorage {
  isEncryptionAvailable(): boolean;
  encryptString(value: string): Buffer;
  decryptString(value: Buffer): string;
}

type CredentialStore = Record<string, string>;

const NOT_FOUND = 44;
const credentialId = (service: string, account: string): string => `${service}\0${account}`;

function readCredentials(path: string): CredentialStore {
  if (!existsSync(path)) return {};
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Credential store is invalid");
  return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
}

function writeCredentials(path: string, credentials: CredentialStore): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp`;
  try {
    rmSync(temporary, { force: true });
    writeFileSync(temporary, JSON.stringify(credentials), { encoding: "utf8", flag: "wx" });
    renameSync(temporary, path);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

/** Adapts the app's Keychain-shaped credential calls to Electron's OS-backed encrypted storage. */
export function createSafeStorageRunner(storage: SafeStorage, path: string): Runner {
  return async (command, args) => {
    try {
      if (!storage.isEncryptionAvailable()) return { code: 1, out: "" };
      if (command !== "security") return { code: 1, out: "" };
      const option = (name: string): string | undefined => {
        const index = args.indexOf(name);
        return index < 0 ? undefined : args[index + 1];
      };
      const service = option("-s");
      const account = option("-a");
      if (!service || !account) return { code: 1, out: "" };
      const id = credentialId(service, account);
      const credentials = readCredentials(path);
      if (args[0] === "find-generic-password") {
        const encrypted = credentials[id];
        if (!encrypted) return { code: NOT_FOUND, out: "" };
        return { code: 0, out: storage.decryptString(Buffer.from(encrypted, "base64")) };
      }
      if (args[0] === "add-generic-password") {
        const value = option("-w");
        if (value === undefined) return { code: 1, out: "" };
        credentials[id] = storage.encryptString(value).toString("base64");
        writeCredentials(path, credentials);
        return { code: 0, out: "" };
      }
      if (args[0] === "delete-generic-password") {
        if (!credentials[id]) return { code: NOT_FOUND, out: "" };
        delete credentials[id];
        writeCredentials(path, credentials);
        return { code: 0, out: "" };
      }
      return { code: 1, out: "" };
    } catch {
      return { code: 1, out: "" };
    }
  };
}
