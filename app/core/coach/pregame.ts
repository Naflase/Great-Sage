// The pre-game session: what the card shows and the Sage says from champion select to the game clock, as a
// pure step over the League client's polls and the coach's own events. No clock or I/O of its own. One phrase
// per moment: the plan the first time it shows in a run, the rune import's outcome when it changes, the first
// percentage at the loading screen. A swap, a profile or a switch only updates the card, and silently.
import { t } from "../i18n.js";
import { cleanShort } from "../untrusted.js";
import { buildKey, type Builds } from "./buildTable.js";
import { CARD_ROW_MAX, loadingCard, planCard, type CardView, type Offer, type ProfileRows } from "./card.js";
import { firstPercent } from "./firstPercent.js";
import type { ChampSelectView } from "./lcuData.js";
import type { CoachJpKey } from "./lines.js";
import { matchPlanOf, planOf, samePick, type ClientLists, type PreGamePlan, type RunePick } from "./matchPlan.js";
import type { MatchPlan } from "./messages.js";
import type { CoachFunction } from "./settings.js";
import type { WinModel } from "./winModel.js";

export type PregameInput =
  | { type: "select"; view: ChampSelectView }      // each champion-select poll of a Rift queue
  | { type: "loading" }                            // the client reached gameStart / inProgress after a select
  | { type: "gone" }                               // the select or the loading ended without a game, or the client went away
  | { type: "live"; champion: string }             // the coach's start event: the active player's champion key
  | { type: "ended" }                              // the coach's end event
  | { type: "offer"; result: Offer }               // the rune writer's outcome
  | { type: "profiles"; rows: ProfileRows }
  | { type: "settings" };                          // switches changed: rebuild the card for the current stage
export interface PregameCtx { lists: ClientLists | null; builds: Builds; model: WinModel | null; on(f: CoachFunction): boolean }
export interface PregameState {
  stage: "idle" | "select" | "loading" | "game";
  view: ChampSelectView | null; plan: PreGamePlan | null; offer: Offer | null; offered: RunePick | null;
  first: number | null; profiles: ProfileRows | null; card: CardView | null;   // card: the last one sent
  said: readonly CoachJpKey[];   // phrases said in this select-to-game run
}
export type PregameStep = { state: PregameState; card?: CardView | null; say?: CoachJpKey };   // no `card` key: unchanged

export const PREGAME_START: PregameState = Object.freeze({
  stage: "idle", view: null, plan: null, offer: null, offered: null, first: null, profiles: null, card: null, said: Object.freeze([]),
}) as PregameState;

const sameCard = (a: CardView | null, b: CardView | null): boolean => JSON.stringify(a) === JSON.stringify(b);

/** The page to offer: the plan's first, when the plan gives at least two to choose from. */
const pickOf = (plan: PreGamePlan | null): RunePick | null => (plan !== null && plan.runes.length >= 2 ? plan.runes[0] : null);

/**
 * The offer for `plan`: an import's result (imported, noSlot, failed) stays while the same first page is offered;
 * otherwise it is open when the runes function is on. A different first page reopens it.
 */
function offerFor(s: PregameState, plan: PreGamePlan | null, runes: boolean): { offer: Offer | null; offered: RunePick | null } {
  const pick = pickOf(plan);
  if (pick === null) return { offer: null, offered: null };
  const kept = s.offer !== null && s.offer !== "open" && s.offered !== null && samePick(s.offered, pick);
  return { offer: kept ? s.offer : runes ? "open" : null, offered: pick };
}

/** The plan card once the opponent is sure or the draft is in finalization; null before or without a plan. */
function selectCard(s: PregameState, ctx: PregameCtx): CardView | null {
  if (s.plan === null || s.view === null) return null;
  const ready = s.plan.opponent?.sure === true || s.view.timer === "finalization";
  return ready ? planCard(s.plan, { plan: ctx.on("plan"), runes: ctx.on("runes"), offer: s.offer }) : null;
}

const firstOf = (view: ChampSelectView | null, ctx: PregameCtx): number | null =>
  ctx.on("pourcentage") && ctx.model !== null && ctx.lists !== null && view !== null ? firstPercent(ctx.model, view, ctx.lists.champions) : null;

const loadCard = (s: PregameState, ctx: PregameCtx): CardView | null => loadingCard(s.first, ctx.on("profils") ? s.profiles : null);

/** The step's answer: the card only when it differs from the one last sent, the phrase recorded in the run. */
function out(prev: PregameState, next: PregameState, card: CardView | null, say?: CoachJpKey): PregameStep {
  const state = { ...next, card, said: say ? [...next.said, say] : next.said };
  const r: PregameStep = { state };
  if (!sameCard(card, prev.card)) r.card = card;
  if (say) r.say = say;
  return r;
}

/** Back to the start; a null card only if one was shown. */
const reset = (s: PregameState): PregameStep => (s.card === null ? { state: PREGAME_START } : { state: PREGAME_START, card: null });

export function stepPregame(s: PregameState, i: PregameInput, ctx: PregameCtx): PregameStep {
  switch (i.type) {
    case "select": {
      const base: PregameState = s.stage === "select" ? s : { ...PREGAME_START, card: s.card };   // a new run
      const plan = ctx.lists ? planOf(i.view, ctx.lists, ctx.builds) : null;
      const next: PregameState = { ...base, stage: "select", view: i.view, plan, ...offerFor(base, plan, ctx.on("runes")) };
      const card = selectCard(next, ctx);
      return out(s, next, card, card !== null && !next.said.includes("planReady") ? "planReady" : undefined);
    }
    case "loading": {
      if (s.stage !== "select") return { state: s };
      // Once in the run: a run reaches the loading stage once, and only a select leaves it (for a new run).
      const next: PregameState = { ...s, stage: "loading", offer: null, offered: null, first: firstOf(s.view, ctx) };
      return out(s, next, loadCard(next, ctx), next.first !== null ? "firstPercent" : undefined);
    }
    case "profiles": {
      if (s.stage !== "loading" || !ctx.on("profils")) return { state: s };
      const next: PregameState = { ...s, profiles: i.rows };
      return out(s, next, loadCard(next, ctx));
    }
    case "live": {
      const plan = s.plan !== null && buildKey(s.plan.champion) === buildKey(i.champion) ? s.plan : null;
      return out(s, { ...s, stage: "game", plan, offer: null, offered: null }, null);
    }
    case "ended":
    case "gone":
      return reset(s);
    case "offer": {
      if (s.stage !== "select" || s.offered === null) return { state: s };
      const next: PregameState = { ...s, offer: i.result };
      const changed = i.result !== s.offer;
      const say = !changed ? undefined : i.result === "imported" ? "runesImported" : i.result === "open" ? undefined : "runesFailed";
      return out(s, next, selectCard(next, ctx), say);
    }
    case "settings": {
      if (s.stage === "select") {
        const next: PregameState = { ...s, ...offerFor(s, s.plan, ctx.on("runes")) };
        return out(s, next, selectCard(next, ctx));
      }
      if (s.stage === "loading") {
        const next: PregameState = { ...s, first: firstOf(s.view, ctx) };
        return out(s, next, loadCard(next, ctx));
      }
      return { state: s };
    }
  }
}

/** The rune offer can be answered: champion select, offer open, and its row on the card last sent (R1). */
export function offerOpen(s: PregameState): boolean {
  if (s.stage !== "select" || s.offer !== "open" || s.offered === null || s.card?.kind !== "plan") return false;
  const row = cleanShort(t("coach.plan.runesOffer", { keystone: s.offered.keystone }), CARD_ROW_MAX);
  return row !== null && s.card.rows.includes(row);
}

/** What the in-game coach gets for messages n° 5 and n° 8: only the plan of the champion played (see `live`). */
export function matchPlanFrom(s: PregameState, on: (f: CoachFunction) => boolean): MatchPlan | null {
  return on("plan") && s.plan ? matchPlanOf(s.plan) : null;
}

/** For plan 24's « plan contre réel ». */
export function lastPlan(s: PregameState): PreGamePlan | null {
  return s.plan;
}
