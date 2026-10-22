import * as vscode from "vscode";
import { fingerprint, type Span } from "../../../../app/core/learnExtract.js";
import { SAGE_CSS_VARS } from "../../../../app/core/learnTheme.js";
import { symbolNamed } from "./symbols.js";

const KEY_MAX = 512;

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
  private queue: Promise<void> = Promise.resolve();
  private done = false;

  constructor(editor: vscode.TextEditor) {
    this.editor = editor;
    const doc = editor.document;
    this.listeners.push(
      vscode.workspace.onDidChangeTextDocument((e) => (e.document === doc ? this.check() : undefined)),
      vscode.workspace.onDidCloseTextDocument((d) => { if (d === doc) { this.clear(); this.editor = undefined; } }),
    );
  }

  /** Lines (0-based, inclusive) proposed for the explanation. */
  range(lines: Span): void {
    if (!Number.isSafeInteger(lines?.start) || !Number.isSafeInteger(lines?.end) || lines.start < 0 || lines.end < lines.start) return;
    this.proposed = { start: lines.start, end: lines.end };
    this.draw();
  }

  /** `ligne` is the 1-based rank of the animation's line in the extract; the real line is `numeros[ligne - 1]` (1-based). */
  step(numeros: readonly number[], ligne: number): void {
    const real = Array.isArray(numeros) && Number.isInteger(ligne) && ligne >= 1 ? numeros[ligne - 1] : undefined;
    if (!Number.isSafeInteger(real) || (real as number) < 1) return;
    this.current = (real as number) - 1;
    this.draw();
  }

  /** Follows the function named by `key` (`file#containers/name`): a changed fingerprint stops the light, once. */
  follow(key: string, empreinte: string): void {
    const name = typeof key === "string" && key.length <= KEY_MAX ? key.slice(key.indexOf("#") + 1) : "";
    this.key = name && key.includes("#") ? name : "";
    this.expected = typeof empreinte === "string" ? empreinte : "";
    this.base = null;
    this.shift = 0;
    this.check();
  }

  /** Resolves when the checks started so far are done. */
  settled(): Promise<void> { return this.queue; }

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

  private check(): Promise<void> {
    if (this.key === null) return this.queue;
    const key = this.key;
    this.queue = this.queue.then(async () => {
      const editor = this.editor;
      if (this.done || this.key !== key || !editor) return;
      let found: Awaited<ReturnType<typeof symbolNamed>> = null;
      let same = false;
      try {
        found = key ? await symbolNamed(editor.document, key) : null;
        if (found) {
          const text = editor.document.getText(new vscode.Range(found.range.start, 0, found.range.end, Number.MAX_SAFE_INTEGER));
          same = fingerprint(text) === this.expected;
        }
      } catch { found = null; }
      if (this.done || this.key !== key || !this.editor) return;
      if (!found || !same) {
        this.clear();
        this.emitter.fire();
        return;
      }
      if (this.base === null) this.base = found.range.start;
      const shift = found.range.start - this.base;
      if (shift !== this.shift) { this.shift = shift; this.draw(); }
    }).catch(() => undefined);
    return this.queue;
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
