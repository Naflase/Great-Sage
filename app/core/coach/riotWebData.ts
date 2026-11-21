// Facts about Riot's web API answers and the user's development key. T14 adds the paths and the parsers.
// The host and the header are named only in electron/coach/riotWeb.ts (core/tests/coachNoWebApi.test.ts).

/** A Riot development key: « RGAPI- » then a lowercase UUID. */
export const RIOT_KEY_SHAPE = /^RGAPI-[0-9a-f-]{36}$/;

// The players' profiles at the loading screen. Every shape below is documented by Riot and has never been seen on
// a real answer. // to confirm (T19)
//
// Never read, whatever an answer carries: spectator `spell1Id`, `spell2Id`, `perks`, `riotId`, `summonerId`,
// `profileIconId`, `bannedChampions`; league `leaguePoints`, `hotStreak`, `veteran`, `freshBlood`, `inactive`,
// `miniSeries`, `leagueId`. A profile holds exactly: tier and division, wins and losses, three champion ids.
// A puuid is an opaque lookup key: it lives in memory only, never in a row, a log or an object that reaches a window.
import { formatNumber, t } from "../i18n.js";
import { cleanShort } from "../untrusted.js";
import { CARD_ROW_MAX, PROFILE_ROW_MAX, TEAM_ROWS, type ProfileRows } from "./card.js";
import { isPuuid } from "./lcuData.js";
import type { Team } from "./liveData.js";

/** A puuid only enters a path when it has the shape of one (lcuData's single definition): a caller's mistake cannot forge a path. */
const puuidIn = (puuid: string): string => {
  if (!isPuuid(puuid)) throw new RangeError("riot web: not a puuid");
  return encodeURIComponent(puuid);
};
export const activeGamePath = (puuid: string): string => `/lol/spectator/v5/active-games/by-summoner/${puuidIn(puuid)}`;   // to confirm (T19)
export const leaguePath = (puuid: string): string => `/lol/league/v4/entries/by-puuid/${puuidIn(puuid)}`;                  // to confirm (T19)
export const masteryPath = (puuid: string): string => `/lol/champion-mastery/v4/champion-masteries/by-puuid/${puuidIn(puuid)}/top?count=3`;   // to confirm (T19)

export const TIERS = ["IRON", "BRONZE", "SILVER", "GOLD", "PLATINUM", "EMERALD", "DIAMOND", "MASTER", "GRANDMASTER", "CHALLENGER"] as const;
export type Tier = (typeof TIERS)[number];
export interface Participant { puuid: string; team: Team; championId: number; bot: boolean }
/** division is null from MASTER up. */
export interface SoloRank { tier: Tier; division: "I" | "II" | "III" | "IV" | null; wins: number; losses: number }
/** champion: the display name. */
export interface Profile { ally: boolean; champion: string; rank: SoloRank | "unranked" | null; favourites: string[] }

const SOLO_QUEUE = "RANKED_SOLO_5x5";   // to confirm (T19)
const DIVISIONS = ["I", "II", "III", "IV"] as const;
const FIRST_NO_DIVISION = TIERS.indexOf("MASTER");
const GAME_SIDES = new Map<unknown, Team>([[100, "ORDER"], [200, "CHAOS"]]);   // to confirm (T19)
const PLAYERS = 10;
const ENTRIES_MAX = 10;
const GAMES_MAX = 20_000;
const FAVOURITES = 3;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const own = (o: unknown, k: string): unknown => (isObj(o) && Object.hasOwn(o, k) ? o[k] : undefined);
const isInt = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const isChampionId = (v: unknown): v is number => isInt(v, 1, Number.MAX_SAFE_INTEGER);

/**
 * spectator-v5 active game: the queue, the map and exactly ten participants, or null. A bot's puuid is not read (a bot has
 * none worth keeping and it is never looked up); a player's must have a puuid's shape.
 */
export function parseActiveGame(body: unknown): { queue: number; map: number; participants: Participant[] } | null {
  try {
    const queue = own(body, "gameQueueConfigId"), map = own(body, "mapId"), list = own(body, "participants");
    if (!isInt(queue, 0, Number.MAX_SAFE_INTEGER) || !isInt(map, 0, Number.MAX_SAFE_INTEGER)) return null;
    if (!Array.isArray(list) || list.length !== PLAYERS) return null;
    const participants: Participant[] = [];
    for (const p of list) {
      if (!isObj(p)) return null;
      const bot = own(p, "bot"), team = GAME_SIDES.get(own(p, "teamId")), championId = own(p, "championId"), puuid = own(p, "puuid");
      if (typeof bot !== "boolean" || team === undefined || !isChampionId(championId)) return null;
      if (!bot && !isPuuid(puuid)) return null;
      participants.push({ puuid: bot ? "" : (puuid as string), team, championId, bot });
    }
    return { queue, map, participants };
  } catch {
    return null;
  }
}

/** league-v4 entries of a puuid: the solo-queue entry's tier, division and games; "unranked" without one; null when malformed. */
export function parseSoloRank(body: unknown): SoloRank | "unranked" | null {
  try {
    if (!Array.isArray(body) || body.length > ENTRIES_MAX || !body.every(isObj)) return null;
    const entry = body.find((e) => own(e, "queueType") === SOLO_QUEUE);
    if (entry === undefined) return "unranked";
    const tier = TIERS.find((x) => x === own(entry, "tier"));
    const wins = own(entry, "wins"), losses = own(entry, "losses");
    if (tier === undefined || !isInt(wins, 0, GAMES_MAX) || !isInt(losses, 0, GAMES_MAX)) return null;
    if (TIERS.indexOf(tier) >= FIRST_NO_DIVISION) return { tier, division: null, wins, losses };
    const division = DIVISIONS.find((d) => d === own(entry, "rank"));
    return division === undefined ? null : { tier, division, wins, losses };
  } catch {
    return null;
  }
}

/** champion-mastery-v4 top entries: the first three champion ids, in order. */
export function parseTopMastery(body: unknown): number[] {
  try {
    if (!Array.isArray(body)) return [];
    const ids: number[] = [];
    for (const e of body.slice(0, FAVOURITES)) {
      const id = own(e, "championId");
      if (isChampionId(id)) ids.push(id);
    }
    return ids;
  } catch {
    return [];
  }
}

const length = (s: string): number => Array.from(s).length;

function profileRow(p: Profile): string | null {
  const champion = cleanShort(p.champion, CARD_ROW_MAX);
  if (champion === null) return null;
  const r = p.rank;
  let row = champion;
  if (r === "unranked") row = t("coach.profile.unranked", { champion });
  else if (r !== null) {
    const games = r.wins + r.losses;
    row = games === 0
      ? t("coach.profile.unranked", { champion })
      : t("coach.profile.row", {
        champion,
        rank: r.division === null ? t(`coach.tier.${r.tier}`) : t("coach.rank", { tier: t(`coach.tier.${r.tier}`), division: r.division }),
        rate: Math.round((100 * r.wins) / games),
        games: formatNumber(games, undefined, { useGrouping: false }),
      });
  }
  const names = p.favourites.flatMap((n) => { const c = cleanShort(n, CARD_ROW_MAX); return c === null ? [] : [c]; }).slice(0, FAVOURITES);
  if (names.length > 0) {
    const withFavourites = t("coach.profile.favs", { row, names: names.join(", ") });
    if (length(withFavourites) <= PROFILE_ROW_MAX) row = withFavourites;
  }
  return row;
}

/** The loading card's rows: allies then enemies, at most TEAM_ROWS each. No row holds a Riot ID or a puuid. */
export function profileRows(profiles: readonly Profile[]): ProfileRows {
  const rows = (ally: boolean): string[] =>
    profiles.filter((p) => p.ally === ally).flatMap((p) => { const r = profileRow(p); return r === null ? [] : [r]; }).slice(0, TEAM_ROWS);
  return { allies: rows(true), enemies: rows(false) };
}
