// Messages n° 2 and n° 3 of the coach: the win percentage moved by five points (and what happened),
// and the player's death with the percentage before and after. Nothing is said without the percentage.
import { t } from "../i18n.js";
import type { Line } from "../lines.js";
import { causeText, causesOf } from "./causes.js";
import { COACH_JP } from "./lines.js";
import type { MessageDef, Pending } from "./messages.js";
import { percentOf, type WinModel } from "./winModel.js";

export const SWING_POINTS = 5; export const SWING_GAP_S = 60; export const SWING_VALID_S = 20; export const DEATH_VALID_S = 15;

export interface SwingState { ref: number | null; refAt: number; lastAt: number; n: number }   // ref: the percentage last told (or seen at start)
export interface DeathState { last: number | null }                                              // the percentage of the previous poll

/** Message n° 2: the percentage differs from the last one told by SWING_POINTS or more, at most one line a minute; never on the tick of the player's own death (message 3 says it). */
export function swingMessage(model: WinModel): MessageDef<SwingState> {
  return {
    id: 2,
    init: () => ({ ref: null, refAt: 0, lastAt: -Infinity, n: 0 }),
    step(state, ctx) {
      const { snapshot: s } = ctx;
      const pct = percentOf(model, s);
      if (state.ref === null) return { state: { ref: pct, refAt: s.time, lastAt: -Infinity, n: 0 }, pending: [] };
      if (Math.abs(pct - state.ref) < SWING_POINTS || s.time - state.lastAt < SWING_GAP_S) return { state, pending: [] };
      const { ref, refAt } = state;
      const up = pct > ref;
      const next: SwingState = { ref: pct, refAt: s.time, lastAt: s.time, n: state.n + 1 };
      // The player's own death on this tick: message 3 says it with the percentage before and after (both are the
      // « pourcentage » function and read the same model), so the swing is moved on as if told but not said twice.
      if (ctx.fresh.some((e) => e.kind === "ChampionKill" && e.victim === s.me)) return { state: next, pending: [] };
      const pending: Pending = {
        key: `swing:${state.n + 1}`,
        until: s.time + SWING_VALID_S,
        valid: (c) => {
          const now = percentOf(model, c.snapshot);
          return up ? now - ref >= SWING_POINTS : ref - now >= SWING_POINTS;
        },
        line: (c): Line => {
          const p = percentOf(model, c.snapshot);
          const d = Math.abs(p - ref);
          const cause = causesOf(c.snapshot, refAt, c.snapshot.time).find((x) => x.ours === up);   // the same way as the swing
          const fr = cause
            ? t(up ? "coach.msg.swingUp" : "coach.msg.swingDown", { p, d, cause: causeText(cause) })
            : t(up ? "coach.msg.swingUpBare" : "coach.msg.swingDownBare", { p, d });
          return { jp: up ? COACH_JP.swingUp : COACH_JP.swingDown, fr };
        },
      };
      return { state: next, pending: [pending] };
    },
  };
}

/** Message n° 3: the player's death, with the percentage of the previous poll and of this one. */
export function deathMessage(model: WinModel): MessageDef<DeathState> {
  return {
    id: 3,
    init: () => ({ last: null }),
    step(state, ctx) {
      const { snapshot: s } = ctx;
      const pct = percentOf(model, s);
      const pending: Pending[] = [];
      if (state.last !== null && ctx.fresh.some((e) => e.kind === "ChampionKill" && e.victim === s.me)) {
        const deaths = s.players[s.me].deaths;
        const before = state.last;
        pending.push({
          key: `death:${deaths}`,
          until: s.time + DEATH_VALID_S,
          valid: () => true,
          line: () => ({ jp: COACH_JP.death, fr: t("coach.msg.death", { n: deaths, before, after: pct }) }),
        });
      }
      return { state: { last: pct }, pending };
    },
  };
}
