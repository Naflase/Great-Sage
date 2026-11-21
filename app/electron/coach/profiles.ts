// The players' public profiles at the loading screen, fetched with the user's own Riot key through the one web client
// (riotWeb.ts). Nothing here starts by itself: the caller decides when (the loading screen, never champion select), and
// asks once per game. For the nine other players, named by their champion only: the solo-queue tier and division,
// the win rate with its game count, and the three champions of highest mastery. No Riot ID or name is read. A puuid is
// an opaque lookup key that lives in the closure of one fetch: it is never in a returned profile, a log line or a window.
// A refused key, a busy answer or the time budget ending gives fewer profiles, never a throw and never a retry storm.
// Riot's answers have never been observed.   // to confirm (T19)
import { RIFT_MAP, RIFT_QUEUES, isPuuid, type ChampionInfo, type RiotPlatform } from "../../core/coach/lcuData.js";
import {
  activeGamePath, leaguePath, masteryPath, parseActiveGame, parseSoloRank, parseTopMastery, type Participant, type Profile,
} from "../../core/coach/riotWebData.js";
import type { RiotWeb, WebAnswer } from "./riotWeb.js";

// Worst case of one fetch, apart from the limiter's own waits: looking for the game takes ACTIVE_GAME_TRIES calls of at
// most RIOT_WEB_TIMEOUT_MS (5 s) and three waits of ACTIVE_GAME_EVERY_MS = 4 x 5 + 3 x 5 = 35 s; then the players' calls
// are started only within PROFILES_BUDGET_MS of the game found, and the last one may run its own 5 s timeout past it:
// 20 + 5 = 25 s. Total 60 s at the very most, usually a few seconds.
export const PROFILES_BUDGET_MS = 20_000;
export const ACTIVE_GAME_TRIES = 4;
export const ACTIVE_GAME_EVERY_MS = 5000;

export interface ProfilesFetch {
  fetch(o: { platform: RiotPlatform; me: string; champions: ReadonlyMap<number, ChampionInfo> }): Promise<Profile[] | null>;
  /** True once Riot refused the key during this launch: no further call is made until `reset()`. */
  off(): boolean;
  /** Clears « off »: the wiring calls it each time a key is saved. */
  reset(): void;
}

/** The display name of a champion, or null when the client's list does not know it. */
const nameOf = (champions: ReadonlyMap<number, ChampionInfo>, id: number): string | null => {
  const c = champions.get(id);
  return c === undefined ? null : (c.name ?? c.key);
};

export function createProfiles(o: { web: RiotWeb; now(): number; sleep(ms: number): Promise<void>; log(line: string): void }): ProfilesFetch {
  let off = false;
  let inFlight: Promise<Profile[] | null> | null = null;
  const log = (line: string): void => {
    try { o.log(line); } catch { /* a log that throws never breaks a profile */ }
  };
  /** Thrown inside a fetch to end it at once: the key was refused. */
  const REFUSED = Symbol("refused");
  const ask = async (platform: RiotPlatform, path: string): Promise<WebAnswer> => {
    const a = await o.web.get(platform, path);
    if (a.kind === "refused") throw REFUSED;
    return a;
  };

  /** The ten players of the game of `me`, or null: no game yet (after the tries), not a Rift game, or not readable. */
  async function game(platform: RiotPlatform, me: string): Promise<{ me: Participant; participants: Participant[] } | null> {
    for (let n = 1; n <= ACTIVE_GAME_TRIES; n++) {
      const a = await ask(platform, activeGamePath(me));
      if (a.kind === "none") {
        if (n < ACTIVE_GAME_TRIES) await o.sleep(ACTIVE_GAME_EVERY_MS);   // the game is not registered yet
        continue;
      }
      if (a.kind !== "ok") return null;   // busy or down: no retry, a late profile is useless
      const g = parseActiveGame(a.body);
      if (g === null || !RIFT_QUEUES.has(g.queue) || g.map !== RIFT_MAP) return null;
      // to confirm (T19): the player's puuid from the client (current-summoner) is the one the spectator answer carries
      const mine = g.participants.find((p) => !p.bot && p.puuid === me);
      return mine === undefined ? null : { me: mine, participants: g.participants };
    }
    return null;
  }

  async function run(platform: RiotPlatform, me: string, champions: ReadonlyMap<number, ChampionInfo>): Promise<Profile[] | null> {
    if (!isPuuid(me)) return null;
    const g = await game(platform, me);
    if (g === null) return null;
    const start = o.now();   // the players' budget runs from the game found: the waits for it have their own bound
    const inTime = (): boolean => o.now() - start < PROFILES_BUDGET_MS;
    const profiles: Profile[] = [];
    for (const p of g.participants) {
      if (p.bot || p.puuid === me) continue;
      const champion = nameOf(champions, p.championId);
      if (champion === null) continue;   // a champion the client does not know: no profile
      let rank: Profile["rank"] = null;
      let favourites: string[] = [];
      if (inTime()) {
        const l = await ask(platform, leaguePath(p.puuid));
        if (l.kind === "ok") rank = parseSoloRank(l.body);
      }
      if (inTime()) {
        const m = await ask(platform, masteryPath(p.puuid));
        if (m.kind === "ok") favourites = parseTopMastery(m.body).flatMap((id) => { const n = nameOf(champions, id); return n === null ? [] : [n]; });
      }
      profiles.push({ ally: p.team === g.me.team, champion, rank, favourites });
    }
    // nothing to say about anyone (no rank, no favourite): the loading screen already shows the champions
    return profiles.some((p) => p.rank !== null || p.favourites.length > 0) ? profiles : null;
  }

  async function once(platform: RiotPlatform, me: string, champions: ReadonlyMap<number, ChampionInfo>): Promise<Profile[] | null> {
    try {
      const r = await run(platform, me, champions);
      log(r === null ? "profiles none" : `profiles ${r.length}`);
      return r;
    } catch (e) {
      if (e === REFUSED) {
        off = true;
        log("profiles off");
      } else {
        log("profiles none");   // whatever was thrown is dropped: it may name a puuid or an address
      }
      return null;
    }
  }

  return {
    off: () => off,
    reset() { off = false; },
    fetch({ platform, me, champions }) {
      if (off) return Promise.resolve(null);
      if (inFlight !== null) return inFlight;   // one fetch at a time: a second caller shares it, no extra call
      const p = once(platform, me, champions).finally(() => { if (inFlight === p) inFlight = null; });
      inFlight = p;
      return p;
    },
  };
}
