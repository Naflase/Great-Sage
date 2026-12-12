import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as vscode from "vscode";
import { __commands, __reset, Range, SymbolKind } from "./vscodeFake.js";
import { ExplainLens, explainAt, LATE_MS } from "../src/learn/lens.js";
import { textBlocks } from "../src/learn/textBlocks.js";
import { editorLanguage, MENU_WHEN } from "../../../app/core/learnLanguages.js";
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

  it("gives nothing for a sensitive, ignored or generated file, an untitled document, or a file outside the closed list", async () => {
    __commands({ "vscode.executeDocumentSymbolProvider": threeFunctions });
    const lens = new ExplainLens(() => true, async (_folder, rel) => rel === "src/ignored.ts");
    const refused: [string, string?, string?][] = [[".env"], ["config/secrets.ts"], ["src/ignored.ts"], ["dist/app.js", "file", "javascript"], ["src/app.ts", "untitled"], ["prod.tfvars", "file", "terraform"], ["prod.tfvars", "file", "terraform-vars"],
      ["a.json", "file", "json"], ["a.yaml", "file", "yaml"], ["README.md", "file", "markdown"], ["notes.txt", "file", "plaintext"], ["a.f90", "file", "fortran"], ["src/app.ts", "file", "python"]];
    for (const [rel, scheme, id] of refused) {
      const doc = makeDoc(20, () => "x", rel, scheme, id);
      expect(await lens.provideCodeLenses(asDoc(doc)), rel).toEqual([]);
      expect(doc.reads).toBe(0);
    }
  });

  it("a long document without symbols reads a bounded part and gives at least one link", async () => {
    const doc = makeDoc(5_000, (n) => `  line ${n};`);
    __commands({ "vscode.executeDocumentSymbolProvider": () => [] });
    const lenses = await new ExplainLens(() => true).provideCodeLenses(asDoc(doc));
    expect(lenses.map((l) => l.range.start.line)).toEqual([0]);
    expect(doc.reads).toBeLessThanOrEqual(2_000);
  });

  it("survives an empty document, a missing provider and a folder-less document", async () => {
    const lens = new ExplainLens(() => true);
    __commands({ "vscode.executeDocumentSymbolProvider": () => undefined });
    expect(await lens.provideCodeLenses(asDoc(makeDoc(0, () => "")))).toEqual([]);
    expect(await lens.provideCodeLenses(asDoc(makeDoc(3, () => "  ")))).toEqual([]);
    __commands({ "vscode.executeDocumentSymbolProvider": () => { throw new Error("none"); } });
    expect(await lens.provideCodeLenses(asDoc(makeDoc(3, () => "x")))).toHaveLength(1);
    fake.workspace.getWorkspaceFolder.mockReturnValue(undefined);
    __commands({ "vscode.executeDocumentSymbolProvider": threeFunctions });
    expect(await lens.provideCodeLenses(asDoc(makeDoc(20, () => "x")))).toEqual([]);
    lens.dispose();
  });

  it("without symbols the links are asked once more, for a language server still starting", async () => {
    vi.useFakeTimers();
    try {
      __commands({ "vscode.executeDocumentSymbolProvider": () => undefined });
      const lens = new ExplainLens(() => true), seen = vi.fn();
      lens.onDidChangeCodeLenses(seen);
      const doc = asDoc(makeDoc(3, () => "x"));
      await lens.provideCodeLenses(doc);
      await vi.advanceTimersByTimeAsync(LATE_MS);
      await lens.provideCodeLenses(doc);
      await vi.advanceTimersByTimeAsync(LATE_MS * 3);
      expect(seen).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });

  it("refresh tells the editor to ask again", () => {
    const lens = new ExplainLens(() => true);
    const seen = vi.fn();
    lens.onDidChangeCodeLenses(seen);
    lens.refresh();
    expect(seen).toHaveBeenCalledTimes(1);
  });
});

const K = SymbolKind;
const node = (name: string, kind: number, start: number, end: number, children: unknown[] = []) => ({ ...sym(name, kind, start, end), children });

describe("which symbols get a link", () => {
  const linked = async (tree: unknown[], rel: string, id: string) => {
    __commands({ "vscode.executeDocumentSymbolProvider": () => tree });
    const lens = new ExplainLens(() => true);
    const lenses = await lens.provideCodeLenses(asDoc(makeDoc(400, (n) => `line ${n}`, rel, "file", id)));
    lens.dispose();
    return lenses.map((l) => l.range.start.line);
  };

  it("Terraform: each resource, not its attributes; small neighbours share one", async () => {
    expect(await linked([
      node('provider "aws"', K.Class, 0, 5, [node("region", K.Variable, 1, 1)]),
      node('resource "aws_vpc" "main"', K.Class, 7, 20, [node("tags", K.Variable, 9, 14)]),
      node('variable "a"', K.Class, 22, 24), node('variable "b"', K.Class, 26, 28), node('variable "c"', K.Class, 30, 32), node('variable "d"', K.Class, 34, 36),
    ], "main.tf", "terraform")).toEqual([0, 7, 22, 34]);
  });

  it("Python: classes, methods and functions, never a local variable", async () => {
    expect(await linked([
      node("LIMIT", K.Constant, 0, 0),
      node("Cart", K.Class, 3, 60, [node("total", K.Property, 4, 4), node("__init__", K.Method, 6, 12, [node("lines", K.Variable, 7, 11)]), node("add", K.Method, 14, 40)]),
      node("main", K.Function, 62, 70),
    ], "cart.py", "python")).toEqual([3, 6, 14, 62]);
  });

  it("Go and Rust: structs and functions; C#: not the namespace glued to its class", async () => {
    expect(await linked([node("Server", K.Struct, 2, 8, [node("Addr", K.Field, 3, 3)]), node("(*Server).Run", K.Method, 10, 30)], "main.go", "go")).toEqual([2, 10]);
    expect(await linked([node("Shop", K.Namespace, 0, 90, [node("Cart", K.Class, 1, 89, [node("Add", K.Method, 3, 20)])])], "Cart.cs", "csharp")).toEqual([1, 3]);
  });

  it("JavaScript: a short unnamed callback has none, a long one has", async () => {
    expect(await linked([node("load", K.Function, 0, 40, [node("map() callback", K.Function, 4, 6), node("then() callback", K.Function, 10, 30)])], "a.js", "javascript")).toEqual([0, 10]);
  });

  it("CSS, HTML and SQL: bounded, whatever the size", async () => {
    const rules = Array.from({ length: 90 }, (_, i) => node(`.r${i}`, K.Class, i * 4, i * 4 + 2));
    const css = await linked(rules, "a.css", "css");
    expect(css.length).toBeLessThanOrEqual(60);
    expect(css.slice(0, 3)).toEqual([0, 12, 24]);
    expect(await linked([node("html", K.Field, 0, 100, [node("body", K.Field, 10, 99, [node("main", K.Field, 20, 30, [node("p", K.Field, 22, 26)])])])], "a.html", "html")).toEqual([0, 10, 20]);
    expect(await linked([node("orders", K.Class, 0, 12), node("SELECT", K.Variable, 14, 25)], "a.sql", "sql")).toEqual([0, 14]);
  });
});

describe("textBlocks (no symbol provider)", () => {
  const starts = (text: string) => textBlocks(text.split("\n")).map((b) => [b.start, b.end]);
  it("Terraform, shell, SQL and Dockerfile", () => {
    expect(starts('# c\n\nprovider "aws" {\n  region = 1\n}\nresource "a" "b" {\n  x = 1\n\n  y = 2\n}\n')).toEqual([[2, 4], [5, 9]]);
    expect(starts("#!/bin/bash\nset -e\n\nbuild() {\n  npm ci\n\n  npm test\n}\n\nif [ -n \"$1\" ]; then\n  build\nfi")).toEqual([[3, 7], [9, 11]]);
    expect(starts("SELECT a\nFROM b\nWHERE c;\n\nCREATE TABLE t (\n  id int\n);")).toEqual([[0, 2], [4, 6]]);
    expect(starts("FROM node:22\nWORKDIR /app\nCOPY . .\n\nRUN npm ci \\\n  && npm test\nCMD [\"node\"]")).toEqual([[0, 2], [4, 6]]);
  });
  it("leaves out comments and imports, and copes with nothing", () => {
    expect(starts("// a\n// b\n// c\n\nimport a\nimport b\nimport c\n\nx")).toEqual([]);
    expect(starts("")).toEqual([]);
  });
});

describe("the editor's menu", () => {
  const entry = (JSON.parse(readFileSync(join(__dirname, "../package.json"), "utf8")) as { contributes: { menus: Record<string, { command: string; when: string }[]> } }).contributes.menus["editor/context"][0];
  it("is in step with the closed list", () => {
    expect(entry).toMatchObject({ command: "grandSage.explain", when: MENU_WHEN });
  });
  it("its condition shows the same files as the list", () => {
    const [, file, ids] = /^resourceScheme == file && resourceFilename =~ \/(.+)\/i && \(editorLangId =~ \/(.+)\/ \|\| resourceExtname == \.tf\)$/.exec(entry.when)!;
    expect(`${file}${ids}`).not.toContain("/"); // a slash would end the pattern early
    const shown = (f: string, id: string) => new RegExp(file, "i").test(f) && (new RegExp(ids).test(id) || f.endsWith(".tf"));
    for (const [f, id] of [["main.tf", "terraform"], ["main.tf", "plaintext"], ["a.py", "python"], ["a.go", "go"], ["Dockerfile", "dockerfile"], ["Dockerfile.dev", "dockerfile"], ["a.vue", "vue"]]) expect([shown(f, id), editorLanguage(f, id) !== null], f).toEqual([true, true]);
    for (const [f, id] of [["prod.tfvars", "terraform"], ["prod.tfvars", "terraform-vars"], ["prod.tfvars.json", "json"], ["a.tfvars.tf", "terraform"], ["a.yaml", "yaml"], ["a.json", "json"], ["a.txt", "plaintext"], [".env", "shellscript"], ["a.env.ts", "typescript"]]) expect([shown(f, id), editorLanguage(f, id) !== null], f).toEqual([false, false]);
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
