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
  workspace.fs.readDirectory.mockReset();
  workspace.isTrusted = true;
  workspace.openTextDocument.mockReset();
  window.showInputBox.mockReset();
  window.showQuickPick.mockReset();
  window.visibleTextEditors = undefined;
  commands.executeCommand.mockReset();
  tasks.fetchTasks.mockReset();
  tasks.executeTask.mockReset();
  __panels.length = 0;
}

export const window = {
  activeTextEditor: undefined as unknown,
  showInformationMessage: vi.fn(),
  showInputBox: vi.fn(),
  showQuickPick: vi.fn(),
  visibleTextEditors: undefined as unknown,
  createStatusBarItem: vi.fn(() => __statusItem),
  onDidChangeActiveTextEditor: event("activeEditor"),
  createTextEditorDecorationType: vi.fn((options: unknown) => ({ key: "decoration", options, dispose: vi.fn() })),
  createWebviewPanel: undefined as unknown as ReturnType<typeof vi.fn>,
};

export const workspace = {
  workspaceFolders: undefined,
  isTrusted: true,
  getWorkspaceFolder: vi.fn(),
  openTextDocument: vi.fn(),
  onDidOpenTextDocument: event("open"),
  onDidChangeTextDocument: event("change"),
  onDidCloseTextDocument: event("close"),
  onDidSaveTextDocument: event("save"),
  onDidChangeWorkspaceFolders: event("folders"),
  fs: { readFile: vi.fn(), stat: vi.fn(), readDirectory: vi.fn() },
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
/** English source strings with {0} placeholders, as VS Code gives them when no bundle is loaded. */
export const l10n = { t: (message: string, ...args: unknown[]) => message.replace(/\{(\d+)\}/g, (_m, i) => String(args[Number(i)])) };
export const env = { appName: "Visual Studio Code" };
export const languages = { registerCodeLensProvider: vi.fn(() => ({ dispose: () => {} })) };

// Learn mode: the project's test task (D14), run through VS Code's own task system.
export const TaskGroup = { Build: { id: "build" }, Test: { id: "test" } } as const;
export const tasks = { fetchTasks: vi.fn(), executeTask: vi.fn(), onDidEndTaskProcess: event("taskEnd") };

// Learn mode: document symbols, call hierarchy and ranges.
export class Position {
  constructor(public readonly line: number, public readonly character: number) {}
}
export class Range {
  readonly start: Position;
  readonly end: Position;
  constructor(startLine: number, startCharacter: number, endLine: number, endCharacter: number) {
    this.start = new Position(startLine, startCharacter);
    this.end = new Position(endLine, endCharacter);
  }
}
export const SymbolKind = {
  File: 0, Module: 1, Namespace: 2, Package: 3, Class: 4, Method: 5, Property: 6, Field: 7, Constructor: 8, Enum: 9,
  Interface: 10, Function: 11, Variable: 12, Constant: 13, String: 14, Number: 15, Boolean: 16, Array: 17, Object: 18, Struct: 22,
} as const;

/** Answers `commands.executeCommand(name, ...args)` from a table (symbols, call hierarchy); unknown commands give undefined. */
export function __commands(table: Record<string, (...args: unknown[]) => unknown>): void {
  commands.executeCommand.mockImplementation(async (name: string, ...args: unknown[]) => table[name]?.(...args));
}

// Learn mode: code lenses, change events and editor decorations.
export class EventEmitter<T> {
  private fns: ((e: T) => unknown)[] = [];
  readonly event = (fn: (e: T) => unknown) => {
    this.fns.push(fn);
    return { dispose: () => { this.fns = this.fns.filter((f) => f !== fn); } };
  };
  fire(e: T): void { for (const fn of [...this.fns]) fn(e); }
  dispose(): void { this.fns = []; }
}
export class CodeLens {
  constructor(public range: Range, public command?: { title: string; command: string; arguments?: unknown[] }) {}
}
export const OverviewRulerLane = { Left: 1, Center: 2, Right: 4, Full: 7 } as const;

// Learn mode: webview panels (ViewColumn.Beside, Webview with CSP source, messages both ways).
export const ViewColumn = { Active: -1, Beside: -2, One: 1, Two: 2, Three: 3 } as const;
export interface FakeWebviewPanel {
  viewType: string; title: string; showOptions: unknown; options: Record<string, unknown>;
  visible: boolean; disposed: boolean;
  webview: {
    html: string; options: Record<string, unknown>; cspSource: string;
    asWebviewUri: (uri: { fsPath: string }) => { fsPath: string; toString(): string };
    postMessage: ReturnType<typeof vi.fn>;
    onDidReceiveMessage: (fn: (m: unknown) => unknown) => { dispose(): void };
  };
  reveal: ReturnType<typeof vi.fn>;
  dispose(): void;
  onDidDispose: (fn: () => unknown) => { dispose(): void };
}
export const __panels: FakeWebviewPanel[] = [];
const panelListeners = new WeakMap<FakeWebviewPanel, { message: ((m: unknown) => unknown)[]; dispose: (() => unknown)[] }>();

window.createWebviewPanel = vi.fn((viewType: string, title: string, showOptions: unknown, options: Record<string, unknown> = {}) => {
  const listeners = { message: [] as ((m: unknown) => unknown)[], dispose: [] as (() => unknown)[] };
  const panel: FakeWebviewPanel = {
    viewType, title, showOptions,
    options: Object.fromEntries(Object.entries(options).filter(([key]) => ["retainContextWhenHidden", "enableFindWidget"].includes(key))),
    visible: true, disposed: false,
    webview: {
      html: "", options: Object.fromEntries(Object.entries(options).filter(([key]) => !["retainContextWhenHidden", "enableFindWidget"].includes(key))), cspSource: "vscode-webview-resource:",
      asWebviewUri: (uri) => ({ fsPath: uri.fsPath, toString: () => `vscode-webview-resource:${uri.fsPath}` }),
      postMessage: vi.fn(async () => true),
      onDidReceiveMessage: (fn) => {
        listeners.message.push(fn);
        return { dispose: () => { listeners.message = listeners.message.filter((l) => l !== fn); } };
      },
    },
    reveal: vi.fn(),
    dispose() {
      if (panel.disposed) return;
      panel.disposed = true;
      for (const fn of [...listeners.dispose]) fn();
    },
    onDidDispose: (fn) => {
      listeners.dispose.push(fn);
      return { dispose: () => { listeners.dispose = listeners.dispose.filter((l) => l !== fn); } };
    },
  };
  panelListeners.set(panel, listeners);
  __panels.push(panel);
  return panel;
}) as never;

/** Delivers a message from the webview to the extension host, as `webview.onDidReceiveMessage` would. */
export function __receive(panel: FakeWebviewPanel, message: unknown): void {
  for (const fn of [...(panelListeners.get(panel)?.message ?? [])]) fn(message);
}
