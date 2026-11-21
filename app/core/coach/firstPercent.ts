// The first percentage: the win model read at the loading screen, from the two teams and the side only.
// No profile, rank, mastery or name can reach it: the signature has no such parameter.
import type { GameSnapshot, SnapshotPlayer, Team } from "./liveData.js";
import type { ChampSelectView, ChampionInfo } from "./lcuData.js";
import { percentOf, type WinModel } from "./winModel.js";

/** The game as it will be at 0:00, or null when a side, the player's champion, four allies or five enemies are missing or unknown. */
export function loadingSnapshot(view: ChampSelectView, champions: ReadonlyMap<number, ChampionInfo>): GameSnapshot | null {
  if (view.side === null || view.champion === null || view.allies.length !== 4 || view.enemies.length !== 5) return null;
  const mine: Team = view.side;
  const theirs: Team = mine === "ORDER" ? "CHAOS" : "ORDER";
  const ids = [view.champion, ...view.allies, ...view.enemies];
  const players: SnapshotPlayer[] = [];
  for (let i = 0; i < ids.length; i++) {
    const info = champions.get(ids[i]);
    if (info === undefined) return null;
    players.push({ champion: info.key, championName: info.name, riotId: null, team: i < 5 ? mine : theirs, position: null, level: 1, bot: false,
      dead: false, respawnIn: 0, kills: 0, deaths: 0, assists: 0, cs: 0, wardScore: 0, items: [], itemValue: 0 });
  }
  return { time: 0, me: 0, opponent: null, gold: 0, players, events: [] };
}

// A champion the model's table does not know counts as zero in the features (no family, no damage): the number is still given.
// A champion the model's table does not know counts as zero in the features (no family, no damage): a number is still given.
/** The active player's win estimate at 0:00, in percent; null when the teams are not complete. */
export function firstPercent(model: WinModel, view: ChampSelectView, champions: ReadonlyMap<number, ChampionInfo>): number | null {
  const snapshot = loadingSnapshot(view, champions);
  return snapshot === null ? null : percentOf(model, snapshot);
}
