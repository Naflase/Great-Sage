import { vi } from "vitest";

export const window = {
  activeTextEditor: undefined,
  showInformationMessage: vi.fn(),
  createStatusBarItem: vi.fn(),
  onDidChangeActiveTextEditor: vi.fn(),
};

export const workspace = {
  workspaceFolders: undefined,
  getWorkspaceFolder: vi.fn(),
  onDidSaveTextDocument: vi.fn(),
  onDidChangeWorkspaceFolders: vi.fn(),
  fs: { readFile: vi.fn() },
};

export const StatusBarAlignment = { Left: 1, Right: 2 } as const;
export const Uri = { file: vi.fn(), parse: vi.fn(), joinPath: vi.fn() };
export const commands = { registerCommand: vi.fn(), executeCommand: vi.fn() };
export const env = { appName: "Visual Studio Code" };
