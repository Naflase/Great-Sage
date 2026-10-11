/**
 * Recovery window IPC (lost Keychain item, recovery file present): one channel, one string payload.
 * Same boundary rules as onboardingIpc.ts: the sender and its main frame are checked, nothing but a short answer goes
 * back to the renderer (never the error, never the key), and the phrase is never logged.
 * Brute force: 5 wrong phrases, then 30 s during which every try is refused (scrypt already costs ~0.1 s per try).
 */
import { type DataKeyDeps, recoverKey, restoreKeyToKeychain } from "../core/dataKey.js";
import { encryptedCopies, keyOpensData } from "../core/secureFile.js";

interface SenderEvent { sender: unknown; senderFrame: unknown }
interface RecoveryWindow { isDestroyed(): boolean; webContents: { mainFrame: unknown } }
interface RecoveryIpcMain {
  handle(channel: string, listener: (event: SenderEvent, ...args: unknown[]) => unknown): unknown;
}

export const RECOVERY_CHANNEL = "recuperation:submit";
export const MAX_TRIES = 5;
export const WAIT_MS = 30_000;
/** 32 characters + 7 dashes, with room for spaces; anything longer is not typed by a person */
const MAX_PHRASE = 200;

export type RecoverOutcome = "ok" | "wrong" | "keychain";
export type RecoveryAnswer =
  | { ok: true }
  | { ok: false; reason: "phrase"; left: number }
  | { ok: false; reason: "attente"; seconds: number }
  | { ok: false; reason: "format" | "trousseau" | "occupe" | "refuse" };

export interface RecoveryDeps {
  /** recoverKey + check against the encrypted files + restoreKeyToKeychain; never throws for a wrong phrase */
  recover(phrase: string): Promise<RecoverOutcome>;
  /** the key is back in the Keychain: relaunch */
  onRecovered(): void;
  now?: () => number;
}

export function installRecoveryIpc(ipc: RecoveryIpcMain, win: RecoveryWindow, deps: RecoveryDeps): void {
  const now = deps.now ?? (() => Date.now());
  const trusted = (event: SenderEvent) => !win.isDestroyed() && event.sender === win.webContents
    && event.senderFrame != null && event.senderFrame === win.webContents.mainFrame;
  let failures = 0;
  let waitUntil = 0;
  let busy = false;
  let done = false;

  ipc.handle(RECOVERY_CHANNEL, async (event: SenderEvent, ...args: unknown[]): Promise<RecoveryAnswer> => {
    if (!trusted(event) || done) return { ok: false, reason: "refuse" };
    const phrase = args[0];
    if (args.length !== 1 || typeof phrase !== "string" || !phrase.trim() || phrase.length > MAX_PHRASE) return { ok: false, reason: "format" };
    if (busy) return { ok: false, reason: "occupe" };
    const t = now();
    if (t < waitUntil) return { ok: false, reason: "attente", seconds: Math.ceil((waitUntil - t) / 1000) };
    busy = true;
    let outcome: RecoverOutcome;
    try {
      outcome = await deps.recover(phrase);
    } catch {
      outcome = "wrong";
    } finally {
      busy = false;
    }
    if (outcome === "ok") {
      done = true;
      deps.onRecovered();
      return { ok: true };
    }
    if (outcome === "keychain") return { ok: false, reason: "trousseau" };
    failures++;
    if (failures >= MAX_TRIES) {
      failures = 0;
      waitUntil = now() + WAIT_MS;
      return { ok: false, reason: "attente", seconds: WAIT_MS / 1000 };
    }
    return { ok: false, reason: "phrase", left: MAX_TRIES - failures };
  });
}

/**
 * The check behind the window: the phrase must unwrap the recovery file AND the key must open the data that is actually here
 * (one damaged file must not lock the user out, but a key that every envelope refuses never reaches the Keychain).
 * Never throws; the key is zeroed after use.
 */
export async function recoverFromPhrase(phrase: string, deps: DataKeyDeps, dataFiles: readonly string[]): Promise<RecoverOutcome> {
  let key: Buffer;
  try {
    key = await recoverKey(phrase, deps);
  } catch {
    return "wrong";
  }
  try {
    if (keyOpensData(key, encryptedCopies(dataFiles)) === "refused") return "wrong";
    await restoreKeyToKeychain(key, deps);
    return "ok";
  } catch {
    return "keychain";
  } finally {
    key.fill(0);
  }
}
