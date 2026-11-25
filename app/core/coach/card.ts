// The pre-game card: what a plan or a loading screen becomes as at most six text rows. Pure. It states facts
// and offers two or three choices, never an order, and never writes the player's own champion or position
// (the client shows them). Every string is cleaned again by `cardViewOf`, the validator both the window and the
// page apply, because the page must not trust what reaches it.
import { formatNumber, t } from "../i18n.js";
import { cleanShort, textLength } from "../untrusted.js";
import type { PreGamePlan } from "./matchPlan.js";
import type { Length } from "./buildTable.js";
import { pointsRow, type LessonKind } from "./postgame.js";

export const CARD_ROWS = 6; export const CARD_ROW_MAX = 60; export const PROFILE_ROW_MAX = 56; export const TEAM_ROWS = 5;
export type Offer = "open" | "imported" | "noSlot" | "failed";
export type CardView =
  | { kind: "plan"; rows: string[]; offer: number | null }                          // 1..CARD_ROWS; offer: the offer row's index
  | { kind: "loading"; head: string | null; allies: string[]; enemies: string[] };  // 0..TEAM_ROWS each; something present
export interface ProfileRows { allies: string[]; enemies: string[] }
// lessons: the points to work on of the champion locked (plan 24), shown whatever `plan` says (they belong to apresPartie).
interface Options { plan: boolean; runes: boolean; offer: Offer | null; lessons?: readonly LessonKind[] }

/** The row of a list of choices: the last choice goes while the row is too long, a name is never clipped, and under two choices there is no row. */
function choiceRow(choices: readonly string[], make: (list: string[]) => string): string | null {
  for (let n = choices.length; n >= 2; n--) {
    const row = make(choices.slice(0, n));
    if (textLength(row) <= CARD_ROW_MAX) return row;
  }
  return null;
}

const lengthText = (l: Length): string => t(`coach.length.${l}`);
export const oneDecimal = (n: number): string => formatNumber(n, undefined, { maximumFractionDigits: 1 });
const list = (names: string[]): string =>
  names.length === 2 ? t("coach.plan.two", { a: names[0], b: names[1] }) : t("coach.plan.three", { a: names[0], b: names[1], c: names[2] });

/**
 * One row before cleaning: `table` when it is a reason to show the card, a row the builds table backs (all but the
 * bare « Face à X » line) or the reminder; `curve` marks the strong / weak row, the first to go when rows are too many.
 */
interface Row { text: string | null; table: boolean; offer?: true; curve?: true }

/** « À retenir : sbires · vision », the short labels of the points to work on; null when there are none. */
const reminderRow = (lessons: readonly LessonKind[] | undefined): string | null =>
  pointsRow((lessons ?? []).map((k) => t(`coach.lesson.short.${k}`)), CARD_ROW_MAX);

/** The rows as shown, the index of the offer row (or of the import's outcome in its place), and whether the table backs one. */
function planLayout(p: PreGamePlan, o: Options): { rows: string[]; offer: number | null; table: boolean } {
  const rows: Row[] = [];
  if (o.plan) {
    if (p.opponent) {
      const champion = p.opponent.name ?? p.opponent.champion;
      const likely = !p.opponent.sure;
      rows.push(p.matchup
        ? { text: t(likely ? "coach.plan.matchupLikely" : "coach.plan.matchup", { champion, rate: p.matchup.rate, games: p.matchup.games }), table: true }
        : { text: t(likely ? "coach.plan.opponentLikely" : "coach.plan.opponent", { champion }), table: false });
    }
    rows.push({ text: choiceRow(p.starts, (names) => t("coach.plan.starts", { choices: list(names) })), table: true });
    if (p.strong && p.weak) rows.push({ text: t("coach.plan.curve", { strong: lengthText(p.strong), weak: lengthText(p.weak) }), table: true, curve: true });
    else if (p.strong) rows.push({ text: t("coach.plan.strong", { strong: lengthText(p.strong) }), table: true, curve: true });
    else if (p.weak) rows.push({ text: t("coach.plan.weak", { weak: lengthText(p.weak) }), table: true, curve: true });
    if (p.csPerMin !== null) rows.push({ text: t("coach.plan.cs", { n: oneDecimal(p.csPerMin) }), table: true });
  }
  rows.push({ text: reminderRow(o.lessons), table: true });
  if (o.runes && p.runes.length >= 2) {
    rows.push({ text: choiceRow(p.runes.map((r) => r.keystone), (names) => t("coach.plan.runes", { choices: names.join(" · ") })), table: true });
    const keystone = p.runes[0].keystone;
    const offer = o.offer;
    const text = offer === "open" ? t("coach.plan.runesOffer", { keystone }) : offer === "imported" ? t("coach.plan.runesImported", { keystone })
      : offer === "noSlot" ? t("coach.plan.runesNoSlot") : offer === "failed" ? t("coach.plan.runesFailed") : null;
    if (text !== null) rows.push({ text, table: true, offer: true });
  }
  let out: Array<{ text: string; table: boolean; offer?: true; curve?: true }> = [];
  for (const r of rows) {
    const clean = r.text === null ? null : cleanShort(r.text, CARD_ROW_MAX);
    if (clean !== null) out.push({ ...r, text: clean });
  }
  // Too many rows (the reminder's seventh): the strong / weak row goes first, so the offer row stays on the card.
  if (out.length > CARD_ROWS) out = out.filter((r) => r.curve !== true);
  const shown = out.slice(0, CARD_ROWS);
  const at = shown.findIndex((r) => r.offer === true);   // cut by the six-row limit: no offer (fail-closed, R23)
  return { rows: shown.map((r) => r.text), offer: at < 0 ? null : at, table: shown.some((r) => r.table) };
}

export function planRows(p: PreGamePlan, o: Options): string[] {
  return planLayout(p, o).rows;
}

/**
 * null when the plan gives no row backed by the builds table (matchup rate, starts, curve, CS target or runes) and
 * no reminder: a bare « Face à X » line is no plan (B-M11). Without a plan, the reminder alone. The card names its
 * offer row by index (B-M6).
 */
export function planCard(p: PreGamePlan | null, o: Options): CardView | null {
  if (p === null) {
    const row = cleanShort(reminderRow(o.lessons), CARD_ROW_MAX);
    return row === null ? null : { kind: "plan", rows: [row], offer: null };
  }
  const { rows, offer, table } = planLayout(p, o);
  return rows.length === 0 || !table ? null : { kind: "plan", rows, offer };
}

const cleanRows = (rows: readonly unknown[], max: number): string[] =>
  rows.flatMap((r) => { const c = cleanShort(r, max); return c === null ? [] : [c]; }).slice(0, TEAM_ROWS);

/** The loading screen: the first percentage and the profile rows; null when there is nothing to show. */
export function loadingCard(first: number | null, profiles: ProfileRows | null): CardView | null {
  const head = first !== null ? cleanShort(t("coach.loading.first", { p: first }), CARD_ROW_MAX) : null;
  const allies = profiles ? cleanRows(profiles.allies, PROFILE_ROW_MAX) : [];
  const enemies = profiles ? cleanRows(profiles.enemies, PROFILE_ROW_MAX) : [];
  return head === null && allies.length === 0 && enemies.length === 0 ? null : { kind: "loading", head, allies, enemies };
}

const record = (raw: unknown): Record<string, unknown> | null =>
  typeof raw === "object" && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;

/** Every row of an array, each cleaned to `max`; null when it is not an array of at most `limit` strings that survive cleaning. */
function strings(raw: unknown, max: number, limit: number): string[] | null {
  if (!Array.isArray(raw) || raw.length > limit) return null;
  const out: string[] = [];
  for (const r of raw) {
    const c = cleanShort(r, max);
    if (c === null) return null;
    out.push(c);
  }
  return out;
}

/** A card to show, or null when the payload is not one. The window checks it before sending, the page before painting. */
export function cardViewOf(raw: unknown): CardView | null {
  const r = record(raw);
  if (!r) return null;
  if (r.kind === "plan") {
    const rows = strings(r.rows, CARD_ROW_MAX, CARD_ROWS);
    if (rows === null || rows.length < 1) return null;
    // The offer row's index: an integer inside the rows, or null; anything else is not a card the builder made.
    const offer = r.offer === null ? null : Number.isInteger(r.offer) && (r.offer as number) >= 0 && (r.offer as number) < rows.length ? (r.offer as number) : undefined;
    return offer === undefined ? null : { kind: "plan", rows, offer };
  }
  if (r.kind === "loading") {
    const allies = strings(r.allies, PROFILE_ROW_MAX, TEAM_ROWS), enemies = strings(r.enemies, PROFILE_ROW_MAX, TEAM_ROWS);
    if (allies === null || enemies === null) return null;
    let head: string | null = null;
    if (r.head !== null) {
      head = cleanShort(r.head, CARD_ROW_MAX);
      if (head === null) return null;
    }
    return head === null && allies.length === 0 && enemies.length === 0 ? null : { kind: "loading", head, allies, enemies };
  }
  return null;
}
