// Test-only win models. PLACEHOLDER_FILE is a frozen copy of plan 22 T1's placeholder weights: tests that
// pin numbers use it, so training new weights (T14) breaks none. goldModel reads only the item lead,
// and at() builds a snapshot that goldModel reads as a chosen percentage.
import type { GameSnapshot, SnapshotPlayer } from "../coach/liveData.js";
import { FEATURES, loadWinModel, type Feature, type WinModel, type WinWeightsFile } from "../coach/winModel.js";
import { snapshot } from "./coachFixture.js";

function deepFreeze<T>(o: T): T {
  if (typeof o === "object" && o !== null) {
    for (const v of Object.values(o)) deepFreeze(v);
    Object.freeze(o);
  }
  return o;
}

export const PLACEHOLDER_FILE: WinWeightsFile = deepFreeze({
  v: 1,
  placeholder: true,
  meta: { patch: null, platform: null, tier: null, games: 0, trainedAt: null },
  knots: [0, 600, 1200, 1800, 2400],
  features: [...FEATURES],
  weights: {
    side: [0.04, 0.04, 0.04, 0.04, 0.04],
    gold: [0.40, 0.35, 0.25, 0.18, 0.14],
    kills: [0.05, 0.04, 0.03, 0.02, 0.02],
    levels: [0.05, 0.05, 0.04, 0.03, 0.03],
    turrets: [0.15, 0.15, 0.12, 0.10, 0.10],
    inhibs: [0, 0.30, 0.40, 0.50, 0.60],
    dragons: [0.10, 0.10, 0.12, 0.12, 0.12],
    soul: [0, 0, 0.50, 0.60, 0.70],
    barons: [0, 0, 0.10, 0.10, 0.10],
    baronBuff: [0, 0, 0.60, 0.70, 0.80],
    elderBuff: [0, 0, 0, 0.90, 1.00],
    heralds: [0.10, 0.10, 0.05, 0, 0],
    grubs: [0.05, 0.05, 0.03, 0, 0],
    atakhan: [0, 0, 0.20, 0.20, 0.20],
    front: [0, 0, 0, 0, 0],
    carry: [0, 0, 0, 0, 0],
    mixed: [0, 0, 0, 0, 0],
  },
  calibration: null,
});

export function placeholderModel(): WinModel {
  return loadWinModel(PLACEHOLDER_FILE)!;
}

/** Knots [0, 3600], weight 1 on "gold", 0 elsewhere: p = σ(item lead in thousands).
 * A placeholder model: usableModel refuses it without allowPlaceholder. */
export function goldModel(): WinModel {
  const weights = Object.fromEntries(FEATURES.map((f) => [f, f === "gold" ? [1, 1] : [0, 0]])) as Record<Feature, number[]>;
  return loadWinModel({ ...PLACEHOLDER_FILE, knots: [0, 3600], weights })!;
}

/** The fixture at `time` (me: Joueur1, ORDER) with an item lead that goldModel() reads as `pct` %; no event unless given. */
export function at(pct: number, time: number, events: GameSnapshot["events"] = []): GameSnapshot {
  const p = pct / 100;
  const lead = Math.log(p / (1 - p)) * 1000;
  const players: SnapshotPlayer[] = snapshot().players.map((pl) => ({ ...pl, items: [], itemValue: 0 }));
  const i = lead >= 0 ? 0 : 5;
  const value = Math.abs(lead);
  players[i] = { ...players[i], items: value > 0 ? [{ id: 1001, price: value, count: 1 }] : [], itemValue: value };
  return snapshot({ time, events, players });
}
