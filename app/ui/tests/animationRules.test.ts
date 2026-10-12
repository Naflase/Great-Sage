// @vitest-environment happy-dom
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { FIN_CSS } from '../onboardingFinCss.js';
import { skillCardSvg } from '../skillCard.js';
import { scanCss, type Finding } from '../../e2e/flash/cssRules.js';
import { analyseFrames, changes, lumaGrid, maxInWindow, regionSeries, THRESHOLDS, verdict, type Frame } from '../../e2e/flash/analysis.js';
import { decodePng } from '../../e2e/flash/png.js';

/**
 * Static animation rules, always on (no browser). The look stays; only fast periods, hard cuts and delays are policed.
 * ALLOWED_* lists the known legacy uses: one reason per entry, and an entry that no longer matches FAILS the test, so each
 * lot that fixes a case must delete its line here.
 */
const UI = resolve(import.meta.dirname, '..');

// Key: "<source> | <selector> | <animation>" for steps(1) cases, "<source> | <selector>" for delays (value.n = number of uses).
const ALLOWED_STEPS1: Record<string, string> = {
  'onboardingFinCss.ts | .fin-root .rs .k0 | rsK': 'lot 3 (onboarding, onboardingFinCss.ts) replaces the hard cuts',
  'onboardingFinCss.ts | .fin-root .rs .k1 | rsKr': 'lot 3 (onboarding, onboardingFinCss.ts) replaces the hard cuts',
  'onboardingFinCss.ts | .fin-root .rs .k2 | rsKc': 'lot 3 (onboarding, onboardingFinCss.ts) replaces the hard cuts',
  'onboardingFinCss.ts | .fin-root .sc.gl-out > * | glOut': 'lot 3 (onboarding) removes glOut/glIn and uses the glitch hook in playFin',
  'onboardingFinCss.ts | .fin-root .sc.gl-in > * | glIn': 'lot 3 (onboarding) removes glOut/glIn and uses the glitch hook in playFin',
  'skillCard.ts | #skill-card .k-main | skill-card-main': 'lot 4 (skill card) plays the glitch in WAAPI, no steps(1)',
  'skillCard.ts | #skill-card .k-r | skill-card-red': 'lot 4 (skill card) plays the glitch in WAAPI, no steps(1)',
  'skillCard.ts | #skill-card .k-c | skill-card-cyan': 'lot 4 (skill card) plays the glitch in WAAPI, no steps(1)',
};
// Infinite animations under 333 ms: none today, so nothing is allowed.
const ALLOWED_FAST: Record<string, string> = {};
const RETRY = 'retry panel choreography (not in the lot plan): sequenced delays on a dark panel, kept until a lot moves it to motion.ts';
const ALLOWED_DELAYS: Record<string, { n: number; reason: string }> = {
  'sage.css | #sage[data-phase="ecoute"] #mini .ripple.late': { n: 1, reason: 'listening ripple offset, not in the lot plan; kept (small, dark)' },
  'sage.css | #ring-menu .node': { n: 1, reason: 'menu stagger of 70 ms per node; kept (not a flash)' },
  'sage.css | #evo .fxl .banner.t': { n: 1, reason: 'lot 6 (evolution) sequences the banners with the step list' },
  'sage.css | #evo .fxl .banner.b': { n: 1, reason: 'lot 6 (evolution) sequences the banners with the step list' },
  'sage.css | .panels[data-stage="failed"] .shut': { n: 1, reason: RETRY },
  'sage.css | .panels[data-stage="failed"] .attempt': { n: 1, reason: RETRY },
  'sage.css | .panels[data-stage="failed"] .failed': { n: 1, reason: RETRY },
  'sage.css | .panels[data-stage="failed"] .failed .shake': { n: 2, reason: RETRY },
  'sage.css | .panels[data-stage="failed"] .failed .kl': { n: 3, reason: RETRY },
  'sage.css | .panels[data-stage="failed"] .failed .kr': { n: 3, reason: RETRY },
  'sage.css | .panels[data-stage="failed"] .failed .mid': { n: 1, reason: RETRY },
  'sage.css | .panels[data-stage="failed"] .failed .top': { n: 1, reason: RETRY },
  'sage.css | .panels[data-stage="failed"] .failed .bot': { n: 1, reason: RETRY },
  'sage.css | .panels[data-stage="failed"] .failed .waveR': { n: 1, reason: RETRY },
  'sage.css | .panels[data-stage="failed"] .failed .speed': { n: 1, reason: RETRY },
  'sage.css | .panels[data-stage="retrying"]': { n: 2, reason: RETRY },
  'sage.css | .panels[data-stage="retrying"] .failed': { n: 1, reason: RETRY },
  'sage.css | .panels[data-stage="retrying"] .attempt': { n: 1, reason: RETRY },
  'sage.css | .panels[data-stage="retrying"] .attempt .shake': { n: 1, reason: RETRY },
  'sage.css | .panels[data-stage="retrying"] .attempt .kl': { n: 1, reason: RETRY },
  'sage.css | .panels[data-stage="retrying"] .attempt .kr': { n: 1, reason: RETRY },
  'sage.css | .panels[data-stage="retrying"] .attempt .mid': { n: 1, reason: RETRY },
  'sage.css | .panels[data-stage="retrying"] .attempt .wave': { n: 1, reason: RETRY },
  'sage.css | .panels[data-stage="retrying"] .attempt .speed': { n: 1, reason: RETRY },
  'sage.css | .panels[data-still="on"][data-stage="retrying"]': { n: 1, reason: RETRY },
  'onboardingFinCss.ts | .fin-root .rs .fr2': { n: 1, reason: 'lot 3 (onboarding) removes the delayed second ring' },
  'onboardingFinCss.ts | .fin-root .eff .tag': { n: 1, reason: 'lot 3 (onboarding) sequences the effect lines with the motion kit' },
  'onboardingFinCss.ts | .fin-root .eff h3': { n: 1, reason: 'lot 3 (onboarding) sequences the effect lines with the motion kit' },
  'onboardingFinCss.ts | .fin-root .eff p': { n: 1, reason: 'lot 3 (onboarding) sequences the effect lines with the motion kit' },
  'onboardingFinCss.ts | .fin-root .eff .src': { n: 1, reason: 'lot 3 (onboarding) sequences the effect lines with the motion kit' },
  'onboardingFinCss.ts | .fin-root .dm .ret i:nth-child(1)': { n: 1, reason: 'lot 3 (onboarding demo) sequences the four dots with the motion kit' },
  'onboardingFinCss.ts | .fin-root .dm .ret i:nth-child(2)': { n: 1, reason: 'lot 3 (onboarding demo) sequences the four dots with the motion kit' },
  'onboardingFinCss.ts | .fin-root .dm .ret i:nth-child(3)': { n: 1, reason: 'lot 3 (onboarding demo) sequences the four dots with the motion kit' },
  'onboardingFinCss.ts | .fin-root .dm .ret i:nth-child(4)': { n: 1, reason: 'lot 3 (onboarding demo) sequences the four dots with the motion kit' },
};

function sources(): Array<{ name: string; css: string }> {
  const out: Array<{ name: string; css: string }> = [];
  for (const f of readdirSync(UI)) {
    if (f.endsWith('.css')) out.push({ name: f, css: readFileSync(resolve(UI, f), 'utf8') });
    if (f.endsWith('.html')) {
      const styles = [...readFileSync(resolve(UI, f), 'utf8').matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
      if (styles.trim()) out.push({ name: f, css: styles });
    }
  }
  out.push({ name: 'onboardingFinCss.ts', css: FIN_CSS });
  const card = skillCardSvg({ id: 'card', kanji: '時', nom: 'CARD', code: 'ID 000', micro: ['A'], schema: '<svg viewBox="0 0 400 400"><path class="ln" pathLength="1" d="M0 0L10 10"/></svg>' });
  out.push({ name: 'skillCard.ts', css: [...card.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n') });
  return out;
}
const all = (): Array<Finding & { source: string }> => sources().flatMap((s) => scanCss(s.css).map((f) => ({ ...f, source: s.name })));
const unhex = (t: string) => t.replace(/skill-[\da-f]{2}(?:-[\da-f]{2})*/g, 'skill-card'); // the id is hex-encoded in the CSS
const key = (f: Finding & { source: string }, withAnim: boolean) => unhex(`${f.source} | ${f.selector}${withAnim ? ` | ${f.animation}` : ''}`);

describe('static animation rules', () => {
  it('has no steps(1) timing outside the explicit allowed list', () => {
    const found = all().filter((f) => f.kind === 'steps1').map((f) => key(f, true));
    expect(found.filter((k) => !(k in ALLOWED_STEPS1))).toEqual([]);
    expect(Object.keys(ALLOWED_STEPS1).filter((k) => !found.includes(k))).toEqual([]); // stale entry: delete it
  });

  it('has no infinite animation with a period under 333 ms', () => {
    const found = all().filter((f) => f.kind === 'fast').map((f) => key(f, true));
    expect(found.filter((k) => !(k in ALLOWED_FAST))).toEqual([]);
  });

  it('counts every animation-delay use and only knows the legacy ones', () => {
    const counts = new Map<string, number>();
    for (const f of all().filter((x) => x.kind === 'delay')) counts.set(key(f, false), (counts.get(key(f, false)) ?? 0) + 1);
    const expected = Object.fromEntries(Object.entries(ALLOWED_DELAYS).map(([k, v]) => [k, v.n]));
    // Exact match: a new delay fails, and so does a legacy one that was removed (delete its entry).
    expect(Object.fromEntries([...counts].sort())).toEqual(Object.fromEntries(Object.entries(expected).sort()));
  });

  it('gives a reason to every allowed entry', () => {
    for (const reason of [...Object.values(ALLOWED_STEPS1), ...Object.values(ALLOWED_FAST), ...Object.values(ALLOWED_DELAYS).map((v) => v.reason)]) expect(reason.length).toBeGreaterThan(10);
  });
});

describe('css scanner', () => {
  it('flags steps(1), step-end, fast infinite periods and delays (longhand and shorthand)', () => {
    const css = `
      .a { animation: x 3s steps(1) both; }
      .b { animation: y .2s linear infinite; }
      .c { animation: z 1s ease .5s both; }
      .d { animation-delay: 70ms; }
      .e { animation: w 400ms step-end infinite; }
      .f { animation: v .2s linear 1; }
      @media (prefers-reduced-motion: reduce) { .g { animation: u 300ms ease infinite; } }
      @keyframes x { 0% { opacity: 0 } 100% { opacity: 1 } }
    `;
    const f = scanCss(css);
    expect(f.filter((x) => x.kind === 'steps1').map((x) => x.selector)).toEqual(['.a', '.e']);
    expect(f.filter((x) => x.kind === 'fast').map((x) => x.selector)).toEqual(['.b', '.g']);
    expect(f.filter((x) => x.kind === 'delay').map((x) => x.selector)).toEqual(['.c', '.d']);
  });
  it('resolves var(--d) from a custom property of the same text', () => {
    expect(scanCss('#a { --d: 0.2s } #a .k { animation: k var(--d) ease infinite both; }').map((x) => x.kind)).toEqual(['fast']);
    expect(scanCss('#a { --d: 8s } #a .k { animation: k var(--d) ease infinite both; }')).toEqual([]);
  });
  it('ignores steps(n>1) and comments', () => {
    expect(scanCss('/* .x { animation: a 1s steps(1) } */ .y { animation: a 3.4s steps(18) infinite; }')).toEqual([]);
  });
});

describe('flash analysis (pure)', () => {
  const grid = (v: number): number[] => Array.from({ length: 16 }, () => v);
  const frames = (fn: (t: number) => number, ms: number): Frame[] => Array.from({ length: Math.round(ms / 10) + 1 }, (_, i) => ({ t: i * 10, cells: grid(fn(i * 10)) }));

  it('computes sRGB relative luminance on a 4 x 4 grid', () => {
    const rgba = new Uint8Array(8 * 8 * 4).fill(255);
    expect(lumaGrid(rgba, 8, 8).every((v) => Math.abs(v - 1) < 1e-9)).toBe(true);
    const black = new Uint8Array(8 * 8 * 4); for (let i = 3; i < black.length; i += 4) black[i] = 255;
    expect(lumaGrid(black, 8, 8).every((v) => v === 0)).toBe(true);
  });
  it('counts strong changes only when the darker value is under 0.8', () => {
    const t = Array.from({ length: 200 }, (_, i) => i * 16.7);
    const dark = t.map((_, i) => (Math.floor(i / 6) % 2 ? 0.5 : 0.1)); // 0.1 <-> 0.5, 5 Hz
    expect(changes(t, dark).length).toBeGreaterThan(10);
    const bright = t.map((_, i) => (Math.floor(i / 6) % 2 ? 1 : 0.85)); // both above 0.8
    expect(changes(t, bright)).toEqual([]);
  });
  it('windows the events over 1 s', () => { expect(maxInWindow([0, 100, 200, 1500, 1600])).toBe(3); });
  it('verdict: a calm page passes, a 10 Hz white strobe fails both thresholds, a bright slab fails the luminance one', () => {
    expect(verdict(analyseFrames(frames(() => 0.05, 3000))).ok).toBe(true);
    const strobe = analyseFrames(frames((t) => (Math.floor(t / 50) % 2 ? 0.95 : 0.0), 3000));
    expect(strobe.chg).toBeGreaterThan(THRESHOLDS.maxChangesPerSecond);
    expect(verdict(strobe).ok).toBe(false);
    const slab = analyseFrames(frames((t) => (t < 500 ? 0.1 : 0.9), 3000));
    expect(slab.chg).toBeLessThanOrEqual(THRESHOLDS.maxChangesPerSecond);
    expect(slab.lmax).toBeGreaterThan(THRESHOLDS.maxZoneLuminance);
    expect(verdict(slab).ok).toBe(false);
  });
  it('series has the whole screen, 9 zones and 16 cells', () => {
    expect(regionSeries([{ t: 0, cells: grid(0.2) }])[0]).toHaveLength(1 + 9 + 16);
  });
});

describe('png decoder', () => {
  const crc = (b: Buffer) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type: string, data: Buffer) => { const h = Buffer.alloc(4); h.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([h, td, c]); };
  const png = (w: number, h: number, colorType: 2 | 6, rows: number[][], filters: number[]) => {
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = colorType;
    const raw = Buffer.concat(rows.map((r, i) => Buffer.from([filters[i]!, ...r])));
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  };
  it('decodes RGB with the None and Up filters', () => {
    const rgb = png(2, 2, 2, [[10, 20, 30, 5, 5, 5], [1, 1, 1, 1, 1, 1]], [0, 2]);
    const d = decodePng(rgb);
    expect([d.width, d.height]).toEqual([2, 2]);
    expect([...d.rgba.slice(0, 8)]).toEqual([10, 20, 30, 255, 5, 5, 5, 255]);
    expect([...d.rgba.slice(8, 16)]).toEqual([11, 21, 31, 255, 6, 6, 6, 255]); // Up filter adds the row above
  });
});
