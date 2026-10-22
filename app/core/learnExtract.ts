import { createHash } from "node:crypto";
import { isSensitivePath, safeRelPath } from "./beatRules.js";
import { looksSecret } from "./learning.js";
import { EXTRACT_MAX_CHARS, EXTRACT_MAX_LINES, EXTRACT_MIN_LINES, GENERATED_AVG_CHARS, GENERATED_LINE_CHARS, LINE_MAX_CHARS } from "./learnTypes.js";

export interface Span { start: number; end: number }
export const MASKED_LINE = "[masked]";

const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));

export function windowAround(total: number, symbol: Span, focus: number | null): { span: Span; avant: number; apres: number; signature: number | null } {
  if (total <= 0) return { span: { start: 0, end: -1 }, avant: 0, apres: 0, signature: null };
  const start = clamp(symbol.start, 0, total - 1);
  const end = clamp(symbol.end, start, total - 1);
  const size = end - start + 1;
  if (size <= EXTRACT_MAX_LINES) {
    const count = Math.min(total, Math.max(size, EXTRACT_MIN_LINES));
    const first = clamp(start - Math.floor((count - size) / 2), 0, total - count);
    return { span: { start: first, end: first + count - 1 }, avant: 0, apres: 0, signature: null };
  }
  // La signature est séparée : les indices permettent de reconstruire les vrais numéros de ligne.
  const count = EXTRACT_MAX_LINES - 1;
  const first = clamp((focus ?? start) - Math.floor(count / 2), start + 1, end - count + 1);
  return { span: { start: first, end: first + count - 1 }, avant: first - start - 1, apres: end - first - count + 1, signature: start };
}

export function blockAround(lines: readonly string[], cursor: number): Span {
  if (!lines.length) return { start: 0, end: -1 };
  const at = clamp(cursor, 0, lines.length - 1);
  const indent = (line: string) => (line.match(/^[\t ]*/)?.[0] ?? "").replace(/\t/g, "    ").length;
  const level = indent(lines[at]);
  if (level > 0) {
    let start = at;
    while (start > 0 && (!lines[start - 1].trim() || indent(lines[start - 1]) >= level)) start--;
    if (start > 0) start--;
    let end = at;
    while (end + 1 < lines.length && (!lines[end + 1].trim() || indent(lines[end + 1]) >= level)) end++;
    if (end + 1 < lines.length && indent(lines[end + 1]) === indent(lines[start])) end++;
    return { start, end };
  }
  const count = Math.min(lines.length, EXTRACT_MAX_LINES);
  const start = clamp(at - Math.floor(count / 2), 0, lines.length - count);
  return { start, end: start + count - 1 };
}

export function boundLines(lines: readonly string[]): string[] {
  let remaining = EXTRACT_MAX_CHARS;
  return lines.slice(0, EXTRACT_MAX_LINES).map((line, i) => {
    const clean = line.replace(/[\u0000-\u0008\u000a-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060\u2066-\u2069\ufeff]/g, "");
    const safe = looksSecret(line) || looksSecret(clean) ? MASKED_LINE : clean;
    // Réserver les séparateurs et au moins un marqueur complet par ligne restante.
    const reserved = (Math.min(lines.length, EXTRACT_MAX_LINES) - i - 1) * (MASKED_LINE.length + 1);
    const bounded = safe.slice(0, Math.min(LINE_MAX_CHARS, remaining - reserved));
    remaining -= bounded.length + 1;
    return bounded;
  });
}

export function looksGenerated(relPath: string, firstLines: readonly string[], longestLine: number): boolean {
  if (/(^|\/)(dist|build|out|node_modules)\/|\.min\.|\.bundle\.|\.map(?:$|\/)/i.test(relPath) || longestLine > GENERATED_LINE_CHARS) return true;
  const header = firstLines.slice(0, 50);
  if (header.slice(0, 5).some(line => /@generated|do not edit|ne pas modifier/i.test(line))) return true;
  return header.length > 0 && header.reduce((sum, line) => sum + line.length, 0) / header.length > GENERATED_AVG_CHARS;
}

export function sourceCandidate(relPath: string): string | null {
  if (/\.min\./i.test(relPath)) return relPath.replace(/\.min\./i, ".");
  if (/(^|\/)(dist|build|out)\//.test(relPath)) return relPath.replace(/(^|\/)(dist|build|out)\//, "$1src/");
  return null;
}

export function fingerprint(text: string): string {
  return createHash("sha256").update(text.replace(/\r\n?/g, "\n").split("\n").map(line => line.replace(/[\t ]+$/g, "")).join("\n")).digest("hex").slice(0, 16);
}

export function symbolKey(relPath: string, containers: readonly string[], name: string | null, anonRank: number): string {
  return `${relPath}#${[...containers, name || `anonyme@${anonRank}`].join("/")}`;
}

export function canExplain(relPath: string): boolean {
  return safeRelPath(relPath) && !isSensitivePath(relPath);
}
