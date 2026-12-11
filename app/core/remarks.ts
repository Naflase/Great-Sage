import { t, formatCount } from "./i18n.js";
import { type JournalData, dayKey, MASKED_COMMAND, commandText } from "./journal.js";
import type { Line } from "./lines.js";
import type { Stage } from "./persona.js";
import { norm } from "./quick.js";

/** Rare remarks after an announcement (spec conscience §3): prepared lines, never instructions. */
export const REMARK_TYPES = ["serie", "echecs", "nuit", "retour", "cap", "session"] as const;
export type RemarkType = typeof REMARK_TYPES[number];

export interface RemarkContext {
  now: Date;
  projet: string | null;
  command: string;
  success: boolean;
  /** Successful tasks so far, this one included (growth counters). */
  tachesReussies: number;
}

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const PER_DAY = 4;
const SESSION_BREAK_MS = 30 * 60 * 1000;

type Variants = Record<Stage, (n: number) => Line>;
const LINES: Record<RemarkType, Variants> = {
  serie: {
    froid: () => ({ jp: "告。三日連続でこのプロジェクトです。", fr: t("remarks.streakCold") }),
    attentif: () => ({ jp: "告。三日続けてこのプロジェクトに取り組んでいますね。", fr: t("remarks.streakAttentive") }),
    raphael: () => ({ jp: "解。三日間、この仕事を共に続けてきました。", fr: t("remarks.streakRaphael") }),
  },
  echecs: {
    froid: (n) => ({ jp: `告。この依頼は${n}回失敗しています。`, fr: t("remarks.failuresCold", { n: formatCount(n) }) }),
    attentif: (n) => ({ jp: `告。同じ依頼が${n}回失敗しました。別の方法を試しますか。`, fr: t("remarks.failuresAttentive", { n: formatCount(n) }) }),
    raphael: (n) => ({ jp: `解。${n}度の失敗は、道を変える合図かもしれません。`, fr: t("remarks.failuresRaphael", { n: formatCount(n) }) }),
  },
  nuit: {
    froid: (h) => ({ jp: `告。午前${h}時です。`, fr: t("remarks.nightCold", { h: formatCount(h) }) }),
    attentif: (h) => ({ jp: `告。午前${h}時です。休息も大切です。`, fr: t("remarks.nightAttentive", { h: formatCount(h) }) }),
    raphael: (h) => ({ jp: "解。夜更けです。無理をなさらずに。", fr: t("remarks.nightRaphael", { h: formatCount(h) }) }),
  },
  retour: {
    froid: (n) => ({ jp: `告。${n}日ぶりのタスクです。`, fr: t("remarks.returnCold", { n: formatCount(n) }) }),
    attentif: (n) => ({ jp: `告。${n}日ぶりですね。おかえりなさい。`, fr: t("remarks.returnAttentive", { n: formatCount(n) }) }),
    raphael: (n) => ({ jp: `解。${n}日ぶりの再会です。お待ちしていました。`, fr: t("remarks.returnRaphael", { n: formatCount(n) }) }),
  },
  cap: {
    froid: (n) => ({ jp: `告。${n}件目のタスクを完了しました。`, fr: t("remarks.milestoneCold", { n: formatCount(n) }) }),
    attentif: (n) => ({ jp: `告。${n}件のタスクを共に達成しました。`, fr: t("remarks.milestoneAttentive", { n: formatCount(n) }) }),
    raphael: (n) => ({ jp: `解。${n}の成果。確かな歩みです。`, fr: t("remarks.milestoneRaphael", { n: formatCount(n) }) }),
  },
  session: {
    froid: () => ({ jp: "告。二時間、休憩なしで作業中です。", fr: t("remarks.sessionCold") }),
    attentif: () => ({ jp: "告。二時間続けて作業しています。少し休みませんか。", fr: t("remarks.sessionAttentive") }),
    raphael: () => ({ jp: "解。二時間の集中。一息つくのも知恵です。", fr: t("remarks.sessionRaphael") }),
  },
};

export const remarkLine = (type: RemarkType, stage: Stage, n: number): Line => LINES[type][stage](n);

function allowed(j: JournalData, type: RemarkType, now: Date): boolean {
  const r = j.remarques;
  const today = r.jour === dayKey(now) ? r.types : [];
  if (today.length >= PER_DAY || today.includes(type)) return false;
  const last = r.derniere ? new Date(r.derniere).getTime() : Number.NaN;
  // a date in the future (clock wrong once, hand-edited file) must not silence the Sage until then
  return Number.isNaN(last) || last > now.getTime() || now.getTime() - last >= HOUR;
}

export function noteRemark(j: JournalData, type: RemarkType, now: Date): JournalData {
  const today = j.remarques.jour === dayKey(now) ? j.remarques.types : [];
  return { ...j, remarques: { derniere: now.toISOString(), jour: dayKey(now), types: [...today, type],
    ...(j.remarques.pending ? { pending: j.remarques.pending.filter((p) => p.type !== type) } : {}) } };
}

function sessionDuration(tasks: JournalData["entries"], now: number): number | null {
  const intervals = tasks
    .filter((entry) => entry.type === "tache")
    .map((entry) => {
      const end = Date.parse(entry.date);
      const recordedStart = entry.debut === undefined ? end : Date.parse(entry.debut);
      const start = Number.isFinite(recordedStart) && recordedStart <= end ? recordedStart : end;
      return { start, end };
    })
    .filter(({ start, end }) => Number.isFinite(start) && Number.isFinite(end) && end <= now)
    .sort((a, b) => a.end - b.end);
  const last = intervals.at(-1);
  if (!last) return null;

  let start = last.start;
  let nextStart = last.start;
  for (let i = intervals.length - 2; i >= 0; i--) {
    const previous = intervals[i]!;
    const pause = nextStart - previous.end;
    if (pause > SESSION_BREAK_MS) break;
    start = previous.start;
    nextStart = previous.start;
  }
  return last.end - start;
}

/** Selects a remark and returns a journal with eligible deferred candidates; never mutates the input. */
export function pickRemark(j: JournalData, ctx: RemarkContext, stage: Stage): { remark: { type: RemarkType; line: Line } | null; journal: JournalData } {
  const { now } = ctx;
  const tasks = j.entries.filter((e) => e.type === "tache").map((e) => ({ ...e, t: new Date(e.date) }));
  const candidates: Array<[RemarkType, () => number | null]> = [
    ["serie", () => {
      if (!ctx.projet) return null;
      const days = new Set(tasks.filter((e) => e.projet === ctx.projet).map((e) => dayKey(e.t)));
      const back = (k: number) => dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - k));
      return days.has(back(0)) && days.has(back(1)) && days.has(back(2)) ? 3 : null;
    }],
    ["echecs", () => {
      if (ctx.success) return null;
      const texte = commandText(ctx.command);
      if (texte === MASKED_COMMAND) return null;
      const key = norm(texte);
      const n = tasks.filter((e) => e.issue === "echouee" && dayKey(e.t) === dayKey(now) && norm(commandText(e.texte)) === key).length;
      return n >= 3 ? n : null;
    }],
    ["nuit", () => (now.getHours() < 5 ? now.getHours() : null)],
    ["retour", () => {
      const before = tasks.slice(0, -1).at(-1);
      if (!before) return null;
      const gap = now.getTime() - before.t.getTime();
      return gap >= 2 * DAY ? Math.floor(gap / DAY) : null;
    }],
    ["cap", () => (ctx.success && [10, 100, 1000].includes(ctx.tachesReussies) ? ctx.tachesReussies : null)],
    ["session", () => {
      const duration = sessionDuration(j.entries, now.getTime());
      return duration !== null && duration >= 2 * HOUR ? 2 : null;
    }],
  ];
  const pending = new Map((j.remarques.pending ?? [])
    .filter((p) => (p.type === "echecs" || p.type === "cap")
      && now.getTime() - Date.parse(p.date) <= DAY)
    .map((p) => [p.type, p]));
  let selected: { type: RemarkType; line: Line } | null = null;
  for (const [type, test] of candidates) {
    const durable = type === "echecs" || type === "cap";
    const previous = durable ? pending.get(type) : undefined;
    const n = test() ?? previous?.n ?? null;
    if (n === null) continue;
    if (!selected && allowed(j, type, now)) selected = { type, line: remarkLine(type, stage, n) };
    else if (durable) pending.set(type, { type, n, date: previous?.date ?? now.toISOString() });
  }
  return { remark: selected, journal: { ...j, remarques: { ...j.remarques, pending: [...pending.values()] } } };
}
