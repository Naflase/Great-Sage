import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as vscode from "vscode";
import { __commands, __reset, FileType, Range, SymbolKind } from "./vscodeFake.js";
import { ENTRY_FILES, entryFiles, extractAt, readRoadmapFiles } from "../src/learn/extract.js";
import { outgoing, symbolAt, symbolNamed } from "../src/learn/symbols.js";
import { fingerprint, MASKED_LINE } from "../../../app/core/learnExtract.js";
import { validateExplain } from "../../../app/core/learnProtocol.js";
import { EXTRACT_MAX_CHARS, EXTRACT_MAX_LINES, ROADMAP_FILE_MAX_BYTES, ROADMAP_FILE_MAX_CHARS, ROADMAP_FILE_MAX_LINES, TRAJET_MAX } from "../../../app/core/learnTypes.js";

const fake = vscode as unknown as {
  workspace: {
    getWorkspaceFolder: ReturnType<typeof vi.fn>;
    fs: { readFile: ReturnType<typeof vi.fn>; stat: ReturnType<typeof vi.fn>; readDirectory: ReturnType<typeof vi.fn> };
  };
  commands: { executeCommand: ReturnType<typeof vi.fn> };
};

const ROOT_PATH = "/Users/moi/projets/site";
const ROOT = { scheme: "file", fsPath: ROOT_PATH } as unknown as vscode.Uri;

interface FakeDoc { uri: { scheme: string; fsPath: string }; languageId: string; lineCount: number; reads: number; texts: number;
  lineAt(n: number): { text: string }; getText(r?: Range): string }

/** A document whose reads are counted; `line(n)` builds each line lazily so a huge file costs nothing. */
function makeDoc(count: number, line: (n: number) => string, rel = "src/app.ts", o: { scheme?: string; root?: string; languageId?: string } = {}): FakeDoc {
  const doc: FakeDoc = {
    uri: { scheme: o.scheme ?? "file", fsPath: `${o.root ?? ROOT_PATH}/${rel}` }, languageId: o.languageId ?? "typescript", lineCount: count,
    reads: 0, texts: 0,
    lineAt(n: number) {
      if (!Number.isInteger(n) || n < 0 || n >= count) throw new Error("bad line");
      doc.reads++;
      return { text: line(n) };
    },
    getText(r?: Range) {
      doc.texts++;
      const start = r ? r.start.line : 0, end = r ? Math.min(r.end.line, count - 1) : count - 1;
      const out: string[] = [];
      for (let i = start; i <= end; i++) out.push(line(i));
      return out.join("\n");
    },
  };
  return doc;
}
const fromLines = (lines: string[], rel?: string, o?: Parameters<typeof makeDoc>[3]) => makeDoc(lines.length, (n) => lines[n], rel, o);
const asDoc = (d: FakeDoc) => d as unknown as vscode.TextDocument;

function sym(name: string, kind: number, start: number, end: number, children: unknown[] = []) {
  return { name, detail: "", kind, range: new Range(start, 0, end, 1), selectionRange: new Range(start, 0, start, 1), children };
}

/** A small file: 40 lines, function `run` in class `App` on lines 10..23 (0-based), short helper on 30..35. */
function smallFile(): { doc: FakeDoc; symbols: unknown[] } {
  const lines = Array.from({ length: 40 }, (_, i) => `  line ${i};`);
  lines[10] = "  run(a) {";
  lines[11] = "    const API_KEY = 'sk_" + "live_abcdefghijklmnopqrstuvwxyz';";
  lines[30] = "function helper() {";
  const symbols = [
    sym("App", SymbolKind.Class, 5, 25, [sym("run", SymbolKind.Method, 10, 23)]),
    sym("helper", SymbolKind.Function, 30, 35),
  ];
  return { doc: fromLines(lines), symbols };
}

function stat(type: number = FileType.File, size = 100) {
  return { type, size, ctime: 0, mtime: 0 };
}

let spies: ReturnType<typeof vi.spyOn>[] = [];
beforeEach(() => {
  __reset();
  fake.commands.executeCommand.mockReset();
  fake.workspace.fs.stat.mockResolvedValue(stat());
  spies = (["log", "info", "warn", "error", "debug", "trace"] as const).map((m) => vi.spyOn(console, m));
});
afterEach(() => {
  // « no path or code in the console »: the learn extraction never writes to the console at all.
  for (const s of spies) expect(s).not.toHaveBeenCalled();
  for (const s of spies) s.mockRestore();
});

describe("symbols", () => {
  it("finds the smallest function containing the line, with its containers", async () => {
    const { doc, symbols } = smallFile();
    __commands({ "vscode.executeDocumentSymbolProvider": () => symbols });
    const s = await symbolAt(asDoc(doc), 15);
    expect(s).toMatchObject({ name: "run", containers: ["App"], range: { start: 10, end: 23 } });
    expect(await symbolAt(asDoc(doc), 2)).toBeNull();
    expect(await symbolNamed(asDoc(doc), "helper")).toMatchObject({ name: "helper", containers: [], range: { start: 30, end: 35 } });
    expect(await symbolNamed(asDoc(doc), "App/run")).toMatchObject({ name: "run" });
    expect(await symbolNamed(asDoc(doc), "missing")).toBeNull();
  });

  it("a provider that throws or is absent gives null", async () => {
    const { doc } = smallFile();
    __commands({ "vscode.executeDocumentSymbolProvider": () => { throw new Error("no provider"); } });
    expect(await symbolAt(asDoc(doc), 15)).toBeNull();
    __commands({ "vscode.executeDocumentSymbolProvider": () => undefined });
    expect(await symbolAt(asDoc(doc), 15)).toBeNull();
  });

  it("two anonymous callbacks get distinct stable ranks", async () => {
    const { doc } = smallFile();
    __commands({ "vscode.executeDocumentSymbolProvider": () => [
      sym("main", SymbolKind.Function, 0, 39, [sym("<function>", SymbolKind.Function, 2, 8), sym("map() callback", SymbolKind.Function, 12, 20)]),
    ] });
    expect(await symbolAt(asDoc(doc), 4)).toMatchObject({ name: null, containers: ["main"], anonRank: 1 });
    expect(await symbolAt(asDoc(doc), 15)).toMatchObject({ name: null, containers: ["main"], anonRank: 2 });
  });

  it("outgoing keeps at most TRAJET_MAX calls and drops sensitive or outside files", async () => {
    const { doc, symbols } = smallFile();
    const item = { name: "run", uri: doc.uri, range: new Range(10, 0, 23, 1), selectionRange: new Range(10, 2, 10, 5) };
    const to = (name: string, rel: string, root = ROOT_PATH) => ({ to: { name, uri: { scheme: "file", fsPath: `${root}/${rel}` } }, fromRanges: [] });
    const calls = [
      to("leak", ".env"), to("outside", "x.ts", "/etc"), to("key", "secrets/key.pem"),
      ...Array.from({ length: 10 }, (_, i) => to(`f${i}`, `src/f${i}.ts`)),
    ];
    __commands({
      "vscode.executeDocumentSymbolProvider": () => symbols,
      "vscode.prepareCallHierarchy": () => [item],
      "vscode.provideOutgoingCalls": (i: unknown) => (i === item ? calls : []),
    });
    fake.workspace.getWorkspaceFolder.mockReturnValue({ uri: ROOT });
    const s = (await symbolAt(asDoc(doc), 15))!;
    const out = await outgoing(asDoc(doc), s);
    expect(out).toHaveLength(TRAJET_MAX);
    expect(out[0]).toEqual({ nom: "f0", fichier: "src/f0.ts" });
    expect(out.map((c) => c.fichier).join()).not.toMatch(/env|secrets|etc/);
  });

  it("outgoing without a call hierarchy gives no call", async () => {
    const { doc, symbols } = smallFile();
    __commands({ "vscode.executeDocumentSymbolProvider": () => symbols, "vscode.prepareCallHierarchy": () => { throw new Error("x"); } });
    fake.workspace.getWorkspaceFolder.mockReturnValue({ uri: ROOT });
    expect(await outgoing(asDoc(doc), (await symbolAt(asDoc(doc), 15))!)).toEqual([]);
  });
});

describe("extractAt", () => {
  it("a 14-line function gives its 14 lines with real line numbers, a masked secret and its fingerprint", async () => {
    const { doc, symbols } = smallFile();
    __commands({ "vscode.executeDocumentSymbolProvider": () => symbols });
    const r = await extractAt(asDoc(doc), 15, ROOT);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const e = r.extrait;
    expect(e.lignes).toHaveLength(14);
    expect(e.debut).toBe(11);
    expect(e.numeros).toEqual(Array.from({ length: 14 }, (_, i) => 11 + i));
    expect(e.lignes[1]).toBe(MASKED_LINE);
    expect(e).toMatchObject({ projet: ROOT_PATH, fichier: "src/app.ts", langage: "typescript", cle: "src/app.ts#App/run", symbole: "run",
      replieesAvant: 0, replieesApres: 0, appels: [] });
    const symbolText = Array.from({ length: 14 }, (_, i) => doc.lineAt(10 + i).text).join("\n");
    expect(e.empreinte).toBe(fingerprint(symbolText));
    expect(validateExplain({ fenetre: "abcdefgh12", extrait: e, niveau: 1, zoom: "lignes" })).not.toBeNull();
  });

  it("a 6-line function is completed to 10 lines of close context", async () => {
    const { doc, symbols } = smallFile();
    __commands({ "vscode.executeDocumentSymbolProvider": () => symbols });
    const r = await extractAt(asDoc(doc), 31, ROOT);
    if (!r.ok) throw new Error("expected an extract");
    expect(r.extrait.lignes).toHaveLength(10);
    expect(r.extrait.numeros[0]).toBe(r.extrait.debut);
    expect(r.extrait.debut).toBeLessThanOrEqual(31);
    expect(r.extrait.numeros.at(-1)).toBeGreaterThanOrEqual(36);
    expect(r.extrait.cle).toBe("src/app.ts#helper");
  });

  it("a huge document never reads past the window (5000-line single function)", async () => {
    const doc = makeDoc(5_000, (n) => (n === 0 ? "function giant() {" : `  step(${n});`));
    __commands({ "vscode.executeDocumentSymbolProvider": () => [sym("giant", SymbolKind.Function, 0, 4_999)] });
    const r = await extractAt(asDoc(doc), 2_500, ROOT);
    if (!r.ok) throw new Error("expected an extract");
    const e = r.extrait;
    expect(e.lignes).toHaveLength(EXTRACT_MAX_LINES);
    expect(e.numeros[0]).toBe(1);
    expect(e.numeros[1]).toBeGreaterThan(2_400);
    expect(e.numeros).toContain(2_501);
    expect(e.replieesAvant + e.replieesApres + EXTRACT_MAX_LINES).toBe(5_000);
    expect(doc.reads).toBeLessThanOrEqual(25 + 50);
    expect(doc.texts).toBe(1); // the fingerprint, hashed and never sent
    expect(e.empreinte).toBe(fingerprint(Array.from({ length: 5_000 }, (_, n) => (n === 0 ? "function giant() {" : `  step(${n});`)).join("\n")));
  });

  it("no symbol provider falls back to the indented block", async () => {
    const lines = Array.from({ length: 3_000 }, (_, i) => `line ${i}`);
    lines[100] = "if (x) {";
    for (let i = 101; i <= 104; i++) lines[i] = `    body ${i}`;
    lines[105] = "}";
    for (const answer of [() => { throw new Error("none"); }, () => undefined]) {
      const doc = fromLines(lines, "src/plan.py", { languageId: "python" });
      __commands({ "vscode.executeDocumentSymbolProvider": answer });
      const r = await extractAt(asDoc(doc), 102, ROOT);
      if (!r.ok) throw new Error("expected an extract");
      expect(r.extrait.lignes.length).toBeGreaterThanOrEqual(10);
      expect(r.extrait.lignes.length).toBeLessThanOrEqual(EXTRACT_MAX_LINES);
      expect(r.extrait.lignes).toContain("if (x) {");
      expect(r.extrait.lignes).toContain("}");
      expect(r.extrait.cle.startsWith("src/plan.py#anonyme@")).toBe(true);
      expect(doc.reads).toBeLessThanOrEqual(25 + 50);
      expect(validateExplain({ fenetre: "abcdefgh12", extrait: r.extrait, niveau: 2, zoom: "lignes" })).not.toBeNull();
    }
  });

  it("a sensitive file is refused without reading a line", async () => {
    for (const rel of [".env.local", ".env", "secrets/key.pem"]) {
      const doc = fromLines(["API=1", "B=2"], rel);
      __commands({ "vscode.executeDocumentSymbolProvider": () => [] });
      expect(await extractAt(asDoc(doc), 0, ROOT)).toEqual({ ok: false, raison: "sensible" });
      expect(doc.reads + doc.texts).toBe(0);
    }
    expect(fake.commands.executeCommand).not.toHaveBeenCalled();
    expect(fake.workspace.fs.stat).not.toHaveBeenCalled();
  });

  it("a file outside the closed list is refused by its name and language id alone: nothing is read", async () => {
    for (const [rel, languageId] of [["prod.auto.tfvarsx", "terraform"], ["a.json", "json"], ["a.yaml", "yaml"], ["README.md", "markdown"], ["notes.txt", "plaintext"], ["x.f90", "fortran"], ["src/app.ts", "python"], ["a.tfvars.tf", "terraform"]]) {
      const doc = fromLines(["a = 1", "b = 2"], rel, { languageId });
      expect(await extractAt(asDoc(doc), 0, ROOT), rel).toEqual({ ok: false, raison: "langage" });
      expect(doc.reads + doc.texts).toBe(0);
    }
    // already protected by its name, before the list is even asked
    for (const rel of ["prod.tfvars", "terraform.tfstate"]) expect(await extractAt(asDoc(fromLines(["a"], rel, { languageId: "terraform" })), 0, ROOT)).toMatchObject({ ok: false });
    expect(fake.commands.executeCommand).not.toHaveBeenCalled();
    expect(fake.workspace.fs.stat).not.toHaveBeenCalled();
  });

  it("a huge file or one with binary content is refused", async () => {
    const doc = fromLines(["a = 1"], "big.py", { languageId: "python" });
    fake.workspace.fs.stat.mockResolvedValue(stat(FileType.File, 2 * 1_048_576 + 1));
    expect(await extractAt(asDoc(doc), 0, ROOT)).toEqual({ ok: false, raison: "tropGros" });
    expect(doc.reads + doc.texts).toBe(0);
    fake.workspace.fs.stat.mockResolvedValue(stat());
    expect(await extractAt(asDoc(fromLines(["a\0b"], "x.py", { languageId: "python" })), 0, ROOT)).toEqual({ ok: false, raison: "genere" });
  });

  const TF = ["# network", "", 'provider "aws" {', '  region     = "eu-west-3"', '  secret_key = "abcdef"', "}", 'resource "aws_s3_bucket" "logs" {', '  bucket = "demo-logs"', "  tags = {", '    Name = "logs"', "  }", "}", "",
    'variable "db_password" {', "  type = string", '  default = "hunter"', "}"];

  it("Terraform without any symbol provider, opened as plain text: the block of the line, its secrets masked", async () => {
    __commands({ "vscode.executeDocumentSymbolProvider": () => undefined });
    const doc = fromLines(TF, "infra/main.tf", { languageId: "plaintext" });
    const r = await extractAt(asDoc(doc), 6, ROOT);
    if (!r.ok) throw new Error("expected an extract");
    expect(r.extrait).toMatchObject({ langage: "terraform", cle: "infra/main.tf#anonyme@7", symbole: "", appels: [] });
    expect(r.extrait.numeros).toEqual(expect.arrayContaining([7, 8, 9, 10, 11, 12]));
    expect(r.extrait.empreinte).toBe(fingerprint(TF.slice(6, 12).join("\n")));
    expect(r.extrait.lignes.join("\n")).not.toMatch(/abcdef|hunter/);
    const v = await extractAt(asDoc(doc), 13, ROOT);
    expect(v.ok && v.extrait.lignes.join("\n")).not.toMatch(/hunter/);
    expect(validateExplain({ fenetre: "abcdefgh12", extrait: r.extrait, niveau: 1, zoom: "lignes" })).not.toBeNull();
  });

  it("Terraform symbols: a resource is one block, under its own name, without any call lookup", async () => {
    const asked: string[] = [];
    fake.commands.executeCommand.mockImplementation(async (name: string) => { asked.push(name); return name === "vscode.executeDocumentSymbolProvider"
      ? [sym('resource "aws_s3_bucket" "logs"', SymbolKind.Class, 6, 11, [sym("bucket", SymbolKind.Variable, 7, 7), sym("tags", SymbolKind.Variable, 8, 10)])] : undefined; });
    const r = await extractAt(asDoc(fromLines(TF, "infra/main.tf", { languageId: "terraform" })), 9, ROOT);
    expect(r.ok && r.extrait).toMatchObject({ symbole: 'resource "aws_s3_bucket" "logs"', cle: 'infra/main.tf#resource "aws_s3_bucket" "logs"' });
    expect(asked).toEqual(["vscode.executeDocumentSymbolProvider"]);
    expect(r.ok && validateExplain({ fenetre: "abcdefgh12", extrait: r.extrait, niveau: 1, zoom: "lignes" })).not.toBeNull();
  });

  it("a block inside a secret text opened far above is masked", async () => {
    const lines = ['password = """', ...Array.from({ length: 60 }, (_, i) => `word${i}`), '"""', "x = 1"];
    __commands({ "vscode.executeDocumentSymbolProvider": () => [] });
    const r = await extractAt(asDoc(fromLines(lines, "a.py", { languageId: "python" })), 40, ROOT);
    expect(r.ok && new Set(r.extrait.lignes)).toEqual(new Set([MASKED_LINE]));
  });

  it("a symlinked file or folder yields nothing", async () => {
    const doc = fromLines(["a", "b"], "src/link.ts");
    fake.workspace.fs.stat.mockResolvedValue(stat(FileType.File | FileType.SymbolicLink));
    expect(await extractAt(asDoc(doc), 0, ROOT)).toEqual({ ok: false, raison: "horsProjet" });
    fake.workspace.fs.stat.mockImplementation(async (u: { fsPath: string }) => stat(u.fsPath.endsWith("/src") ? FileType.Directory | FileType.SymbolicLink : FileType.File));
    expect(await extractAt(asDoc(doc), 0, ROOT)).toEqual({ ok: false, raison: "horsProjet" });
    fake.workspace.fs.stat.mockRejectedValue(new Error("gone"));
    expect(await extractAt(asDoc(doc), 0, ROOT)).toEqual({ ok: false, raison: "horsProjet" });
    expect(doc.reads + doc.texts).toBe(0);
  });

  it("a minified file proposes the source and never reads either", async () => {
    const doc = fromLines(["x".repeat(200_000)], "dist/app.min.js", { languageId: "javascript" });
    expect(await extractAt(asDoc(doc), 0, ROOT)).toEqual({ ok: false, raison: "genere", source: "src/app.js" });
    expect(doc.reads + doc.texts).toBe(0);
    expect(fake.workspace.fs.readFile).not.toHaveBeenCalled();
    expect(fake.workspace.fs.stat).toHaveBeenCalledWith(expect.objectContaining({ fsPath: `${ROOT_PATH}/src/app.js` }));
    // The source is offered only if it exists as a plain file (never a symlink).
    fake.workspace.fs.stat.mockImplementation(async (u: { fsPath: string }) => u.fsPath.endsWith("src/app.js") ? stat(FileType.File | FileType.SymbolicLink) : stat());
    expect(await extractAt(asDoc(doc), 0, ROOT)).toEqual({ ok: false, raison: "genere" });
    fake.workspace.fs.stat.mockImplementation(async (u: { fsPath: string }) => { if (u.fsPath.endsWith("src/app.js")) throw new Error("none"); return stat(); });
    expect(await extractAt(asDoc(doc), 0, ROOT)).toEqual({ ok: false, raison: "genere" });
  });

  it("a file minified by content is refused after reading at most the header", async () => {
    const doc = makeDoc(2, (n) => (n === 0 ? "var a=1;".repeat(25_000) : ""), "src/vendor.js", { languageId: "javascript" });
    __commands({ "vscode.executeDocumentSymbolProvider": () => [] });
    expect(await extractAt(asDoc(doc), 0, ROOT)).toEqual({ ok: false, raison: "genere" });
    expect(doc.reads).toBeLessThanOrEqual(50);
    expect(doc.texts).toBe(0);
  });

  it("a document outside the project folder is refused", async () => {
    for (const d of [
      fromLines(["a"], "Untitled-1", { scheme: "untitled" }),
      fromLines(["a"], "src/a.ts", { root: "/Users/moi/projets/autre" }),
      fromLines(["a"], "../site2/a.ts"),
    ]) {
      expect(await extractAt(asDoc(d), 0, ROOT)).toEqual({ ok: false, raison: "horsProjet" });
      expect(d.reads + d.texts).toBe(0);
    }
    expect(await extractAt(asDoc(fromLines(["a"], "a.ts", { root: "/" })), 0, { scheme: "file", fsPath: "/" } as unknown as vscode.Uri))
      .toEqual({ ok: false, raison: "horsProjet" });
  });

  it("an empty document gives vide", async () => {
    __commands({ "vscode.executeDocumentSymbolProvider": () => [] });
    expect(await extractAt(asDoc(fromLines([], "src/empty.ts")), 0, ROOT)).toEqual({ ok: false, raison: "vide" });
    expect(await extractAt(asDoc(fromLines(["", "   ", ""], "src/blank.ts")), 1, ROOT)).toEqual({ ok: false, raison: "vide" });
  });

  it("the extract text never exceeds EXTRACT_MAX_CHARS and each line is cut", async () => {
    const lines = Array.from({ length: 100 }, (_, i) => (i >= 60 && i < 85 ? `  ${"y".repeat(400)}` : `l${i}`));
    const doc = fromLines(lines, "src/wide.ts");
    __commands({ "vscode.executeDocumentSymbolProvider": () => [sym("wide", SymbolKind.Function, 60, 84)] });
    const r = await extractAt(asDoc(doc), 70, ROOT);
    if (!r.ok) throw new Error("expected an extract");
    expect(r.extrait.lignes.join("\n").length).toBeLessThanOrEqual(EXTRACT_MAX_CHARS);
    expect(validateExplain({ fenetre: "abcdefgh12", extrait: r.extrait, niveau: 1, zoom: "lignes" })).not.toBeNull();
  });

  it("a silent symbol or call provider never blocks the extract (3 s at most)", async () => {
    vi.useFakeTimers();
    try {
      const { doc, symbols } = smallFile();
      __commands({ "vscode.executeDocumentSymbolProvider": () => new Promise(() => {}) });
      const p = extractAt(asDoc(doc), 15, ROOT);
      await vi.advanceTimersByTimeAsync(3_000);
      const r = await p;
      if (!r.ok) throw new Error("expected an extract");
      expect(r.extrait.cle.startsWith("src/app.ts#anonyme@")).toBe(true);
      __commands({ "vscode.executeDocumentSymbolProvider": () => symbols, "vscode.prepareCallHierarchy": () => new Promise(() => {}) });
      fake.workspace.getWorkspaceFolder.mockReturnValue({ uri: ROOT });
      const q = extractAt(asDoc(doc), 15, ROOT);
      await vi.advanceTimersByTimeAsync(3_000);
      const r2 = await q;
      if (!r2.ok) throw new Error("expected an extract");
      expect(r2.extrait).toMatchObject({ cle: "src/app.ts#App/run", appels: [] });
    } finally { vi.useRealTimers(); }
  });

  it("a window starting inside a private key block is masked", async () => {
    const lines = Array.from({ length: 60 }, (_, i) => `  k${i}x;`);
    lines[0] = "function keys() {";
    lines[1] = "  const pem = `-----BEGIN RSA PRIVATE " + "KEY-----";
    lines[51] = "-----END RSA PRIVATE " + "KEY-----`;";
    lines[59] = "}";
    const doc = fromLines(lines, "src/keys.ts");
    __commands({ "vscode.executeDocumentSymbolProvider": () => [sym("keys", SymbolKind.Function, 0, 59)] });
    const r = await extractAt(asDoc(doc), 40, ROOT);
    if (!r.ok) throw new Error("expected an extract");
    const e = r.extrait;
    expect(e.numeros[0]).toBe(1);
    e.numeros.forEach((n, i) => { if (n >= 2 && n <= 52) expect(e.lignes[i]).toBe(MASKED_LINE); });
    expect(e.lignes.slice(1).every((l) => l === MASKED_LINE)).toBe(true);
  });

  it("a window inside a private key whose BEGIN holds an invisible character is masked", async () => {
    for (const mark of ["\u200b", "\u034f", "\ufe0f", "\u{E0041}"]) {
      const lines = Array.from({ length: 60 }, (_, i) => `  k${i}x;`);
      lines[0] = "function keys() {";
      lines[1] = `  const pem = \`-----BEGIN${mark} RSA PRIVATE ${""}KEY-----`;
      lines[51] = "-----END RSA PRIVATE " + "KEY-----`;";
      lines[59] = "}";
      const doc = fromLines(lines, "src/keys.ts");
      __commands({ "vscode.executeDocumentSymbolProvider": () => [sym("keys", SymbolKind.Function, 0, 59)] });
      const r = await extractAt(asDoc(doc), 40, ROOT);
      if (!r.ok) throw new Error("expected an extract");
      expect(r.extrait.lignes.slice(1).every((l) => l === MASKED_LINE)).toBe(true);
    }
  });

  it("outgoing calls fill appels", async () => {
    const { doc, symbols } = smallFile();
    const item = { name: "run", uri: doc.uri };
    __commands({
      "vscode.executeDocumentSymbolProvider": () => symbols,
      "vscode.prepareCallHierarchy": () => [item],
      "vscode.provideOutgoingCalls": (i: unknown) => (i === item ? [{ to: { name: "save", uri: { scheme: "file", fsPath: `${ROOT_PATH}/src/db.ts` } }, fromRanges: [] }] : []),
    });
    fake.workspace.getWorkspaceFolder.mockReturnValue({ uri: ROOT });
    const r = await extractAt(asDoc(doc), 15, ROOT);
    if (!r.ok) throw new Error("expected an extract");
    expect(r.extrait.appels).toEqual(["save"]);
  });
});

describe("readRoadmapFiles", () => {
  const bytes = (s: string) => new TextEncoder().encode(s);

  it("a line over 2000 characters is masked whole, secret or not", async () => {
    const prose = (n: number) => "the plan grows step by step. ".repeat(Math.ceil(n / 29)).slice(0, n);
    const secret = `${prose(2_500)} "api_key": "sk_${""}live_abcdefghijklmnopqrstuvwx" ${prose(440)}`;
    const harmless = prose(3_000);
    fake.workspace.fs.readFile.mockResolvedValue(bytes(`# Notes\n${secret}\n${harmless}\nfin`));
    const out = await readRoadmapFiles(ROOT, ["docs/notes.md"]);
    expect(out).toEqual([{ chemin: "docs/notes.md", texte: `# Notes\n${MASKED_LINE}\n${MASKED_LINE}\nfin` }]);
  });

  it("a private key whose BEGIN sits past 2000 characters, or holds an invisible character, is masked to its END", async () => {
    const body = "MIIEowIBAAKCAQEA\nq1w2e3r4t5y6\nz9x8c7v6b5n4\n-----END RSA PRIVATE " + "KEY-----\nfin";
    const late = `${"the plan grows step by step. ".repeat(80).slice(0, 2_100)}-----BEGIN RSA PRIVATE ${""}KEY-----${"x".repeat(369)}`;
    const masked = Array(5).fill(MASKED_LINE).join("\n");
    fake.workspace.fs.readFile.mockResolvedValue(bytes(`${late}\n${body}`));
    expect(await readRoadmapFiles(ROOT, ["README.md"])).toEqual([{ chemin: "README.md", texte: `${masked}\nfin` }]);
    for (const mark of ["\u200b", "\u034f", "\ufe0f", "\u{E0041}"]) {
      fake.workspace.fs.readFile.mockResolvedValue(bytes(`-----BEGIN${mark} RSA PRIVATE ${""}KEY-----\n${body}`));
      expect(await readRoadmapFiles(ROOT, ["README.md"])).toEqual([{ chemin: "README.md", texte: `${masked}\nfin` }]);
    }
  });

  it("invisible, bidi and tag characters are stripped from roadmap text", async () => {
    fake.workspace.fs.readFile.mockResolvedValue(bytes("hello\u{E0041}\u{E0042}\u200b wor\u202eld\ufe0f\u0007\tend"));
    expect(await readRoadmapFiles(ROOT, ["README.md"])).toEqual([{ chemin: "README.md", texte: "hello world\tend" }]);
  });

  it("no pattern reads nothing and touches no disk", async () => {
    expect(await readRoadmapFiles(ROOT, [])).toEqual([]);
    expect(fake.workspace.fs.stat).not.toHaveBeenCalled();
    expect(fake.workspace.fs.readFile).not.toHaveBeenCalled();
    expect(fake.workspace.fs.readDirectory).not.toHaveBeenCalled();
  });

  it("reads a small listed file and masks secret lines", async () => {
    fake.workspace.fs.readFile.mockResolvedValue(bytes("# Site\nAPI_KEY=sk_" + "live_abcdefghijklmnop\nfin"));
    expect(await readRoadmapFiles(ROOT, ["README.md"])).toEqual([{ chemin: "README.md", texte: `# Site\n${MASKED_LINE}\nfin` }]);
  });

  it("a long file is cut to ROADMAP_FILE_MAX_LINES lines and ROADMAP_FILE_MAX_CHARS characters, never skipped", async () => {
    fake.workspace.fs.stat.mockResolvedValue(stat(FileType.File, 20_000));
    fake.workspace.fs.readFile.mockResolvedValue(bytes(Array.from({ length: 300 }, (_, i) => `ligne ${i}`).join("\n")));
    const [many] = await readRoadmapFiles(ROOT, ["README.md"]);
    expect(many.texte.split("\n")).toHaveLength(ROADMAP_FILE_MAX_LINES);
    expect(many.texte.startsWith("ligne 0\nligne 1\n")).toBe(true);
    // wide lines: whole lines up to the character bound, a secret line still masked
    const wide = ["API_KEY=sk_" + "live_abcdefghijklmnop", ...Array.from({ length: 60 }, (_, i) => `${i} ${"x".repeat(150)}`)].join("\n");
    fake.workspace.fs.readFile.mockResolvedValue(bytes(wide));
    const [cut] = await readRoadmapFiles(ROOT, ["README.md"]);
    expect(cut.texte.length).toBeLessThanOrEqual(ROADMAP_FILE_MAX_CHARS);
    expect(cut.texte.split("\n")[0]).toBe(MASKED_LINE);
    expect(cut.texte.split("\n").length).toBeGreaterThan(20);
    expect(cut.texte).not.toContain("sk_live");
    // three-byte characters: the protocol's byte bound holds too
    fake.workspace.fs.readFile.mockResolvedValue(bytes(Array.from({ length: 80 }, () => "€".repeat(60)).join("\n")));
    const [euros] = await readRoadmapFiles(ROOT, ["README.md"]);
    expect(new TextEncoder().encode(euros.texte).length).toBeLessThanOrEqual(ROADMAP_FILE_MAX_BYTES);
  });

  it("a file too big to read safely is skipped without being read", async () => {
    fake.workspace.fs.stat.mockResolvedValue(stat(FileType.File, 2_000_000));
    expect(await readRoadmapFiles(ROOT, ["README.md"])).toEqual([]);
    expect(fake.workspace.fs.readFile).not.toHaveBeenCalled();
  });

  it("a git-ignored file is skipped without being read", async () => {
    fake.workspace.fs.readFile.mockResolvedValue(bytes("ok"));
    const ignored = vi.fn(async (rel: string) => rel === "README.md");
    expect(await readRoadmapFiles(ROOT, ["README.md", "NOTES.md"], ignored)).toEqual([{ chemin: "NOTES.md", texte: "ok" }]);
    expect(fake.workspace.fs.readFile).toHaveBeenCalledTimes(1);
  });

  it("a symlink (to /etc/passwd) or a sensitive pattern is skipped", async () => {
    fake.workspace.fs.stat.mockResolvedValue(stat(FileType.File | FileType.SymbolicLink));
    fake.workspace.fs.readFile.mockResolvedValue(bytes("root:x:0:0"));
    expect(await readRoadmapFiles(ROOT, ["README.md"])).toEqual([]);
    fake.workspace.fs.stat.mockResolvedValue(stat());
    expect(await readRoadmapFiles(ROOT, [".env", "../x.md", "/etc/passwd", "secrets/a.md"])).toEqual([]);
    expect(fake.workspace.fs.readFile).not.toHaveBeenCalled();
  });

  it("expands a star within one folder, skipping links, at most ROADMAP_FILES_MAX files", async () => {
    fake.workspace.fs.readDirectory.mockResolvedValue([
      ...Array.from({ length: 8 }, (_, i) => [`n${i}.md`, FileType.File]),
      ["link.md", FileType.File | FileType.SymbolicLink], ["sub", FileType.Directory], ["x.txt", FileType.File],
    ]);
    fake.workspace.fs.readFile.mockResolvedValue(bytes("ok"));
    const out = await readRoadmapFiles(ROOT, ["docs/*.md"]);
    expect(out.map((f) => f.chemin)).toEqual(["docs/n0.md", "docs/n1.md", "docs/n2.md", "docs/n3.md", "docs/n4.md"]);
    expect(fake.workspace.fs.readFile).not.toHaveBeenCalledWith(expect.objectContaining({ fsPath: expect.stringContaining("link.md") }));
  });
});

describe("entryFiles (T19)", () => {
  it("names at most ROADMAP_FILES_MAX usual entry files at the root, in the list's order, without reading any", async () => {
    fake.workspace.fs.readDirectory.mockResolvedValue([...ENTRY_FILES].reverse().map((n) => [n, FileType.File]));
    const out = await entryFiles(ROOT);
    expect(out).toEqual(ENTRY_FILES.slice(0, 5));
    expect(fake.workspace.fs.readFile).not.toHaveBeenCalled();
    expect(fake.workspace.fs.stat).not.toHaveBeenCalled();
  });

  it("nothing outside the list, no folder, no link, nothing outside a file project", async () => {
    fake.workspace.fs.readDirectory.mockResolvedValue([["notes.md", FileType.File], ["README.md", FileType.Directory],
      ["package.json", FileType.File | FileType.SymbolicLink], [".env", FileType.File], ["id_rsa", FileType.File]]);
    expect(await entryFiles(ROOT)).toEqual([]);
    expect(await entryFiles({ scheme: "vscode-remote", fsPath: ROOT_PATH } as unknown as vscode.Uri)).toEqual([]);
    fake.workspace.fs.readDirectory.mockRejectedValue(new Error("gone"));
    expect(await entryFiles(ROOT)).toEqual([]);
  });
});
