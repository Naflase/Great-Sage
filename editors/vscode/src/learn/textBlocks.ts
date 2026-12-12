import type { Span } from "../../../../app/core/learnExtract.js";

const CLOSER = /^(?:[}\])]|end\b|fi\b|done\b|esac\b|EOF\b|<\/)/;
const COMMENT = /^\s*(?:#(?!include|define)|\/\/|\/\*|\*|--|<!--|$)/;
const IMPORT = /^\s*(?:(?:import|from|use|using|#include|package|require(?:_once)?)\b|\)|$)/;
const MIN_LINES = 3;

/**
 * The top-level blocks of a text whose language has no symbol provider (Terraform without its extension…): a line that is
 * not indented starts one, after a blank line or after the closing line of the block before. Blocks of comments or imports
 * only are left out. `lines` is already bounded by the caller; one pass. Ranks are 0-based and inclusive.
 */
export function textBlocks(lines: readonly string[]): Span[] {
  const out: Span[] = [];
  let start = -1, last = -1;
  const close = (): void => {
    if (start < 0) return;
    const body = lines.slice(start, last + 1);
    if (body.length >= MIN_LINES && !body.every((l) => COMMENT.test(l)) && !body.every((l) => IMPORT.test(l))) out.push({ start, end: last });
    start = -1;
  };
  lines.forEach((line, n) => {
    if (!line.trim()) return;
    const top = !/^\s/.test(line), closer = CLOSER.test(line);
    const fresh = n === 0 || !lines[n - 1].trim() || (last >= 0 && CLOSER.test(lines[last]));
    if (top && !closer && (start < 0 || fresh)) { close(); start = n; }
    last = n;
  });
  close();
  return out;
}
