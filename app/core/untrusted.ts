// Trust boundary for text the Sage does not control: the front app's name, its window title,
// rule keys read from settings.json and notion tags returned by Claude.
// Guarantee: every non-null result is NFC, bounded in length and free of control, bidi,
// zero-width and line-separator characters; app names carry no path separator; rule keys
// and notions use a closed alphabet and never name an Object.prototype member. No function
// throws, whatever it receives. Results are only ever compared, never interpreted.

export interface CleanFront { name: string; title: string | null; steamGame: boolean }
export interface Notion { nom: string; difficulte: 1 | 2 | 3 }

const INVISIBLE = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u2028-\u202E\u2066-\u2069\uFEFF]/gu;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const RULE_KEY = /^[\p{L}\p{N} .+&'\u2019-]{1,60}$/u;
const NOTION = /^\p{L}[\p{L}\p{M}' -]{1,31}$/u;
const NAME_MAX = 80;
const TITLE_MAX = 300;
const NOTIONS_MAX = 3;

/** Strips invisible characters, normalises to NFC and trims; reads at most `max * 8` code units. */
function tidy(raw: unknown, max: number): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.slice(0, max * 8).replace(LONE_SURROGATE, "").replace(INVISIBLE, "").normalize("NFC").trim();
  return s === "" ? null : s;
}

const codePoints = (s: string): string[] => Array.from(s);
const inherited = (s: string): boolean => s in Object.prototype;

export function cleanAppName(raw: unknown): string | null {
  const s = tidy(raw, NAME_MAX);
  if (s === null || codePoints(s).length > NAME_MAX || /[/:]/.test(s) || /^\.+$/.test(s)) return null;
  return s;
}

export function cleanTitle(raw: unknown): string | null {
  const s = tidy(raw, TITLE_MAX);
  if (s === null) return null;
  const points = codePoints(s);
  return points.length > TITLE_MAX ? points.slice(0, TITLE_MAX).join("") : s;
}

export function cleanRuleKey(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.slice(0, 480).normalize("NFC").trim();
  if (!RULE_KEY.test(s)) return null;
  const key = s.toLowerCase().normalize("NFC");
  return inherited(key) ? null : key;
}

export function cleanNotion(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.slice(0, 256).normalize("NFC").toLowerCase().normalize("NFC").trim().replace(/ +/g, " ");
  if (!NOTION.test(s) || s.split(" ").length > 3 || inherited(s)) return null;
  return s;
}

export function cleanNotions(raw: unknown): Notion[] {
  const out: Notion[] = [];
  try {
    if (!Array.isArray(raw)) return out;
    for (const item of raw) {
      if (out.length === NOTIONS_MAX) break;
      try {
        if (typeof item !== "object" || item === null) continue;
        const { nom: rawNom, difficulte } = item as Record<string, unknown>;
        const nom = cleanNotion(rawNom);
        if (nom === null || (difficulte !== 1 && difficulte !== 2 && difficulte !== 3)) continue;
        if (!out.some((n) => n.nom === nom)) out.push({ nom, difficulte });
      } catch { /* a hostile entry is skipped */ }
    }
  } catch { /* a hostile array yields what was already kept */ }
  return out;
}
