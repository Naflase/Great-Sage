import * as vscode from "vscode";
import { t } from "../../../../app/core/i18n.js";
import { looksGenerated } from "../../../../app/core/learnExtract.js";
import { editorLanguage } from "../../../../app/core/learnLanguages.js";
import { EXTRACT_MIN_LINES } from "../../../../app/core/learnTypes.js";
import { extractAt, type ExtractResult } from "./extract.js";
import { relativeTo, worthySymbols, type FoundSymbol } from "./symbols.js";
import { textBlocks } from "./textBlocks.js";

/** At most this many links in a document, and this many on blocks that are not functions. */
const LENSES_MAX = 500;
const BLOCKS_MAX = 60;
/** Without symbols: lines read, characters kept of each, and time spent. */
const TEXT_LINES_MAX = 2_000;
const TEXT_LINE_CHARS = 200;
const TEXT_MS = 50;
/** A language server may still be starting: the links are asked again once, this long after an answer without symbols. */
export const LATE_MS = 5_000;

/**
 * The 0-based lines that get a link. Every named function. Of the other blocks: not the one whose first inner link is on
 * the very next line (a namespace around a class), and small neighbours share a link every EXTRACT_MIN_LINES lines, since
 * an explanation shows at least that many. A short unnamed callback gets none: the function around it has one.
 */
export function linkLines(symbols: readonly Pick<FoundSymbol, "name" | "range" | "fn">[]): number[] {
  const sorted = [...symbols].sort((a, b) => a.range.start - b.range.start || b.range.end - a.range.end)
    .filter((s) => !(s.fn && s.name === null && s.range.end - s.range.start + 1 < EXTRACT_MIN_LINES));
  const out: number[] = [];
  let blocks = 0;
  sorted.forEach((s, i) => {
    const { start, end } = s.range, prev = out.at(-1) ?? -Infinity;
    if (out.length >= LENSES_MAX || start === prev) return;
    if (!s.fn) {
      const inner = sorted[i + 1];
      if (blocks >= BLOCKS_MAX || (inner && inner.range.start === start + 1 && inner.range.end <= end)) return;
      if (end - start + 1 < EXTRACT_MIN_LINES / 2 && start - prev < EXTRACT_MIN_LINES) return;
      blocks++;
    }
    out.push(start);
  });
  return out;
}

/** The first lines of the document, read within a time budget. */
function firstLines(doc: vscode.TextDocument): string[] {
  const out: string[] = [], until = Date.now() + TEXT_MS;
  for (let n = 0; n < Math.min(doc.lineCount, TEXT_LINES_MAX) && (n % 100 !== 0 || Date.now() <= until); n++) out.push(doc.lineAt(n).text.slice(0, TEXT_LINE_CHARS));
  return out;
}

/**
 * The « Explain with the Sage » links above the code of an open file of the project, in the languages of the closed list
 * (learnLanguages.ts) only. Nothing when `active` says no for its folder, or for a file that may not be explained.
 * The symbols of the editor decide; without any, the top-level blocks of the text; at worst one link on the first line.
 */
export class ExplainLens implements vscode.CodeLensProvider {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeCodeLenses: vscode.Event<void> = this.changed.event;
  private readonly late = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly active: (folder: string) => boolean, private readonly ignored: (folder: string, rel: string) => Promise<boolean> = async () => false) {}

  /** The learn mode changed: the editor asks for the links again. */
  refresh(): void { this.changed.fire(); }

  dispose(): void { clearTimeout(this.timer); this.changed.dispose(); }

  async provideCodeLenses(doc: vscode.TextDocument): Promise<vscode.CodeLens[]> {
    try {
      if (doc.uri.scheme !== "file") return [];
      const root = vscode.workspace.getWorkspaceFolder(doc.uri)?.uri;
      if (!root || root.scheme !== "file" || !this.active(root.fsPath)) return [];
      const rel = relativeTo(root.fsPath, doc.uri.fsPath);
      if (rel === null || !editorLanguage(rel, doc.languageId) || looksGenerated(rel, [], 0) || await this.ignored(root.fsPath, rel)) return [];
      const symbols = await worthySymbols(doc);
      let lines = linkLines(symbols);
      if (!lines.length) {
        this.askAgain(doc.uri.fsPath);
        const text = firstLines(doc);
        lines = linkLines(textBlocks(text).map((range) => ({ name: "", range, fn: false })));
        const first = text.findIndex((l) => l.trim() !== "");
        if (!lines.length && first >= 0) lines = [first];
      }
      const title = t("learn.lens");
      return lines.map((line) => new vscode.CodeLens(new vscode.Range(line, 0, line, 0), { title, command: "grandSage.explainAt", arguments: [doc.uri, line] }));
    } catch { return []; }
  }

  private askAgain(file: string): void {
    if (this.late.has(file)) return;
    this.late.add(file);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.refresh(), LATE_MS);
  }
}

/**
 * `grandSage.explainAt`: the bounded extract around `line` (0-based). A cursor outside any block gives the
 * indented lines around it (T11), never the whole file. Nothing is logged: the extract holds the absolute project folder.
 */
export async function explainAt(doc: vscode.TextDocument, line: number, root: vscode.Uri): Promise<ExtractResult> {
  try { return await extractAt(doc, line, root); } catch { return { ok: false, raison: "vide" }; }
}
