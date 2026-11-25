// The post-game report: what a finished game becomes as at most five text rows and, at the ordinary level, the
// win curve with its tipping points. Pure, fixed rules and no AI. It states facts and offers no order, and it
// holds no identity (no name, no id of a person): only the champion's own numbers and item names. Every string
// is cleaned again by `reportViewOf`, the validator both the window and the page apply, because the page must
// not trust what reaches it.
import { formatNumber, t } from "../i18n.js";
import { cleanShort, textLength } from "../untrusted.js";
import { COMPLETED_MIN_GOLD } from "./buildData.js";
import { oneDecimal } from "./card.js";
import { causeText } from "./causes.js";
import { TIPS, type Curve, type CurvePoint } from "./curve.js";
import type { EogStats } from "./lcuData.js";
import type { MatchPlan } from "./messages.js";
import { lessonsOf, perMinute, planFor, pointsRow, type GameFacts, type LessonKind, type Seen } from "./postgame.js";

export const REPORT_ROWS = 5; export const REPORT_ROW_MAX = 60; export const TIP_ROW_MAX = 44; export const CURVE_POINTS_MAX = 240;
const ITEM_NAME_MAX = 40; const MINUTE_MAX = 240;
export interface ReportCurve { points: CurvePoint[]; tips: Array<{ minute: number; row: string }> }   // tips: at most TIPS
export interface ReportView { kind: "report"; curve: ReportCurve | null; rows: string[] }                // rows: 1..REPORT_ROWS
export interface ReportInput { facts: GameFacts; plan: MatchPlan | null; curve: Curve | null; eog: EogStats | null; itemName(id: number): string | null }

const rate = (n: number): string => formatNumber(n, undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const percent = (part: number, whole: number): number => Math.round((100 * part) / whole);

/** The first `make(parts)` that fits REPORT_ROW_MAX, the last part dropped while too long; null when not even one fits (a name is never clipped). */
function fitting(parts: readonly string[], make: (parts: string[]) => string): string | null {
  for (let n = parts.length; n >= 1; n--) {
    const row = make(parts.slice(0, n));
    if (textLength(row) <= REPORT_ROW_MAX) return row;
  }
  return null;
}

const itemAt = (item: string, minute: number | null): string => (minute === null ? item : t("coach.report.itemAt", { item, minute }));

function lessonText(k: LessonKind, f: GameFacts, plan: MatchPlan | null): string {
  switch (k) {
    case "deaths": return t("coach.lesson.deaths", { n: f.deathsEarly ?? 0 });
    case "cs": return t("coach.lesson.cs", { rate: rate(perMinute(f.cs, f.seconds)), target: oneDecimal(plan?.csPerMin ?? 0) });
    case "vision": return t("coach.lesson.vision", { rate: rate(perMinute(f.vision, f.seconds)) });
    case "kp": return t("coach.lesson.kp", { p: percent(f.kills + f.assists, f.teamKills) });
  }
}

/**
 * The row of the points to work on: for n = count down to 2, the long forms of the first n points if the row fits,
 * else their short labels; only when no pair fits, the first long point alone (R21). A point is never clipped.
 */
function lessonsRow(kinds: readonly LessonKind[], f: GameFacts, plan: MatchPlan | null): string | null {
  const long = kinds.map((k) => lessonText(k, f, plan));
  for (let n = kinds.length; n >= 2; n--) {
    for (const parts of [long.slice(0, n), kinds.slice(0, n).map((k) => t(`coach.lesson.short.${k}`))]) {
      const row = t("coach.lessons", { points: parts.join(" · ") });
      if (textLength(row) <= REPORT_ROW_MAX) return row;
    }
  }
  return pointsRow(long.slice(0, 1), REPORT_ROW_MAX);
}

/** The planned items, each with the minute it was first in the inventory, « — » when never. */
function plannedRow(plan: MatchPlan, seen: readonly Seen[]): string | null {
  const parts: string[] = [];
  for (const item of plan.items) {
    const name = cleanShort(item.name, ITEM_NAME_MAX);
    if (name === null) continue;
    const at = seen.find((s) => s.id === item.id);
    parts.push(at === undefined ? t("coach.report.itemNot", { item: name }) : itemAt(name, at.minute));
  }
  return fitting(parts, (p) => t("coach.report.items", { items: p.join(" · ") }));
}

/** The completed items bought that the plan does not name, by minute (the one without a minute first). */
function offPlanRow(plan: MatchPlan, seen: readonly Seen[], itemName: (id: number) => string | null): string | null {
  const parts: string[] = [];
  const off = seen
    .filter((s) => s.price >= COMPLETED_MIN_GOLD && !plan.items.some((i) => i.id === s.id))
    .sort((a, b) => (a.minute ?? -1) - (b.minute ?? -1));
  for (const s of off) {
    const name = cleanShort(itemName(s.id), ITEM_NAME_MAX);
    if (name !== null) parts.push(itemAt(name, s.minute));
  }
  return fitting(parts, (p) => t("coach.report.offPlan", { items: p.join(" · ") }));
}

/** The curve block, or null: under two points, or with no tipping point left to name (R26: a line alone says nothing the rows do not). */
function curveOf(curve: Curve | null): ReportCurve | null {
  if (curve === null) return null;
  const points = curve.points.slice(-CURVE_POINTS_MAX).filter((p) => Number.isInteger(p.minute) && p.minute >= 0 && p.minute <= MINUTE_MAX && Number.isInteger(p.pct) && p.pct >= 0 && p.pct <= 100);
  if (points.length < 2) return null;
  const tips: ReportCurve["tips"] = [];
  for (const tip of curve.tips.slice(0, TIPS)) {
    if (!points.some((p) => p.minute === tip.minute)) continue;   // its minute was cut off the curve
    const params = { minute: tip.minute, from: tip.from, to: tip.to };
    const row = cleanShort(tip.causes.length > 0 ? t("coach.report.tipCause", { ...params, cause: causeText(tip.causes[0]) }) : t("coach.report.tip", params), TIP_ROW_MAX);
    if (row !== null) tips.push({ minute: tip.minute, row });
  }
  if (tips.length === 0) return null;
  return { points: points.map((p) => ({ minute: p.minute, pct: p.pct })), tips };
}

/** The report of one game, or null when no row survives. `eog` is already matched to this game. */
export function reportView(r: ReportInput, o: { curve: boolean }): ReportView | null {
  const f = r.facts;
  const plan = planFor(r.plan, f.champion);
  const rows: Array<string | null> = [];
  rows.push(lessonsRow(lessonsOf(f, plan), f, plan));
  const csRate = rate(perMinute(f.cs, f.seconds));
  rows.push(plan?.csPerMin != null ? t("coach.msg.checkPlan", { rate: csRate, target: oneDecimal(plan.csPerMin) }) : t("coach.msg.check", { rate: csRate }));
  if (plan !== null && plan.items.length > 0) rows.push(plannedRow(plan, f.seen));
  if (plan !== null) rows.push(offPlanRow(plan, f.seen, r.itemName));
  const last: string[] = [t("coach.report.vision", { n: Math.round(f.vision) })];
  if (f.teamKills > 0) last.push(t("coach.report.kp", { p: percent(f.kills + f.assists, f.teamKills) }));
  if (r.eog !== null && r.eog.teamDamage > 0) last.push(t("coach.report.damage", { p: percent(r.eog.damage, r.eog.teamDamage) }));
  rows.push(fitting(last, (p) => p.join(" · ")));
  const clean = rows.flatMap((row) => { const c = row === null ? null : cleanShort(row, REPORT_ROW_MAX); return c === null ? [] : [c]; }).slice(0, REPORT_ROWS);
  if (clean.length === 0) return null;
  return { kind: "report", curve: o.curve ? curveOf(r.curve) : null, rows: clean };
}

const record = (raw: unknown): Record<string, unknown> | null =>
  typeof raw === "object" && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
const intIn = (v: unknown, lo: number, hi: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;

function curveViewOf(raw: unknown): ReportCurve | null {
  const c = record(raw);
  if (c === null || !Array.isArray(c.points) || !Array.isArray(c.tips)) return null;
  if (c.points.length < 2 || c.points.length > CURVE_POINTS_MAX || c.tips.length > TIPS) return null;
  const points: CurvePoint[] = [];
  for (const p of c.points) {
    const q = record(p);
    if (q === null || !intIn(q.minute, 0, MINUTE_MAX) || !intIn(q.pct, 0, 100)) return null;
    if (points.length > 0 && q.minute <= points[points.length - 1].minute) return null;
    points.push({ minute: q.minute, pct: q.pct });
  }
  const tips: ReportCurve["tips"] = [];
  for (const tip of c.tips) {
    const q = record(tip);
    if (q === null || !intIn(q.minute, 0, MINUTE_MAX) || !points.some((p) => p.minute === q.minute)) return null;
    const row = cleanShort(q.row, TIP_ROW_MAX);
    if (row === null) return null;
    tips.push({ minute: q.minute, row });
  }
  return { points, tips };
}

/** A report to show, or null when the payload is not one. The window checks it before sending, the page before painting. */
export function reportViewOf(raw: unknown): ReportView | null {
  const r = record(raw);
  if (r === null || r.kind !== "report" || !Array.isArray(r.rows) || r.rows.length < 1 || r.rows.length > REPORT_ROWS) return null;
  const rows: string[] = [];
  for (const row of r.rows) {
    const c = cleanShort(row, REPORT_ROW_MAX);
    if (c === null) return null;
    rows.push(c);
  }
  if (r.curve === null) return { kind: "report", curve: null, rows };
  const curve = curveViewOf(r.curve);
  return curve === null ? null : { kind: "report", curve, rows };
}
