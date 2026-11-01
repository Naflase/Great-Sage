import * as vscode from "vscode";
import { fingerprint, type Span } from "../../../../app/core/learnExtract.js";
import { EXTRACT_MAX_LINES } from "../../../../app/core/learnTypes.js";
import { SAGE_CSS_VARS } from "../../../../app/core/learnTheme.js";
import { command, relativeTo, symbolNamed } from "./symbols.js";

const KEY_MAX = 512;
/** Lines searched above and below the recorded start of a block that moved. */
const SHIFT_MAX = 200;
const WALK_MAX = 5_000;
/** The last segment of the key of an anonymous function or of an indentation block. */
const ANONYMOUS_KEY = /(?:^|\/)anonyme@(\d{1,9})$/;
const FUNCTION_KINDS = new Set<number>([vscode.SymbolKind.Function, vscode.SymbolKind.Method, vscode.SymbolKind.Constructor]);

/** Every function-like symbol range (0-based lines), anonymous ones included. */
function functionRanges(raw: unknown): Span[] {
  const out: Span[] = [];
  let left = WALK_MAX;
  const walk = (items: unknown, depth: number): void => {
    if (!Array.isArray(items) || depth > 16) return;
    for (const item of items) {
      if (left-- <= 0) return;
      if (!item || typeof item !== "object") continue;
      const r = item as { kind?: unknown; range?: { start?: { line?: unknown }; end?: { line?: unknown } }; location?: { range?: { start?: { line?: unknown }; end?: { line?: unknown } } }; children?: unknown };
      const range = r.range ?? r.location?.range;
      const start = range?.start?.line, end = range?.end?.line;
      if (typeof r.kind === "number" && FUNCTION_KINDS.has(r.kind) && Number.isSafeInteger(start) && Number.isSafeInteger(end) && (start as number) >= 0 && (end as number) >= (start as number)) {
        out.push({ start: start as number, end: end as number });
      }
      walk(r.children, depth + 1);
    }
  };
  walk(raw, 0);
  return out;
}

/** Colours of the three decorations, from the Sage palette. */
const PROPOSED = SAGE_CSS_VARS["--sage-cyan"];
const CURRENT = SAGE_CSS_VARS["--sage-orange"];

const withAlpha = (hex: string, alpha: string) => (/^#[0-9a-f]{6}$/i.test(hex) ? `${hex}${alpha}` : hex);

/**
 * Lights lines of an editor: the proposed range, then the line the animation is on. The function is followed by its key
 * and fingerprint (not by line numbers): lines added above shift the light, an edit of the function stops it.
 * Holds the editor only until `clear()`-on-close or `dispose()`.
 */
export class LineLight implements vscode.Disposable {
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onChanged: vscode.Event<void> = this.emitter.event;
  private editor: vscode.TextEditor | undefined;
  private readonly rangeType = vscode.window.createTextEditorDecorationType({
    backgroundColor: withAlpha(PROPOSED, "22"), overviewRulerColor: PROPOSED, overviewRulerLane: vscode.OverviewRulerLane.Right, isWholeLine: true,
  });
  private readonly stepType = vscode.window.createTextEditorDecorationType({
    backgroundColor: withAlpha(CURRENT, "44"), overviewRulerColor: CURRENT, overviewRulerLane: vscode.OverviewRulerLane.Center, isWholeLine: true,
  });
  private readonly listeners: vscode.Disposable[] = [];
  private proposed: Span | null = null;
  /** 0-based line the animation is on, as of the extract (before any shift). */
  private current: number | null = null;
  private key: string | null = null;
  private expected = "";
  private base: number | null = null;
  private shift = 0;
  private running: Promise<void> | null = null;
  private again = false;
  /** The followed text changed: nothing is lit again until the next follow(). */
  private stale = false;
  private done = false;

  constructor(editor: vscode.TextEditor) {
    this.editor = editor;
    const doc = editor.document;
    this.listeners.push(
      vscode.workspace.onDidChangeTextDocument((e) => (e.document === doc ? this.check() : undefined)),
      // On close: clear() without onChanged, the caller (T18) listens for the close itself.
      vscode.workspace.onDidCloseTextDocument((d) => { if (d === doc) { this.clear(); this.editor = undefined; } }),
    );
  }

  /** Lines (0-based, inclusive) proposed for the explanation. */
  range(lines: Span): void {
    if (this.stale || !Number.isSafeInteger(lines?.start) || !Number.isSafeInteger(lines?.end) || lines.start < 0 || lines.end < lines.start) return;
    this.proposed = { start: lines.start, end: lines.end };
    this.draw();
  }

  /** `ligne` is the 1-based rank of the animation's line in the extract; the real line is `numeros[ligne - 1]` (1-based). */
  step(numeros: readonly number[], ligne: number): void {
    if (this.stale) return;
    const real = Array.isArray(numeros) && Number.isInteger(ligne) && ligne >= 1 ? numeros[ligne - 1] : undefined;
    if (!Number.isSafeInteger(real) || (real as number) < 1) return;
    this.current = (real as number) - 1;
    this.draw();
  }

  /**
   * Follows the function or block named by `key` (`file#containers/name`, or `file#anonyme@N`): a changed fingerprint,
   * another file or a vanished target stops the light, once. `debut` is the 1-based line where the followed text
   * started when it was extracted (default: where it is found first); the light shifts relative to it.
   */
  follow(key: string, empreinte: string, debut?: number): void {
    const cut = typeof key === "string" && key.length <= KEY_MAX ? key.lastIndexOf("#") : -1;
    this.key = cut > 0 && cut < key.length - 1 ? key : "";
    this.expected = typeof empreinte === "string" ? empreinte : "";
    this.base = Number.isSafeInteger(debut) && (debut as number) >= 1 ? (debut as number) - 1 : null;
    this.shift = 0;
    this.stale = false;
    void this.check();
  }

  /** Resolves when the checks started so far are done. */
  settled(): Promise<void> { return this.running ?? Promise.resolve(); }

  clear(): void {
    this.proposed = null;
    this.current = null;
    this.key = null;
    this.base = null;
    this.shift = 0;
    this.paint([], []);
  }

  dispose(): void {
    this.done = true;
    this.clear();
    this.editor = undefined;
    for (const l of this.listeners.splice(0)) l.dispose();
    this.rangeType.dispose();
    this.stepType.dispose();
    this.emitter.dispose();
  }

  /** One check at a time: changes arriving meanwhile only ask for one more run, so the last state wins. */
  private check(): Promise<void> {
    if (this.key === null) return this.running ?? Promise.resolve();
    if (this.running) { this.again = true; return this.running; }
    this.running = (async () => {
      try {
        do {
          this.again = false;
          await this.checkOnce();
        } while (this.again && this.key !== null && !this.done);
      } catch { /* a failed check leaves the light as it was */ }
      this.running = null;
    })();
    return this.running;
  }

  private async checkOnce(): Promise<void> {
    const key = this.key;
    const editor = this.editor;
    if (this.done || key === null || !editor) return;
    let start: number | null = null;
    try { start = await this.locate(editor.document, key); } catch { start = null; }
    if (this.done || this.key !== key || !this.editor) return;
    if (start === null) {
      this.clear();
      this.stale = true;
      this.emitter.fire();
      return;
    }
    if (this.base === null) this.base = start;
    const shift = start - this.base;
    if (shift !== this.shift) { this.shift = shift; this.draw(); }
  }

  /** The 0-based first line of the followed text, or null when it is not the same file, or has changed or vanished. */
  private async locate(doc: vscode.TextDocument, key: string): Promise<number | null> {
    const cut = key.lastIndexOf("#");
    const root = vscode.workspace.getWorkspaceFolder(doc.uri)?.uri;
    if (!key || !root || doc.uri.scheme !== "file" || relativeTo(root.fsPath, doc.uri.fsPath) !== key.slice(0, cut)) return null;
    const name = key.slice(cut + 1);
    const textOf = (start: number, end: number) => doc.getText(new vscode.Range(start, 0, end, Number.MAX_SAFE_INTEGER));
    const matches = (start: number, end: number) => fingerprint(textOf(start, end)) === this.expected;
    const anonymous = ANONYMOUS_KEY.exec(name);
    if (!anonymous) {
      const found = await symbolNamed(doc, name);
      return found && matches(found.range.start, found.range.end) ? found.range.start : null;
    }
    // No name to look for: an anonymous function is found by its fingerprint, an indentation block around its recorded start.
    const hint = this.base ?? Math.max(0, Number(anonymous[1]) - 1);
    let best: number | null = null;
    for (const r of functionRanges(await command("vscode.executeDocumentSymbolProvider", doc.uri))) {
      if (matches(r.start, r.end) && (best === null || Math.abs(r.start - hint) < Math.abs(best - hint))) best = r.start;
    }
    if (best !== null) return best;
    const total = doc.lineCount;
    const block = Number(anonymous[1]) - 1;
    const origin = this.base ?? block;
    for (let d = 0; d <= SHIFT_MAX; d++) {
      for (const start of d === 0 ? [origin] : [origin + d, origin - d]) {
        if (start < 0 || start >= total) continue;
        for (let end = start; end < Math.min(total, start + EXTRACT_MAX_LINES); end++) if (matches(start, end)) return start;
      }
    }
    return null;
  }

  private draw(): void {
    const p = this.proposed ? [new vscode.Range(this.proposed.start + this.shift, 0, this.proposed.end + this.shift, 0)] : [];
    const c = this.current !== null ? [new vscode.Range(this.current + this.shift, 0, this.current + this.shift, 0)] : [];
    this.paint(p, c);
  }

  private paint(p: vscode.Range[], c: vscode.Range[]): void {
    const editor = this.editor;
    if (!editor) return;
    try {
      editor.setDecorations(this.rangeType, p);
      editor.setDecorations(this.stepType, c);
    } catch { /* the editor went away */ }
  }
}
