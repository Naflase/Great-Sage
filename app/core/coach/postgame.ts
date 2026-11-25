// The facts of a finished game and the points to work on (plan 24): a pure follower of the coach's
// events, no clock or I/O of its own. It keeps no identity: only the champion key, numbers and item ids.
import { t } from "../i18n.js";
import { textLength } from "../untrusted.js";
import { buildKey } from "./buildTable.js";
import type { GameSnapshot, Position } from "./liveData.js";
import type { MatchPlan } from "./messages.js";
import type { CoachEvent } from "./session.js";

export type LessonKind = "deaths" | "cs" | "vision" | "kp";
export const LESSON_ORDER: readonly LessonKind[] = ["deaths", "cs", "vision", "kp"];
export const LESSONS_MAX = 3;
export const REPORT_MIN_S = 300; export const EARLY_S = 900; export const EARLY_WINDOW_S = 60; export const SEEN_MAX = 40;
export const EARLY_DEATHS = 3; export const CS_GAP = 0.5; export const VISION_MIN = 0.5; export const VISION_MIN_SUPPORT = 1.5;
export const KP_MIN = 0.35; export const KP_MIN_KILLS = 10;

export interface Seen { id: number; price: number; minute: number | null }   // first time in the player's inventory; null: already there when a resumed game was joined
export interface Follow { champion: string; startedAt: number; resumed: boolean; deathsEarly: number | null; seen: Seen[] }
export interface GameFacts {
  champion: string; position: Position | null; result: "Win" | "Lose"; seconds: number;
  cs: number; kills: number; assists: number; teamKills: number; vision: number;
  deathsEarly: number | null;   // the player's deaths at the first poll in [EARLY_S, EARLY_S + EARLY_WINDOW_S); null when not seen
  seen: readonly Seen[];
}

const mine = (s: GameSnapshot) => s.players[s.me];

/** `seen` with the items of `s` not yet in it, at `minute`; an id keeps its first minute, at most SEEN_MAX ids. */
function withItems(seen: Seen[], s: GameSnapshot, minute: number | null): Seen[] {
  let out = seen;
  for (const item of mine(s).items) {
    if (out.length >= SEEN_MAX) break;
    if (!out.some((x) => x.id === item.id)) out = [...out, { id: item.id, price: item.price, minute }];
  }
  return out;
}

/** The player's deaths at the first poll inside the early window of a game followed from before it; never guessed after a gap. */
function withEarlyDeaths(f: Follow, s: GameSnapshot): Follow {
  const inWindow = EARLY_S <= s.time && s.time < EARLY_S + EARLY_WINDOW_S;
  return f.deathsEarly === null && f.startedAt < EARLY_S && inWindow ? { ...f, deathsEarly: mine(s).deaths } : f;
}

export function stepFollow(s: Follow | null, e: CoachEvent): { state: Follow | null; facts?: GameFacts | null } {
  switch (e.type) {
    case "start": {
      const snap = e.snapshot;
      const begun: Follow = {
        champion: mine(snap).champion, startedAt: snap.time, resumed: e.resumed, deathsEarly: null,
        seen: withItems([], snap, e.resumed ? null : Math.floor(snap.time / 60)),
      };
      return { state: withEarlyDeaths(begun, snap) };
    }
    case "tick": {
      if (s === null) return { state: null };
      const snap = e.snapshot;
      return { state: withEarlyDeaths({ ...s, seen: withItems(s.seen, snap, Math.floor(snap.time / 60)) }, snap) };
    }
    case "end": {
      const last = e.last;
      if (s === null || e.result === null || last.time < REPORT_MIN_S) return { state: null, facts: null };
      const me = mine(last);
      return {
        state: null,
        facts: {
          champion: s.champion, position: me.position, result: e.result, seconds: Math.round(last.time),
          cs: me.cs, kills: me.kills, assists: me.assists,
          teamKills: last.players.reduce((sum, p) => (p.team === me.team ? sum + p.kills : sum), 0),
          vision: me.wardScore,   // to confirm (plan 24 T14): the client's vision score
          deathsEarly: s.deathsEarly, seen: s.seen,
        },
      };
    }
  }
}

export const perMinute = (n: number, seconds: number): number => (seconds > 0 ? n / (seconds / 60) : 0);

/** The plan, only when made for that champion (or for none): a dodge may leave another champion's plan. */
export function planFor(plan: MatchPlan | null, champion: string): MatchPlan | null {
  return plan && (plan.champion === undefined || buildKey(plan.champion) === buildKey(champion)) ? plan : null;
}

/**
 * Each rule on the facts: `judged` when the game could tell (the early deaths seen, a CS target off support, 15:00 of
 * game, KP_MIN_KILLS team kills), `holds` when the point is then one to work on.
 */
function rules(f: GameFacts, plan: MatchPlan | null): Record<LessonKind, { judged: boolean; holds: boolean }> {
  const target = planFor(plan, f.champion)?.csPerMin ?? null;
  const support = f.position === "UTILITY";
  const deaths = f.deathsEarly !== null, cs = target !== null && !support, vision = f.seconds >= EARLY_S, kp = f.teamKills >= KP_MIN_KILLS;
  return {
    deaths: { judged: deaths, holds: deaths && f.deathsEarly! >= EARLY_DEATHS },
    cs: { judged: cs, holds: cs && perMinute(f.cs, f.seconds) < target! - CS_GAP },
    vision: { judged: vision, holds: vision && perMinute(f.vision, f.seconds) < (support ? VISION_MIN_SUPPORT : VISION_MIN) },
    kp: { judged: kp, holds: kp && (f.kills + f.assists) / f.teamKills < KP_MIN },
  };
}

/** The points to work on, fixed rules on the facts, in LESSON_ORDER, at most LESSONS_MAX. */
export function lessonsOf(f: GameFacts, plan: MatchPlan | null): LessonKind[] {
  const r = rules(f, plan);
  return LESSON_ORDER.filter((k) => r[k].holds).slice(0, LESSONS_MAX);
}

/** The kinds this game could not judge, in LESSON_ORDER: a stored point of such a kind is kept at the write (R27). */
export function unjudgedOf(f: GameFacts, plan: MatchPlan | null): LessonKind[] {
  const r = rules(f, plan);
  return LESSON_ORDER.filter((k) => !r[k].judged);
}

/** « À retenir : a · b · c », the last points dropped until the row fits `max` code points; a point is never clipped. */
export function pointsRow(points: readonly string[], max: number): string | null {
  for (let n = points.length; n >= 1; n--) {
    const row = t("coach.lessons", { points: points.slice(0, n).join(" · ") });
    if (textLength(row) <= max) return row;
  }
  return null;
}
