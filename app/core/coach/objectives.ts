// The map's objectives, rebuilt from the whole event list of a snapshot: right after a reconnect too.
import type { GameSnapshot, Team } from "./liveData.js";

export const TIMERS = { dragonRespawn: 300, elderDelay: 360, baronFirst: 1200, baronRespawn: 360, inhibRespawn: 300 }; // seconds
export const SOUL_POINT = 3;   // dragons of one team: the next one gives the soul
export interface ObjectiveState {
  dragons: Record<Team, number>; soul: Team | null;        // elemental dragons; soul at SOUL_POINT + 1
  barons: Record<Team, number>; turretsLost: Record<Team, number>;
  dragonAt: number | null; elderAt: number | null; baronAt: number;  // next spawn, game seconds; null when unknown or none
  inhibs: Array<{ side: Team; lane: "L" | "C" | "R"; respawnAt: number }>;  // down now
}

export function objectiveState(s: GameSnapshot): ObjectiveState {
  const st: ObjectiveState = {
    dragons: { ORDER: 0, CHAOS: 0 }, soul: null, barons: { ORDER: 0, CHAOS: 0 }, turretsLost: { ORDER: 0, CHAOS: 0 },
    dragonAt: null, elderAt: null, baronAt: TIMERS.baronFirst, inhibs: [],
  };
  for (const e of s.events) {
    switch (e.kind) {
      case "DragonKill":
        if (e.dragon === "Elder") { st.elderAt = e.at + TIMERS.elderDelay; break; }
        if (st.soul !== null) break;
        if (e.team !== null && ++st.dragons[e.team] > SOUL_POINT) {
          st.soul = e.team;
          st.dragonAt = null;
          st.elderAt = e.at + TIMERS.elderDelay;
        } else {
          st.dragonAt = e.at + TIMERS.dragonRespawn;
        }
        break;
      case "BaronKill":
        if (e.team !== null) st.barons[e.team]++;
        st.baronAt = e.at + TIMERS.baronRespawn;
        break;
      case "TurretKilled":
        st.turretsLost[e.side]++;
        break;
      case "InhibKilled":
        st.inhibs.push({ side: e.side, lane: e.lane, respawnAt: e.at + TIMERS.inhibRespawn });
        break;
      case "InhibRespawned":
        st.inhibs = st.inhibs.filter((i) => i.side !== e.side || i.lane !== e.lane);
        break;
    }
  }
  st.inhibs = st.inhibs.filter((i) => i.respawnAt > s.time);
  return st;
}
