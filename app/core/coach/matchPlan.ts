// The plan of a champion select: who the player is probably against, which rune pages and starting items
// the table offers, when the champion is strong or weak, a CS target. Pure; it states facts and choices,
// never an order. It reads the builds table and the client's own lists only: no enemy summoner spell, no
// enemy ultimate, no map position, no rank and no identity. An empty table gives no data rows.
import type { Position } from "./liveData.js";
import type { GameItem, ChampionInfo, ChampSelectView } from "./lcuData.js";
import { BUCKET_MIN_GAMES, CHOICES_MAX, LENGTHS, type Builds, type Length } from "./buildTable.js";
import type { MatchPlan, PlannedItem } from "./messages.js";

export const OPPONENT_SURE = 0.75; export const OPPONENT_OTHER_MAX = 0.25; export const OPPONENT_MIN = 0.10;
export const STRONG_RATE = 0.52; export const WEAK_RATE = 0.48;
const POSITION_MIN = 0.5;
const POSITIONS: readonly Position[] = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"];

export interface ClientLists { champions: ReadonlyMap<number, ChampionInfo>; items: ReadonlyMap<number, GameItem>; perks: ReadonlyMap<number, string | null>; styles: ReadonlySet<number> }
export interface Opponent { champion: string; name: string | null; sure: boolean }
export interface RunePick { keystone: string; primary: number; sub: number; perks: number[] }
export interface PreGamePlan {
  champion: string; position: Position; opponent: Opponent | null;
  matchup: { rate: number; games: number } | null;   // rate: whole percent
  runes: RunePick[]; starts: string[]; core: PlannedItem[];   // starts: each starting set named by its most expensive item
  strong: Length | null; weak: Length | null; csPerMin: number | null;
}

/** The assigned position, else (blind pick) the position the champion is played at most, when at least half of the time. */
export function positionOf(view: ChampSelectView, champion: string, builds: Builds): Position | null {
  if (view.position !== null) return view.position;
  let best: Position | null = null, bestShare = 0;
  for (const p of POSITIONS) {
    const share = builds.share(champion, p);
    if (share > bestShare) { best = p; bestShare = share; }
  }
  return best !== null && bestShare >= POSITION_MIN ? best : null;
}

/** Every way to give n slots one position each, in lexicographic order of the position indexes. */
function* assignments(n: number): Generator<number[]> {
  const used = new Array<boolean>(n).fill(false), cur: number[] = [];
  function* go(): Generator<number[]> {
    if (cur.length === n) { yield [...cur]; return; }
    for (let i = 0; i < n; i++) {
      if (used[i]) continue;
      used[i] = true; cur.push(i);
      yield* go();
      cur.pop(); used[i] = false;
    }
  }
  yield* go();
}

/**
 * The enemy on `position`. Sure when he alone is nearly always there and no other enemy could be; otherwise, once
 * the five enemies are shown (finalization), the likeliest assignment of the five positions names him, not sure,
 * and only when the table gives him that position at all. The client gives no enemy position (to confirm (T19)).
 */
export function opponentOf(view: ChampSelectView, position: Position, lists: ClientLists, builds: Builds): Opponent | null {
  const enemies = view.enemies.flatMap((id) => { const c = lists.champions.get(id); return c ? [c] : []; });
  const named = (c: ChampionInfo, sure: boolean): Opponent => ({ champion: c.key, name: c.name, sure });
  const sureOnes = enemies.filter((e) => builds.share(e.key, position) >= OPPONENT_SURE);
  if (sureOnes.length === 1 && enemies.every((e) => e === sureOnes[0] || builds.share(e.key, position) < OPPONENT_OTHER_MAX)) {
    return named(sureOnes[0], true);
  }
  if (view.timer !== "finalization" || enemies.length !== POSITIONS.length) return null;
  const at = POSITIONS.indexOf(position);
  let best: number[] | null = null, bestScore = -Infinity;
  for (const a of assignments(POSITIONS.length)) {
    const score = a.reduce((sum, p, i) => sum + Math.log(builds.share(enemies[i].key, POSITIONS[p]) + 0.01), 0);
    if (score > bestScore) { best = a; bestScore = score; }   // the first of equals stays
  }
  const who = best === null ? -1 : best.indexOf(at);
  return who >= 0 && builds.share(enemies[who].key, position) >= OPPONENT_MIN ? named(enemies[who], false) : null;
}

function startName(ids: readonly number[], items: ReadonlyMap<number, GameItem>): string | null {
  let top: GameItem | null = null;
  for (const id of ids) {
    const it = items.get(id);
    if (!it) return null;   // a set with an unknown id is dropped
    if (top === null || it.price > top.price || (it.price === top.price && it.id < top.id)) top = it;
  }
  return top?.name ?? null;
}

/** null until the player's champion is locked and its position is known. */
export function planOf(view: ChampSelectView, lists: ClientLists, builds: Builds): PreGamePlan | null {
  if (view.champion === null) return null;
  const me = lists.champions.get(view.champion);
  if (!me) return null;
  const position = positionOf(view, me.key, builds);
  if (position === null) return null;
  const opponent = opponentOf(view, position, lists, builds);
  const found = opponent ? builds.matchup(me.key, position, opponent.champion) : null;
  const matchup = found ? { rate: Math.round((100 * found.wins) / found.games), games: found.games } : null;
  const entry = builds.entry(me.key, position);
  const plan: PreGamePlan = { champion: me.key, position, opponent, matchup, runes: [], starts: [], core: [], strong: null, weak: null, csPerMin: null };
  if (!entry) return plan;

  const runes: RunePick[] = [];
  for (const r of entry.runes) {
    const keystone = lists.perks.get(r.perks[0]);
    if (!lists.styles.has(r.primary) || !lists.styles.has(r.sub) || !r.perks.every((p) => lists.perks.has(p)) || keystone == null) continue;
    runes.push({ keystone, primary: r.primary, sub: r.sub, perks: [...r.perks] });
    if (runes.length === CHOICES_MAX) break;
  }
  const starts: string[] = [];
  for (const s of entry.starts) {
    const name = startName(s.items, lists.items);
    if (name !== null && !starts.includes(name)) starts.push(name);
    if (starts.length === CHOICES_MAX) break;
  }
  const core = entry.core.flatMap((id): PlannedItem[] => {
    const it = lists.items.get(id);
    return it ? [{ id, name: it.name, price: it.price, components: [...it.components] }] : [];
  });

  let strong: Length | null = null, strongRate = -1, weak: Length | null = null, weakRate = 2;
  entry.lengths.forEach((b, i) => {
    if (b.games < BUCKET_MIN_GAMES) return;
    const rate = b.wins / b.games;
    if (rate > strongRate) { strongRate = rate; strong = LENGTHS[i]; }
    if (rate < weakRate) { weakRate = rate; weak = LENGTHS[i]; }
  });
  return { ...plan, runes, starts, core, strong: strongRate >= STRONG_RATE ? strong : null,
    weak: weakRate <= WEAK_RATE ? weak : null, csPerMin: entry.csPerMin };
}

export const matchPlanOf = (p: PreGamePlan): MatchPlan => ({ items: p.core, csPerMin: p.csPerMin, champion: p.champion });

export const samePick = (a: RunePick, b: RunePick): boolean =>
  a.primary === b.primary && a.sub === b.sub && a.perks.length === b.perks.length && a.perks.every((p, i) => p === b.perks[i]);
