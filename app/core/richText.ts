/**
 * The light Markdown Claude puts in its answers, as plain pieces of text: bold, italic, `code`, titles, bullets, links.
 * Pure. Anything doubtful (src/**\/*.ts, 2 ** 3, __init__) stays as written.
 */
export interface Piece { text: string; style?: "strong" | "em" | "code" }

// code first: nothing is read inside it. A marker hugs its words and never touches a letter, a digit or a path outside.
const INLINE = new RegExp([
  "`([^`\\n]+)`",
  "(?<![\\w*/\\\\])\\*\\*(?![\\s*/])([^\\n]*?[^\\s*/\\\\])\\*\\*(?![\\w*/\\\\])",
  "(?<![\\w*/\\\\.])\\*(?![\\s*/.])([^*\\n]*[^\\s*/\\\\])\\*(?![\\w*/\\\\.])",
  "\\[([^\\[\\]\\n]+)\\]\\((?:https?:\\/\\/|mailto:)[^\\s()]+\\)",
].join("|"), "gu");

function inline(text: string, style?: Piece["style"]): Piece[] {
  const out: Piece[] = [];
  const add = (t: string, s = style) => { if (t) out.push(s ? { text: t, style: s } : { text: t }); };
  let at = 0;
  for (const m of text.matchAll(INLINE)) {
    add(text.slice(at, m.index));
    const [whole, code, strong, em, link] = m;
    if (code !== undefined) add(code, "code");
    else if (strong !== undefined) out.push(...inline(strong, "strong"));
    else if (em !== undefined) out.push(...inline(em, style ?? "em"));
    else if (link !== undefined) out.push(...inline(link, style)); // its words only: nothing here opens a page
    at = m.index + whole.length;
  }
  add(text.slice(at));
  return out;
}

export function richPieces(text: string): Piece[] {
  const out: Piece[] = [];
  text.split("\n").forEach((line, i) => {
    if (i) out.push({ text: "\n" });
    const title = /^ {0,3}#{1,6} +(.+?)(?: +#+)? *$/.exec(line);
    if (title) out.push(...inline(title[1]!, "strong"));
    else out.push(...inline(line.replace(/^(\s*)[*+-] +(?=\S)/, "$1• ")));
  });
  return out;
}

/** The words without their markers, for the voice. */
export const plainWords = (text: string): string => richPieces(text).map((p) => p.text).join("");
