// The training run of scripts/coach-train.ts as a function of stored matches, so the tests drive it without a disk.
// Reads no network and no environment. The weights module text comes back only when the held-out calibration ships.
import type { StoredMatch } from "../../core/coach/matchData.js";
import { inventoryAgrees, snapshotsOf } from "../../core/coach/matchData.js";
import {
  FEATURES, loadWinModel, P_MAX, P_MIN, shippable, SHIP, weightAt, winFeatures, type Calibration, type WinModel, type WinWeightsFile,
} from "../../core/coach/winModel.js";
import { calibrationOf, designRow, EARLY_S, fitLogistic, heldOut, ITERS, L2, LATE_S, toWeights, weightsModule } from "../../core/coach/winTrain.js";

export const TRAIN_KNOTS: readonly number[] = [0, 600, 1200, 1800, 2400];

export const TRAIN_HELP = `usage: npm run coach:train -- [--agree-without-consumables]
  Reads data/coach/matchs/ (see coach:matches), replays each game as snapshots, fits the win model on four games in
  five, measures its calibration on the fifth, prints it, and writes core/coach/winWeights.ts only when it ships
  (otherwise it writes nothing and exits 1).
  --agree-without-consumables  checks the replayed inventories against the final ones with consumables priced 0
                               (default: off); the snapshots always use the full prices
  --help                       print this and exit`;

export type TrainArgs = { kind: "help" } | { kind: "error"; message: string } | { kind: "run"; agreeWithoutConsumables: boolean };

/** Pure: reads no environment, no disk, no network. */
export function trainArgs(argv: readonly string[]): TrainArgs {
  if (argv.includes("--help") || argv.includes("-h")) return { kind: "help" };
  let agree = false;
  for (const [i, a] of argv.entries()) {
    if (a === "--agree-without-consumables") agree = true;
    else return { kind: "error", message: `unknown option at position ${i + 1}` };   // never echo it: it could be a key pasted by mistake
  }
  return { kind: "run", agreeWithoutConsumables: agree };
}

export interface TrainReport {
  games: number;          // games that passed the inventory check
  dropped: number;        // games inventoryAgrees refused
  heldGames: number; heldRows: number; trainRows: number;
  calibration: Calibration | null;
  misses: string[];       // the SHIP thresholds the calibration misses
  problem: string | null; // why nothing can be written
  module: string | null;  // the text of core/coach/winWeights.ts, only when it ships
}

/** The prices inventoryAgrees checks with: the full table, or with the consumables at 0 (they are used up before the final inventory). */
export function agreementPrices(prices: ReadonlyMap<number, number>, consumables: ReadonlySet<number>, withoutConsumables: boolean): ReadonlyMap<number, number> {
  return withoutConsumables ? new Map([...prices].map(([id, price]) => [id, consumables.has(id) ? 0 : price] as const)) : prices;
}

/** winProbability of a model for a snapshot whose features are `x` at `time`: the same sum, in the same order, with the same clamp. */
export function probabilityOf(m: WinModel, x: readonly number[], time: number): number {
  let z = 0;
  for (let j = 0; j < x.length; j++) z += weightAt(m.rows[j], m.knots, time) * x[j];
  return Math.min(P_MAX, Math.max(P_MIN, 1 / (1 + Math.exp(-z))));
}

export function trainModel(o: {
  matches: readonly StoredMatch[]; prices: ReadonlyMap<number, number>; consumables: ReadonlySet<number>;
  agreeWithoutConsumables: boolean; meta: { platform: string; tier: string; patch: string }; now(): Date;
}): TrainReport {
  const none = (problem: string, extra: Partial<TrainReport> = {}): TrainReport =>
    ({ games: 0, dropped: 0, heldGames: 0, heldRows: 0, trainRows: 0, calibration: null, misses: [], problem, module: null, ...extra });
  const agreePrices = agreementPrices(o.prices, o.consumables, o.agreeWithoutConsumables);

  // A game that cannot be checked or replayed (a malformed file) is dropped and counted, never a crash.
  // A game's snapshots (with their events) live only while that game is read: what is kept is a design row per
  // training snapshot, and { x, time, y } per held-out one, which is all the calibration needs once the model is fitted.
  const trainRows: Float64Array[] = [], trainY: Array<0 | 1> = [];
  const held: Array<{ x: number[]; time: number; y: 0 | 1 }> = [];
  let games = 0, dropped = 0, heldGames = 0;
  for (const m of o.matches) {
    try {
      if (!inventoryAgrees(m, agreePrices)) { dropped++; continue; }
      const snaps = snapshotsOf(m, o.prices).map(({ snapshot, win }) => ({ time: snapshot.time, y: (win ? 1 : 0) as 0 | 1, x: winFeatures(snapshot) }));
      const isHeld = heldOut(m.id);
      games++;
      if (isHeld) heldGames++;
      for (const { x, time, y } of snaps) {
        if (isHeld) held.push({ x, time, y });
        else { trainRows.push(designRow(x, time, TRAIN_KNOTS)); trainY.push(y); }
      }
    } catch {
      dropped++;
    }
  }
  if (games === 0) return none("no game left after the inventory check", { dropped });

  const base = { games, dropped, heldGames, heldRows: held.length, trainRows: trainRows.length };
  if (trainRows.length === 0) return none("no training row", base);
  if (!held.some((h) => h.time < EARLY_S)) return none(`no held-out row before ${EARLY_S / 60}:00, so the early-game calibration cannot be measured`, base);
  if (!held.some((h) => h.time >= LATE_S)) return none(`no held-out row from ${LATE_S / 60}:00, so the late-game accuracy cannot be measured`, base);

  try {
    return fitAndMeasure();
  } catch (err) {
    return none(`the fit failed: ${err instanceof Error ? err.message : "unknown error"}`, base);
  }

  function fitAndMeasure(): TrainReport {
    const theta = fitLogistic(trainRows, trainY, { l2: L2, iters: ITERS });
    const file: WinWeightsFile = {
      v: 1, placeholder: true, meta: { ...o.meta, games, trainedAt: o.now().toISOString() },
      knots: [...TRAIN_KNOTS], features: [...FEATURES], weights: toWeights(theta, TRAIN_KNOTS), calibration: null,
    };
    const candidate = loadWinModel(file);   // placeholder here only so that it loads before it has a calibration
    if (candidate === null) return none("the fitted weights are refused by loadWinModel (a weight beyond the limit or not finite)", base);

    const calibration = calibrationOf(held.map((h) => ({ p: probabilityOf(candidate, h.x, h.time), y: h.y, time: h.time })), heldGames);
    const misses = shipMisses(calibration);
    if (!shippable(calibration)) return { ...base, calibration, misses, problem: `the calibration misses: ${misses.join("; ")}`, module: null };
    return { ...base, calibration, misses, problem: null, module: weightsModule({ ...file, placeholder: false, calibration }) };
  }
}

/** The SHIP thresholds a calibration misses, in words, for the maintainer. */
export function shipMisses(c: Calibration): string[] {
  const out: string[] = [];
  if (c.games < SHIP.minGames) out.push(`${c.games} held-out games (need ${SHIP.minGames})`);
  if (!(c.logLoss < SHIP.logLoss)) out.push(`log loss ${c.logLoss.toFixed(3)} (need under ${SHIP.logLoss})`);
  if (!(c.ece <= SHIP.ece)) out.push(`ECE ${c.ece.toFixed(3)} (need at most ${SHIP.ece})`);
  for (const b of c.buckets) {
    if (b.n >= SHIP.bucketMin && !(b.ece <= SHIP.bucketEce)) out.push(`bucket ${b.from / 60}-${b.to === null ? "end" : b.to / 60} min ECE ${b.ece.toFixed(3)} (need at most ${SHIP.bucketEce})`);
  }
  if (!(c.early <= SHIP.early)) out.push(`early |p - 0.5| ${c.early.toFixed(3)} (need at most ${SHIP.early})`);
  if (!(c.late >= SHIP.lateAccuracy)) out.push(`late accuracy ${c.late.toFixed(3)} (need at least ${SHIP.lateAccuracy})`);
  return out;
}

/** The calibration as a small table. */
export function calibrationTable(c: Calibration): string[] {
  const f = (n: number, d = 3): string => (Number.isFinite(n) ? n.toFixed(d) : "n/a");
  const rows: Array<[string, string, string]> = [
    ["held-out games", String(c.games), `>= ${SHIP.minGames}`],
    ["held-out rows", String(c.rows), ""],
    ["log loss", f(c.logLoss), `< ${SHIP.logLoss}`],
    ["Brier", f(c.brier), ""],
    ["ECE", f(c.ece), `<= ${SHIP.ece}`],
    [`early |p - 0.5| (< ${EARLY_S / 60}:00)`, f(c.early), `<= ${SHIP.early}`],
    [`late accuracy (>= ${LATE_S / 60}:00)`, f(c.late), `>= ${SHIP.lateAccuracy}`],
    ...c.buckets.map((b): [string, string, string] =>
      [`${b.from / 60}-${b.to === null ? "end" : b.to / 60} min: ${b.n} rows`, `ECE ${f(b.ece)}, accuracy ${f(b.accuracy)}`, b.n >= SHIP.bucketMin ? `ECE <= ${SHIP.bucketEce}` : "too few rows to count"]),
  ];
  const w = Math.max(...rows.map((r) => r[0].length)), v = Math.max(...rows.map((r) => r[1].length));
  return rows.map(([a, b, c2]) => `${a.padEnd(w)}  ${b.padEnd(v)}  ${c2}`.trimEnd());
}
