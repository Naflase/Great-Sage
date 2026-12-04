// Spoken phrases « <words> <free text> » matched in linear time.
//
// The plain form `^<words>\s+(.+?)[\s.!]*$` backtracks over every way of sharing a run of spaces
// between the words, the free text and the end: cubic on a long run of spaces (CodeQL
// js/polynomial-redos). These builders match exactly the same strings with exactly the same
// groups, without that choice:
// - the spaces before the free text are taken whole (`\s*(?=\S)`), so the text starts on its first
//   visible character;
// - the plain form gave one space back to the text only when nothing visible was left for it; that
//   case is kept, behind a lookahead that checks it in one pass: the text is then the last space
//   that `.` can match (never a line break);
// - the text ends on its last visible character (`.*[^\s.!]`, `.*?\S`), so it never competes with
//   the spaces after it.
// Heads and rests are regex sources, written `/…/.source` (case-insensitive). A head ends with the
// mandatory spaces, if any, before the text: `\s+(.+?)` is written `\s` here, the optional spaces
// are added. Capture groups of the head keep their numbers; the free text is the next group.

const R = String.raw;

/** One space `.` can match: any white space but a line terminator. */
const SPACE = R`[^\S\n\r\u2028\u2029]`;

/** Optional spaces before a free text that runs to the end of the phrase. */
const GAP_TO_END = R`(?:\s*(?=\S)|(?=\s*$)\s*(?=${SPACE}))`;

/** Optional spaces before a free text followed by `\s+${rest}`. */
const gapBefore = (rest: string): string => R`(?:\s*(?=\S)|(?=\s+${rest})\s*(?=${SPACE}\s))`;

/** `^${head}\s*(.+?)[\s.!]*$`. */
export const phraseToEnd = (head: string): RegExp =>
  new RegExp(R`^${head}${GAP_TO_END}(.*[^\s.!]|.)[\s.!]*$`, "i");

/**
 * `^${head}\s*(?:<option>\s*)?(.+?)\s+${rest}`, where `rest` ends the phrase (`[\s.!]*$`) and each
 * option ends with its mandatory `\s`. `capture` keeps the options as a group, as the plain form did.
 */
export function phraseBefore(head: string, rest: string, options: string[] = [], capture = false): RegExp {
  const gap = gapBefore(rest);
  const option = options.length ? `(${capture ? "" : "?:"}${options.map((o) => o + gap).join("|")})?` : "";
  return new RegExp(R`^${head}${gap}${option}(${SPACE}|.*?\S)\s+${rest}`, "i");
}
