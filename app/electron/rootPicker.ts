/**
 * First-launch folder picker (public build): the app has no project folder yet (no SAGE_ROOT, no sage-root.json,
 * no folder picked before). One channel, no payload: main opens the native folder dialog itself, checks the folder
 * (voice/ and settings.json) and stores it in userData; the renderer only gets a short answer, never a path.
 * Same boundary rules as recoveryIpc.ts: the sender and its main frame are checked.
 */
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { pickedRootJson } from "../core/sageRoot.js";

interface SenderEvent { sender: unknown; senderFrame: unknown }
interface PickerWindow { isDestroyed(): boolean; webContents: { mainFrame: unknown } }
interface PickerIpcMain {
  handle(channel: string, listener: (event: SenderEvent, ...args: unknown[]) => unknown): unknown;
}

export const ROOT_PICK_CHANNEL = "racine:choisir";

export type RootPickAnswer = { ok: true } | { ok: false; reason: "annule" | "invalide" | "ecriture" | "occupe" | "refuse" };

export interface RootPickerDeps {
  /** the native folder dialog; null when cancelled */
  choose(): Promise<string | null>;
  /** a cloned Great-Sage folder (looksLikeRoot) */
  isRoot(dir: string): boolean;
  /** stores the folder in userData; throws when it cannot */
  save(dir: string): void;
  /** the folder is stored: restart on it */
  onChosen(dir: string): void;
}

export function installRootPickerIpc(ipc: PickerIpcMain, win: PickerWindow, deps: RootPickerDeps): void {
  const trusted = (event: SenderEvent) => !win.isDestroyed() && event.sender === win.webContents
    && event.senderFrame != null && event.senderFrame === win.webContents.mainFrame;
  let busy = false;
  let done = false;

  ipc.handle(ROOT_PICK_CHANNEL, async (event: SenderEvent, ...args: unknown[]): Promise<RootPickAnswer> => {
    if (!trusted(event) || done || args.length !== 0) return { ok: false, reason: "refuse" };
    if (busy) return { ok: false, reason: "occupe" };
    busy = true;
    let dir: string | null;
    try {
      dir = await deps.choose();
    } catch {
      dir = null;
    } finally {
      busy = false;
    }
    if (!dir) return { ok: false, reason: "annule" };
    if (!deps.isRoot(dir)) return { ok: false, reason: "invalide" };
    try {
      deps.save(dir);
    } catch {
      return { ok: false, reason: "ecriture" };
    }
    done = true;
    deps.onChosen(dir);
    return { ok: true };
  });
}

/** userData/project-root.json, written whole (temporary file then rename), readable by this user only. */
export function savePickedRoot(file: string, root: string): void {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, pickedRootJson(root), { mode: 0o600 });
  renameSync(tmp, file);
}
