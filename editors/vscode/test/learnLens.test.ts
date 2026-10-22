import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as vscode from "vscode";
import { __commands, __reset, Range, SymbolKind } from "./vscodeFake.js";
import { ExplainLens, explainAt } from "../src/learn/lens.js";
import { EXTRACT_MAX_LINES } from "../../../app/core/learnTypes.js";
import { t } from "../../../app/core/i18n.js";

const fake = vscode as unknown as {
  workspace: { getWorkspaceFolder: ReturnType<typeof vi.fn>; fs: { stat: ReturnType<typeof vi.fn> } };
  commands: { executeCommand: ReturnType<typeof vi.fn> };
};
const ROOT_PATH = "/Users/moi/projets/site";
const ROOT = { scheme: "file", fsPath: ROOT_PATH } as unknown as vscode.Uri;

function makeDoc(count: number, line: (n: number) => string, rel = "src/app.ts", scheme = "file", languageId = "typescript") {
  const doc = {
    uri: { scheme, fsPath: `${ROOT_PATH}/${rel}` }, languageId, lineCount: count, reads: 0,
    lineAt(n: number) { doc.reads++; return { text: line(n) }; },
    getText(r?: Range) {
      const start = r ? r.start.line : 0, end = r ? Math.min(r.end.line, count - 1) : count - 1;
      const out: string[] = [];
      for (let i = start; i <= end; i++) out.push(line(i));
      return out.join("\n");
    },
  };
  return doc;
}
const asDoc = (d: unknown) => d as vscode.TextDocument;
const sym = (name: string, kind: number, start: number, end: number) =>
  ({ name, kind, range: new Range(start, 0, end, 1), selectionRange: new Range(start, 0, start, 1), children: [] });

let spies: ReturnType<typeof vi.spyOn>[] = [];
beforeEach(() => {
  __reset();
  fake.commands.executeCommand.mockReset();
  fake.workspace.getWorkspaceFolder.mockReturnValue({ uri: ROOT });
  fake.workspace.fs.stat.mockResolvedValue({ type: 1, size: 10, ctime: 0, mtime: 0 });
  spies = (["log", "info", "warn", "error", "debug", "trace"] as const).map((m) => vi.spyOn(console, m));
});
afterEach(() => {
  for (const s of spies) expect(s).not.toHaveBeenCalled();
  for (const s of spies) s.mockRestore();
});

const threeFunctions = () => [sym("a", SymbolKind.Function, 0, 4), sym("b", SymbolKind.Function, 6, 10), sym("c", SymbolKind.Function, 12, 16)];

describe("ExplainLens", () => {
  it("gives one titled link per function", async () => {
    const doc = makeDoc(20, (n) => `  line ${n};`);
    __commands({ "vscode.executeDocumentSymbolProvider": threeFunctions });
    const lenses = await new ExplainLens(() => true).provideCodeLenses(asDoc(doc));
    expect(lenses).toHaveLength(3);
    expect(lenses.map((l) => l.command?.title)).toEqual([t("learn.lens"), t("learn.lens"), t("learn.lens")]);
    expect(lenses.map((l) => l.range.start.line)).toEqual([0, 6, 12]);
    expect(lenses[1].command).toMatchObject({ command: "grandSage.explainAt", arguments: [doc.uri, 6] });
    expect(doc.reads).toBe(0);
  });

  it("gives nothing when the mode is not apprendre", async () => {
    const doc = makeDoc(20, (n) => `  line ${n};`);
    __commands({ "vscode.executeDocumentSymbolProvider": threeFunctions });
    expect(await new ExplainLens(() => false).provideCodeLenses(asDoc(doc))).toEqual([]);
  });

  it("gives nothing for a sensitive file, an untitled document or another language", async () => {
    __commands({ "vscode.executeDocumentSymbolProvider": threeFunctions });
    const lens = new ExplainLens(() => true);
    expect(await lens.provideCodeLenses(asDoc(makeDoc(20, () => "x", ".env")))).toEqual([]);
    expect(await lens.provideCodeLenses(asDoc(makeDoc(20, () => "x", "config/secrets.ts")))).toEqual([]);
    expect(await lens.provideCodeLenses(asDoc(makeDoc(20, () => "x", "src/app.ts", "untitled")))).toEqual([]);
    expect(await lens.provideCodeLenses(asDoc(makeDoc(20, () => "x", "src/app.py", "file", "python")))).toEqual([]);
  });

  it("a 5000-line document without symbols gives no link and computes no block", async () => {
    const doc = makeDoc(5_000, (n) => `  line ${n};`);
    __commands({ "vscode.executeDocumentSymbolProvider": () => [] });
    expect(await new ExplainLens(() => true).provideCodeLenses(asDoc(doc))).toEqual([]);
    expect(doc.reads).toBe(0);
  });

  it("survives a 0-line document, a missing provider and a folder-less document", async () => {
    const lens = new ExplainLens(() => true);
    __commands({ "vscode.executeDocumentSymbolProvider": () => undefined });
    expect(await lens.provideCodeLenses(asDoc(makeDoc(0, () => "")))).toEqual([]);
    __commands({ "vscode.executeDocumentSymbolProvider": () => { throw new Error("none"); } });
    expect(await lens.provideCodeLenses(asDoc(makeDoc(3, () => "x")))).toEqual([]);
    fake.workspace.getWorkspaceFolder.mockReturnValue(undefined);
    __commands({ "vscode.executeDocumentSymbolProvider": threeFunctions });
    expect(await lens.provideCodeLenses(asDoc(makeDoc(20, () => "x")))).toEqual([]);
  });

  it("refresh tells the editor to ask again", () => {
    const lens = new ExplainLens(() => true);
    const seen = vi.fn();
    lens.onDidChangeCodeLenses(seen);
    lens.refresh();
    expect(seen).toHaveBeenCalledTimes(1);
  });
});

describe("explainAt", () => {
  it("a cursor outside any function gives the indented block, never the whole file", async () => {
    const lines = Array.from({ length: 300 }, (_, i) => (i >= 100 && i <= 120 ? `    inner ${i};` : `top ${i};`));
    lines[99] = "if (x) {";
    const doc = makeDoc(300, (n) => lines[n]);
    __commands({ "vscode.executeDocumentSymbolProvider": () => [] });
    const r = await explainAt(asDoc(doc), 110, ROOT);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.extrait.numeros.length).toBeLessThanOrEqual(EXTRACT_MAX_LINES);
      expect(r.extrait.numeros).toContain(111);
    }
    expect(doc.reads).toBeLessThan(120);
  });

  it("refuses a sensitive file", async () => {
    const doc = makeDoc(30, () => "x = 1;", ".env");
    __commands({ "vscode.executeDocumentSymbolProvider": () => [] });
    expect(await explainAt(asDoc(doc), 3, ROOT)).toMatchObject({ ok: false, raison: "sensible" });
  });
});
