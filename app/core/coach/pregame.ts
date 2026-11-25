// The pre-game session: what the card shows and the Sage says from champion select to the game clock, as a
// pure step over the League client's polls and the coach's own events. No clock or I/O of its own. One phrase
// per moment: the plan the first time it shows in a run, the rune import's outcome when it changes, the first
// percentage at the loading screen. A swap, a profile or a switch only updates the card, and silently; a card with
// no plan on it (the points to work on alone, or with the opponent's name only) shows silently (plan 24 R25).
import { buildKey, type Builds } from "./buildTable.js";
import { loadingCard, planCard, type CardView, type Offer, type ProfileRows } from "./card.js";
import { firstPercent } from "./firstPercent.js";
import type { ChampSelectView } from "./lcuData.js";
import type { CoachJpKey } from "./lines.js";
import { matchPlanOf, planOf, samePick, type ClientLists, type PreGamePlan, type RunePick } from "./matchPlan.js";
import type { MatchPlan } from "./messages.js";
import type { LessonKind } from "./postgame.js";
import type { CoachFunction } from "./settings.js";
import type { WinModel } from "./winModel.js";

export type PregameInput =
  | { type: "select"; view: ChampSelectView }      // each champion-select poll of a Rift queue
  | { type: "loading" }                            // the client reached gameStart / inProgress after a select
  | { type: "gone" }                               // the select or the loading ended without a game, or the client went away
  | { type: "loadingOver" }                        // the loading card's time is over (the wiring's bound): the game has begun
  | { type: "live"; champion: string }             // the coach's start event: the active player's champion key
  | { type: "ended" }                              // the coach's end event
  | { type: "offer"; result: ImportResult; pick: RunePick }   // the rune writer's outcome for the page it wrote
  | { type: "profiles"; rows: ProfileRows }
  | { type: "settings" };                          // switches changed: rebuild the card for the current stage
/** What a write can end in; never "open": a writer cannot reopen an offer. */
export type ImportResult = Exclude<Offer, "open">;
export interface PregameCtx {
  lists: ClientLists | null; builds: Builds; model: WinModel | null; on(f: CoachFunction): boolean;
  // The points to work on of `champion`, the client's alias of the locked champion (« Garen »); the wiring's store keys
  // champions by buildKey (lower case, « garen »). [] when none or when apresPartie is off (the wiring's gate).
  lessons(champion: string): readonly LessonKind[];
}
export interface PregameState {
  stage: "idle" | "select" | "loading" | "game";
  view: ChampSelectView | null; plan: PreGamePlan | null; offer: Offer | null; offered: RunePick | null;
  first: number | null; profiles: ProfileRows | null; card: CardView | null;   // card: the last one sent
  said: readonly CoachJpKey[];   // phrases said in this select-to-game run
  ready: boolean;                // the plan card has been ready in this run (opponent sure or finalization): it stays so
  offerShown: boolean;           // the card last built carries the offer row, read when it was built
  champion: string | null;       // the key of the player's locked champion in this run (plan 24's reminder)
}
export type PregameStep = { state: PregameState; card?: CardView | null; say?: CoachJpKey };   // no `card` key: unchanged

export const PREGAME_START: PregameState = Object.freeze({
  stage: "idle", view: null, plan: null, offer: null, offered: null, first: null, profiles: null, card: null, said: Object.freeze([]),
  ready: false, offerShown: false, champion: null,
}) as PregameState;

const sameCard = (a: CardView | null, b: CardView | null): boolean => JSON.stringify(a) === JSON.stringify(b);

/** The page to offer: the plan's first, when the plan gives at least two to choose from. */
const pickOf = (plan: PreGamePlan | null): RunePick | null => (plan !== null && plan.runes.length >= 2 ? plan.runes[0] : null);

const held = (s: PregameState): boolean => s.offer !== null && s.offer !== "open" && s.offered !== null;

/**
 * The offer for `plan`: an import's result (imported, noSlot, failed) stays, with its page, until a different first
 * page is offered (R5), also over a poll that gives no page (R25); otherwise it is open when the runes function is on.
 */
function offerFor(s: PregameState, plan: PreGamePlan | null, runes: boolean): { offer: Offer | null; offered: RunePick | null } {
  const pick = pickOf(plan);
  if (pick === null) return held(s) ? { offer: s.offer, offered: s.offered } : { offer: null, offered: null };
  const kept = held(s) && samePick(s.offered!, pick);
  return { offer: kept ? s.offer : runes ? "open" : null, offered: pick };
}

/** The locked champion's points to work on, asked each time the card is built (a switch counts at the next step). */
const reminderOf = (s: PregameState, ctx: PregameCtx): readonly LessonKind[] => (s.champion !== null ? ctx.lessons(s.champion) : []);

/**
 * Ready once there is something to show (a plan or a reminder) and the opponent is sure or the draft reached
 * finalization; then ready for the rest of the run (R22).
 */
const readyNow = (s: PregameState, lessons: readonly LessonKind[]): boolean =>
  s.ready || (s.view !== null && (s.plan !== null || lessons.length > 0) && (s.plan?.opponent?.sure === true || s.view.timer === "finalization"));

/** The plan card when ready; null before, or with neither a plan nor a reminder. */
function selectCard(s: PregameState, ctx: PregameCtx, lessons: readonly LessonKind[]): CardView | null {
  return s.ready && (s.plan !== null || lessons.length > 0)
    ? planCard(s.plan, { plan: ctx.on("plan"), runes: ctx.on("runes"), offer: s.offer, lessons })
    : null;
}

/** The card holds a plan, not only the points to work on: `planReady` (« there is a plan ») is said for it (R25). */
const planShown = (s: PregameState, ctx: PregameCtx): boolean => selectCard(s, ctx, []) !== null;

const firstOf = (view: ChampSelectView | null, ctx: PregameCtx): number | null =>
  ctx.on("pourcentage") && ctx.model !== null && ctx.lists !== null && view !== null ? firstPercent(ctx.model, view, ctx.lists.champions) : null;

const loadCard = (s: PregameState, ctx: PregameCtx): CardView | null => loadingCard(s.first, ctx.on("profils") ? s.profiles : null);

/** Whether a card just built carries the offer row, as its builder marked it (R23, B-M6): fail-closed when the row was cut. */
function offerRowOn(s: PregameState, card: CardView | null): boolean {
  // No plan, no offer (offerFor): the flag is false while the plan is missing (plan 23 R25), also on a card of the
  // points to work on alone.
  if (s.stage !== "select" || s.offer !== "open" || s.offered === null || card?.kind !== "plan") return false;
  return typeof card.offer === "number" && card.offer >= 0 && card.offer < card.rows.length;
}

/** The step's answer: the card only when it differs from the one last sent, the phrase recorded in the run. */
function out(prev: PregameState, next: PregameState, card: CardView | null, say?: CoachJpKey): PregameStep {
  const state = { ...next, card, offerShown: offerRowOn(next, card), said: say ? [...next.said, say] : next.said };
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
      // The phase just before loading reads as "other" (to confirm (T19)): a finalized draft stays finalized, so
      // the probable opponent keeps its row.
      const view: ChampSelectView = i.view.timer === "other" && base.view?.timer === "finalization" ? { ...i.view, timer: "finalization" } : i.view;
      const plan = ctx.lists ? planOf(view, ctx.lists, ctx.builds) : null;
      const champion = view.champion === null ? null : ctx.lists?.champions.get(view.champion)?.key ?? null;
      const drafted: PregameState = { ...base, stage: "select", view, plan, champion, ...offerFor(base, plan, ctx.on("runes")) };
      const lessons = reminderOf(drafted, ctx);
      const next: PregameState = { ...drafted, ready: readyNow(drafted, lessons) };
      const card = selectCard(next, ctx, lessons);
      return out(s, next, card, card !== null && !next.said.includes("planReady") && planShown(next, ctx) ? "planReady" : undefined);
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
    case "loadingOver":
      // The in-game coach never took over (the Live API silent): the card goes, silently; the plan stays for n° 5 and 8.
      return s.stage === "loading" ? out(s, { ...s, stage: "game", offer: null, offered: null }, null) : { state: s };
    case "ended":
    case "gone":
      return reset(s);
    case "offer": {
      // Only for the page still offered (R21): a result for a page swapped away is dropped, the offer stays open.
      if (s.stage !== "select" || s.offered === null || !samePick(i.pick, s.offered)) return { state: s };
      const next: PregameState = { ...s, offer: i.result };
      const say = i.result === s.offer ? undefined : i.result === "imported" ? "runesImported" : "runesFailed";   // R4
      return out(s, next, selectCard(next, ctx, reminderOf(next, ctx)), say);
    }
    case "settings": {
      if (s.stage === "select") {
        // A card a switch shows first goes out silently and stands for the plan's phrase in this run (R24), when it holds
        // a plan (R25).
        const switched: PregameState = { ...s, ...offerFor(s, s.plan, ctx.on("runes")) };
        const lessons = reminderOf(switched, ctx);
        // A reminder switched on can make the card ready (no plan row before it).
        const offered: PregameState = { ...switched, ready: readyNow(switched, lessons) };
        const card = selectCard(offered, ctx, lessons);
        const first = card !== null && !offered.said.includes("planReady") && planShown(offered, ctx);
        return out(s, first ? { ...offered, said: [...offered.said, "planReady"] } : offered, card);
      }
      if (s.stage === "loading") {
        const next: PregameState = { ...s, first: firstOf(s.view, ctx) };
        return out(s, next, loadCard(next, ctx));
      }
      return { state: s };
    }
  }
}

/** The rune offer can be answered: champion select, offer open, and its row on the card last sent (R1, R23). */
export function offerOpen(s: PregameState): boolean {
  return s.stage === "select" && s.offer === "open" && s.offered !== null && s.offerShown;
}

/** The page to write at the « oui » moment, a copy; null unless the offer is open. The writer writes exactly it (R21). */
export function offeredPick(s: PregameState): RunePick | null {
  return offerOpen(s) && s.offered !== null ? { ...s.offered, perks: [...s.offered.perks] } : null;
}

/** What the in-game coach gets for messages n° 5 and n° 8: only the plan of the champion played (see `live`). */
export function matchPlanFrom(s: PregameState, on: (f: CoachFunction) => boolean): MatchPlan | null {
  return on("plan") && s.plan ? matchPlanOf(s.plan) : null;
}

