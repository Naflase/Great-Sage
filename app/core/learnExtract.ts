import { createHash } from "node:crypto";
import { isSensitivePath, safeRelPath } from "./beatRules.js";
import { MASKED_LINE, maskedByContext, secretLine, visible } from "./learnMask.js";
import { EXTRACT_MAX_CHARS, EXTRACT_MAX_LINES, EXTRACT_MIN_LINES, GENERATED_AVG_CHARS, GENERATED_LINE_CHARS, LINE_MAX_CHARS } from "./learnTypes.js";

export interface Span { start: number; end: number }
export { MASKED_LINE, maskSecretLines } from "./learnMask.js";

const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));

const int = (n: number, fallback: number) => (Number.isInteger(n) ? n : Number.isFinite(n) ? Math.trunc(n) : fallback);

export function windowAround(totalIn: number, symbolIn: Span, focusIn: number | null): { span: Span; avant: number; apres: number; signature: number | null } {
  const total = int(totalIn, 0);
  if (total <= 0) return { span: { start: 0, end: -1 }, avant: 0, apres: 0, signature: null };
  const focus = focusIn === null || !Number.isFinite(focusIn) ? null : int(focusIn, 0);
  const start = clamp(int(symbolIn.start, 0), 0, total - 1);
  const end = clamp(int(symbolIn.end, total - 1), start, total - 1);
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
  const at = clamp(int(cursor, 0), 0, lines.length - 1);
  const indent = (line: string) => (line.match(/^[\t ]*/)?.[0] ?? "").replace(/\t/g, "    ").length;
  const level = indent(lines[at]);
  if (level > 0) {
    let start = at;
    while (start > 0 && (!lines[start - 1].trim() || indent(lines[start - 1]) >= level)) start--;
    if (start > 0) start--;
    let end = at;
    while (end + 1 < lines.length && (!lines[end + 1].trim() || indent(lines[end + 1]) >= level)) end++;
    if (end + 1 < lines.length && indent(lines[end + 1]) === indent(lines[start])) end++;
    if (end - start + 1 <= EXTRACT_MAX_LINES) return { start, end };
    // Bloc trop long : on borne autour du curseur pour que les compteurs avant/apres restent cohérents.
    const first = clamp(at - Math.floor(EXTRACT_MAX_LINES / 2), start, end - EXTRACT_MAX_LINES + 1);
    return { start: first, end: first + EXTRACT_MAX_LINES - 1 };
  }
  const count = Math.min(lines.length, EXTRACT_MAX_LINES);
  const start = clamp(at - Math.floor(count / 2), 0, lines.length - count);
  return { start, end: start + count - 1 };
}

export function boundLines(lines: readonly string[]): string[] {
  let remaining = EXTRACT_MAX_CHARS;
  const total = Math.min(lines.length, EXTRACT_MAX_LINES);
  // Le contexte (clé privée, heredoc…) est suivi sur toutes les lignes reçues ; seules celles qui sortent sont analysées une à une.
  const context = maskedByContext(lines);
  return lines.slice(0, EXTRACT_MAX_LINES).map((line, i) => {
    const safe = context[i] || secretLine(line) ? MASKED_LINE : visible(line);
    // Réserver les séparateurs et au moins un marqueur complet par ligne restante.
    const reserved = (total - i - 1) * (MASKED_LINE.length + 1);
    let bounded = safe.slice(0, Math.min(LINE_MAX_CHARS, remaining - reserved));
    if (/[\ud800-\udbff]$/.test(bounded)) bounded = bounded.slice(0, -1);
    remaining -= bounded.length + 1;
    return bounded;
  });
}

export function looksGenerated(relPath: string, firstLines: readonly string[], longestLine: number): boolean {
  const header = firstLines.slice(0, 50);
  const longest = Math.max(longestLine, ...header.map(line => line.length));
  if (/(^|\/)(dist|build|out|node_modules)\/|\.min\.|\.bundle\.|\.map(?:$|\/)/i.test(relPath) || longest > GENERATED_LINE_CHARS) return true;
  if (header.slice(0, 5).some(line => /@generated|do not edit|ne pas modifier/i.test(line))) return true;
  return header.length > 0 && header.reduce((sum, line) => sum + line.length, 0) / header.length > GENERATED_AVG_CHARS;
}

export function sourceCandidate(relPath: string): string | null {
  if (/\.min\./i.test(relPath)) return relPath.replace(/\.min\./i, ".");
  if (/(^|\/)(dist|build|out)\//i.test(relPath)) return relPath.replace(/(^|\/)(dist|build|out)\//i, "$1src/");
  return null;
}

const trimEnd = (line: string) => {
  let end = line.length;
  while (end > 0 && (line.charCodeAt(end - 1) === 32 || line.charCodeAt(end - 1) === 9)) end--;
  return line.slice(0, end);
};

export function fingerprint(text: string): string {
  return createHash("sha256").update(text.replace(/\r\n?/g, "\n").split("\n").map(trimEnd).join("\n")).digest("hex").slice(0, 16);
}

export function symbolKey(relPath: string, containers: readonly string[], name: string | null, anonRank: number): string {
  return `${relPath}#${[...containers, name || `anonyme@${anonRank}`].join("/")}`;
}

export function canExplain(relPath: string): boolean {
  return safeRelPath(relPath) && !isSensitivePath(relPath);
}
