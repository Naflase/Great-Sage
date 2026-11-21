// Message n° 4 of the coach: the numbers advantage (« 5 contre 3 pendant 28 s »), told right after an
// enemy dies while we are at least two players up, with how long it lasts. Only our advantage is told.
import { t } from "../i18n.js";
import { COACH_JP } from "./lines.js";
import type { GameSnapshot } from "./liveData.js";
import type { MessageDef, Pending } from "./messages.js";

export const OUTNUMBER_MIN = 2; export const OUTNUMBER_MIN_S = 10; export const OUTNUMBER_VALID_S = 7;   // a line takes 4.5 s; at real poll pace (1 s + latency) the first free tick is just past 5 s

export interface Outnumber { us: number; them: number; seconds: number }

/** Alive players per side and how long the lead holds; null under OUTNUMBER_MIN, with an unknown timer, or under OUTNUMBER_MIN_S. */
export function outnumber(s: GameSnapshot): Outnumber | null {
  const mine = s.players[s.me].team;
  let us = 0; let them = 0;
  const back: number[] = [];                      // respawnIn of the dead enemies
  for (const p of s.players) {
    if (p.team === mine) {
      if (!p.dead) us++;
    } else if (!p.dead) {
      them++;
    } else {
      if (!(p.respawnIn > 0)) return null;        // unknown: never guess
      back.push(p.respawnIn);
    }
  }
  const d = us - them;
  if (d < OUTNUMBER_MIN) return null;
  // The lead holds until the (d − OUTNUMBER_MIN + 1)-th enemy is back; allied respawns only widen the gap.
  const seconds = Math.floor(back.sort((a, b) => a - b)[d - OUTNUMBER_MIN]);
  return seconds < OUTNUMBER_MIN_S ? null : { us, them, seconds };
}

export const outnumberMessage: MessageDef<{ last: number }> = {
  id: 4,
  init: () => ({ last: -1 }),
  step(state, ctx) {
    const { snapshot: s } = ctx;
    const mine = s.players[s.me].team;
    let last = state.last;
    let id: number | null = null;
    for (const e of ctx.fresh) {
      if (e.id <= state.last) continue;
      const victim = e.kind === "ChampionKill" && e.victim !== null ? s.players[e.victim] : undefined;   // an unknown player counts for nobody
      const ours = e.kind === "Ace" ? e.team === mine : victim !== undefined && victim.team !== mine;
      if (!ours) continue;
      last = Math.max(last, e.id);
      id = Math.max(id ?? e.id, e.id);
    }
    if (id === null || outnumber(s) === null) return { state: { last }, pending: [] };
    const pending: Pending = {
      key: `outnumber:${id}`,
      until: s.time + OUTNUMBER_VALID_S,
      valid: (c) => outnumber(c.snapshot) !== null,
      line: (c) => {
        const o = outnumber(c.snapshot)!;
        return { jp: COACH_JP.outnumber, fr: t("coach.msg.outnumber", { us: o.us, them: o.them, s: o.seconds }) };
      },
    };
    return { state: { last }, pending: [pending] };
  },
};
