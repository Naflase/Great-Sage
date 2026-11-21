// The pre-game card: what a plan or a loading screen becomes as at most six text rows. Pure. It states facts
// and offers two or three choices, never an order, and never writes the player's own champion or position
// (the client shows them). Every string is cleaned again by `cardViewOf`, the validator both the window and the
// page apply, because the page must not trust what reaches it.
import { formatNumber, t } from "../i18n.js";
import { cleanShort } from "../untrusted.js";
import type { PreGamePlan } from "./matchPlan.js";
import type { Length } from "./buildTable.js";

export const CARD_ROWS = 6; export const CARD_ROW_MAX = 60; export const PROFILE_ROW_MAX = 56; export const TEAM_ROWS = 5;
export type Offer = "open" | "imported" | "noSlot" | "failed";
export type CardView =
  | { kind: "plan"; rows: string[] }                                                // 1..CARD_ROWS
  | { kind: "loading"; head: string | null; allies: string[]; enemies: string[] };  // 0..TEAM_ROWS each; something present
export interface ProfileRows { allies: string[]; enemies: string[] }
interface Options { plan: boolean; runes: boolean; offer: Offer | null }

const length = (s: string): number => Array.from(s).length;

/** The row of a list of choices: the last choice goes while the row is too long, a name is never clipped, and under two choices there is no row. */
function choiceRow(choices: readonly string[], make: (list: string[]) => string): string | null {
  for (let n = choices.length; n >= 2; n--) {
    const row = make(choices.slice(0, n));
    if (length(row) <= CARD_ROW_MAX) return row;
  }
  return null;
}

const lengthText = (l: Length): string => t(`coach.length.${l}`);
const oneDecimal = (n: number): string => formatNumber(n, undefined, { maximumFractionDigits: 1 });
const list = (names: string[]): string =>
  names.length === 2 ? t("coach.plan.two", { a: names[0], b: names[1] }) : t("coach.plan.three", { a: names[0], b: names[1], c: names[2] });

export function planRows(p: PreGamePlan, o: Options): string[] {
  const rows: Array<string | null> = [];
  if (o.plan) {
    if (p.opponent) {
      const champion = p.opponent.name ?? p.opponent.champion;
      const likely = !p.opponent.sure;
      rows.push(p.matchup
        ? t(likely ? "coach.plan.matchupLikely" : "coach.plan.matchup", { champion, rate: p.matchup.rate, games: p.matchup.games })
        : t(likely ? "coach.plan.opponentLikely" : "coach.plan.opponent", { champion }));
    }
    rows.push(choiceRow(p.starts, (names) => t("coach.plan.starts", { choices: list(names) })));
    if (p.strong && p.weak) rows.push(t("coach.plan.curve", { strong: lengthText(p.strong), weak: lengthText(p.weak) }));
    else if (p.strong) rows.push(t("coach.plan.strong", { strong: lengthText(p.strong) }));
    else if (p.weak) rows.push(t("coach.plan.weak", { weak: lengthText(p.weak) }));
    if (p.csPerMin !== null) rows.push(t("coach.plan.cs", { n: oneDecimal(p.csPerMin) }));
  }
  if (o.runes && p.runes.length >= 2) {
    rows.push(choiceRow(p.runes.map((r) => r.keystone), (names) => t("coach.plan.runes", { choices: names.join(" · ") })));
    const keystone = p.runes[0].keystone;
    const offer = o.offer;
    if (offer === "open") rows.push(t("coach.plan.runesOffer", { keystone }));
    else if (offer === "imported") rows.push(t("coach.plan.runesImported", { keystone }));
    else if (offer === "noSlot") rows.push(t("coach.plan.runesNoSlot"));
    else if (offer === "failed") rows.push(t("coach.plan.runesFailed"));
  }
  const out: string[] = [];
  for (const r of rows) {
    const clean = r === null ? null : cleanShort(r, CARD_ROW_MAX);
    if (clean !== null) out.push(clean);
  }
  return out.slice(0, CARD_ROWS);
}

/** null when the plan gives no row at all. */
export function planCard(p: PreGamePlan | null, o: Options): CardView | null {
  if (p === null) return null;
  const rows = planRows(p, o);
  return rows.length === 0 ? null : { kind: "plan", rows };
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
    return rows !== null && rows.length >= 1 ? { kind: "plan", rows } : null;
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
