/**
 * Flash analysis (the method of the before/after page): relative luminance of the whole screen and of the 9 zones of 25 %
 * (2 x 2 blocks of a 4 x 4 grid, the WCAG 2.3.1 reference area), resampled at 60 fps of virtual time. A strong change is a
 * move of at least 0.10 away from the last extreme, the darker value being under 0.80 (WCAG "general flash").
 */
export const THRESHOLDS = { maxChangesPerSecond: 3, maxZoneLuminance: 0.8, minStep: 0.1, flashFloor: 0.8, fps: 60, warmupMs: 150 } as const;

export interface Frame { t: number; cells: number[] } // t in virtual ms; cells = 16 luminances, row-major 4 x 4
export interface Measure { chg: number; zone: string; local: number; lmax: number; frames: number }

const lin = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** 4 x 4 mean relative luminance of an RGBA buffer. */
export function lumaGrid(rgba: Uint8Array, width: number, height: number): number[] {
  const sum = new Float64Array(16), n = new Float64Array(16);
  for (let y = 0; y < height; y++) {
    const r = Math.min(3, Math.floor((y * 4) / height));
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4, c = r * 4 + Math.min(3, Math.floor((x * 4) / width));
      sum[c]! += lin(rgba[o]! / 255) * 0.2126 + lin(rgba[o + 1]! / 255) * 0.7152 + lin(rgba[o + 2]! / 255) * 0.0722;
      n[c]! += 1;
    }
  }
  return Array.from(sum, (s, i) => s / Math.max(1, n[i]!));
}

/** Per frame: [screen, 9 zones of 25 %, 16 cells of 1/16]. */
export function regionSeries(frames: Frame[]): number[][] {
  return frames.map(({ cells }) => {
    const zones: number[] = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) zones.push((cells[r * 4 + c]! + cells[r * 4 + c + 1]! + cells[(r + 1) * 4 + c]! + cells[(r + 1) * 4 + c + 1]!) / 4);
    return [cells.reduce((a, b) => a + b, 0) / 16, ...zones, ...cells];
  });
}

/** Times of the strong changes of one series. */
export function changes(t: number[], x: number[]): number[] {
  const ev: number[] = [];
  const { minStep, flashFloor } = THRESHOLDS;
  let ext = x[0] ?? 0, dir = 0;
  t.forEach((ti, i) => {
    const v = x[i]!;
    if (dir === 0) {
      if (Math.abs(v - ext) >= minStep && Math.min(v, ext) < flashFloor) { ev.push(ti); dir = v > ext ? 1 : -1; ext = v; }
    } else if (dir === 1) {
      if (v > ext) ext = v; else if (ext - v >= minStep && v < flashFloor) { ev.push(ti); dir = -1; ext = v; }
    } else if (v < ext) ext = v; else if (v - ext >= minStep && ext < flashFloor) { ev.push(ti); dir = 1; ext = v; }
  });
  return ev;
}

/** Largest number of events in any sliding window of 1 s. */
export function maxInWindow(ev: number[]): number {
  let best = 0;
  for (const a of ev) best = Math.max(best, ev.filter((e) => e >= a && e < a + 1000).length);
  return best;
}

export function analyseFrames(frames: Frame[]): Measure {
  if (frames.length === 0) return { chg: 0, zone: "écran", local: 0, lmax: 0, frames: 0 };
  const ts = frames.map((f) => f.t), series = regionSeries(frames);
  const step = 1000 / THRESHOLDS.fps, grid: number[] = [], pick: number[] = [];
  let j = 0;
  for (let g = Math.max(ts[0]!, THRESHOLDS.warmupMs); g < ts[ts.length - 1]!; g += step) {
    while (j < ts.length - 1 && ts[j]! < g) j++;
    grid.push(g); pick.push(j);
  }
  const rows = pick.map((k) => series[k]!);
  const per = series[0]!.map((_, k) => maxInWindow(changes(grid, rows.map((r) => r[k]!))));
  const big = per.slice(0, 10), k = big.indexOf(Math.max(...big));
  const lmax = Math.max(...series.map((r) => Math.max(...r.slice(0, 10))));
  return { chg: Math.max(...big), zone: k === 0 ? "écran" : `zone 25 % n°${k}`, local: Math.max(...per.slice(10)), lmax: Math.round(lmax * 1000) / 1000, frames: frames.length };
}

export function verdict(m: Measure): { ok: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (m.chg > THRESHOLDS.maxChangesPerSecond) reasons.push(`${m.chg} strong changes / s on ${m.zone} (max ${THRESHOLDS.maxChangesPerSecond})`);
  if (m.lmax > THRESHOLDS.maxZoneLuminance) reasons.push(`a 25 % zone reaches luminance ${m.lmax} (max ${THRESHOLDS.maxZoneLuminance})`);
  return { ok: reasons.length === 0, reasons };
}
