// Message n° 7: the enemy team's damage leans magic or physical; offers two items for the player's family.
import { t } from "../i18n.js";
import type { SnapshotPlayer } from "./liveData.js";
import { CHAMPIONS } from "./champions.js";
import { COACH_JP } from "./lines.js";
import type { CoachContext, MessageDef } from "./messages.js";

export const THREAT_SHARE = 0.65; export const THREAT_MIN_GOLD = 6000;
export type Threat = "magic" | "physical" | "mixed";
const KNOWN_MIN = 4;
const VALID_S = 60;

/** Share of the enemies' item value on magic damage; null below THREAT_MIN_GOLD or with fewer than 4 known champions. */
export function threatOf(enemies: readonly SnapshotPlayer[]): Threat | null {
  const known = enemies.filter((p) => Object.hasOwn(CHAMPIONS, p.champion));
  if (known.length < KNOWN_MIN) return null;
  const total = known.reduce((sum, p) => sum + p.itemValue, 0);
  if (total < THREAT_MIN_GOLD) return null;
  const share = known.filter((p) => CHAMPIONS[p.champion].damage === "ap").reduce((sum, p) => sum + p.itemValue, 0) / total;
  return share >= THREAT_SHARE ? "magic" : share <= 1 - THREAT_SHARE ? "physical" : "mixed";
}

const enemiesOf = (ctx: CoachContext): SnapshotPlayer[] => {
  const { players, me } = ctx.snapshot;
  return players.filter((p) => p.team !== players[me].team);
};

// `n` (the changes so far) joins `last` in the state: the key `threat:<threat>:<n>` needs it.
export const threatMessage: MessageDef<{ last: Threat | null; n: number }> = {
  id: 7,
  init: () => ({ last: null, n: 0 }),
  step(state, ctx) {
    const threat = threatOf(enemiesOf(ctx));
    if ((threat !== "magic" && threat !== "physical") || threat === state.last) return { state, pending: [] };
    const n = state.n + 1;
    const own = ctx.snapshot.players[ctx.snapshot.me].champion;
    const family = Object.hasOwn(CHAMPIONS, own) ? CHAMPIONS[own].family : "front";
    return {
      state: { last: threat, n },
      pending: [{
        key: `threat:${threat}:${n}`, until: ctx.snapshot.time + VALID_S,
        valid: (c) => threatOf(enemiesOf(c)) === threat,
        line: () => ({
          jp: COACH_JP.threat,
          fr: t(threat === "magic" ? "coach.msg.threatMagic" : "coach.msg.threatPhysical", { choices: t(`coach.choice.${threat}.${family}` as Parameters<typeof t>[0]) }),
        }),
      }],
    };
  },
};
