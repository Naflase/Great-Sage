import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as vscode from "vscode";
import { __commands, __fire, __reset, Range, SymbolKind } from "./vscodeFake.js";
import { ExplainLens } from "../src/learn/lens.js";
import { LineLight } from "../src/learn/highlight.js";
import { fingerprint } from "../../../app/core/learnExtract.js";
import { SAGE_CSS_VARS } from "../../../app/core/learnTheme.js";

const fake = vscode as unknown as { window: { createTextEditorDecorationType: ReturnType<typeof vi.fn> } };

/** A document whose lines can change: the function `run` spans `start..start+4`. */
function makeDoc(lines: string[]) {
  const doc = {
    lines,
    get lineCount() { return doc.lines.length; },
    uri: { scheme: "file", fsPath: "/Users/moi/projets/site/src/app.ts" },
    getText(r: Range) { return doc.lines.slice(r.start.line, Math.min(r.end.line, doc.lines.length - 1) + 1).join("\n"); },
  };
  return doc;
}
const BODY = ["function run() {", "  const a = 1;", "  const b = 2;", "  return a + b;", "}"];
const symbols = (doc: { lines: string[] }) => () => {
  const start = doc.lines.indexOf("function run() {");
  return start < 0 ? [] : [{ name: "run", kind: SymbolKind.Function, range: new Range(start, 0, start + 4, 1), selectionRange: new Range(start, 0, start, 1), children: [] }];
};

function setup(provider?: (doc: ReturnType<typeof makeDoc>) => () => unknown) {
  const doc = makeDoc(["// top", "", ...BODY]);
  __commands({ "vscode.executeDocumentSymbolProvider": (provider ?? symbols)(doc) });
  (vscode.workspace.getWorkspaceFolder as unknown as ReturnType<typeof vi.fn>).mockReturnValue({ uri: { scheme: "file", fsPath: "/Users/moi/projets/site" } });
  const calls: { type: unknown; ranges: Range[] }[] = [];
  const editor = {
    document: doc,
    setDecorations: vi.fn((type: unknown, ranges: Range[]) => { calls.push({ type, ranges }); }),
  };
  const light = new LineLight(editor as unknown as vscode.TextEditor);
  const last = (i: number) => [...calls].reverse().find((c) => c.type === fake.window.createTextEditorDecorationType.mock.results[i].value)?.ranges ?? [];
  return { doc, editor, light, calls, rangeLines: () => last(0).map((r) => [r.start.line, r.end.line]), stepLines: () => last(1).map((r) => r.start.line) };
}
const FP = fingerprint(BODY.join("\n"));
const NUMEROS = [3, 4, 5, 6, 7]; // 1-based real lines of BODY in the document above

beforeEach(() => { __reset(); fake.window.createTextEditorDecorationType.mockClear(); });
afterEach(() => vi.restoreAllMocks());

describe("LineLight", () => {
  it("colours come from the Sage palette", () => {
    setup();
    const opts = fake.window.createTextEditorDecorationType.mock.calls.map((c) => JSON.stringify(c[0]));
    expect(opts[0]).toContain(SAGE_CSS_VARS["--sage-cyan"]);
    expect(opts[1]).toContain(SAGE_CSS_VARS["--sage-orange"]);
    expect(opts.join()).toContain("overviewRulerColor");
  });

  it("lights the proposed range and the current line", () => {
    const { light, rangeLines, stepLines } = setup();
    light.range({ start: 2, end: 6 });
    light.step(NUMEROS, 2);
    expect(rangeLines()).toEqual([[2, 6]]);
    expect(stepLines()).toEqual([3]);
  });

  it("ignores a step outside the extract", () => {
    const { light, stepLines } = setup();
    light.step(NUMEROS, 0);
    light.step(NUMEROS, 99);
    light.step([], 1);
    light.step(NUMEROS, Number.NaN);
    expect(stepLines()).toEqual([]);
  });

  it("lines added above shift the highlight", async () => {
    const { doc, light, stepLines } = setup();
    light.follow("src/app.ts#run", FP);
    await light.settled();
    light.step(NUMEROS, 2);
    expect(stepLines()).toEqual([3]);
    doc.lines.unshift("// a", "// b", "// c");
    await __fire("change", { document: doc });
    expect(stepLines()).toEqual([6]);
    light.step(NUMEROS, 3);
    expect(stepLines()).toEqual([7]);
  });

  it("a changed fingerprint stops the highlight, once", async () => {
    const { doc, light, stepLines, rangeLines } = setup();
    const changed = vi.fn();
    light.onChanged(changed);
    light.range({ start: 2, end: 6 });
    light.follow("src/app.ts#run", FP);
    await light.settled();
    light.step(NUMEROS, 2);
    doc.lines[4] = "  const b = 3;";
    await __fire("change", { document: doc });
    await __fire("change", { document: doc });
    expect(stepLines()).toEqual([]);
    expect(rangeLines()).toEqual([]);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("a function that disappeared or an unknown key stops the highlight", async () => {
    const a = setup();
    const changedA = vi.fn();
    a.light.onChanged(changedA);
    a.light.follow("src/app.ts#ghost", FP);
    await a.light.settled();
    expect(changedA).toHaveBeenCalledTimes(1);
    const b = setup();
    const changedB = vi.fn();
    b.light.onChanged(changedB);
    b.light.follow("no separator", FP);
    await b.light.settled();
    expect(changedB).toHaveBeenCalledTimes(1);
  });

  it("a closed document clears the light and releases the editor", async () => {
    const { doc, editor, light, stepLines } = setup();
    light.follow("src/app.ts#run", FP);
    await light.settled();
    light.step(NUMEROS, 1);
    await __fire("close", doc);
    expect(stepLines()).toEqual([]);
    editor.setDecorations.mockClear();
    light.step(NUMEROS, 1);
    expect(editor.setDecorations).not.toHaveBeenCalled();
  });

  it("an editor that disappeared does not make it throw", () => {
    const { editor, light } = setup();
    editor.setDecorations.mockImplementation(() => { throw new Error("TextEditor is disposed"); });
    expect(() => { light.range({ start: 0, end: 1 }); light.step(NUMEROS, 1); light.clear(); }).not.toThrow();
  });

  it("dispose frees the decorations, the listeners and the editor", async () => {
    const { doc, editor, light } = setup();
    light.follow("src/app.ts#run", FP);
    await light.settled();
    light.dispose();
    const types = fake.window.createTextEditorDecorationType.mock.results.map((r) => r.value);
    for (const type of types) expect(type.dispose).toHaveBeenCalled();
    editor.setDecorations.mockClear();
    doc.lines[4] = "changed";
    await __fire("change", { document: doc });
    light.step(NUMEROS, 1);
    expect(editor.setDecorations).not.toHaveBeenCalled();
  });

  it("follows an anonymous function through lines added above", async () => {
    const anon = (doc: { lines: string[] }) => () => {
      const start = doc.lines.indexOf("function run() {");
      return [{ name: "<function>", kind: SymbolKind.Function, range: new Range(start, 0, start + 4, 1), selectionRange: new Range(start, 0, start, 1), children: [] }];
    };
    const { doc, light, stepLines } = setup(anon);
    const changed = vi.fn();
    light.onChanged(changed);
    light.follow("src/app.ts#anonyme@1", FP);
    await light.settled();
    expect(changed).not.toHaveBeenCalled();
    doc.lines.unshift("// a", "// b", "// c");
    await __fire("change", { document: doc });
    light.step(NUMEROS, 2);
    expect(stepLines()).toEqual([6]);
    doc.lines[6] = "  const b = 3;";
    await __fire("change", { document: doc });
    await __fire("change", { document: doc });
    expect(stepLines()).toEqual([]);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("follows an indentation block (key anonyme@N) through lines added above", async () => {
    const { doc, light, stepLines } = setup(() => () => []);
    doc.lines.splice(0, doc.lines.length, "// top", "", "if (x) {", "    a();", "    b();", "}");
    const changed = vi.fn();
    light.onChanged(changed);
    light.follow("src/app.ts#anonyme@4", fingerprint("    a();\n    b();"));
    await light.settled();
    expect(changed).not.toHaveBeenCalled();
    doc.lines.unshift("// a", "// b", "// c");
    await __fire("change", { document: doc });
    expect(changed).not.toHaveBeenCalled();
    light.step([4, 5], 1);
    expect(stepLines()).toEqual([6]);
    doc.lines[7] = "    c();";
    await __fire("change", { document: doc });
    await __fire("change", { document: doc });
    expect(stepLines()).toEqual([]);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("a key of another file does not light a same-named function", async () => {
    const { light, stepLines } = setup();
    const changed = vi.fn();
    light.onChanged(changed);
    light.follow("src/other.ts#run", FP);
    await light.settled();
    light.step(NUMEROS, 2);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(stepLines()).toEqual([]);
  });

  it("fast successive changes are coalesced", async () => {
    const { doc, light } = setup();
    light.follow("src/app.ts#run", FP);
    await light.settled();
    const exec = (vscode.commands.executeCommand as unknown as ReturnType<typeof vi.fn>);
    exec.mockClear();
    await Promise.all(Array.from({ length: 20 }, () => __fire("change", { document: doc })));
    await light.settled();
    expect(exec.mock.calls.length).toBeLessThanOrEqual(2);
  });
});

describe("ExplainLens.dispose", () => {
  it("stops notifying", () => {
    const lens = new ExplainLens(() => true);
    const seen = vi.fn();
    lens.onDidChangeCodeLenses(seen);
    lens.dispose();
    lens.refresh();
    expect(seen).not.toHaveBeenCalled();
  });
});
