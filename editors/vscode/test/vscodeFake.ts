import { vi } from "vitest";

// A minimal stand-in for the `vscode` module (aliased in vitest.config.ts): events are fired by hand from tests.
type Listener = (e: unknown) => unknown;
const listeners = new Map<string, Listener[]>();

function event(name: string) {
  return (fn: Listener) => {
    listeners.set(name, [...(listeners.get(name) ?? []), fn]);
    return { dispose: () => listeners.set(name, (listeners.get(name) ?? []).filter((l) => l !== fn)) };
  };
}

/** Fires an event and waits for every listener's promise. */
export async function __fire(name: string, e: unknown): Promise<void> {
  await Promise.all((listeners.get(name) ?? []).map((l) => l(e)));
}

const handlers = new Map<string, (...args: unknown[]) => unknown>();
export async function __run(command: string): Promise<void> {
  await handlers.get(command)?.();
}

export const __statusItem = { text: "", tooltip: "", command: "" as string | undefined, show: vi.fn(), dispose: vi.fn() };

export function __reset(): void {
  listeners.clear();
  handlers.clear();
  Object.assign(__statusItem, { text: "", tooltip: "", command: "" });
  window.activeTextEditor = undefined;
  window.showInformationMessage.mockReset();
  workspace.getWorkspaceFolder.mockReset();
  workspace.fs.readFile.mockReset();
  workspace.fs.stat.mockReset();
  workspace.isTrusted = true;
}

export const window = {
  activeTextEditor: undefined as unknown,
  showInformationMessage: vi.fn(),
  createStatusBarItem: vi.fn(() => __statusItem),
  onDidChangeActiveTextEditor: event("activeEditor"),
};

export const workspace = {
  workspaceFolders: undefined,
  isTrusted: true,
  getWorkspaceFolder: vi.fn(),
  onDidOpenTextDocument: event("open"),
  onDidChangeTextDocument: event("change"),
  onDidSaveTextDocument: event("save"),
  onDidChangeWorkspaceFolders: event("folders"),
  fs: { readFile: vi.fn(), stat: vi.fn() },
};

export const FileType = { Unknown: 0, File: 1, Directory: 2, SymbolicLink: 64 } as const;
export const StatusBarAlignment = { Left: 1, Right: 2 } as const;
export const Uri = {
  file: (fsPath: string) => ({ scheme: "file", fsPath }),
  parse: vi.fn(),
  joinPath: (base: { fsPath: string }, ...parts: string[]) => ({ scheme: "file", fsPath: [base.fsPath, ...parts].join("/") }),
};
export const commands = {
  registerCommand: (name: string, fn: (...args: unknown[]) => unknown) => {
    handlers.set(name, fn);
    return { dispose: () => handlers.delete(name) };
  },
  executeCommand: vi.fn(),
};
export const env = { appName: "Visual Studio Code" };
