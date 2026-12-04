// Trust boundary for text the Sage does not control: the front app's name, its window title,
// rule keys read from settings.json, notion tags returned by Claude, the champion names and Riot IDs
// read from League's local Live Client Data API, and the item and rune names read from the League
// client (LCU).
// Guarantee: every non-null result is NFC, bounded in length and holds no control (Cc),
// format (Cf: bidi, zero-width, word joiner, soft hyphen...), line/paragraph separator or
// grapheme joiner character; app names carry no path separator; rule keys and notions are
// checked on their final (lowercased) form against a closed alphabet and never name an
// Object.prototype member. An input over its budget is rejected whole, never judged on a
// prefix; titles and task text are cut, never validated. No function throws.
// Results are only ever compared, never interpreted.

import { NOTION_ID_MAX } from "./learnTypes.js";

export interface CleanFront { name: string; title: string | null; steamGame: boolean }
export interface Notion { nom: string; difficulte: 1 | 2 | 3 }

const INVISIBLE = /[\p{Cc}\p{Cf}\u2028\u2029\u034F]/gu;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const RULE_KEY = /^[\p{L}\p{N} .+&'\u2019-]{1,60}$/u;
const NOTION = /^\p{L}[\p{L}\p{M}' -]{1,31}$/u;
// Combining marks that draw nothing: grapheme joiner, variation selectors, Mongolian selectors.
const SILENT_MARK = /[\u034F\u180B-\u180F\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/u;
const NAME_MAX = 80;
const TITLE_MAX = 300;
export const TASK_TEXT_MAX = 120;
export const CITY_MAX = 40;
export const TOPICS_MAX = 3;
export const TOPIC_MAX = 30;
const RULE_KEY_MAX = 60;
const NOTION_MAX = 32;
const NOTIONS_MAX = 3;
const NOTIONS_READ = 16;
const CHAMPION = /^[\p{L}\p{M}\p{N} .'\u2019&-]+$/u;
const CHAMPION_MAX = 30;
// To confirm (T19): the client's names. fr_fr puts U+00A0 before « : », a shard name is 42 characters,
// an item name holds a comma.
const GAME_NAME = /^[\p{L}\p{M}\p{N} .,'\u2019&:()+%-]+$/u;
const GAME_NAME_MAX = 48;
const FRENCH_SPACE = /[\u00A0\u202F]/g;
const RIOT_NAME_MAX = 16;
const RIOT_TAG = /^[\p{L}\p{N}]{1,5}$/u;
const REFUSED = /[\p{Cc}\p{Cf}\u2028\u2029]/u;
/** Raw code units accepted per allowed character (room for NFD and stripped characters). */
const BUDGET = 4;

/** Removes invisible characters and lone surrogates, normalises to NFC and trims. */
function tidy(s: string): string {
  return s.replace(LONE_SURROGATE, "").replace(INVISIBLE, "").normalize("NFC").trim();
}

/** A text's length in characters (code points), as the cleaners count it. */
export const textLength = (s: string): number => Array.from(s).length;
const length = textLength;
const inherited = (s: string): boolean => s in Object.prototype;

export function cleanAppName(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > NAME_MAX * BUDGET) return null;
  const s = tidy(raw);
  if (s === "" || length(s) > NAME_MAX || /[/:]/.test(s) || /^\.+$/.test(s)) return null;
  return s;
}

/** A title is cut for size, never validated: it is only compared with substrings. */
export function cleanTitle(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = tidy(raw.slice(0, TITLE_MAX * 8));
  if (s === "") return null;
  const points = Array.from(s);
  return points.length > TITLE_MAX ? points.slice(0, TITLE_MAX).join("") : s;
}

/** Short text stays data: same sanitising as titles, then cut to `max` code points. */
export function cleanShort(v: unknown, max: number): string | null {
  if (typeof v !== "string" || !(max >= 1)) return null;
  const s = Array.from(tidy(v.slice(0, max * 8))).slice(0, max).join("").trim();
  return s === "" ? null : s;
}

export const SUITE_MAX = 120;
export const RELECTURE_MAX = 3;
export const RELECTURE_ITEM_MAX = 140;

/**
 * `s.replace(/<[^>]*>/g, "")` in one pass: each `<` up to the next `>` goes; once no `>` is left,
 * nothing more can close. The regex retried every `<` against the rest of the text: quadratic on
 * a long run of `<` (CodeQL js/polynomial-redos).
 */
function stripTags(s: string): string {
  let out = "";
  let from = 0;
  for (let open = s.indexOf("<"); open !== -1; open = s.indexOf("<", from)) {
    const close = s.indexOf(">", open + 1);
    if (close === -1) break;
    out += s.slice(from, open);
    from = close + 1;
  }
  return out + s.slice(from);
}

/** Text returned by Claude that may be shown or re-sent: tags removed, invisible characters stripped, cut to `max`. */
export function cleanLine(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  return cleanShort(stripTags(v), max);
}

/** At most RELECTURE_MAX clean items of at most RELECTURE_ITEM_MAX characters; anything else yields []. */
export function cleanRelecture(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (let i = 0; i < Math.min(raw.length, RELECTURE_MAX * 4) && out.length < RELECTURE_MAX; i++) {
    const s = cleanLine(raw[i], RELECTURE_ITEM_MAX);
    if (s) out.push(s);
  }
  return out;
}

/** Task text stays data: strip invisible characters, then cut without splitting a code point. */
export function cleanTaskText(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = Array.from(tidy(v)).slice(0, TASK_TEXT_MAX).join("").trim();
  return s === "" ? null : s;
}

/** Cities and topics use closed alphabets: reject controls rather than repairing them. */
export function cleanCity(v: unknown): string | null {
  if (typeof v !== "string" || v.length > CITY_MAX * BUDGET) return null;
  const s = v.normalize("NFC").trim();
  return !/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(v) && length(s) <= CITY_MAX && /^[\p{L}\p{M} '\u2019-]+$/u.test(s)
    && /\p{L}/u.test(s) && !SILENT_MARK.test(s) ? s : null;
}

export function cleanTopic(v: unknown): string | null {
  if (typeof v !== "string" || v.length > TOPIC_MAX * BUDGET) return null;
  const s = v.normalize("NFC").trim();
  return !/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(v) && length(s) <= TOPIC_MAX
    && /^[\p{L}\p{M}\p{N} -]+$/u.test(s) && /[\p{L}\p{N}]/u.test(s) && !SILENT_MARK.test(s) ? s : null;
}

export function cleanRuleKey(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > RULE_KEY_MAX * BUDGET) return null;
  const key = raw.normalize("NFC").trim().toLowerCase().normalize("NFC");
  return RULE_KEY.test(key) && /[\p{L}\p{N}]/u.test(key) && !inherited(key) ? key : null;
}

export function cleanNotion(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > NOTION_MAX * BUDGET) return null;
  const s = raw.normalize("NFC").toLowerCase().normalize("NFC").trim().replace(/ +/g, " ");
  if (!NOTION.test(s) || SILENT_MARK.test(s) || s.split(" ").length > 3 || inherited(s)) return null;
  return s;
}

/** Reads at most NOTIONS_READ entries and keeps at most NOTIONS_MAX distinct valid tags (first wins). */
export function cleanNotions(raw: unknown): Notion[] {
  const out: Notion[] = [];
  try {
    if (!Array.isArray(raw)) return out;
    const read = Math.min(raw.length, NOTIONS_READ);
    for (let i = 0; i < read && out.length < NOTIONS_MAX; i++) {
      try {
        const item: unknown = raw[i];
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

/**
 * A notion id is `[a-z0-9-]{1,NOTION_ID_MAX}`: accents removed, lowercased, spaces and hyphens folded
 * into one hyphen. Any other character (punctuation, control, silent mark, other script) refuses the
 * whole input; an over-long input is refused, a long valid one is cut on the limit.
 */
export function cleanNotionId(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > NOTION_ID_MAX * BUDGET || SILENT_MARK.test(raw)) return null;
  const s = raw.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  if (!/^[a-z0-9 -]*$/.test(s)) return null;
  const id = s.replace(/[ -]+/g, "-").replace(/^-|-$/g, "").slice(0, NOTION_ID_MAX).replace(/-$/, "");
  return id === "" || inherited(id) ? null : id;
}

/** A champion's display name in the client's language: any script, but a closed punctuation set. */
export function cleanChampionName(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > CHAMPION_MAX * BUDGET || REFUSED.test(raw)) return null;
  const s = raw.normalize("NFC").trim();
  return length(s) <= CHAMPION_MAX && CHAMPION.test(s) && /\p{L}/u.test(s) && !SILENT_MARK.test(s) ? s : null;
}

/**
 * An item or rune name in the client's language: any script, a closed punctuation set, a letter at
 * least; a no-break or narrow no-break space becomes a space.
 */
export function cleanGameName(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > GAME_NAME_MAX * BUDGET || REFUSED.test(raw)) return null;
  const s = raw.replace(FRENCH_SPACE, " ").normalize("NFC").trim();
  return length(s) <= GAME_NAME_MAX && GAME_NAME.test(s) && /\p{L}/u.test(s) && !SILENT_MARK.test(s) ? s : null;
}

/**
 * A Riot ID as `name#tag`: a name of 1..RIOT_NAME_MAX code points without control, format or `#`
 * character, a tag of 1..5 letters or digits. Never shown, spoken or logged; only compared.
 */
export function cleanRiotId(name: unknown, tag: unknown): string | null {
  if (typeof name !== "string" || typeof tag !== "string" || name.length > RIOT_NAME_MAX * BUDGET || REFUSED.test(name)) return null;
  const n = name.normalize("NFC").trim();
  const t = tag.normalize("NFC");
  if (n === "" || length(n) > RIOT_NAME_MAX || n.includes("#") || SILENT_MARK.test(n) || inherited(n) || !RIOT_TAG.test(t)) return null;
  return `${n}#${t}`;
}
