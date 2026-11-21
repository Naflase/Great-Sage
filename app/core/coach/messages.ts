// The coach's message contract: each message is a def that steps on every poll and pends facts;
// the engine (engine.ts) says them one at a time by priority. Plan 22's personal-level messages
// and plan 23's match plan plug in here.
import type { Line } from "../lines.js";
import type { GameSnapshot, LiveEvent } from "./liveData.js";
import type { CoachFunction } from "./settings.js";

export type MessageId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;                    // the spec's numbers
export const PRIORITY: Record<MessageId, number> = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8 }; // lower goes first
export const MESSAGE_FUNCTION: Record<MessageId, CoachFunction> =
  { 1: "objectifs", 2: "pourcentage", 3: "pourcentage", 4: "surnombre", 5: "objets", 6: "duel", 7: "objets", 8: "bilans" };
export interface PlannedItem { id: number; name: string; price: number; components: readonly number[] }
export interface MatchPlan { items: readonly PlannedItem[]; csPerMin: number | null; champion?: string }   // supplied by plan 23; champion: the key the plan was made for
export interface CoachContext { snapshot: GameSnapshot; fresh: readonly LiveEvent[]; plan: MatchPlan | null }
export interface Pending {
  key: string;                          // one per fact: the same key is never queued twice in a game
  until: number;                        // game seconds: dropped unsaid after that
  valid(ctx: CoachContext): boolean;    // « still true », asked again just before it goes out
  line(ctx: CoachContext): Line;        // built when it goes out
}
export interface MessageDef<S = unknown> { id: MessageId; init(): S; step(state: S, ctx: CoachContext): { state: S; pending: Pending[] } }
