/**
 * One frame per skill (validated mockup « Cadres par compétence », 2026-11-09): it replaces the family frame of the skill card.
 * Trusted constant markup only, never user input. Each frame is drawn around the card's frame centre (0,0, about ±100), scaled
 * into the safe zone inside the corner marks, with thin ice-white / cyan strokes and a single turquoise fill.
 *
 * Motion lives in data attributes, played by playCard() (skillCard.ts) through the Web Animations API, so the card's CSS keeps
 * no animation and no delay: data-k = order in the drawing, data-mo / data-dur / data-delay / data-origin = the frame's own
 * endless motion after its drawing. The base CSS is the final state (reduced motion, or a card never played).
 */
import { t } from '../core/i18n.js';

const esc = (value: string): string => value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);
const f = (n: number): number => +n.toFixed(2);
const pol = (r: number, deg: number): [number, number] => [f(Math.sin(deg * Math.PI / 180) * r), f(-Math.cos(deg * Math.PI / 180) * r)];

const P = (d: string, k = 0, cls = ''): string => `<path class="draw ${cls}" pathLength="1" data-k="${k}" d="${d}"/>`;
const C = (r: number, k = 0, cls = '', cx = 0, cy = 0): string => `<circle class="draw ${cls}" pathLength="1" data-k="${k}" cx="${cx}" cy="${cy}" r="${r}"/>`;
const E = (rx: number, ry: number, k = 0, cls = ''): string => `<ellipse class="draw ${cls}" pathLength="1" data-k="${k}" rx="${rx}" ry="${ry}"/>`;
const R = (x: number, y: number, w: number, h: number, k = 0, cls = '', rx = 0): string =>
  `<rect class="draw ${cls}" pathLength="1" data-k="${k}" x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}"/>`;
/** The single turquoise fill of the card. */
const FILL = (inner: string): string => `<g class="fillin">${inner}</g>`;
type MoExtra = { delay?: number; origin?: string };
const MO = (name: Motion, dur: number, inner: string, extra: MoExtra = {}): string =>
  `<g class="mo" data-mo="${name}" data-dur="${dur}"${extra.delay !== undefined ? ` data-delay="${extra.delay}"` : ''}${extra.origin ? ` data-origin="${extra.origin}"` : ''}>${inner}</g>`;
const at = (x: number, y: number, inner: string): string => `<g transform="translate(${x} ${y})">${inner}</g>`;
const ticks = (n: number, r1: number, r2: number, k = 2, from = 0, to = 360, cls = 'cy'): string => Array.from({ length: n }, (_, i) => {
  const a = from + (to - from) * i / (to - from === 360 ? n : n - 1);
  const [x1, y1] = pol(r1, a), [x2, y2] = pol(r2, a);
  return P(`M${x1} ${y1} L${x2} ${y2}`, k + i * .04, cls);
}).join('');
const hexPath = (r: number, cx = 0, cy = 0): string => Array.from({ length: 6 }, (_, i) => {
  const [x, y] = pol(r, i * 60); return `${i ? 'L' : 'M'}${f(x + cx)} ${f(y + cy)}`;
}).join(' ') + ' Z';

/** The frame's own endless motions (keyframes of the mockup), each easing applying per segment as in CSS. */
export const MOTIONS = {
  spin: [{ offset: 0, transform: 'rotate(0deg)' }, { offset: 1, transform: 'rotate(360deg)' }],
  spinr: [{ offset: 0, transform: 'rotate(0deg)' }, { offset: 1, transform: 'rotate(-360deg)' }],
  swing: [{ offset: 0, transform: 'rotate(-20deg)' }, { offset: .5, transform: 'rotate(20deg)' }, { offset: 1, transform: 'rotate(-20deg)' }],
  // one soft dip (floor .5, .21 s down, .31 s up) where the mockup flickered twice: photosensitivity rule (e2e/flash)
  flash: [{ offset: 0, opacity: 1 }, { offset: .08, opacity: .5 }, { offset: .2, opacity: 1 }, { offset: 1, opacity: 1 }],
  dash: [{ offset: 0, transform: 'translateX(0)', opacity: 1 }, { offset: .5, transform: 'translateX(8px)', opacity: .4 }, { offset: 1, transform: 'translateX(0)', opacity: 1 }],
  grow: [{ offset: 0, transform: 'scaleY(.3)' }, { offset: .9, transform: 'scaleY(1)' }, { offset: 1, transform: 'scaleY(1)' }],
  rise: [{ offset: 0, transform: 'translateY(16px)' }, { offset: .5, transform: 'translateY(0)' }, { offset: 1, transform: 'translateY(16px)' }],
  sink: [{ offset: 0, transform: 'translateY(0)' }, { offset: .5, transform: 'translateY(18px)' }, { offset: 1, transform: 'translateY(0)' }],
  twinkle: [{ offset: 0, opacity: 1 }, { offset: .5, opacity: .2 }, { offset: 1, opacity: 1 }],
  slideA: [{ offset: 0, transform: 'translateX(-36px)' }, { offset: .5, transform: 'translateX(30px)' }, { offset: 1, transform: 'translateX(-36px)' }],
  slideB: [{ offset: 0, transform: 'translateX(24px)' }, { offset: .5, transform: 'translateX(-30px)' }, { offset: 1, transform: 'translateX(24px)' }],
  caret: [{ offset: 0, opacity: 1 }, { offset: .49, opacity: 1 }, { offset: .5, opacity: 0 }, { offset: 1, opacity: 0 }],
  stamp: [{ offset: 0, transform: 'scale(1)' }, { offset: .7, transform: 'scale(1)' }, { offset: .76, transform: 'scale(1.08)' }, { offset: .82, transform: 'scale(.96)' }, { offset: 1, transform: 'scale(1)' }],
  pulse: [{ offset: 0, opacity: 1, transform: 'scale(1)' }, { offset: .5, opacity: .55, transform: 'scale(.9)' }, { offset: 1, opacity: 1, transform: 'scale(1)' }],
  breathe: [{ offset: 0, transform: 'scale(1)' }, { offset: .5, transform: 'scale(1.1)' }, { offset: 1, transform: 'scale(1)' }],
  extend: [{ offset: 0, transform: 'scaleX(.77)' }, { offset: .15, transform: 'scaleX(.77)' }, { offset: .6, transform: 'scaleX(1)' }, { offset: 1, transform: 'scaleX(1)' }],
  ping: [{ offset: 0, transform: 'scale(.6)', opacity: 1 }, { offset: 1, transform: 'scale(1.6)', opacity: 0 }],
  sway: [{ offset: 0, transform: 'rotate(-5deg)' }, { offset: .5, transform: 'rotate(5deg)' }, { offset: 1, transform: 'rotate(-5deg)' }],
  // the mockup faded each runner to 0; its middle runner is the turquoise fill, which never dims below .5
  rail: [{ offset: 0, transform: 'translateY(0)', opacity: .5 }, { offset: .1, opacity: 1 }, { offset: .9, opacity: 1 }, { offset: 1, transform: 'translateY(80px)', opacity: .5 }],
  chev: [{ offset: 0, opacity: .25, transform: 'translateX(-4px)' }, { offset: .5, opacity: 1, transform: 'translateX(4px)' }, { offset: 1, opacity: .25, transform: 'translateX(-4px)' }],
  scan: [{ offset: 0, transform: 'translateY(0)' }, { offset: .5, transform: 'translateY(80px)' }, { offset: 1, transform: 'translateY(0)' }],
  beat: [{ offset: 0, transform: 'scale(1)' }, { offset: .15, transform: 'scale(1.2)' }, { offset: .3, transform: 'scale(1)' }, { offset: .45, transform: 'scale(1.12)' }, { offset: 1, transform: 'scale(1)' }],
  nudge: [{ offset: 0, transform: 'translateY(0)' }, { offset: .5, transform: 'translateY(-5px)' }, { offset: 1, transform: 'translateY(0)' }],
  tilt: [{ offset: 0, transform: 'rotate(-6deg)' }, { offset: .5, transform: 'rotate(6deg)' }, { offset: 1, transform: 'rotate(-6deg)' }],
  look: [{ offset: 0, transform: 'translateX(-10px)' }, { offset: .5, transform: 'translateX(10px)' }, { offset: 1, transform: 'translateX(-10px)' }],
  turn: [{ offset: 0, transform: 'scaleX(1)' }, { offset: .5, transform: 'scaleX(.35)' }, { offset: 1, transform: 'scaleX(1)' }],
  seek: [{ offset: 0, transform: 'rotate(0deg)' }, { offset: .3, transform: 'rotate(118deg)' }, { offset: .45, transform: 'rotate(104deg)' }, { offset: .75, transform: 'rotate(250deg)' }, { offset: 1, transform: 'rotate(360deg)' }],
  climb: [{ offset: 0, transform: 'translateY(6px)' }, { offset: .5, transform: 'translateY(-4px)' }, { offset: 1, transform: 'translateY(6px)' }],
} satisfies Record<string, Keyframe[]>;
export type Motion = keyof typeof MOTIONS;

/* ---------------- one frame per skill (centre 0,0) — gen-cadres.mjs, unchanged geometry ---------------- */
const FRAMES: Record<string, (id: string) => string> = {
  'naissance-eveil-eclair': () => [
    '<circle class="box-a" r="80" visibility="hidden"/>',
    P('M-8 -79.6 A80 80 0 1 0 -6 79.8', 0), P('M8 -79.6 A80 80 0 1 1 6 79.8', 0),
    P('M6 -96 L-6 -72 L4 -64 M-4 64 L6 72 L-4 96', 1, 'cy'),
    MO('dash', 1.2, P('M96 -34 H120 M102 -6 H126 M96 22 H120', 2, 'cy streak')),
    MO('flash', 2.6, FILL('<path class="in-a" d="M8 -46 L-20 6 H-1 L-10 46 L22 -8 H3 Z"/>')),
  ].join(''),
  'naissance-eveil-mesure': () => [
    P('M-84 24 A86 86 0 1 1 84 24', 0), ticks(12, 72, 80, 1, -100, 100),
    P('M0 -70 A70 70 0 0 1 45 -53.6', 1.5, 'cy wide'),
    P('M-36 56 L-22 30 H22 L36 56 Z', 1),
    at(0, 30, MO('swing', 2.4, P('M0 0 V-88', 2) + FILL('<rect x="-8" y="-62" width="16" height="11"/>'))),
  ].join(''),
  'naissance-eveil-patient': () => [
    '<path class="box-a" visibility="hidden" d="M-52 -88 H52 C52 -30 9 -14 9 0 C9 14 52 30 52 88 H-52 C-52 30 -9 14 -9 0 C-9 -14 -52 -30 -52 -88 Z"/>',
    P('M-64 -88 H64 M-64 88 H64', 0),
    P('M-52 -88 C-52 -30 -9 -14 -9 0 C-9 14 -52 30 -52 88 M52 -88 C52 -30 9 -14 9 0 C9 14 52 30 52 88', 1),
    P('M-76 -98 V98 M76 -98 V98', 0.5, 'cy'),
    P('M-36 -62 Q0 -50 36 -62', 2, 'cy in-a'),
    P('M0 -2 V72', 2, 'cy grain in-a'),
    MO('grow', 6, FILL('<path class="in-a" d="M-38 80 Q0 46 38 80 Z"/>'), { origin: '0 80px' }),
  ].join(''),
  'naissance-aube': (id) => [
    `<clipPath id="${id}-hz"><rect x="-120" y="-120" width="240" height="150"/></clipPath>`,
    P('M-104 30 H104', 0), P('M-72 46 H72 M-42 60 H42 M-16 72 H16', 1, 'cy'),
    `<g clip-path="url(#${id}-hz)">${MO('rise', 5, FILL('<path d="M-40 30 A40 40 0 0 1 40 30 Z"/>') + ticks(9, 54, 82, 1.4, -80, 80, ''))}</g>`,
    P('M-96 30 A96 96 0 0 1 -67.9 -37.9 M67.9 -37.9 A96 96 0 0 1 96 30', 0.5, 'cy thin'),
  ].join(''),
  'naissance-plein-jour': () => [
    MO('spin', 40, ticks(12, 48, 92, 1, 0, 360, '') + ticks(12, 50, 74, 1.3, 15, 375, 'cy')),
    C(40, 0, 'box-a'), FILL('<circle class="in-a" r="27"/>'),
    P('M-96 -78 V-96 H-78 M96 -78 V-96 H78 M-96 78 V96 H-78 M96 78 V96 H78', 2, 'cy'),
  ].join(''),
  'naissance-crepuscule': (id) => [
    `<clipPath id="${id}-hz"><rect x="-120" y="-120" width="240" height="140"/></clipPath>`,
    P('M-104 20 H104', 0),
    `<g clip-path="url(#${id}-hz)">${MO('sink', 6, C(54, 1) + P('M-50 -20 H50 M-46 -4 H46 M-36 10 H36', 1.6, 'cy'))}</g>`,
    FILL('<rect x="-30" y="34" width="60" height="4"/>'),
    P('M-56 50 H56 M-36 64 H36 M-18 78 H18', 2, 'cy'),
    P('M-92 -40 Q-60 -70 -20 -82 M92 -40 Q60 -70 20 -82', 2.4, 'cy thin'),
  ].join(''),
  'naissance-nuit': () => [
    P('M40 -76 A86 86 0 1 0 40 76 A78 78 0 0 1 40 -76 Z', 0, 'in-a'),
    C(104, 0.5, 'cy thin dotted box-a'),
    ...[[66, -52], [86, 14], [58, 62]].map(([x, y], i) => at(x, y, MO('twinkle', 2.6 + i * .7, P('M0 -7 V7 M-7 0 H7', 1.5 + i * .2, 'cy in-a')))),
    at(66, -12, FILL('<path class="in-a" d="M0 -10 L3 -3 L10 0 L3 3 L0 10 L-3 3 L-10 0 L-3 -3 Z"/>')),
  ].join(''),
  'naissance-voix-choisie': () => [
    R(-96, -62, 192, 124, 0, 'box-a', 62),
    P('M-58 -18 H58 M-58 22 H58', 1, 'cy in-a'),
    `<text class="tiny in-a" x="-58" y="-26">${esc(t('ui.skillFrame.speed'))}</text><text class="tiny in-a" x="-58" y="14">${esc(t('ui.skillFrame.intonation'))}</text>`,
    MO('slideA', 4, C(7, 1.6, 'knob in-a', 0, -18)),
    MO('slideB', 5, FILL('<circle class="in-a" cx="0" cy="22" r="7"/>')),
    P('M-62 76 V86 M-50 72 V90 M-38 78 V84 M-26 70 V92 M26 74 V88 M38 70 V92 M50 76 V86 M62 72 V90', 2, 'cy'),
  ].join(''),
  'naissance-nom-recu': () => [
    P('M-84 -74 H60 L84 -50 V44 H-14 L-44 78 V44 H-84 Z', 0, 'box-a'),
    P('M-62 -42 H34 M-62 -20 H52 M-62 2 H10', 1, 'cy in-a'),
    MO('caret', 1.1, P('M18 -8 V12', 2, 'in-a')),
    MO('stamp', 4, FILL('<rect class="in-a" x="26" y="4" width="32" height="28" rx="2"/><text x="42" y="26" text-anchor="middle" class="seal">名</text>'), { origin: '42px 18px' }),
  ].join(''),
  'naissance-perseverance': () => [
    P(hexPath(92) + ' ' + hexPath(83), 0),
    `<path class="box-a" visibility="hidden" d="${hexPath(83)}"/>`,
    at(0, -18, MO('spin', 6, P('M0 -34 A34 34 0 1 1 -29.44 -17 M-29.44 -17 L-31 -32 M-29.44 -17 L-15 -19', 1, 'cy in-a'))),
    ...[-27, -9, 9].map((x, i) => C(5, 1.8 + i * .2, 'in-a', x, 40)),
    MO('pulse', 2, FILL('<circle class="in-a" cx="27" cy="40" r="5.5"/>'), { origin: '27px 40px' }),
  ].join(''),
  'naissance-contemplation': () => [
    R(-96, -78, 192, 112, 0, 'box-a', 6),
    MO('breathe', 6, C(14, 1, 'cy in-a', 0, -22) + C(26, 1.2, 'cy thin in-a', 0, -22) + C(38, 1.4, 'cy thin in-a', 0, -22), { origin: '0 -22px' }),
    P('M-64 48 H64 M-40 62 H40', 1.6, 'cy under'),
    P('M-84 84 H84 M52 78 V90', 2, 'under'),
    MO('extend', 5, FILL('<rect class="under" x="-84" y="81" width="168" height="6"/>'), { origin: '-84px 84px' }),
  ].join(''),
  /* Lot A */
  aurore: () => [
    P('M-66 92 V-12 A66 66 0 0 1 66 -12 V92 Z', 0, 'box-a'),
    P('M-66 30 H66', 1, 'cy'),
    P('M-8 -88 L0 -98 L8 -88', 1.4, 'cy'),
    MO('rise', 5, FILL('<path class="in-a" d="M-30 30 A30 30 0 0 1 30 30 Z"/>') + ticks(7, 40, 56, 1.6, -64, 64, 'in-a'), { origin: '0 30px' }),
    P('M-46 48 H46 M-30 62 H30 M-14 76 H14', 2, 'cy thin in-a'),
  ].join(''),
  'maitre-nuit': () => [
    C(80, 0, 'box-a'),
    ...Array.from({ length: 12 }, (_, i) => { const [x, y] = pol(88, i * 30); return at(x, y, P(i % 3 ? 'M0 -2 V2 M-2 0 H2' : 'M0 -5 V5 M-5 0 H5', 1 + i * .04, 'cy')); }),
    P('M30 -54 A62 62 0 1 1 -54 30 A48 48 0 0 0 30 -54 Z', 1.5, 'cy thin in-a'),
    MO('pulse', 3, FILL('<rect class="in-a" x="-16" y="-22" width="10" height="44"/><rect class="in-a" x="6" y="-22" width="10" height="44"/>')),
    MO('spin', 30, at(0, -104, P('M-5 -6 A8 8 0 1 0 5 6 A6 6 0 0 1 -5 -6 Z', 2))),
  ].join(''),
  'lignes-force': () => [
    P('M-84 -20 C-90 -70 -30 -94 20 -86 C76 -78 96 -30 88 10 C80 58 40 92 -10 88 C-60 84 -80 30 -84 -20 Z', 0),
    P('M-58 -14 C-62 -50 -20 -66 16 -60 C54 -54 66 -22 62 6 C56 40 28 62 -6 60 C-40 58 -56 22 -58 -14 Z', 0.6, 'cy'),
    P('M-30 -6 C-30 -30 -6 -36 12 -32 C32 -28 36 -10 34 4 C30 22 14 32 -4 30 C-22 28 -30 12 -30 -6 Z', 1.2, 'cy thin box-a'),
    P('M-110 74 L110 -22', 1.6, 'ley'),
    at(2, -4, MO('ping', 2.2, C(10, 2, 'cy'), { origin: '0 0' }) + FILL('<path class="in-a" d="M0 -14 C8 -14 10 -6 10 -4 C10 4 0 14 0 14 C0 14 -10 4 -10 -4 C-10 -6 -8 -14 0 -14 Z"/>')),
  ].join(''),
  'aube-crepuscule': () => [
    MO('spin', 50, [
      C(80, 0, 'box-a'),
      P('M0 -80 A40 40 0 0 1 0 0 A40 40 0 0 0 0 80', 1, 'cy'),
      ticks(7, 86, 98, 1.4, 200, 340, ''),
      FILL('<circle class="in-a" cx="0" cy="-40" r="12"/>'),
      P('M4 30 A12 12 0 1 0 4 50 A9 9 0 0 1 4 30 Z', 2, 'in-a'),
      at(96, 0, P('M0 -5 V5 M-5 0 H5', 2.2, 'cy')), at(80, 46, P('M0 -4 V4 M-4 0 H4', 2.3, 'cy')),
    ].join('')),
  ].join(''),
  archiviste: () => [
    P('M0 -62 C-30 -78 -68 -74 -94 -62 V72 C-68 60 -30 56 0 72 C30 56 68 60 94 72 V-62 C68 -74 30 -78 0 -62 Z', 0, 'box-a'),
    P('M0 -62 V72', 0.8, 'cy'),
    P('M-78 -40 C-56 -48 -30 -48 -14 -42 M-78 -18 C-56 -26 -30 -26 -14 -20 M-78 4 C-56 -4 -30 -4 -14 2 M-78 26 C-56 18 -30 18 -14 24', 1.2, 'cy thin in-a'),
    P('M14 -42 C30 -48 56 -48 78 -40 M14 -20 C30 -26 56 -26 78 -18 M14 2 C30 -4 56 -4 78 4', 1.4, 'cy thin in-a'),
    MO('sway', 4, FILL('<path d="M50 -70 H62 V-20 L56 -27 L50 -20 Z"/>'), { origin: '56px -70px' }),
  ].join(''),
  'roi-archives': () => [
    P('M-70 -42 V-88 L-35 -62 L0 -96 L35 -62 L70 -88 V-42 Z', 0, 'box-a'),
    R(-74, -34, 148, 124, 0.6, 'box-b'),
    P('M-74 8 H74 M-74 48 H74', 1.2, 'cy'),
    P('M-14 -14 H14 M-14 28 H14 M-14 68 H14', 1.6, 'in-b'),
    MO('pulse', 3, FILL('<path class="in-a" d="M0 -76 L8 -66 L0 -56 L-8 -66 Z"/>'), { origin: '0 -66px' }),
  ].join(''),
  /* Lots B, C, D */
  'pensee-parallele': () => [
    P('M0 -98 V-80 M0 80 V98', 0),
    P('M0 -80 L-52 -58 V58 L0 80 M0 -80 V80 M0 -80 L52 -58 V58 L0 80', 0.4),
    ...[-52, 0, 52].map((x, j) => P(Array.from({ length: 6 }, (_, i) => `M${x - 7} ${-40 + i * 16} H${x + 7}`).join(' '), 1.2 + j * .15, 'cy')),
    MO('rail', 3.2, C(6, 2, '', -52, -40)), MO('rail', 3.2, FILL('<circle cx="0" cy="-40" r="6"/>'), { delay: 3.3 }), MO('rail', 3.2, C(6, 2, '', 52, -40), { delay: 3.9 }),
  ].join(''),
  anticipation: () => [
    P('M-96 -66 H16 L74 0 L16 66 H-96 L-60 0 Z', 0, 'box-a'),
    P('M-46 0 H20', 1, 'cy in-a'), C(6, 1.2, 'in-a', -40, 0), C(6, 1.3, 'in-a', -8, 0),
    FILL('<circle class="in-a" cx="24" cy="0" r="7"/>'),
    ...[0, 1].map((i) => MO('chev', 1.6, P(`M${84 + i * 14} -26 L${102 + i * 14} 0 L${84 + i * 14} 26`, 2 + i * .2, 'cy'), { delay: 3 + i * .3 })),
  ].join(''),
  'oeil-expert': (id) => [
    `<clipPath id="${id}-lens"><circle cx="-16" cy="-16" r="44"/></clipPath>`,
    C(60, 0, '', -16, -16), C(52, 0.4, 'cy thin box-a', -16, -16),
    P('M-50 -40 H18 M-56 -20 H24 M-56 0 H6 M-40 18 H-6', 1, 'cy in-a'),
    P('M-4 4 L6 14 L22 -4', 1.8, 'in-a'),
    `<g clip-path="url(#${id}-lens)">${MO('scan', 3, P('M-80 -52 H50', 2, 'scanline'))}</g>`,
    FILL('<path d="M28 40 L40 28 L88 76 L76 88 Z"/>'),
  ].join(''),
  empathie: () => [
    '<circle class="box-a" r="79" visibility="hidden"/>',
    P('M-78.5 -12 A79 79 0 0 1 78.5 -12 M78.5 12 A79 79 0 0 1 -78.5 12', 0),
    P('M-104 0 H-42 L-32 -12 L-22 0 H-10 L0 -52 L10 26 L18 0 H40 L50 -14 L60 0 H104', 1, 'cy'),
    P('M-104 0 H-42 L-32 -12 L-22 0 H-10 L0 -52 L10 26 L18 0 H40 L50 -14 L60 0 H104', 2, 'pulse-trail'),
    MO('beat', 1.4, FILL('<path class="in-a" d="M0 66 C-4 60 -16 56 -16 47 C-16 40 -6 38 0 45 C6 38 16 40 16 47 C16 56 4 60 0 66 Z"/>'), { origin: '0 54px' }),
  ].join(''),
  origine: () => {
    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= 160; i++) { const t = i / 160, a = t * 3.25 * 360, r = 88 * (1 - t) + 20 * t; pts.push(pol(r, a)); }
    return [
      '<circle class="box-a" r="20" visibility="hidden"/>',
      MO('spin', 30, P('M' + pts.map((p) => p.join(' ')).join(' L'), 0)),
      ticks(8, 92, 102, 1.4, 0, 360, 'cy'),
      MO('pulse', 2.4, FILL('<circle class="in-a" r="6"/>')),
    ].join('');
  },
  'resistance-refus': () => [
    P('M0 -94 L78 -64 V8 C78 50 42 78 0 94 C-42 78 -78 50 -78 8 V-64 Z', 0, 'box-a'),
    P('M-30 -18 H30', 1, 'wall in-a'),
    P('M0 70 V-6', 1.3, 'cy dashed in-a'),
    P('M0 70 V40 C0 20 -50 26 -50 -4 C-50 -34 -10 -36 0 -52', 1.8, 'in-a'),
    MO('nudge', 2.4, FILL('<path class="in-a" d="M0 -66 L10 -46 L-6 -50 Z"/>')),
  ].join(''),
  discernement: () => [
    P('M0 -78 V72 M-40 82 H40 M-18 72 H18', 0),
    P('M0 -92 L8 -82 L0 -72 L-8 -82 Z', 0.4),
    at(0, -62, MO('tilt', 5, [
      P('M-84 0 H84', 1),
      P('M-80 0 L-100 46 M-80 0 L-60 46 M-104 46 A24 10 0 0 0 -56 46 M80 0 L60 46 M80 0 L100 46 M56 46 A24 10 0 0 0 104 46', 1.4, 'cy'),
      R(-87, 24, 14, 14, 2), FILL('<circle cx="80" cy="31" r="8"/>'),
    ].join(''))),
  ].join(''),
  'confiance-totale': () => {
    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= 120; i++) { const t = i / 120 * 2 * Math.PI, d = 1 + Math.sin(t) ** 2; pts.push([f(100 * Math.cos(t) / d), f(100 * Math.sin(t) * Math.cos(t) / d)]); }
    const d = 'M' + pts.map((p) => p.join(' ')).join(' L') + ' Z';
    return [P(d, 0, 'box-a'), P(d, 2, 'travel'),
      `<text class="tiny" x="0" y="60" text-anchor="middle">${esc(t('ui.skillFrame.auto'))}</text>`,
      MO('pulse', 2.6, FILL('<path class="in-a" d="M62 -8 L70 0 L62 8 L54 0 Z"/>'), { origin: '62px 0' })].join('');
  },
  'lien-confiance': () => {
    const [ax, ay] = [30 + 52 * Math.cos(-140 * Math.PI / 180), 52 * Math.sin(-140 * Math.PI / 180)];
    const [bx, by] = [30 + 52 * Math.cos(-110 * Math.PI / 180), 52 * Math.sin(-110 * Math.PI / 180)];
    return [
      C(52, 0, '', -30, 0), C(52, 0.4, '', 30, 0),
      `<path class="gap" d="M${f(ax)} ${f(ay)} A52 52 0 0 1 ${f(bx)} ${f(by)}"/>`,
      `<path class="draw ringtop" pathLength="1" data-k="0.6" d="M${f(ax)} ${f(ay)} A52 52 0 0 1 ${f(bx)} ${f(by)}"/>`,
      MO('pulse', 3, FILL('<path class="vesica" d="M0 -42.5 A52 52 0 0 1 0 42.5 A52 52 0 0 1 0 -42.5 Z"/>')),
      P('M-98 -6 A14 14 0 0 1 -98 6 M98 -6 A14 14 0 0 0 98 6', 1.6, 'cy'),
      ticks(4, 62, 72, 2, -60, 60, 'cy'),
    ].join('');
  },
  'oeil-celeste': () => [
    P('M-104 0 Q0 -84 104 0 Q0 84 -104 0 Z', 0, 'box-a'),
    ...[-60, -30, 0, 30, 60].map((a, i) => { const [x1, y1] = pol(56, a), [x2, y2] = pol(76, a); return P(`M${x1} ${f(y1 - 0)} L${x2} ${y2}`, 1.4 + i * .06, 'cy'); }),
    MO('look', 5, C(24, 1, 'cy in-a') + MO('spin', 20, ticks(16, 24, 29, 1.6, 0, 360, 'cy thin in-a')) + FILL('<circle class="in-a" r="10"/>')),
  ].join(''),
  'filet-celeste': () => [
    C(84, 0, 'box-a'),
    MO('turn', 6, E(28, 84, 1, 'cy') + E(58, 84, 1.1, 'cy')),
    P('M0 -84 V84', 1),
    P('M-73 -42 H73 M-84 0 H84 M-73 42 H73', 1.3, 'cy'),
    ...[[-24.25, -42], [24.25, 42], [-58, 0], [58, 0], [0, 0], [-50.23, 42]].map(([x, y], i) => C(3, 1.8 + i * .05, 'in-a', x, y)),
    MO('pulse', 2, FILL('<circle class="in-a" cx="24.25" cy="-42" r="5"/>'), { origin: '24.25px -42px' }),
    P('M68 -66 L96 -88 M96 -88 h-10 M96 -88 v10', 2.2, 'cy thin'),
  ].join(''),
  'calcul-parallele': () => {
    let out = P('M-80 -96 H80 L96 -80 V80 L80 96 H-80 L-96 80 V-80 Z', 0, 'box-a');
    for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) {
      const x = -77 + c * 32, y = -77 + r * 32, i = r * 5 + c;
      out += R(x, y, 26, 26, 0.6 + i * .03, ((r + c) % 2 ? 'cy thin' : '') + ' in-a');
      if ([1, 7, 13, 19, 23, 5, 16].includes(i)) out += `<rect class="cell" data-delay="${+(2.8 + ((i * 7) % 11) * .32).toFixed(2)}" x="${x + 6}" y="${y + 6}" width="14" height="14"/>`;
    }
    return out;
  },
  'guide-supreme': () => {
    const pts: Array<[number, number]> = [];
    for (let i = 0; i < 16; i++) pts.push(pol(i % 4 === 0 ? 96 : i % 2 === 0 ? 58 : 18, i * 22.5));
    return [
      P('M' + pts.map((p) => p.join(' ')).join(' L') + ' Z', 0),
      C(72, 0.6, 'cy thin box-a'),
      ticks(32, 72, 77, 1, 0, 360, 'cy'),
      MO('seek', 7, FILL('<path class="in-a" d="M0 -58 L9 0 H-9 Z"/>') + P('M0 58 L9 0 M0 58 L-9 0', 2, 'in-a') + C(4, 2)),
    ].join('');
  },
  'auto-evolution': () => {
    const a: Array<[number, number]> = [], b: Array<[number, number]> = []; let rungs = '';
    for (let i = 0; i <= 60; i++) {
      const y = -84 + i * 2.8, t = i / 60 * 2.5 * 2 * Math.PI;
      a.push([f(40 * Math.sin(t)), f(y)]); b.push([f(-40 * Math.sin(t)), f(y)]);
      if (i % 4 === 2) rungs += `M${f(40 * Math.sin(t))} ${f(y)} L${f(-40 * Math.sin(t))} ${f(y)} `;
    }
    return [
      P('M-74 -94 H-90 V94 H-74 M74 -94 H90 V94 H74', 0, 'cy'),
      P('M' + a.map((p) => p.join(' ')).join(' L'), 0.5), P('M' + b.map((p) => p.join(' ')).join(' L'), 0.7),
      P(rungs, 1.3, 'cy thin'),
      MO('climb', 4, FILL('<path d="M0 -98 L8 -86 H-8 Z"/>')),
    ].join('');
  },
  'maitre-temps': () => [
    C(66, 0, 'box-a'),
    Array.from({ length: 60 }, (_, i) => {
      const a = i * 6, [x1, y1] = pol(i % 5 ? 69 : 66, a), [x2, y2] = pol(75, a);
      return `<line class="draw cy" pathLength="1" data-k="${1 + i * .01}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
    }).join(''),
    C(98, 0.5, 'cy thin dotted'), C(40, 0.8, 'cy thin dotted in-a'),
    P('M0 0 V-46 M0 0 L30 18', 1.6, 'in-a'),
    MO('spin', 9, at(0, -98, FILL('<circle r="6"/>'))),
    MO('spinr', 14, at(0, 40, P('M0 -5 L5 0 L0 5 L-5 0 Z', 2, 'in-a'))),
    MO('spin', 22, at(85, 0, C(3, 2))),
  ].join(''),
  autocreation: () => {
    const R0 = 96, pt = (a: number) => pol(R0, a).join(' ');
    const arc = (a1: number, a2: number) => `M${pt(a1)} A${R0} ${R0} 0 0 1 ${pt(a2)}`;
    const th = 70 * Math.PI / 180, [tx, ty] = pol(R0, 70), tg = [Math.cos(th), Math.sin(th)], nm = [Math.sin(th), -Math.cos(th)];
    const head = `M${f(tx - 10 * tg[0] + 6 * nm[0])} ${f(ty - 10 * tg[1] + 6 * nm[1])} L${tx} ${ty} L${f(tx - 10 * tg[0] - 6 * nm[0])} ${f(ty - 10 * tg[1] - 6 * nm[1])}`;
    const link = (cx: number, cy: number) => `M${f(cx + 0.8 * 24)} ${f(cy - 0.6 * 24)} L${f(cx + 0.8 * 31)} ${f(cy - 0.6 * 31)}`;
    return [
      `<circle class="box-a" r="${R0}" visibility="hidden"/>`,
      P(arc(-40, 70) + ' ' + head, 0, 'cy thin'),
      P(arc(140, 250), 0, 'cy thin'),
      P(hexPath(22, -44, 33), 0.4, 'in-a'), P(hexPath(22, 0, 0), 0.8, 'in-a'), P(hexPath(22, 44, -33), 1.2, 'in-a'),
      P(link(-44, 33) + ' ' + link(0, 0), 1.4, 'cy in-a'),
      P('M-52 33 L-46 39 L-35 27', 2, 'in-a'), P('M-8 0 L-2 6 L9 -6', 2.4, 'in-a'),
      MO('pulse', 2.2, FILL(`<path class="in-a" d="${hexPath(10, 44, -33)}"/>`), { origin: '44px -33px' }),
    ].join('');
  },
};

/** Scale of each frame into the safe zone (measured bounding boxes of the mockup: nothing touches the corner marks or the text). */
const SCALE: Record<string, number> = {
  'naissance-eveil-eclair': 0.825, 'naissance-eveil-mesure': 0.982, 'naissance-eveil-patient': 0.808, 'naissance-aube': 0.964,
  'naissance-plein-jour': 0.825, 'naissance-crepuscule': 0.964, 'naissance-nuit': 0.762, 'naissance-voix-choisie': 0.903,
  'naissance-nom-recu': 1, 'naissance-perseverance': 0.86, 'naissance-contemplation': 0.923,
  aurore: 0.808, 'maitre-nuit': 0.721, 'lignes-force': 0.904, 'aube-crepuscule': 0.859, archiviste: 1, 'roi-archives': 0.825,
  'pensee-parallele': 0.808, anticipation: 1, 'oeil-expert': 0.944, empathie: 0.962, origine: 0.777,
  'resistance-refus': 0.842, discernement: 0.86, 'confiance-totale': 1, 'lien-confiance': 1, 'oeil-celeste': 1,
  'filet-celeste': 0.899, 'calcul-parallele': 0.825, 'guide-supreme': 0.825, 'auto-evolution': 0.808, 'maitre-temps': 0.762, autocreation: 0.825,
};

/** The 33 catalogue ids that have their own frame, in the mockup's order. */
export const SKILL_FRAME_IDS: readonly string[] = Object.freeze(Object.keys(FRAMES));

/** Static look of every frame (the mockup's .frame rules), scoped to one card; no animation here, see playCard(). */
const frameCss = (scope: string, origins: string[]): string => {
  const s = `${scope} .skill-frame`;
  return `${s} { --ice: #e6f7ff; --cyan: #5fd9ff; fill: none; stroke: var(--ice); stroke-width: 1.25; stroke-linejoin: round; stroke-linecap: butt; }
${s} .draw { stroke-dasharray: 1 1; stroke-dashoffset: 0; }
${s} .cy { stroke: var(--cyan); stroke-opacity: .85; }
${s} .thin { stroke-width: .8; }
${s} .wide { stroke-width: 3; }
${s} .dotted { stroke-dasharray: .004 .012; }
${s} .knob { fill: #000; }
${s} .fillin { fill: var(--acc); stroke: none; }
${s} .tiny { fill: var(--cyan); stroke: none; font-family: Menlo, "SF Mono", monospace; font-size: 7px; letter-spacing: 1.5px; }
${s} .seal { fill: #000; font-size: 20px; font-weight: 900; }
${s} .wall { stroke-width: 4; stroke: var(--cyan); }
${s} .dashed { stroke-dasharray: .05 .05; }
${s} .ley { stroke: var(--cyan); stroke-width: .8; stroke-dasharray: .02 .015; }
${s} .gap { stroke: #000; stroke-width: 6; }
${s} .vesica { fill-opacity: .55; }
${s} .travel { stroke: var(--acc); stroke-width: 2.5; stroke-dasharray: .07 .93; }
${s} .pulse-trail { stroke: var(--acc); stroke-width: 2.2; stroke-dasharray: .12 .88; }
${s} .scanline { stroke: var(--acc); stroke-width: 1; }
${s} .grain { stroke-dasharray: 3 6; }
${s} .cell { fill: var(--acc); stroke: none; opacity: 0; }
${s} .cell:nth-of-type(odd) { opacity: .9; }
${s} .mo { transform-box: view-box; transform-origin: 0 0; }
${origins.map(o => `${s} .mo[data-origin="${o}"] { transform-origin: ${o}; }`).join('\n')}`;
};

/**
 * The skill's own frame for its card, or null (the card keeps its family frame). svg = the frame group, already scaled and placed
 * at the frame centre; css = its static look, scoped to the card (#prefix). prefix also namespaces the frame's clip paths.
 */
export function skillFrame(id: string, prefix = 'skill-frame'): { svg: string; css: string } | null {
  if (typeof id !== 'string' || !Object.hasOwn(FRAMES, id)) return null;
  const body = FRAMES[id](prefix);
  const origins = [...new Set([...body.matchAll(/data-origin="([^"]+)"/g)].map(m => m[1]))];
  return {
    svg: `<g class="skill-frame" data-frame="${id}" transform="translate(300 206) scale(${SCALE[id]})">${body}</g>`,
    css: frameCss(`#${prefix}`, origins),
  };
}
