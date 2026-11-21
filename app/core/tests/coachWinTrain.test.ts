import { describe, expect, it } from "vitest";
import { FEATURES, loadWinModel, P_MAX, P_MIN, winFeatures, winProbability, type Calibration, type WinWeightsFile } from "../coach/winModel.js";
import {
  BINS, BUCKETS, calibrationOf, designRow, EARLY_S, fitLogistic, hats, heldOut, LATE_S, toWeights, weightsModule,
} from "../coach/winTrain.js";
import { snapshot } from "./coachFixture.js";
import { PLACEHOLDER_FILE } from "./coachWinFixture.js";

/** Seeded generator, deterministic across runs. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const sigma = (z: number): number => 1 / (1 + Math.exp(-z));
const dot = (a: ArrayLike<number>, b: ArrayLike<number>): number => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};

describe("hats", () => {
  const knots = [0, 600, 1200];
  it("interpolates between knots", () => expect(hats(300, knots)).toEqual([0.5, 0.5, 0]));
  it("is flat before the first knot", () => expect(hats(-1, knots)).toEqual([1, 0, 0]));
  it("is flat after the last knot", () => expect(hats(5000, knots)).toEqual([0, 0, 1]));
  it("sums to 1 everywhere", () => {
    for (const t of [-50, 0, 1, 299, 600, 601, 1199, 1200, 9999]) {
      expect(hats(t, knots).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    }
  });
});

describe("designRow", () => {
  it("puts x[j] × hats[k] at index j × K + k", () => {
    const row = designRow([2, -3], 300, [0, 600, 1200]);
    [1, 1, 0, -1.5, -1.5, 0].forEach((v, i) => expect(row[i]).toBeCloseTo(v, 12));   // toEqual would tell -0 from 0
    expect(row).toHaveLength(6);
    expect(row).toBeInstanceOf(Float64Array);
  });
});

describe("parity with the runtime formula", () => {
  const KNOTS = [0, 600, 1200, 1800, 2400];
  it("σ(θ · designRow) equals winProbability of the model built from toWeights(θ)", () => {
    const rand = mulberry32(7);
    const theta = Float64Array.from({ length: FEATURES.length * KNOTS.length }, () => (rand() - 0.5) * 0.4);
    const weights = toWeights(theta, KNOTS);
    const model = loadWinModel({ ...PLACEHOLDER_FILE, knots: KNOTS, weights })!;
    expect(model).not.toBeNull();
    let moved = 0;
    for (const time of [0, 100, 450, 600, 999, 1200, 1500, 2399, 2400, 3000]) {
      const s = snapshot({ time });
      const p = sigma(dot(theta, designRow(winFeatures(s), s.time, KNOTS)));
      expect(p).toBeGreaterThan(P_MIN);
      expect(p).toBeLessThan(P_MAX);
      expect(winProbability(model, s)).toBeCloseTo(p, 12);
      if (Math.abs(p - 0.5) > 1e-3) moved++;
    }
    expect(moved).toBeGreaterThan(5);   // the comparison is not trivially 0.5 = 0.5
  });

  it("toWeights names every feature and refuses a θ of the wrong length", () => {
    const w = toWeights(new Float64Array(FEATURES.length * 2).map((_, i) => i), [0, 1200]);
    expect(Object.keys(w)).toEqual([...FEATURES]);
    expect(w.side).toEqual([0, 1]);
    expect(w.mixed).toEqual([32, 33]);
    expect(() => toWeights(new Float64Array(5), [0, 1200])).toThrow();
  });
});

describe("fitLogistic", () => {
  it("recovers known weights", () => {
    const rand = mulberry32(7);
    const knots = [0, 1200];
    const truth = [0.8, 0.3, -0.5, 0.2, -0.4, 0.6];   // 3 features × 2 knots
    const rows: Float64Array[] = [];
    const y: (0 | 1)[] = [];
    for (let i = 0; i < 20_000; i++) {
      const x = [0, 1, 2].map(() => (rand() + rand() + rand() - 1.5) * 2);   // sd 1
      const r = designRow(x, rand() * 1200, knots);
      rows.push(r);
      y.push(rand() < sigma(dot(truth, r)) ? 1 : 0);
    }
    const theta = fitLogistic(rows, y, { l2: 0.01 });
    expect(theta).toHaveLength(6);
    truth.forEach((t, i) => expect(Math.abs(theta[i] - t)).toBeLessThan(0.08));
  });

  it("stays finite on separable data", () => {
    const rows = [1, 2, 3, -1, -2, -3].map((v) => Float64Array.of(v, 1));
    const theta = fitLogistic(rows, [1, 1, 1, 0, 0, 0], { l2: 1 });
    expect(Array.from(theta).every(Number.isFinite)).toBe(true);
    expect(Math.hypot(...theta)).toBeLessThan(50);
    expect(theta[0]).toBeGreaterThan(0);
  });

  it("gives θ = 0 for no row", () => {
    const theta = fitLogistic([], []);
    expect(Array.from(theta).every((v) => v === 0)).toBe(true);
  });

  it("gives θ = 0 for balanced symmetric data (gradient 0 at the start)", () => {
    const theta = fitLogistic([Float64Array.of(1), Float64Array.of(1)], [1, 0]);
    expect(Math.abs(theta[0])).toBeLessThan(1e-12);
  });

  it("does not overflow on huge features", () => {
    const rows = [Float64Array.of(1e6, 1), Float64Array.of(-1e6, 1)];
    const theta = fitLogistic(rows, [1, 0], { l2: 1 });
    expect(Array.from(theta).every(Number.isFinite)).toBe(true);
  });

  it("refuses mismatched inputs and a singular Hessian with a clear error", () => {
    expect(() => fitLogistic([Float64Array.of(1)], [1, 0])).toThrow(/labels/);
    expect(() => fitLogistic([Float64Array.of(1), Float64Array.of(1, 2)], [1, 0])).toThrow(/length/);
    expect(() => fitLogistic([Float64Array.of(1, 1), Float64Array.of(1, 1)], [1, 0], { l2: 0 })).toThrow(/Cholesky/);
    expect(() => fitLogistic([Float64Array.of(NaN)], [1])).toThrow();
  });
});

describe("calibrationOf", () => {
  const rows = (n: number, p: number, ones: number, time = 0) =>
    Array.from({ length: n }, (_, i) => ({ p, y: (i < ones ? 1 : 0) as 0 | 1, time }));

  it("is 0 ece for a calibrated bin", () => expect(calibrationOf(rows(100, 0.7, 70), 5).ece).toBeCloseTo(0, 12));
  it("is 0.4 ece for an overconfident bin", () => expect(calibrationOf(rows(100, 0.9, 50), 5).ece).toBeCloseTo(0.4, 12));

  it("computes log loss and Brier", () => {
    const c = calibrationOf([{ p: 0.8, y: 1, time: 0 }, { p: 0.6, y: 0, time: 0 }], 2);
    expect(c.logLoss).toBeCloseTo(0.5697, 4);
    expect(c.brier).toBeCloseTo(0.2, 12);
    expect(c.games).toBe(2);
    expect(c.rows).toBe(2);
  });

  it("stays finite for p of exactly 0 or 1", () => {
    const c = calibrationOf([{ p: 1, y: 0, time: 0 }, { p: 0, y: 1, time: 0 }], 2);
    expect(Number.isFinite(c.logLoss)).toBe(true);
    expect(c.logLoss).toBeGreaterThan(10);
  });

  it("averages |p − 0.5| before 3:00 only", () => {
    const c = calibrationOf([
      { p: 0.6, y: 1, time: 0 }, { p: 0.3, y: 0, time: EARLY_S - 1 }, { p: 0.99, y: 1, time: EARLY_S },
    ], 3);
    expect(c.early).toBeCloseTo((0.1 + 0.2) / 2, 12);
  });

  it("measures late accuracy from 20:00 and counts p = 0.5 as wrong on a win", () => {
    const c = calibrationOf([
      { p: 0.9, y: 1, time: LATE_S }, { p: 0.2, y: 0, time: LATE_S + 5 }, { p: 0.7, y: 0, time: LATE_S + 9 },
      { p: 0.5, y: 1, time: LATE_S + 10 }, { p: 0.1, y: 0, time: LATE_S - 1 },
    ], 5);
    expect(c.late).toBeCloseTo(2 / 4, 12);   // 0.9/1 and 0.2/0 right; 0.7/0 and 0.5/1 wrong
  });

  it("reports NaN, which loadWinModel refuses, when nothing is early or late", () => {
    const c = calibrationOf(rows(10, 0.6, 6, 700), 1);
    expect(c.early).toBeNaN();
    expect(c.late).toBeNaN();
  });

  it("refuses no rows", () => expect(() => calibrationOf([], 0)).toThrow());

  it("holds one bucket per range, with its n, ece and accuracy", () => {
    const all = [
      ...rows(10, 0.7, 7, 100),      // [0, 600): calibrated, 7 right
      ...rows(20, 0.9, 10, 700),     // [600, 1200): ece 0.4, 10 right
      ...rows(5, 0.4, 5, 1500),      // [1200, 1800): ece 0.6, none right
      ...rows(4, 0.8, 4, 5000),      // [1800, ∞): ece 0.2, all right
    ];
    const c = calibrationOf(all, 9);
    expect(c.buckets.map((b) => [b.from, b.to])).toEqual(BUCKETS.map(([a, b]) => [a, b]));
    expect(c.buckets.map((b) => b.n)).toEqual([10, 20, 5, 4]);
    expect(c.buckets[0].ece).toBeCloseTo(0, 12);
    expect(c.buckets[1].ece).toBeCloseTo(0.4, 12);
    expect(c.buckets[2].ece).toBeCloseTo(0.6, 12);
    expect(c.buckets[3].ece).toBeCloseTo(0.2, 12);
    expect(c.buckets[0].accuracy).toBeCloseTo(0.7, 12);
    expect(c.buckets[1].accuracy).toBeCloseTo(0.5, 12);
    expect(c.buckets[2].accuracy).toBeCloseTo(0, 12);
    expect(c.buckets[3].accuracy).toBeCloseTo(1, 12);
  });

  it("a row at exactly 600 s and one at exactly 1800 s sit in the bucket that starts there", () => {
    const c = calibrationOf([{ p: 0.7, y: 1, time: 600 }, { p: 0.7, y: 1, time: 1800 }], 2);
    expect(c.buckets.map((b) => b.n)).toEqual([0, 1, 0, 1]);
    const d = calibrationOf([{ p: 0.7, y: 1, time: 599 }, { p: 0.7, y: 1, time: 1799 }], 2);
    expect(d.buckets.map((b) => b.n)).toEqual([1, 0, 1, 0]);
  });

  it("keeps an empty bucket finite", () => {
    const c = calibrationOf(rows(4, 0.6, 2, 100), 1);
    expect(c.buckets[3]).toEqual({ from: 1800, to: null, n: 0, ece: 0, accuracy: 0 });
  });

  it("puts p = 1 in the last of the bins", () => {
    expect(BINS).toBe(10);
    expect(calibrationOf(rows(10, 1, 10), 1).ece).toBeCloseTo(0, 12);
  });
});

describe("heldOut", () => {
  it("is stable", () => {
    expect(heldOut("EUW1_7000123")).toBe(heldOut("EUW1_7000123"));
  });
  it("matches FNV-1a 32-bit % 5 === 0 on known values", () => {
    // FNV-1a("a") = 0xe40c292c, FNV-1a("") = 0x811c9dc5
    expect(heldOut("a")).toBe(0xe40c292c % 5 === 0);
    expect(heldOut("")).toBe(0x811c9dc5 % 5 === 0);
  });
  it("is pinned on four literal ids, against an independent FNV-1a", () => {
    // FNV-1a 32-bit, offset 0x811c9dc5, prime 0x01000193, h = (h ^ byte) * prime mod 2^32; the match is held out when h % 5 === 0.
    // Worked out apart from heldOut (BigInt below, and by hand with Python): EUW1_11 = 0x72af3422 (% 5 = 0), EUW1_16 = 0x6daf2c43 (% 5 = 0),
    // EUW1_7000123 = 0x73b07655 (% 5 = 4), EUW1_1 = 0xc8a598a7 (% 5 = 4).
    const fnv = (text: string): bigint => {
      let h = 0x811c9dc5n;
      for (const ch of text) h = ((h ^ BigInt(ch.charCodeAt(0))) * 0x01000193n) & 0xffffffffn;
      return h;
    };
    const known: Array<[string, bigint, boolean]> = [
      ["EUW1_11", 0x72af3422n, true], ["EUW1_16", 0x6daf2c43n, true], ["EUW1_7000123", 0x73b07655n, false], ["EUW1_1", 0xc8a598a7n, false],
    ];
    for (const [id, hash, held] of known) {
      expect(fnv(id)).toBe(hash);
      expect(hash % 5n === 0n).toBe(held);
      expect(heldOut(id)).toBe(held);
    }
  });
  it("keeps between 18 % and 22 % of EUW1_1 … EUW1_10000", () => {
    let kept = 0;
    for (let i = 1; i <= 10_000; i++) if (heldOut(`EUW1_${i}`)) kept++;
    expect(kept).toBeGreaterThanOrEqual(1800);
    expect(kept).toBeLessThanOrEqual(2200);
  });
});

describe("weightsModule", () => {
  const calibration: Calibration = {
    games: 400, rows: 9000, logLoss: 0.6, brier: 0.2, ece: 0.01, early: 0.03, late: 0.8,
    buckets: [
      { from: 0, to: 600, n: 500, ece: 0.02, accuracy: 0.6 }, { from: 600, to: 1200, n: 500, ece: 0.02, accuracy: 0.7 },
      { from: 1200, to: 1800, n: 500, ece: 0.02, accuracy: 0.8 }, { from: 1800, to: null, n: 10, ece: 0.5, accuracy: 0.9 },
    ],
  };
  const file: WinWeightsFile = {
    ...PLACEHOLDER_FILE, placeholder: false, features: [...FEATURES], weights: { ...PLACEHOLDER_FILE.weights },
    meta: { patch: "14.23", platform: "EUW1", tier: "EMERALD", games: 400, trainedAt: "2026-11-20" }, calibration,
  };
  const jsonOf = (text: string): unknown => {
    const start = "export const WIN_WEIGHTS: unknown = ";
    const a = text.indexOf(start);
    const b = text.lastIndexOf(";\n");
    return JSON.parse(text.slice(a + start.length, b));
  };

  it("writes the header, the export and a final newline", () => {
    const text = weightsModule(file);
    const lines = text.split("\n");
    expect(lines[0]).toBe("// Generated by scripts/coach-train.ts on 2026-11-20; do not edit by hand. 400 ranked games, EUW1, EMERALD, patch 14.23.");
    expect(lines[1].startsWith("export const WIN_WEIGHTS: unknown = {")).toBe(true);
    expect(text.endsWith("};\n")).toBe(true);
    expect(text).toContain('\n  "v": 1,');   // two-space indent
  });

  it("goes back through loadWinModel and gives the same rows", () => {
    const back = loadWinModel(jsonOf(weightsModule(file)));
    const direct = loadWinModel(file)!;
    expect(direct).not.toBeNull();
    expect(back).not.toBeNull();
    expect(back!.rows).toEqual(direct.rows);
    expect(back!.knots).toEqual(direct.knots);
    expect(back!.calibration).toEqual(calibration);
    expect(back!.placeholder).toBe(false);
  });

  it("round-trips a fitted θ end to end", () => {
    const rand = mulberry32(7);
    const knots = [0, 600, 1200, 1800, 2400];
    const theta = Float64Array.from({ length: FEATURES.length * knots.length }, () => (rand() - 0.5) * 2);
    const back = loadWinModel(jsonOf(weightsModule({ ...file, knots, weights: toWeights(theta, knots) })))!;
    expect(back.rows.flat()).toEqual(Array.from(theta));
  });

  it("refuses a hostile meta string rather than writing it", () => {
    for (const tier of ["*/ evil()", "A\nevil()", "x".repeat(41)]) {
      expect(() => weightsModule({ ...file, meta: { ...file.meta, tier } })).toThrow();
    }
    for (const trainedAt of ["2026\n;evil()", "`${evil()}`"]) {
      expect(() => weightsModule({ ...file, meta: { ...file.meta, trainedAt } })).toThrow();
    }
  });

  it("refuses a calibration that does not ship, and extra keys never reach the text", () => {
    expect(() => weightsModule({ ...file, calibration: { ...calibration, logLoss: 0.9 } })).toThrow();
    const sneaky = { ...file, evil: "*/ evil()" } as unknown as WinWeightsFile;
    expect(weightsModule(sneaky)).not.toContain("evil");
    const nested = {
      ...file,
      meta: { ...file.meta, evil: "*/ evil()" },
      calibration: { ...calibration, evil: "*/ evil()", buckets: calibration.buckets.map((b, i) => (i === 0 ? { ...b, evil: "*/ evil()" } : b)) },
    } as unknown as WinWeightsFile;
    expect(weightsModule(nested)).not.toContain("evil");
  });

  it("names a non-finite calibration number in the error, by field only", () => {
    expect(() => weightsModule({ ...file, calibration: { ...calibration, early: NaN } })).toThrow(/calibration\.early is not finite: no held-out row before 3:00/);
    expect(() => weightsModule({ ...file, calibration: { ...calibration, late: NaN } })).toThrow(/calibration\.late is not finite/);
    expect(() => weightsModule({ ...file, calibration: { ...calibration, logLoss: Infinity } })).toThrow(/calibration\.logLoss is not finite/);
    const buckets = calibration.buckets.map((b, i) => (i === 2 ? { ...b, ece: NaN } : b));
    expect(() => weightsModule({ ...file, calibration: { ...calibration, buckets } })).toThrow(/calibration\.buckets\[2\]\.ece is not finite/);
    // a calibration that merely does not ship keeps the generic message, and no value of the input is in it
    expect(() => weightsModule({ ...file, calibration: { ...calibration, logLoss: 0.9123 } })).toThrow(/does not ship/);
    try { weightsModule({ ...file, calibration: { ...calibration, logLoss: 0.9123 } }); } catch (e) { expect(String(e)).not.toContain("0.9123"); }
  });

  it("writes the placeholder too", () => {
    const text = weightsModule(PLACEHOLDER_FILE);
    expect(text.split("\n")[0]).toContain("on null;");
    expect(loadWinModel(jsonOf(text))!.placeholder).toBe(true);
  });
});
