// Message n° 6: the caps crossed against the lane opponent (items, creeps). The text says
// « en objets » because the enemy's gold is not in the API. Silent without a known opponent.
// No level 6 line: Overwolf's League compliance guide forbids alerts when a power spike hits.
import { t } from "../i18n.js";
import { COACH_JP } from "./lines.js";
import type { CoachContext, MessageDef, Pending } from "./messages.js";
import type { SnapshotPlayer } from "./liveData.js";

export const GOLD_CAPS = [400, 1000, 2000]; export const CS_CAPS = [15, 30];
const VALID_S = 30;

const sides = (ctx: CoachContext): { me: SnapshotPlayer; opp: SnapshotPlayer } | null => {
  const { snapshot: s } = ctx;
  return s.opponent === null ? null : { me: s.players[s.me], opp: s.players[s.opponent] };
};

export const duelMessage: MessageDef<{ told: string[] }> = {
  id: 6,
  init: () => ({ told: [] }),
  step(state, ctx) {
    const pair = sides(ctx);
    if (!pair) return { state, pending: [] };
    const { me, opp } = pair;
    const told = [...state.told];
    const pending: Pending[] = [];
    const until = ctx.snapshot.time + VALID_S;
    const champion = (): string => opp.championName ?? t("coach.opponent");
    const spoken = (ahead: boolean) => (ahead ? COACH_JP.ahead : COACH_JP.behind);

    /** The highest cap newly reached by |d| on this side; every cap up to it is told with it. */
    const caps = (kind: "gold" | "cs", values: (p: { me: SnapshotPlayer; opp: SnapshotPlayer }) => number, list: number[], ahead: string, behind: string, param: string) => {
      const d = values(pair);
      const sign = d > 0 ? "+" : "-";
      const fresh = list.filter((cap) => Math.abs(d) >= cap && !told.includes(`${kind}:${sign}:${cap}`));
      if (fresh.length === 0) return;
      const cap = Math.max(...fresh);
      for (const c of list) if (c <= cap) told.push(`${kind}:${sign}:${c}`);
      pending.push({
        key: `${kind}:${sign}:${cap}`, until,
        valid: (c) => {
          const now = sides(c);
          return now !== null && Math.sign(values(now)) === Math.sign(d) && Math.abs(values(now)) >= cap;
        },
        line: () => ({ jp: spoken(d > 0), fr: t((d > 0 ? ahead : behind) as Parameters<typeof t>[0], { [param]: cap, champion: champion() }) }),
      });
    };
    caps("gold", (p) => p.me.itemValue - p.opp.itemValue, GOLD_CAPS, "coach.msg.goldAhead", "coach.msg.goldBehind", "gold");
    caps("cs", (p) => p.me.cs - p.opp.cs, CS_CAPS, "coach.msg.csAhead", "coach.msg.csBehind", "n");

    return { state: { told }, pending };
  },
};
