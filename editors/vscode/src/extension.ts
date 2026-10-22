import * as vscode from "vscode";
import { basename, dirname } from "node:path";
import { editorName, makeBeat } from "./beat.js";
import { BeatClient, defaultClientDeps } from "./client.js";
import { Consent } from "./consent.js";
import { DEP_FILES, mergeDeps, parseDeps } from "./deps.js";
import { defaultExec, Git } from "./git.js";
import { statusOf } from "./status.js";
import { Throttle } from "./throttle.js";

export interface StartDeps {
  git: Pick<Git, "ignored" | "branch">;
  client: BeatClient;
  now(): number;
  appName: string;
}

const FLUSH_MS = 30_000;
const FLUSH_AT = 10;
const PROJECT_MS = 10_000;
const DEPS_MS = 10 * 60_000;
const MAX_DEP_BYTES = 1_048_576;
const ASK = "Autoriser Grand Sage à observer ce projet ?";

/** Only these fields of a document are ever read: never getText(), never a change's content. */
interface Doc { uri: vscode.Uri; languageId: string }

/**
 * Wires the editor events to heartbeats. What leaves the editor: a heartbeat's 7 fields (consented project, not paused,
 * not git-ignored, not a protected file) and, only when the per-project option is on, dependency names.
 * The open workspace folder is sent independently of project consent, unless globally paused.
 */
export function start(context: vscode.ExtensionContext, d: StartDeps): { flush(): Promise<void> } {
  const consent = new Consent(context.globalState);
  const throttle = new Throttle();
  const editor = editorName(d.appName);
  const asked = new Set<string>();
  const depsSentAt = new Map<string, number>();
  const depsSending = new Set<string>();
  const projectsSentAt = new Map<string | null, number>();
  let reachable = true;

  const folderOf = (uri: vscode.Uri): string | undefined =>
    uri.scheme === "file" ? vscode.workspace.getWorkspaceFolder(uri)?.uri.fsPath : undefined;
  const activeFolder = (): string | undefined => {
    const doc = vscode.window.activeTextEditor?.document;
    return doc ? folderOf(doc.uri) : undefined;
  };

  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  context.subscriptions.push(item);
  const updateStatus = (): void => {
    const paused = consent.paused();
    const folder = activeFolder();
    const choice = folder ? consent.choice(folder) : undefined;
    const s = statusOf({ paused, choice, reachable });
    item.text = s.text;
    item.tooltip = s.tooltip;
    item.command = !paused && folder && choice !== "oui" ? "grandSage.consent" : "grandSage.togglePause";
    item.show();
  };

  const flush = async (): Promise<void> => {
    if (consent.paused()) return;
    // Paused between batches stops the flush; a beat of a project no longer « oui » is removed unsent.
    reachable = await d.client.flush({ stop: () => consent.paused(), keep: (b) => consent.choice(b.project) === "oui" });
    updateStatus();
  };

  /** For the background flushes (timer, full queue): a failure never rejects into the extension host. */
  const flushQuietly = async (): Promise<void> => {
    try {
      await flush();
    } catch {
      // the beats stay queued for the next flush
    }
  };

  const sendProject = async (): Promise<void> => {
    if (consent.paused()) return;
    const project = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? null;
    const now = d.now();
    const last = projectsSentAt.get(project);
    if (last !== undefined && now - last < PROJECT_MS) return;
    // Reserve before awaiting the client: overlapping focus events still cost one send.
    projectsSentAt.set(project, now);
    try {
      await d.client.sendProject({ project, editor: d.appName });
    } catch {
      // the next event after the throttle window can retry
    }
  };

  const sendable = (folder: string): boolean => !consent.paused() && consent.choice(folder) === "oui" && consent.deps(folder);

  const sendDeps = async (folder: string, force: boolean): Promise<void> => {
    const last = depsSentAt.get(folder);
    if (!force && last !== undefined && d.now() - last < DEPS_MS) return;
    if (!sendable(folder) || depsSending.has(folder)) return;
    depsSending.add(folder);
    try {
      await readAndSendDeps(folder);
    } finally {
      depsSending.delete(folder);
    }
  };

  const readAndSendDeps = async (folder: string): Promise<void> => {
    const base = vscode.Uri.file(folder);
    const lists: string[][] = [];
    for (const name of DEP_FILES) {
      try {
        const uri = vscode.Uri.joinPath(base, name);
        // Checked before reading: never a link, never more than parseDeps' 1 MiB.
        const st = await vscode.workspace.fs.stat(uri);
        if ((st.type & vscode.FileType.SymbolicLink) !== 0 || st.size > MAX_DEP_BYTES) continue;
        const bytes = await vscode.workspace.fs.readFile(uri);
        lists.push(parseDeps(name, new TextDecoder().decode(bytes)));
      } catch {
        // absent or unreadable: no names from this file
      }
    }
    if (!sendable(folder)) return;
    // Remembered only once the Sage accepted it: a send suppressed by a pause or failed is retried at the next save.
    if (await d.client.sendDeps(folder, true, mergeDeps(lists))) depsSentAt.set(folder, d.now());
  };

  /** Asks once per session per folder; remembered only when the user answers. */
  const allowed = async (folder: string): Promise<boolean> => {
    const choice = consent.choice(folder);
    if (choice !== undefined) return choice === "oui";
    if (asked.has(folder)) return false;
    asked.add(folder);
    const answer = await vscode.window.showInformationMessage(ASK, "Oui", "Non");
    if (answer === "Oui" || answer === "Non") await consent.set(folder, answer === "Oui" ? "oui" : "non");
    if (answer === "Non") d.client.drop(folder);
    updateStatus();
    return answer === "Oui";
  };

  const observe = async (doc: Doc, isWrite: boolean): Promise<void> => {
    if (consent.paused() || doc.uri.scheme !== "file") return;
    const folder = folderOf(doc.uri);
    const info = { scheme: doc.uri.scheme, fsPath: doc.uri.fsPath, languageId: doc.languageId };
    // Checked before any question or git call: a protected file or an unsafe folder never goes further.
    const draft = makeBeat(info, folder, { now: d.now(), isWrite, branch: null, editor });
    if (!folder || !draft) return;
    if (!(await allowed(folder))) return;
    const name = basename(doc.uri.fsPath);
    if (isWrite && dirname(doc.uri.fsPath) === folder && (DEP_FILES as readonly string[]).includes(name) && consent.deps(folder)) {
      await sendDeps(folder, false);
    }
    // An untrusted workspace never runs git (its config could run commands): its files count as ignored.
    if (!vscode.workspace.isTrusted || await d.git.ignored(folder, draft.file)) return;
    if (!throttle.shouldSend(`${folder}\n${draft.file}`, isWrite, d.now())) return;
    const branch = await d.git.branch(folder);
    // Re-checked after the awaits: a pause or a refusal given meanwhile wins.
    if (consent.paused() || consent.choice(folder) !== "oui") return;
    const beat = makeBeat(info, folder, { now: d.now(), isWrite, branch, editor });
    if (!beat) return;
    d.client.push(beat);
    if (d.client.size >= FLUSH_AT) void flushQuietly();
  };

  /** Never rejects into the extension host: a failure (globalState.update, git, the client) only loses that beat. */
  const watch = async (doc: Doc, isWrite: boolean): Promise<void> => {
    try {
      await observe(doc, isWrite);
    } catch {
      // the beat is lost, nothing else
    }
  };

  context.subscriptions.push(
    vscode.window.onDidChangeWindowState((state) => { if (state.focused) return sendProject(); }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => sendProject()),
    vscode.workspace.onDidOpenTextDocument((doc) => watch(doc, false)),
    // Only e.document is read: never e.contentChanges.
    vscode.workspace.onDidChangeTextDocument((e) => watch(e.document, false)),
    vscode.workspace.onDidSaveTextDocument((doc) => watch(doc, true)),
    vscode.window.onDidChangeActiveTextEditor(async (e) => {
      try {
        updateStatus();
      } catch {
        // the status bar is cosmetic
      }
      if (e) await watch(e.document, false);
    }),
    vscode.commands.registerCommand("grandSage.togglePause", async () => {
      await consent.setPaused(!consent.paused());
      updateStatus();
    }),
    vscode.commands.registerCommand("grandSage.consent", async () => {
      const folder = activeFolder();
      if (!folder) {
        void vscode.window.showInformationMessage("Ouvrez un fichier d'un projet pour choisir.");
        return;
      }
      const answer = await vscode.window.showInformationMessage(ASK, "Oui", "Non");
      if (answer === "Oui") await consent.set(folder, "oui");
      if (answer === "Non") {
        await consent.set(folder, "non");
        // Withdrawn consent: beats queued while « oui » never leave.
        d.client.drop(folder);
        if (consent.deps(folder)) {
          await consent.setDeps(folder, false);
          await d.client.sendDeps(folder, false, []);
        }
      }
      updateStatus();
    }),
    vscode.commands.registerCommand("grandSage.dependencies", async () => {
      const folder = activeFolder();
      if (!folder || consent.choice(folder) !== "oui") {
        void vscode.window.showInformationMessage("Autorisez d'abord Grand Sage à observer ce projet.");
        return;
      }
      if (consent.deps(folder)) {
        await consent.setDeps(folder, false);
        await d.client.sendDeps(folder, false, []);
        void vscode.window.showInformationMessage("Grand Sage ne lit plus les dépendances de ce projet.");
      } else {
        await consent.setDeps(folder, true);
        await sendDeps(folder, true);
        void vscode.window.showInformationMessage("Grand Sage lit les noms des dépendances de ce projet (jamais les versions ni le contenu).");
      }
    }),
  );

  const timer = setInterval(() => void flushQuietly(), FLUSH_MS);
  context.subscriptions.push({ dispose: () => clearInterval(timer) });
  updateStatus();
  void sendProject();
  return { flush };
}

let current: { flush(): Promise<void> } | undefined;

export function activate(context: vscode.ExtensionContext): void {
  current = start(context, {
    git: new Git(defaultExec, Date.now),
    client: new BeatClient(defaultClientDeps),
    now: Date.now,
    appName: vscode.env.appName,
  });
}

export async function deactivate(): Promise<void> {
  await current?.flush();
}
