import { isAbsolute, relative, sep } from "node:path";
import * as vscode from "vscode";
import { safeProject } from "../../../../app/core/beatRules.js";
import {
  blockAround, boundLines, canExplain, fingerprint, looksGenerated, MASKED_LINE, sourceCandidate, symbolKey, windowAround, type Span,
} from "../../../../app/core/learnExtract.js";
import { editorLanguage } from "../../../../app/core/learnLanguages.js";
import { maskedByContext, PEM_BEGIN, PEM_END, SCAN_MAX_CHARS } from "../../../../app/core/learnMask.js";
import { matchesPattern, validateOrder } from "../../../../app/core/learnProtocol.js";
import {
  EXTRACT_MAX_LINES, GENERATED_LINE_CHARS, ROADMAP_FILE_MAX_BYTES, ROADMAP_FILE_MAX_CHARS, ROADMAP_FILE_MAX_LINES, ROADMAP_FILES_MAX, TRAJET_MAX,
  type Extract,
} from "../../../../app/core/learnTypes.js";
import { outgoing, symbolAt } from "./symbols.js";
import { textBlocks } from "./textBlocks.js";

export type ExtractResult =
  | { ok: true; extrait: Extract }
  | { ok: false; raison: "sensible" | "langage" | "tropGros" | "genere" | "vide" | "horsProjet"; source?: string };

/** Lines read to detect a generated file (D4), on top of the extract window itself. */
const HEADER_LINES = 50;
const KEY_MAX = 512;
const DEPTH_MAX = 32;
/** A bigger file is not source code someone wrote: refused before a line is read. */
const FILE_MAX_BYTES = 2 * 1_048_576;
/** Lines read around the extract to know what it stands in (a private key, a heredoc…). They never leave the editor. */
const CONTEXT_LINES = 400;
const PATTERNS_MAX = 20;
const DIR_ENTRIES_MAX = 500;
const CANDIDATES_MAX = 50;
/** Control (except tab), format (bidi, zero-width, tags), grapheme joiner and variation selectors. */
const INVISIBLE = /(?!\t)[\p{Cc}\p{Cf}\u034f\u180e\ufe00-\ufe0f\u{e0000}-\u{e007f}\u{e0100}-\u{e01ef}]/gu;

/**
 * For each line of `lines`, whether it belongs to a private-key block (scanned from the first line).
 * Markers are searched on the whole line (linear regexes) once invisible characters are stripped,
 * so neither a long line nor a zero-width character inside `BEGIN … PRIVATE KEY` hides a key.
 */
function pemLines(lines: readonly string[]): boolean[] {
  let inPem = false;
  return lines.map((raw) => {
    const l = raw.replace(INVISIBLE, "");
    if (inPem) { if (PEM_END.test(l)) inPem = false; return true; }
    if (PEM_BEGIN.test(l)) { inPem = !PEM_END.test(l); return true; }
    return false;
  });
}

const isLink = (type: unknown) => typeof type === "number" && (type & vscode.FileType.SymbolicLink) !== 0;
const isFile = (type: unknown) => typeof type === "number" && (type & vscode.FileType.File) !== 0;
const isDir = (type: unknown) => typeof type === "number" && (type & vscode.FileType.Directory) !== 0;

/** The path of `fsPath` inside `root`, "outside" when it leaves it, "unsafe" when it may not be explained. */
function relPath(root: string, fsPath: string): string | "outside" | "unsafe" {
  if (!isAbsolute(fsPath)) return "outside";
  const rel = relative(root, fsPath).split(sep).join("/");
  if (!rel || isAbsolute(rel) || rel === ".." || rel.startsWith("../")) return "outside";
  return canExplain(rel) ? rel : "unsafe";
}

/**
 * The stat of `rel` when it exists as a regular file reached without any symbolic link under `root`
 * (so its real path stays inside the project folder); null otherwise. Metadata only, nothing is read.
 */
async function plainFile(root: vscode.Uri, rel: string): Promise<vscode.FileStat | null> {
  const parts = rel.split("/");
  if (parts.length > DEPTH_MAX) return null;
  try {
    let st: vscode.FileStat | undefined;
    for (let i = 0; i < parts.length; i++) {
      st = await vscode.workspace.fs.stat(vscode.Uri.joinPath(root, ...parts.slice(0, i + 1)));
      if (!st || isLink(st.type)) return null;
    }
    return st && isFile(st.type) ? st : null;
  } catch { return null; }
}

/** D4: the source of a generated file, offered only when it is explainable and exists as a plain file. Never read. */
async function sourceOf(root: vscode.Uri, rel: string): Promise<string | undefined> {
  let candidate = sourceCandidate(rel);
  for (let i = 0; candidate && i < 2 && looksGenerated(candidate, [], 0); i++) candidate = sourceCandidate(candidate);
  if (!candidate || candidate === rel || !canExplain(candidate) || looksGenerated(candidate, [], 0)) return undefined;
  return (await plainFile(root, candidate)) ? candidate : undefined;
}

const range = (span: Span, offset = 0): number[] => {
  const out: number[] = [];
  for (let i = span.start; i <= span.end; i++) out.push(i + offset);
  return out;
};

/**
 * D3: the bounded, filtered extract around `line` (0-based) of the open document, only for a file of the closed list
 * (learnLanguages.ts), judged by its name and language id before anything is read. Reads only from the TextDocument:
 * at most HEADER_LINES + EXTRACT_MAX_LINES lines through lineAt, plus through getText the block and CONTEXT_LINES around
 * it, for its fingerprint and its masking (never sent). Nothing is logged.
 */
export async function extractAt(doc: vscode.TextDocument, line: number, root: vscode.Uri): Promise<ExtractResult> {
  if (doc.uri.scheme !== "file" || root.scheme !== "file" || !safeProject(root.fsPath)) return { ok: false, raison: "horsProjet" };
  const rel = relPath(root.fsPath, doc.uri.fsPath);
  if (rel === "outside") return { ok: false, raison: "horsProjet" };
  if (rel === "unsafe") return { ok: false, raison: "sensible" };
  const langage = editorLanguage(rel, doc.languageId);
  if (!langage) return { ok: false, raison: "langage" };
  const st = await plainFile(root, rel);
  if (!st) return { ok: false, raison: "horsProjet" };
  if (st.size > FILE_MAX_BYTES) return { ok: false, raison: "tropGros" };
  const generated = async (): Promise<ExtractResult> => {
    const source = await sourceOf(root, rel);
    return source ? { ok: false, raison: "genere", source } : { ok: false, raison: "genere" };
  };
  if (looksGenerated(rel, [], 0)) return generated();

  const total = doc.lineCount;
  if (!Number.isSafeInteger(total) || total <= 0) return { ok: false, raison: "vide" };
  const read = new Map<number, string>();
  let longest = 0;
  const lineText = (n: number): string => {
    let text = read.get(n);
    if (text === undefined) {
      text = doc.lineAt(n).text;
      read.set(n, text);
      longest = Math.max(longest, text.length);
    }
    return text;
  };
  const header: string[] = [];
  for (let i = 0; i < Math.min(HEADER_LINES, total); i++) header.push(lineText(i));
  if (looksGenerated(rel, header, longest) || header.some((l) => l.includes("\0"))) return generated();

  const at = Math.max(0, Math.min(total - 1, Number.isFinite(line) ? Math.trunc(line) : 0));
  const symbol = await symbolAt(doc, at);
  /** Lines `from`..`to` in one read, kept to this function. */
  const textOf = (from: number, to: number) => doc.getText(new vscode.Range(from, 0, to, Number.MAX_SAFE_INTEGER)).replace(/\r\n?/g, "\n").split("\n");
  let span: Span, around: string[], first: number;
  if (symbol) {
    span = { start: Math.min(symbol.range.start, total - 1), end: Math.min(symbol.range.end, total - 1) };
    first = Math.max(0, span.start - CONTEXT_LINES);
    around = textOf(first, Math.min(total - 1, span.end + EXTRACT_MAX_LINES));
  } else {
    // No symbol: the block of text the line stands in, else the indented lines around it.
    first = Math.max(0, at - CONTEXT_LINES);
    around = textOf(first, Math.min(total - 1, at + CONTEXT_LINES));
    const here = textBlocks(around).find((b) => at - first >= b.start && at - first <= b.end);
    const size = here ? here.end - here.start + 1 : 0;
    if (here && (size <= EXTRACT_MAX_LINES || at - first === here.start)) {
      span = { start: here.start + first, end: Math.min(here.end, here.start + EXTRACT_MAX_LINES - 1) + first };
    } else {
      const from = Math.max(0, Math.min(at - Math.floor(EXTRACT_MAX_LINES / 2), total - EXTRACT_MAX_LINES));
      const slice = around.slice(from - first, from - first + EXTRACT_MAX_LINES);
      const block = blockAround(slice, at - from);
      if (block.end < block.start) return { ok: false, raison: "vide" };
      span = { start: block.start + from, end: block.end + from };
    }
  }
  const w = windowAround(total, span, at);
  const indices = w.signature === null ? range(w.span) : [w.signature, ...range(w.span)];
  const symbolText = around.slice(span.start - first, span.end - first + 1).join("\n");
  const rank = symbol ? symbol.anonRank : span.start + 1;
  let cle = symbolKey(rel, symbol?.containers ?? [], symbol?.name ?? null, rank);
  if (cle.length > KEY_MAX) cle = symbolKey(rel, [], symbol?.name ?? null, rank);
  if (cle.length > KEY_MAX) return { ok: false, raison: "horsProjet" };

  const raw = indices.map(lineText);
  if (longest > GENERATED_LINE_CHARS) return generated();
  if (raw.every((l) => !l.trim())) return { ok: false, raison: "vide" };
  // A window that starts inside a private key or a secret text: the state comes from the lines above it.
  const hidden = maskedByContext(around);
  const lignes = boundLines(raw).map((l, i) => (hidden[indices[i] - first] ? MASKED_LINE : l));
  const appels = symbol ? [...new Set((await outgoing(doc, symbol)).map((c) => c.nom))].slice(0, TRAJET_MAX) : [];
  const numeros = indices.map((i) => i + 1);
  return {
    ok: true,
    extrait: {
      projet: root.fsPath, fichier: rel, langage, cle,
      empreinte: fingerprint(symbolText), symbole: symbol?.name ?? "", debut: numeros[0], numeros, lignes,
      replieesAvant: w.avant, replieesApres: w.apres, appels,
    },
  };
}

/** Secret-looking lines (same rules as the extract) and private-key blocks are masked. */
function maskText(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const pem = pemLines(lines);
  return lines.map((l, i) => {
    if (pem[i] || l.length > SCAN_MAX_CHARS) return MASKED_LINE;
    const clean = l.replace(INVISIBLE, "");
    return boundLines([l])[0] === MASKED_LINE || boundLines([clean])[0] === MASKED_LINE ? MASKED_LINE : clean;
  }).join("\n");
}

const segmentMatches = (name: string, seg: string) =>
  new RegExp(`^${seg.split("*").map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*")}$`).test(name);

/** The relative paths a pattern may name: a literal path, or `*` expanded one folder at a time (links skipped). */
async function expand(root: vscode.Uri, pattern: string): Promise<string[]> {
  const segments = pattern.split("/");
  if (segments.length > DEPTH_MAX) return [];
  let paths: string[][] = [[]];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i], last = i === segments.length - 1;
    const next: string[][] = [];
    for (const p of paths) {
      if (!seg.includes("*")) { next.push([...p, seg]); continue; }
      let entries: unknown;
      try { entries = await vscode.workspace.fs.readDirectory(p.length ? vscode.Uri.joinPath(root, ...p) : root); } catch { continue; }
      if (!Array.isArray(entries)) continue;
      const names = entries.slice(0, DIR_ENTRIES_MAX)
        .filter((e): e is [string, number] => Array.isArray(e) && typeof e[0] === "string" && !isLink(e[1]) && (last ? isFile(e[1]) : isDir(e[1])))
        .map((e) => e[0]).filter((name) => segmentMatches(name, seg)).sort();
      for (const name of names) next.push([...p, name]);
    }
    paths = next.slice(0, CANDIDATES_MAX);
  }
  return paths.map((p) => p.join("/"));
}

const utf8Bytes = (s: string) => new TextEncoder().encode(s).length;
/** A roadmap file bigger than this is not read at all (it is cut to ROADMAP_FILE_MAX_CHARS once read). */
const ROADMAP_READ_MAX_BYTES = 1_048_576;

/** The first lines of `text`, masked, kept whole while they fit ROADMAP_FILE_MAX_LINES / _CHARS and the protocol's bytes. */
function roadmapText(text: string): string {
  const masked = maskText(text.replace(/\r\n?/g, "\n").split("\n", ROADMAP_FILE_MAX_LINES).join("\n")).split("\n");
  const out: string[] = [];
  let chars = 0, bytes = 0;
  for (const line of masked) {
    const sep = out.length ? 1 : 0;
    const c = line.length + sep, b = utf8Bytes(line) + sep;
    if (chars + c > ROADMAP_FILE_MAX_CHARS || bytes + b > ROADMAP_FILE_MAX_BYTES) break;
    out.push(line);
    chars += c;
    bytes += b;
  }
  return out.join("\n");
}

/** T19: the usual entry files a roadmap may start from, by priority (looked up at the project root only). */
export const ENTRY_FILES: readonly string[] = [
  "README.md", "README", "README.rst", "README.txt", "package.json", "pyproject.toml", "Cargo.toml", "go.mod", "pom.xml",
  "build.gradle", "build.gradle.kts", "composer.json", "Gemfile", "requirements.txt", "setup.py", "deno.json", "pubspec.yaml",
  "mix.exs", "CMakeLists.txt", "Makefile",
];

/**
 * T19: the names of the usual entry files present at the project root (one folder listing, case-insensitive, real files
 * only, never a link), at most ROADMAP_FILES_MAX. Nothing is read: a file is read only after the user says yes to it.
 */
export async function entryFiles(root: vscode.Uri): Promise<string[]> {
  if (root.scheme !== "file" || !safeProject(root.fsPath)) return [];
  let entries: unknown;
  try { entries = await vscode.workspace.fs.readDirectory(root); } catch { return []; }
  if (!Array.isArray(entries)) return [];
  const byName = new Map<string, string>();
  for (const e of entries.slice(0, DIR_ENTRIES_MAX)) {
    if (Array.isArray(e) && typeof e[0] === "string" && isFile(e[1]) && !isLink(e[1])) byName.set(e[0].toLowerCase(), e[0]);
  }
  return ENTRY_FILES.map((c) => byName.get(c.toLowerCase()))
    .filter((n): n is string => n !== undefined && canExplain(n) && validateOrder({ type: "feuille", fichiers: [n] }) !== null)
    .slice(0, ROADMAP_FILES_MAX);
}

/**
 * The roadmap files (D7): only the patterns received, at most ROADMAP_FILES_MAX files, each cut to its first
 * ROADMAP_FILE_MAX_LINES lines and ROADMAP_FILE_MAX_CHARS characters, never through a symbolic link, never a file that
 * may not be explained nor one `ignored` says git ignores. No pattern: nothing is touched on disk.
 */
export async function readRoadmapFiles(root: vscode.Uri, patterns: readonly string[],
  ignored: (rel: string) => Promise<boolean> = async () => false): Promise<{ chemin: string; texte: string }[]> {
  const out: { chemin: string; texte: string }[] = [];
  if (!Array.isArray(patterns) || patterns.length === 0) return out;
  if (root.scheme !== "file" || !safeProject(root.fsPath)) return out;
  const seen = new Set<string>();
  for (const pattern of patterns.slice(0, PATTERNS_MAX)) {
    if (typeof pattern !== "string" || out.length >= ROADMAP_FILES_MAX) continue;
    // matchesPattern refuses absolute, `..` and empty segments before any disk access.
    if (!matchesPattern(pattern.replace(/\*/g, "x"), pattern)) continue;
    for (const rel of await expand(root, pattern)) {
      if (out.length >= ROADMAP_FILES_MAX) break;
      if (seen.has(rel) || !matchesPattern(rel, pattern) || !canExplain(rel)) continue;
      seen.add(rel);
      try {
        if (await ignored(rel)) continue;
        const st = await plainFile(root, rel);
        if (!st || !(st.size >= 0 && st.size <= ROADMAP_READ_MAX_BYTES)) continue;
        const data = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(root, ...rel.split("/")));
        if (!(data instanceof Uint8Array) || data.byteLength > ROADMAP_READ_MAX_BYTES) continue;
        const texte = roadmapText(new TextDecoder("utf-8", { fatal: true }).decode(data));
        out.push({ chemin: rel, texte });
      } catch { /* unreadable or not UTF-8: skipped */ }
    }
  }
  return out;
}
