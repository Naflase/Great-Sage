// Messages n° 5 (the next planned item is affordable) and n° 8 (farm check at 10 and 20 minutes).
// The plan comes from plan 23; without one, n° 5 is silent.
import { formatNumber, t } from "../i18n.js";
import { cleanShort } from "../untrusted.js";
import { buildKey } from "./buildTable.js";
import { COACH_JP } from "./lines.js";
import type { CoachContext, MatchPlan, MessageDef, PlannedItem } from "./messages.js";

export const CHECK_AT_S = [600, 1200]; export const CHECK_WINDOW_S = 30;
const ITEM_NAME_MAX = 30;
const ITEM_VALID_S = 60;

const mineOf = (ctx: CoachContext) => ctx.snapshot.players[ctx.snapshot.me];
/** The plan of a champion select, only while it is for the champion actually played (a dodge may leave another's). */
const planOf = (ctx: CoachContext): MatchPlan | null => {
  const plan = ctx.plan;
  return plan && (plan.champion === undefined || buildKey(plan.champion) === buildKey(mineOf(ctx).champion)) ? plan : null;
};
const owns = (ctx: CoachContext, id: number): boolean => mineOf(ctx).items.some((i) => i.id === id);
/** What the item still costs: its price minus the owned components (each owned copy once), never below 0. */
const goldLeft = (ctx: CoachContext, item: PlannedItem): number =>
  Math.max(0, item.price - mineOf(ctx).items.reduce((sum, i) => (item.components.includes(i.id) ? sum + i.price * i.count : sum), 0));

export const itemMessage: MessageDef<{ told: number[] }> = {
  id: 5,
  init: () => ({ told: [] }),
  step(state, ctx) {
    const item = planOf(ctx)?.items.find((i) => !owns(ctx, i.id));
    const name = item ? cleanShort(item.name, ITEM_NAME_MAX) : null;
    if (!item || name === null || state.told.includes(item.id) || ctx.snapshot.gold < goldLeft(ctx, item)) return { state, pending: [] };
    return {
      state: { told: [...state.told, item.id] },
      pending: [{
        key: `item:${item.id}`, until: ctx.snapshot.time + ITEM_VALID_S,
        valid: (c) => !owns(c, item.id) && c.snapshot.gold >= goldLeft(c, item),
        line: () => ({ jp: COACH_JP.item, fr: t("coach.msg.itemAffordable", { item: name }) }),
      }],
    };
  },
};

export const checkMessage: MessageDef<{ told: number[] }> = {
  id: 8,
  init: () => ({ told: [] }),
  step(state, ctx) {
    const time = ctx.snapshot.time;
    const mark = CHECK_AT_S.find((m) => m <= time && time < m + CHECK_WINDOW_S);
    if (mark === undefined || state.told.includes(mark)) return { state, pending: [] };
    return {
      state: { told: [...state.told, mark] },
      pending: [{
        key: `check:${mark}`, until: mark + CHECK_WINDOW_S, valid: () => true,
        line: (c) => {
          const rate = formatNumber(mineOf(c).cs / (c.snapshot.time / 60), undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
          const target = planOf(c)?.csPerMin;
          const jp = mark === CHECK_AT_S[0] ? COACH_JP.check10 : COACH_JP.check20;
          return { jp, fr: target == null ? t("coach.msg.check", { rate }) : t("coach.msg.checkPlan", { rate, target: formatNumber(target) }) };
        },
      }],
    };
  },
};
