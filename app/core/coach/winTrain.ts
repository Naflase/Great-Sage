// The maintainer's side of the win model: the logistic fit, the calibration measures, the held-out split and
// the text of the generated weights module. Used only by scripts/coach-train.ts, never by the running app.
// Classical statistics, no dependency: Newton steps with a Cholesky solve written below.
import { FEATURES, loadWinModel, type Bucket, type Calibration, type Feature, type WinWeightsFile } from "./winModel.js";

export const L2 = 1; export const ITERS = 25; export const TOL = 1e-6; export const BINS = 10;
export const BUCKETS: ReadonlyArray<readonly [number, number | null]> = [[0, 600], [600, 1200], [1200, 1800], [1800, null]];
export const EARLY_S = 180; export const LATE_S = 1200;
const P_EDGE = 1e-15;   // keeps ln p finite when a caller hands over exactly 0 or 1

/** The knots' weights at `time`, summing to 1: weightAt's linear interpolation written as a basis. */
export function hats(time: number, knots: readonly number[]): number[] {
  const k = knots.length;
  const h = new Array<number>(k).fill(0);
  if (time <= knots[0]) { h[0] = 1; return h; }
  if (time >= knots[k - 1]) { h[k - 1] = 1; return h; }
  let i = 0;
  while (time > knots[i + 1]) i++;
  const f = (time - knots[i]) / (knots[i + 1] - knots[i]);
  h[i] = 1 - f;
  h[i + 1] = f;
  return h;
}

/** x[j] × hats[k] at index j × K + k, so that θ · row is the model's z. */
export function designRow(x: readonly number[], time: number, knots: readonly number[]): Float64Array {
  const h = hats(time, knots);
  const K = knots.length;
  const row = new Float64Array(x.length * K);
  for (let j = 0; j < x.length; j++) for (let k = 0; k < K; k++) row[j * K + k] = x[j] * h[k];
  return row;
}

/** Overflow-free logistic function. */
function sigmoid(z: number): number {
  if (z >= 0) return 1 / (1 + Math.exp(-z));
  const e = Math.exp(z);
  return e / (1 + e);
}

/** Solves A x = b for a symmetric positive definite A (row-major, d × d, only the lower triangle read). */
function choleskySolve(a: Float64Array, b: Float64Array, d: number): Float64Array {
  let scale = 0;
  for (let i = 0; i < d; i++) scale = Math.max(scale, a[i * d + i]);
  const floor = scale * 1e-12;
  const L = new Float64Array(d * d);
  for (let i = 0; i < d; i++) {
    for (let j = 0; j <= i; j++) {
      let s = a[i * d + j];
      for (let k = 0; k < j; k++) s -= L[i * d + k] * L[j * d + k];
      if (i === j) {
        if (!(s > floor)) throw new Error(`fitLogistic: Cholesky failed at pivot ${i} (${s}); the Hessian is not positive definite, raise l2 or drop a constant feature`);
        L[i * d + i] = Math.sqrt(s);
      } else {
        L[i * d + j] = s / L[j * d + j];
      }
    }
  }
  const x = new Float64Array(d);
  for (let i = 0; i < d; i++) {   // L z = b
    let s = b[i];
    for (let k = 0; k < i; k++) s -= L[i * d + k] * x[k];
    x[i] = s / L[i * d + i];
  }
  for (let i = d - 1; i >= 0; i--) {   // Lᵀ x = z
    let s = x[i];
    for (let k = i + 1; k < d; k++) s -= L[k * d + i] * x[k];
    x[i] = s / L[i * d + i];
  }
  return x;
}

/**
 * Maximises Σ [y log σ(θ·r) + (1 − y) log(1 − σ(θ·r))] − (l2 / 2) |θ|² from θ = 0 by Newton steps (no intercept).
 * The objective is strictly concave, so the Hessian −Σ p(1−p) r rᵀ − l2 I is negative definite and the step is
 * solved on its negation. No row gives an empty θ. Throws on off-shape input or a failed factorisation.
 */
export function fitLogistic(rows: readonly Float64Array[], y: readonly (0 | 1)[],
  o: { l2?: number; iters?: number; tol?: number } = {}): Float64Array {
  const l2 = o.l2 ?? L2, iters = o.iters ?? ITERS, tol = o.tol ?? TOL;
  if (!Number.isFinite(l2) || l2 < 0) throw new Error(`fitLogistic: l2 must be a finite number >= 0, got ${l2}`);
  if (rows.length !== y.length) throw new Error(`fitLogistic: ${rows.length} rows but ${y.length} labels`);
  if (rows.length === 0) return new Float64Array(0);
  const d = rows[0].length;
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].length !== d) throw new Error(`fitLogistic: row ${i} has length ${rows[i].length}, expected ${d}`);
    if (y[i] !== 0 && y[i] !== 1) throw new Error(`fitLogistic: label ${i} is ${y[i]}, expected 0 or 1`);
    for (let j = 0; j < d; j++) if (!Number.isFinite(rows[i][j])) throw new Error(`fitLogistic: row ${i} has a non-finite value at ${j}`);
  }
  let theta = new Float64Array(d);
  for (let it = 0; it < iters; it++) {
    const g = new Float64Array(d);
    const H = new Float64Array(d * d);   // −Hessian, lower triangle
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      let z = 0;
      for (let j = 0; j < d; j++) z += theta[j] * r[j];
      const p = sigmoid(z);
      const resid = y[i] - p, w = p * (1 - p);
      for (let a = 0; a < d; a++) {
        const ra = r[a];
        if (ra === 0) continue;
        g[a] += resid * ra;
        const wa = w * ra;
        for (let b = 0; b <= a; b++) H[a * d + b] += wa * r[b];
      }
    }
    for (let a = 0; a < d; a++) {
      g[a] -= l2 * theta[a];
      H[a * d + a] += l2;
    }
    const step = choleskySolve(H, g, d);
    const next = new Float64Array(d);
    let change = 0;
    for (let j = 0; j < d; j++) {
      next[j] = theta[j] + step[j];
      change = Math.max(change, Math.abs(step[j]));
    }
    if (!Number.isFinite(change)) throw new Error("fitLogistic: a Newton step is not finite");
    theta = next;
    if (change < tol) break;
  }
  return theta;
}

/** θ read back as the model's rows: feature j at each knot is θ[j × K .. (j + 1) × K). */
export function toWeights(theta: Float64Array, knots: readonly number[]): Record<Feature, number[]> {
  const K = knots.length;
  if (theta.length !== FEATURES.length * K) {
    throw new Error(`toWeights: θ has ${theta.length} values, expected ${FEATURES.length} features × ${K} knots`);
  }
  const out = {} as Record<Feature, number[]>;
  FEATURES.forEach((f, j) => { out[f] = Array.from(theta.subarray(j * K, (j + 1) * K)); });
  return out;
}

type Scored = ReadonlyArray<{ p: number; y: 0 | 1; time: number }>;

const binOf = (p: number): number => Math.min(BINS - 1, Math.max(0, Math.floor(p * BINS)));
const right = (p: number, y: 0 | 1): boolean => (p > 0.5) === (y === 1);

/** Σ_b (n_b / N) |mean p_b − mean y_b| over BINS equal bins of p; 0 for no row. */
function eceOf(rows: Scored): number {
  const n = new Array<number>(BINS).fill(0), sp = new Array<number>(BINS).fill(0), sy = new Array<number>(BINS).fill(0);
  for (const r of rows) {
    const b = binOf(r.p);
    n[b]++; sp[b] += r.p; sy[b] += r.y;
  }
  let ece = 0;
  for (let b = 0; b < BINS; b++) if (n[b] > 0) ece += (n[b] / rows.length) * Math.abs(sp[b] / n[b] - sy[b] / n[b]);
  return ece;
}

/**
 * The measures of held-out predictions. `early` and `late` are NaN when no row falls in their time range:
 * a mean of nothing is not 0, and loadWinModel refuses a NaN, so such a calibration cannot ship.
 */
export function calibrationOf(rows: Scored, games: number): Calibration {
  if (rows.length === 0) throw new Error("calibrationOf: no rows");
  const N = rows.length;
  let loss = 0, brier = 0, earlySum = 0, earlyN = 0, lateRight = 0, lateN = 0;
  for (const r of rows) {
    const p = Math.min(1 - P_EDGE, Math.max(P_EDGE, r.p));
    loss -= r.y === 1 ? Math.log(p) : Math.log(1 - p);
    brier += (r.p - r.y) ** 2;
    if (r.time < EARLY_S) { earlySum += Math.abs(r.p - 0.5); earlyN++; }
    if (r.time >= LATE_S) { lateN++; if (right(r.p, r.y)) lateRight++; }
  }
  const buckets: Bucket[] = BUCKETS.map(([from, to]) => {
    const inside = rows.filter((r) => r.time >= from && (to === null || r.time < to));
    return {
      from, to, n: inside.length, ece: eceOf(inside),
      accuracy: inside.length === 0 ? 0 : inside.filter((r) => right(r.p, r.y)).length / inside.length,
    };
  });
  return {
    games, rows: N, logLoss: loss / N, brier: brier / N, ece: eceOf(rows),
    early: earlyN === 0 ? NaN : earlySum / earlyN, late: lateN === 0 ? NaN : lateRight / lateN, buckets,
  };
}

/** One game in five is held out of the fit: FNV-1a 32-bit of the match id, % 5 === 0. */
export function heldOut(matchId: string): boolean {
  let h = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(matchId)) h = Math.imul(h ^ byte, 0x01000193) >>> 0;
  return h % 5 === 0;
}

const CALIBRATION_NUMBERS = ["games", "rows", "logLoss", "brier", "ece", "early", "late"] as const;
const BUCKET_NUMBERS = ["n", "ece", "accuracy"] as const;
const WHY_NAN: Record<string, string> = { early: ": no held-out row before 3:00", late: ": no held-out row from 20:00" };

/** The first non-finite calibration number, named by field only (fixed text and indexes; never a value from the file). */
function nonFiniteCalibration(f: WinWeightsFile): string | null {
  try {
    const c = f.calibration as unknown as Record<string, unknown> | null;
    if (typeof c !== "object" || c === null) return null;
    for (const k of CALIBRATION_NUMBERS) {
      const v = c[k];
      if (typeof v === "number" && !Number.isFinite(v)) return `calibration.${k} is not finite${WHY_NAN[k] ?? ""}`;
    }
    if (Array.isArray(c.buckets)) {
      for (let i = 0; i < c.buckets.length && i < 100; i++) {
        const b = c.buckets[i] as Record<string, unknown> | null;
        if (typeof b !== "object" || b === null) continue;
        for (const k of BUCKET_NUMBERS) {
          const v = b[k];
          if (typeof v === "number" && !Number.isFinite(v)) return `calibration.buckets[${i}].${k} is not finite`;
        }
      }
    }
  } catch { /* a hostile getter: the generic message */ }
  return null;
}

/**
 * The text of core/coach/winWeights.ts. The file goes through loadWinModel first and the text is written from
 * the model it returns, so every string in the header and the JSON has been shape-checked (meta strings match
 * /^[\w.:-]{1,40}$/, the rest are finite numbers) and a hostile value or an extra key cannot reach a .ts file.
 * A non-placeholder file must carry a calibration that ships.
 */
export function weightsModule(f: WinWeightsFile): string {
  const m = loadWinModel(f);
  if (m === null) {
    const bad = nonFiniteCalibration(f);
    throw new Error(bad ? `weightsModule: ${bad}` : "weightsModule: the file is refused by loadWinModel (shape, meta text or calibration that does not ship)");
  }
  const weights = {} as Record<Feature, number[]>;
  FEATURES.forEach((name, j) => { weights[name] = [...m.rows[j]]; });
  const file: WinWeightsFile = {
    v: 1, placeholder: m.placeholder, meta: m.meta, knots: [...m.knots], features: [...FEATURES], weights, calibration: m.calibration,
  };
  const { games, platform, tier, patch, trainedAt } = m.meta;
  return `// Generated by scripts/coach-train.ts on ${trainedAt}; do not edit by hand. ${games} ranked games, ${platform}, ${tier}, patch ${patch}.\n`
    + `export const WIN_WEIGHTS: unknown = ${JSON.stringify(file, null, 2)};\n`;
}
