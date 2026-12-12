import { isAbsolute, relative, sep } from "node:path";
import * as vscode from "vscode";
import { canExplain, type Span } from "../../../../app/core/learnExtract.js";
import { EXTRACT_MAX_LINES, TRAJET_MAX } from "../../../../app/core/learnTypes.js";
import { looksSecret } from "../../../../app/core/learning.js";
import { cleanShort } from "../../../../app/core/untrusted.js";

/**
 * A symbol of the open document worth an explanation: a function, or a block (class, Terraform resource, SQL statement…).
 * `range` is 0-based and inclusive; `at` is where its name starts; `fn` is true for a function, a method or a constructor.
 */
export interface FoundSymbol {
  name: string | null; containers: string[]; range: Span; anonRank: number; fn: boolean;
  at?: { line: number; character: number };
}

const NAME_MAX = 80;
const CONTAINERS_MAX = 8;
/** Symbols walked in one document before giving up (a provider could answer with a huge tree). */
const WALK_MAX = 5_000;
const FUNCTION_KINDS = new Set<number>([vscode.SymbolKind.Function, vscode.SymbolKind.Method, vscode.SymbolKind.Constructor]);
const TYPE_KINDS = new Set<number>([vscode.SymbolKind.Class, vscode.SymbolKind.Interface, vscode.SymbolKind.Enum, vscode.SymbolKind.Struct]);
/** A block shorter than this is not worth an explanation of its own (a function always is). */
const BLOCK_MIN_LINES = 3;
/** Names editors give to anonymous functions: `<function>`, `(anonymous)`, `map() callback`... */
const ANONYMOUS = /^(?:<[^>]*>|\(anonymous\)|anonymous|.*\bcallback)$/i;

/** A silent provider never blocks the extract: every editor command gives up after this delay. */
export const COMMAND_TIMEOUT_MS = 3_000;

/** `vscode.commands.executeCommand`, raced against a timer: undefined on timeout or error. */
export async function command(name: string, ...args: unknown[]): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(vscode.commands.executeCommand<unknown>(name, ...args)),
      new Promise<undefined>((resolve) => { timer = setTimeout(() => resolve(undefined), COMMAND_TIMEOUT_MS); }),
    ]);
  } catch { return undefined; } finally { if (timer !== undefined) clearTimeout(timer); }
}

interface Node { name: string; kind: number; range: Span; at: { line: number; character: number }; children: Node[]; container: string | null }

/** A symbol name is untrusted data: cleaned, bounded, without the key separators `/` and `#`. */
export function cleanSymbolName(v: unknown): string | null {
  const s = cleanShort(typeof v === "string" ? v.replace(/[/#]/g, "_") : v, NAME_MAX);
  return s && !looksSecret(s) ? s : null;
}

const lineOf = (p: unknown): number | null => {
  const line = (p as { line?: unknown } | null)?.line;
  return Number.isSafeInteger(line) && (line as number) >= 0 ? (line as number) : null;
};
const charOf = (p: unknown): number => {
  const c = (p as { character?: unknown } | null)?.character;
  return Number.isSafeInteger(c) && (c as number) >= 0 ? (c as number) : 0;
};

/** Reads DocumentSymbol trees and flat SymbolInformation lists alike; anything malformed is skipped. */
function toNodes(raw: unknown, budget: { left: number }): Node[] {
  if (!Array.isArray(raw)) return [];
  const out: Node[] = [];
  for (const item of raw) {
    if (budget.left-- <= 0) break;
    if (!item || typeof item !== "object") continue;
    const r = item as { name?: unknown; kind?: unknown; range?: { start?: unknown; end?: unknown }; selectionRange?: { start?: unknown };
      location?: { range?: { start?: unknown; end?: unknown } }; children?: unknown; containerName?: unknown };
    const range = r.range ?? r.location?.range;
    const start = lineOf(range?.start), end = lineOf(range?.end);
    if (start === null || end === null || end < start || typeof r.kind !== "number") continue;
    const sel = r.selectionRange?.start ?? range?.start;
    out.push({
      name: typeof r.name === "string" ? r.name : "", kind: r.kind, range: { start, end },
      at: { line: lineOf(sel) ?? start, character: charOf(sel) },
      children: toNodes(r.children, budget), container: typeof r.containerName === "string" ? r.containerName : null,
    });
  }
  return out;
}

async function documentSymbols(doc: vscode.TextDocument): Promise<Node[]> {
  try {
    const raw = await command("vscode.executeDocumentSymbolProvider", doc.uri);
    return toNodes(raw, { left: WALK_MAX });
  } catch { return []; }
}

/**
 * The symbols worth an explanation, whatever the language calls them, with their containers and their rank among unnamed
 * siblings (1-based). Every function counts. Another symbol counts when it is a block of several lines, outside any function
 * (a local variable never does) and not already inside a block short enough to be explained whole.
 */
function* worthy(nodes: Node[], containers: string[], inFunction = false, covered = false): Generator<FoundSymbol> {
  const sorted = [...nodes].sort((a, b) => a.range.start - b.range.start);
  const anonRanks = new Map<string, number>();
  for (const n of sorted) {
    const fn = FUNCTION_KINDS.has(n.kind);
    const size = n.range.end - n.range.start + 1;
    const keep = fn || (size >= BLOCK_MIN_LINES && !covered && (!inFunction || TYPE_KINDS.has(n.kind)));
    const anonymous = !n.name.trim() || ANONYMOUS.test(n.name.trim());
    const name = anonymous ? null : cleanSymbolName(n.name);
    const flat = n.container !== null ? (cleanSymbolName(n.container) ?? null) : null;
    const path = flat !== null && containers.length === 0 ? [flat] : containers;
    const group = path.join("/");
    let anonRank = 0;
    if (keep && name === null) {
      anonRank = (anonRanks.get(group) ?? 0) + 1;
      anonRanks.set(group, anonRank);
    }
    if (keep) yield { name, containers: path, range: n.range, anonRank, fn, at: n.at };
    const label = name ?? (anonymous && anonRank ? `anonyme@${anonRank}` : null);
    if (n.children.length && path.length < CONTAINERS_MAX) {
      yield* worthy(n.children, label ? [...path, label] : path, inFunction || fn, covered || (keep && !fn && size <= EXTRACT_MAX_LINES));
    }
  }
}

/** Every symbol of the document worth an explanation; empty without a provider. */
export async function worthySymbols(doc: vscode.TextDocument): Promise<FoundSymbol[]> {
  return [...worthy(await documentSymbols(doc), [])];
}

/** D3: the smallest function or block containing `line` (0-based); null without a provider. */
export async function symbolAt(doc: vscode.TextDocument, line: number): Promise<FoundSymbol | null> {
  let best: FoundSymbol | null = null;
  for (const s of await worthySymbols(doc)) {
    if (line < s.range.start || line > s.range.end) continue;
    if (!best || s.range.end - s.range.start < best.range.end - best.range.start) best = s;
  }
  return best;
}

/** The symbols called `name`, or `container/.../name` (several blocks may share a name): the full path first, else the name alone. */
export async function symbolsNamed(doc: vscode.TextDocument, name: string): Promise<FoundSymbol[]> {
  if (typeof name !== "string" || !name || name.length > 512) return [];
  const named = (await worthySymbols(doc)).filter((s) => s.name !== null);
  const exact = named.filter((s) => [...s.containers, s.name].join("/") === name);
  return exact.length ? exact : named.filter((s) => s.name === name).sort((a, b) => Number(b.fn) - Number(a.fn));
}

/** The symbol a roadmap step names. */
export async function symbolNamed(doc: vscode.TextDocument, name: string): Promise<FoundSymbol | null> {
  return (await symbolsNamed(doc, name))[0] ?? null;
}

/** A path relative to `root`, or null when it leaves it or may not be explained. */
export function relativeTo(root: string, fsPath: string): string | null {
  if (typeof root !== "string" || typeof fsPath !== "string" || !isAbsolute(root) || !isAbsolute(fsPath)) return null;
  const rel = relative(root, fsPath).split(sep).join("/");
  if (!rel || isAbsolute(rel) || rel === ".." || rel.startsWith("../")) return null;
  return canExplain(rel) ? rel : null;
}

interface CallItem { name?: unknown; uri?: { scheme?: unknown; fsPath?: unknown } }

async function outgoingOf(item: unknown): Promise<CallItem[]> {
  try {
    const calls = await command("vscode.provideOutgoingCalls", item);
    if (!Array.isArray(calls)) return [];
    return calls.slice(0, WALK_MAX).map((c) => (c && typeof c === "object" ? (c as { to?: CallItem }).to : undefined)).filter((t): t is CallItem => !!t && typeof t === "object");
  } catch { return []; }
}

/** D11: the functions this symbol calls, depth 2, at most TRAJET_MAX, names and safe relative files only. */
export async function outgoing(doc: vscode.TextDocument, s: FoundSymbol): Promise<{ nom: string; fichier: string }[]> {
  const out: { nom: string; fichier: string }[] = [];
  if (!s.fn) return out; // only functions call functions
  try {
    const root = vscode.workspace.getWorkspaceFolder(doc.uri)?.uri;
    if (!root || root.scheme !== "file") return out;
    const at = s.at ?? { line: s.range.start, character: 0 };
    const prepared = await command("vscode.prepareCallHierarchy", doc.uri, new vscode.Position(at.line, at.character));
    const first = Array.isArray(prepared) ? prepared[0] : undefined;
    if (!first) return out;
    const seen = new Set<string>();
    const keep = (to: CallItem): boolean => {
      if (out.length >= TRAJET_MAX || to.uri?.scheme !== "file" || typeof to.uri.fsPath !== "string") return false;
      const nom = cleanSymbolName(to.name);
      const fichier = relativeTo(root.fsPath, to.uri.fsPath);
      if (!nom || !fichier || seen.has(`${fichier}#${nom}`)) return false;
      seen.add(`${fichier}#${nom}`);
      out.push({ nom, fichier });
      return true;
    };
    const kept: CallItem[] = [];
    for (const to of await outgoingOf(first)) if (keep(to)) kept.push(to);
    for (const item of kept) {
      if (out.length >= TRAJET_MAX) break;
      for (const to of await outgoingOf(item)) keep(to);
    }
  } catch { /* no call hierarchy: no path */ }
  return out;
}
