// What happened between two moments of a game, seen from the active player's team: the objectives,
// structures and fights that explain a move of the win percentage. Pure: reads the events of a snapshot.
import { t } from "../i18n.js";
import type { GameSnapshot, Team } from "./liveData.js";
import { SOUL_POINT } from "./objectives.js";

export type CauseKind = "elder" | "baron" | "soul" | "atakhan" | "inhib" | "ace" | "fight" | "dragon" | "herald" | "grubs" | "turret";
export const CAUSE_ORDER: readonly CauseKind[] = ["elder", "baron", "soul", "atakhan", "inhib", "ace", "fight", "dragon", "herald", "grubs", "turret"];
export const FIGHT_MIN_KILLS = 2;
export interface Cause { kind: CauseKind; ours: boolean }

/** The causes with `from < at <= to`, in CAUSE_ORDER (ours before theirs); one per kind and side. */
export function causesOf(s: GameSnapshot, from: number, to: number): Cause[] {
  const mine = s.players[s.me].team;
  const other: Team = mine === "ORDER" ? "CHAOS" : "ORDER";
  const seen = new Set<string>();
  const add = (kind: CauseKind, team: Team | null) => { if (team !== null) seen.add(`${kind}:${team === mine}`); };
  const elemental: Record<Team, number> = { ORDER: 0, CHAOS: 0 };
  let balance = 0;   // enemy victims minus allied victims, in the window
  for (const e of s.events) {
    const inside = e.at > from && e.at <= to;
    switch (e.kind) {
      case "DragonKill": {
        if (e.dragon === "Elder") { if (inside) add("elder", e.team); break; }
        const n = e.team === null ? 0 : ++elemental[e.team];
        if (inside) add(n === SOUL_POINT + 1 ? "soul" : "dragon", e.team);
        break;
      }
      case "BaronKill": if (inside) add("baron", e.team); break;
      case "AtakhanKill": if (inside) add("atakhan", e.team); break;
      case "HeraldKill": if (inside) add("herald", e.team); break;
      case "HordeKill": if (inside) add("grubs", e.team); break;
      case "Ace": if (inside) add("ace", e.team); break;
      case "InhibKilled": if (inside) add("inhib", e.side === mine ? other : mine); break;
      case "TurretKilled": if (inside) add("turret", e.side === mine ? other : mine); break;
      case "ChampionKill": {
        if (!inside || e.victim === null) break;
        const v = s.players[e.victim];
        if (v) balance += v.team === mine ? -1 : 1;
        break;
      }
    }
  }
  if (balance >= FIGHT_MIN_KILLS) add("fight", mine);
  else if (balance <= -FIGHT_MIN_KILLS) add("fight", other);
  const out: Cause[] = [];
  for (const kind of CAUSE_ORDER) for (const ours of [true, false]) if (seen.has(`${kind}:${ours}`)) out.push({ kind, ours });
  return out;
}

export function causeText(c: Cause): string {
  return t(`coach.cause.${c.kind}.${c.ours ? "ours" : "theirs"}`);
}
