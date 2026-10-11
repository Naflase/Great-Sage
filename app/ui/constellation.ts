import type { Rank } from "../core/ranks.js";

/**
 * Where each owned skill sits in the Croissance constellation (pure geometry, no DOM): one star per skill, ranks on their own orbits
 * around the gauge ring while they fit, inside → outside; otherwise (many skills, every rank) ranks share orbits in sectors.
 * The stars never overlap each other, the gauge's stage labels nor the edge of the sky, from 1 to well over 111 skills.
 */
export const SKY = {
  /** centre of the sky (viewBox -6 -6 452 452) */
  c: 220,
  /** the sky's half size, from the centre to the edge of the viewBox */
  edge: 226,
  /** the gauge ring and its stage labels end at this radius: stars stay outside it */
  inner: 80,
} as const;

/** Inside → outside; the colours of app/ui/sage.css follow the same names. */
export const SKY_ORDER: readonly Rank[] = ["intrinseque", "courante", "resistance", "extraordinaire", "unique", "ultime", "origine"];
/** Where each rank starts on its orbit (degrees, 0 = top, clockwise): ranks on neighbouring orbits do not line up. */
const START: Record<Rank, number> = { intrinseque: 200, courante: 330, resistance: 120, extraordinaire: 250, unique: 20, ultime: 300, origine: 90 };
/** The widest gap between two stars of a rank (degrees): a few stars make a small constellation, not a circle. */
const PREFERRED_STEP = 36;
const RADII = [13, 12, 11, 10] as const;

export interface StarInput { id: string; rang: Rank }
export interface Star { id: string; rang: Rank; x: number; y: number; lane: number; angle: number }
export interface Orbit { r: number; rang: Rank | null }
export interface Link { rang: Rank; r: number; from: Star; to: Star }
export interface SkyLayout { r: number; mode: "orbits" | "shared"; orbits: Orbit[]; stars: Star[]; links: Link[] }

const minR = (r: number) => SKY.inner + r + 1;
const maxR = (r: number) => SKY.edge - r - 2;
/** Stars a lane can hold with a chord of at least 2r + 3 between neighbours. */
export const capacity = (lane: number, r: number): number => Math.max(1, Math.floor(Math.PI / Math.asin(Math.min(1, (r + 1.5) / lane))));
const spread = (n: number, r: number): number[] =>
  n === 1 ? [Math.round((minR(r) + maxR(r)) / 2)] : Array.from({ length: n }, (_, i) => minR(r) + (i * (maxR(r) - minR(r))) / (n - 1));
const lanesMax = (r: number): number => Math.floor((maxR(r) - minR(r)) / (2 * r + 4)) + 1;

function place(id: string, rang: Rank, lane: number, R: number, deg: number): Star {
  const a = (deg * Math.PI) / 180;
  return { id, rang, lane, angle: ((deg % 360) + 360) % 360, x: +(SKY.c + R * Math.sin(a)).toFixed(2), y: +(SKY.c - R * Math.cos(a)).toFixed(2) };
}

/** `n` stars on one lane from `start`, as close to PREFERRED_STEP as the lane allows. */
function onLane(ids: string[], rang: Rank, lane: number, R: number, r: number, start: number): Star[] {
  const n = ids.length;
  const min = (2 * Math.asin(Math.min(1, (r + 1.5) / R)) * 180) / Math.PI;
  const step = Math.max(min, Math.min(PREFERRED_STEP, 360 / n));
  return ids.map((id, i) => place(id, rang, lane, R, start + i * step));
}

function linksOf(stars: Star[], radii: number[]): Link[] {
  const out: Link[] = [];
  for (let i = 1; i < stars.length; i++) {
    const [a, b] = [stars[i - 1], stars[i]];
    if (a.rang === b.rang && a.lane === b.lane) out.push({ rang: a.rang, r: radii[a.lane], from: a, to: b });
  }
  return out;
}

/** One rank per orbit (a big rank may take several orbits next to each other). */
function orbits(groups: Array<{ rang: Rank; ids: string[] }>, r: number): SkyLayout | null {
  const lanes = groups.map(() => 1);
  for (let total = groups.length; total <= lanesMax(r); total = lanes.reduce((a, b) => a + b, 0)) {
    const radii = spread(total, r);
    let next = 0;
    let failing = -1;
    const stars: Star[] = [];
    const orbitsOut: Orbit[] = [];
    groups.forEach((g, gi) => {
      if (failing >= 0) return;
      const own = radii.slice(next, next + lanes[gi]);
      const caps = own.map((R) => capacity(R, r));
      if (g.ids.length > caps.reduce((a, b) => a + b, 0)) { failing = gi; return; }
      let from = 0;
      own.forEach((R, li) => {
        const left = g.ids.length - from;
        const lanesLeft = own.length - li;
        const take = Math.min(caps[li], Math.ceil(left / lanesLeft));
        stars.push(...onLane(g.ids.slice(from, from + take), g.rang, next + li, R, r, START[g.rang] + li * 11));
        orbitsOut.push({ r: +R.toFixed(2), rang: g.rang });
        from += take;
      });
      next += own.length;
    });
    if (failing < 0) return { r, mode: "orbits", orbits: orbitsOut, stars, links: linksOf(stars, radii) };
    lanes[failing]++;
  }
  return null;
}

/** Every rank one after the other on shared orbits, one empty place between two ranks. */
function shared(groups: Array<{ rang: Rank; ids: string[] }>, r: number): SkyLayout | null {
  const slots = groups.reduce((a, g) => a + g.ids.length, 0) + groups.length - 1;
  for (let n = 1; n <= lanesMax(r); n++) {
    const radii = spread(n, r);
    const caps = radii.map((R) => capacity(R, r));
    if (caps.reduce((a, b) => a + b, 0) < slots) continue;
    const seq: Array<{ id: string; rang: Rank } | null> = [];
    groups.forEach((g, i) => { if (i) seq.push(null); for (const id of g.ids) seq.push({ id, rang: g.rang }); });
    const stars: Star[] = [];
    let k = 0;
    radii.forEach((R, lane) => {
      for (let j = 0; j < caps[lane] && k < seq.length; j++, k++) {
        const s = seq[k];
        if (s) stars.push(place(s.id, s.rang, lane, R, -90 + (j * 360) / caps[lane] + lane * 7));
      }
    });
    return { r, mode: "shared", orbits: radii.map((R) => ({ r: +R.toFixed(2), rang: null })), stars, links: linksOf(stars, radii) };
  }
  return null;
}

export function layoutSky(input: readonly StarInput[]): SkyLayout {
  const groups = SKY_ORDER.map((rang) => ({ rang, ids: input.filter((s) => s.rang === rang).map((s) => s.id) })).filter((g) => g.ids.length);
  if (!groups.length) return { r: RADII[0], mode: "orbits", orbits: [], stars: [], links: [] };
  for (const r of RADII) {
    const l = orbits(groups, r);
    if (l) return l;
  }
  for (const r of [11, 10, 9, 8]) {
    const l = shared(groups, r);
    if (l) return l;
  }
  // beyond ~300 skills: the smallest stars on every orbit (still no overlap within an orbit)
  const r = 8;
  const radii = spread(lanesMax(r), r);
  const stars = input.map((s, i) => place(s.id, s.rang, i % radii.length, radii[i % radii.length], (Math.floor(i / radii.length) * 360) / Math.ceil(input.length / radii.length)));
  return { r, mode: "shared", orbits: radii.map((R) => ({ r: R, rang: null })), stars, links: [] };
}
