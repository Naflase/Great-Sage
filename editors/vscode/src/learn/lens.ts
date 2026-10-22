import * as vscode from "vscode";
import { t } from "../../../../app/core/i18n.js";
import { extractAt, type ExtractResult } from "./extract.js";
import { command, relativeTo } from "./symbols.js";

/** Languages the « Explain » link is offered in. */
const LANGUAGES = new Set(["javascript", "javascriptreact", "typescript", "typescriptreact"]);
const FUNCTION_KINDS = new Set<number>([vscode.SymbolKind.Function, vscode.SymbolKind.Method, vscode.SymbolKind.Constructor]);
/** Symbols walked in one document before giving up. */
const WALK_MAX = 5_000;
/** At most this many links in a document. */
const LENSES_MAX = 500;
const DEPTH_MAX = 16;

/** The 0-based first lines of the function-like symbols of `raw` (a DocumentSymbol tree or a flat list), in order. */
function functionLines(raw: unknown): number[] {
  const out: number[] = [];
  let left = WALK_MAX;
  const walk = (items: unknown, depth: number): void => {
    if (!Array.isArray(items) || depth > DEPTH_MAX) return;
    for (const item of items) {
      if (left-- <= 0 || out.length >= LENSES_MAX) return;
      if (!item || typeof item !== "object") continue;
      const r = item as { kind?: unknown; range?: { start?: { line?: unknown } }; location?: { range?: { start?: { line?: unknown } } }; children?: unknown };
      const line = (r.range ?? r.location?.range)?.start?.line;
      if (typeof r.kind === "number" && FUNCTION_KINDS.has(r.kind) && Number.isSafeInteger(line) && (line as number) >= 0) out.push(line as number);
      walk(r.children, depth + 1);
    }
  };
  walk(raw, 0);
  return [...new Set(out)].sort((a, b) => a - b);
}

/**
 * One « Explain with the Sage » link above each JS/TS function of an open file of the project.
 * Nothing when the learn mode is not `apprendre`, for a file that may not be explained, or outside `file:`.
 * Only the symbol list is read: no line of the document, no block computation.
 */
export class ExplainLens implements vscode.CodeLensProvider {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeCodeLenses: vscode.Event<void> = this.changed.event;

  constructor(private readonly active: () => boolean) {}

  /** The learn mode changed: the editor asks for the links again. */
  refresh(): void { this.changed.fire(); }

  dispose(): void { this.changed.dispose(); }

  async provideCodeLenses(doc: vscode.TextDocument): Promise<vscode.CodeLens[]> {
    try {
      if (!this.active() || doc.uri.scheme !== "file" || !LANGUAGES.has(doc.languageId)) return [];
      const root = vscode.workspace.getWorkspaceFolder(doc.uri)?.uri;
      if (!root || root.scheme !== "file" || relativeTo(root.fsPath, doc.uri.fsPath) === null) return [];
      const lines = functionLines(await command("vscode.executeDocumentSymbolProvider", doc.uri));
      const title = t("learn.lens");
      return lines.map((line) => new vscode.CodeLens(new vscode.Range(line, 0, line, 0), { title, command: "grandSage.explainAt", arguments: [doc.uri, line] }));
    } catch { return []; }
  }
}

/**
 * `grandSage.explainAt`: the bounded extract around `line` (0-based). A cursor outside any function gives the
 * indented block around it (T11), never the whole file. Nothing is logged: the extract holds the absolute project folder.
 */
export async function explainAt(doc: vscode.TextDocument, line: number, root: vscode.Uri): Promise<ExtractResult> {
  try { return await extractAt(doc, line, root); } catch { return { ok: false, raison: "vide" }; }
}
