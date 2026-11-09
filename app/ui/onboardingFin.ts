import { t } from '../core/i18n.js';
import { BIRTH_SKILLS, type BirthSkillId } from '../core/onboarding.js';
import { birthCatalogueId } from '../core/catalogue.js';
import { SKILL_SCHEMAS } from './assets/skills/index.js';
import { playCard, skillCardSvg, type CardPlayback } from './skillCard.js';
import { FIN_CSS } from './onboardingFinCss.js';
import { cancelWithin, play } from './motion.js';
import { FIN_ENTRIES, FIN_LABELS, MAX_CARDS, countLabel, effectsLabel, realEffects, type Demo } from './onboardingFinText.js';

export interface FinOptions {
  skills: string[];
  reduced: boolean;
  onDone: () => void;
  waitMs?: (ms: number) => Promise<void>;
}
export interface FinHandle { skip(): void; stop(): void }

const SVG_NS = 'http://www.w3.org/2000/svg';
const STYLE_ID = 'fin-style';
const T = { reussite: 3600, carte: 5200, effet: 3700, grandSage: 6700, init: 3600, termine: 4200, glitch: 500, still: 1500 };
let seq = 0;

type Attrs = Record<string, string>;
function h(doc: Document, tag: string, cls?: string, text?: string, attrs?: Attrs): HTMLElement {
  const e = doc.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  for (const [k, v] of Object.entries(attrs ?? {})) e.setAttribute(k, v);
  return e;
}
function s(doc: Document, tag: string, attrs: Attrs, text?: string, cls?: string): Element {
  const e = doc.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (cls) e.setAttribute('class', cls);
  if (text !== undefined) e.textContent = text;
  return e;
}
const vars = (e: HTMLElement | SVGElement, v: Record<string, string>): void => {
  for (const [k, val] of Object.entries(v)) e.style.setProperty(k, val);
};

/** Parses trusted SVG markup (skill card, schema) as XML, never as an HTML fragment. */
function trustedSvg(doc: Document, markup: string): Element {
  const parsed = new DOMParser().parseFromString(markup.trim(), 'image/svg+xml').documentElement;
  return doc.importNode(parsed, true);
}

/** Square double-ruled card (Réussite / Terminé). Texts through textContent only. */
function frameCard(doc: Document, lines: string[], sub: string, micro: string[]): HTMLElement {
  const n = ++seq;
  const x0 = 355, x1 = 605, y0 = 55, y1 = 305;
  const rect = `M${x0} ${y0} H${x1} V${y1} H${x0} Z`;
  const inset = `M${x0 + 10} ${y0 + 10} H${x1 - 10} V${y1 - 10} H${x0 + 10} Z`;
  const root = h(doc, 'div', 'rs');
  const svg = s(doc, 'svg', { viewBox: '335 35 290 290' });
  const defs = s(doc, 'defs', {});
  const grad = s(doc, 'linearGradient', { id: 'rsG', x1: '0', x2: '1' });
  grad.append(
    s(doc, 'stop', { offset: '0', 'stop-color': '#7ff0e4', 'stop-opacity': '0' }),
    s(doc, 'stop', { offset: '.5', 'stop-color': '#e1fffa', 'stop-opacity': '.9' }),
    s(doc, 'stop', { offset: '1', 'stop-color': '#7ff0e4', 'stop-opacity': '0' }),
  );
  const clip = s(doc, 'clipPath', { id: `rsClip${n}` });
  clip.append(s(doc, 'rect', { x: String(x0), y: String(y0), width: '250', height: '250' }));
  defs.append(grad, clip);
  const g = s(doc, 'g', {}, undefined, 'out');
  g.append(
    s(doc, 'rect', { x: String(x0), y: String(y0), width: '250', height: '250', fill: 'rgba(2,8,16,.85)' }),
    s(doc, 'path', { d: rect }, undefined, 'glow'),
    s(doc, 'path', { d: rect, pathLength: '1' }, undefined, 'fr'),
    s(doc, 'path', { d: inset, pathLength: '1' }, undefined, 'fr fr2'),
  );
  const scan = s(doc, 'g', { 'clip-path': `url(#rsClip${n})` });
  scan.append(s(doc, 'rect', { x: String(x0), y: String(y0), width: '60', height: '250' }, undefined, 'scan'));
  g.append(scan);
  const ys = lines.length > 1 ? [148, 196] : [182];
  const fs = lines.length > 1 ? [72, 36] : [120];
  for (const c of ['k1', 'k2', 'k0']) {
    lines.forEach((t, i) => g.append(s(doc, 'text', { x: '480', y: String(ys[i]), style: `font-size:${fs[i]}px` }, t, `kj ${c}`)));
  }
  g.append(s(doc, 'text', { x: '480', y: '238' }, sub, 'sub'));
  micro.forEach((t, i) => g.append(s(doc, 'text', { x: '480', y: String(262 + i * 14) }, t, 'micro')));
  svg.append(defs, g);
  root.append(svg);
  return root;
}

function demo(doc: Document, type: Demo): HTMLElement {
  const dm = h(doc, 'div', 'dm');
  const label = h(doc, 'span', 'lab2', FIN_LABELS.demoLabels[type]);
  const theme: Record<string, [string, string, string]> = {
    'theme-aube': ['#2b1b2a', '#ffb59a', '10px'], 'theme-jour': ['#0c3a5e', '#8ff6ff', '26px'],
    'theme-crepuscule': ['#1c1038', '#ff9a5a', '14px'], 'theme-nuit': ['#010203', '#6f7c8a', '3px'],
  };
  const bar = (top: number, t: string, alt = false): HTMLElement => {
    const b = h(doc, 'div', 'bar'); b.style.top = `${top}px`; b.style.setProperty('--t', t);
    b.append(h(doc, 'i', alt ? 'alt' : undefined)); return b;
  };
  const slider = (top: number, t: string): HTMLElement => {
    const b = h(doc, 'div', 'sl'); b.style.top = `${top}px`; b.style.setProperty('--t', t);
    b.append(h(doc, 'i')); return b;
  };
  if (theme[type]) {
    const [bg, ac, gl] = theme[type];
    const win = h(doc, 'div', 'win'); vars(win, { '--bg': bg, '--ac': ac, '--gl': gl });
    win.append(h(doc, 'b'), h(doc, 'i'));
    dm.append(win);
  } else if (type === 'timer25' || type === 'timer50') {
    const f = type === 'timer25' ? 1.25 : 1.5;
    const svg = s(doc, 'svg', { viewBox: '0 0 100 100' }, undefined, 'tm') as SVGElement;
    const mk = (cls: string, r: string, t: string, t2?: string): Element => {
      const c = s(doc, 'circle', { cx: '50', cy: '50', r }, undefined, cls) as SVGElement;
      if (t2) { c.setAttribute('pathLength', '1'); vars(c, { [t]: t2 }); c.style.transform = 'rotate(-90deg)'; c.style.transformOrigin = '50% 50%'; }
      return c;
    };
    svg.append(mk('bg', '40', ''), mk('b', '40', '--t2', `${3 * f}s`), mk('a', '30', '--t1', '3s'));
    dm.append(svg);
  } else if (type === 'speed') dm.append(bar(46, '3s'), bar(92, '2.25s', true));
  else if (type === 'caption') dm.append(bar(46, '2s'), bar(92, '2.6s', true));
  else if (type === 'sliders') dm.append(slider(56, '2.4s'), slider(104, '3.1s'));
  else if (type === 'name') {
    const sb = h(doc, 'div', 'sb'); sb.append(h(doc, 'span', undefined, FIN_LABELS.demoName)); dm.append(sb);
  } else if (type === 'retry') {
    const r = h(doc, 'div', 'ret'); for (let i = 0; i < 4; i++) r.append(h(doc, 'i')); dm.append(r);
  }
  dm.append(label);
  return dm;
}

function effectBlock(doc: Document, id: BirthSkillId): HTMLElement {
  const e = FIN_ENTRIES[id], sk = BIRTH_SKILLS[id];
  const root = h(doc, 'div', 'eff');
  const d = h(doc, 'div', 'demo'); d.append(demo(doc, e.demo));
  const txt = h(doc, 'div', 'txt');
  txt.append(
    h(doc, 'div', 'tag', e.avenir ? FIN_LABELS.effetTagAvenir : FIN_LABELS.effetTag), h(doc, 'h3', undefined, e.effet), h(doc, 'p', undefined, e.description),
    h(doc, 'div', 'src', `${sk.kanji} · ${sk.nom.toUpperCase()}`),
  );
  root.append(d, txt);
  return root;
}

function skillCard(doc: Document, id: BirthSkillId, index: number): HTMLElement {
  const sk = BIRTH_SKILLS[id], e = FIN_ENTRIES[id];
  const wrap = h(doc, 'div', 'card');
  wrap.style.cssText = 'width:100%;display:flex;justify-content:center';
  wrap.append(trustedSvg(doc, skillCardSvg({
    id, kanji: sk.kanji, nom: sk.nom.toUpperCase(), accent: '#7ff0e4', frame: e.frame,
    code: t('ui.fin.cardCode', { id: 101 + index }), micro: [t('ui.fin.cardParameter', { moment: e.moment }), sk.parametre.toUpperCase()],
    skill: birthCatalogueId(id), schema: SKILL_SCHEMAS[id], // its own frame (skillFrames.ts); the schema stays for a skill without one
  })));
  return wrap;
}

function grandSage(doc: Document, reduced: boolean): HTMLElement {
  const gs = h(doc, 'div', 'gs');
  if (!reduced) gs.append(h(doc, 'div', 'neb'), h(doc, 'div', 'rays'), h(doc, 'div', 'burst'));
  const plate = h(doc, 'div', 'plate');
  plate.append(trustedSvg(doc, SKILL_SCHEMAS['grand-sage']));
  gs.append(plate, h(doc, 'div', 'kj', FIN_LABELS.grandSageKanji), h(doc, 'div', 'fr', FIN_LABELS.grandSage));
  return gs;
}

function initBlock(doc: Document): HTMLElement {
  const root = h(doc, 'div', 'ph init');
  const bar = h(doc, 'div', 'bar'); bar.append(h(doc, 'i'));
  root.append(h(doc, 'b', undefined, FIN_LABELS.initKanji), h(doc, 'small', undefined, FIN_LABELS.init), bar);
  return root;
}

type Phase = { name: string; skill?: string; summary: string; ms: number; build: () => HTMLElement };

export function playFin(host: HTMLElement, opts: FinOptions): FinHandle {
  const doc = host.ownerDocument;
  const reduced = !!opts.reduced;
  const seen = new Set<string>();
  const ids = opts.skills.filter((k): k is BirthSkillId => {
    if (typeof k !== 'string' || !Object.hasOwn(BIRTH_SKILLS, k) || !Object.hasOwn(FIN_ENTRIES, k) || !Object.hasOwn(SKILL_SCHEMAS, k) || seen.has(k)) return false;
    seen.add(k); return true;
  });
  const S = FIN_LABELS.summary;
  const dur = (ms: number): number => reduced ? T.still : ms;

  if (!doc.getElementById(STYLE_ID)) {
    const st = doc.createElement('style'); st.id = STYLE_ID; st.textContent = FIN_CSS;
    (doc.head ?? doc.documentElement).append(st);
  }
  host.classList.add('fin-root');
  host.classList.toggle('fin-reduced', reduced);
  host.setAttribute('role', 'status');
  host.setAttribute('aria-live', 'polite');
  host.replaceChildren();
  const live = h(doc, 'span', 'fin-live');
  const stage = h(doc, 'div', 'sc', undefined, { 'aria-hidden': 'true' });
  host.append(live, stage);
  // Two ghost bands (red, cyan) that cross once at every change of screen; none in reduced motion.
  const bands = reduced ? null : { r: h(doc, 'i', 'r'), c: h(doc, 'i', 'c') };
  if (bands) { const gl = h(doc, 'div', 'gl', undefined, { 'aria-hidden': 'true' }); gl.append(bands.r, bands.c); host.append(gl); }
  /** Glitch hook: the leaving screen slides and fades out, the next one slides in; at most two soft changes per half second. */
  const glitch = (out: boolean): void => {
    if (!bands) return;
    const o: KeyframeAnimationOptions = { duration: T.glitch, easing: 'linear', fill: out ? 'forwards' : 'none' };
    const kf: Keyframe[] = out
      ? [{ opacity: 1, transform: 'translateX(0)' }, { opacity: 0.85, transform: 'translateX(-10px)', offset: 0.45 }, { opacity: 0, transform: 'translateX(8px)' }]
      : [{ opacity: 0, transform: 'translateX(12px)' }, { opacity: 1, transform: 'translateX(-4px)', offset: 0.6 }, { opacity: 1, transform: 'none' }];
    for (const child of Array.from(stage.children)) void play(child, kf, o);
    void play(bands.r, [{ opacity: 0, transform: 'translateX(-30%)' }, { opacity: 0.8, offset: 0.5 }, { opacity: 0, transform: 'translateX(30%)' }], { duration: T.glitch, fill: 'none' });
    void play(bands.c, [{ opacity: 0, transform: 'translateX(30%)' }, { opacity: 0.8, offset: 0.5 }, { opacity: 0, transform: 'translateX(-30%)' }], { duration: T.glitch, fill: 'none' });
  };

  const phases: Phase[] = [];
  phases.push({ name: 'reussite', summary: S.reussite, ms: dur(T.reussite),
    build: () => frameCard(doc, FIN_LABELS.reussiteKanji, FIN_LABELS.reussite, [FIN_LABELS.reussiteMicro]) });
  ids.slice(0, MAX_CARDS).forEach((id, i) => {
    const nom = BIRTH_SKILLS[id].nom;
    phases.push({ name: 'competence', skill: id, summary: `${S.acquise}${nom}`, ms: dur(T.carte), build: () => skillCard(doc, id, i) });
    phases.push({ name: 'effet', skill: id, summary: `${FIN_ENTRIES[id].avenir ? S.effetAvenir : S.effet}${FIN_ENTRIES[id].effet}`, ms: dur(T.effet), build: () => effectBlock(doc, id) });
  });
  phases.push({ name: 'grand-sage', summary: S.grandSage, ms: dur(T.grandSage), build: () => grandSage(doc, reduced) });
  phases.push({ name: 'init', summary: S.init, ms: dur(T.init), build: () => initBlock(doc) });
  const fin: Phase = { name: 'termine', summary: S.termine, ms: dur(T.termine),
    build: () => {
      const w = h(doc, 'div', 'fin');
      w.append(frameCard(doc, FIN_LABELS.termineKanji, FIN_LABELS.termine, [countLabel(ids.length + 1), effectsLabel(realEffects(ids))]));
      return w;
    } };
  phases.push(fin);

  // Time: injectable; the default is cancellable so stop()/skip() leave no timer behind.
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const wait = (ms: number): Promise<void> => {
    if (opts.waitMs) return opts.waitMs(ms);
    return new Promise(res => {
      const t = setTimeout(() => { timers.delete(t); res(); }, ms);
      timers.add(t);
    });
  };
  let token = 0, dead = false, doneCalled = false;
  const live_ = (t: number): boolean => !dead && t === token;

  let card: CardPlayback | null = null;
  const stopCard = (): void => { card?.stop(); card = null; };
  const show = (p: Phase): void => {
    stage.classList.remove('gl-out', 'gl-in');
    stopCard();
    stage.replaceChildren(p.build());
    // The card plays its entrance once, after it is in the DOM; reduced motion keeps the final state.
    const svg = p.name === 'competence' && !reduced ? stage.querySelector('svg[data-skill-id]') : null;
    if (svg) card = playCard(svg);
    stage.dataset.phase = p.name;
    if (p.skill) stage.dataset.skill = p.skill; else delete stage.dataset.skill;
    host.dataset.phase = p.name;
    live.textContent = p.summary;
  };
  const finish = (): void => {
    if (doneCalled || dead) return;
    doneCalled = true;
    opts.onDone();
  };

  const run = async (t: number): Promise<void> => {
    for (let i = 0; i < phases.length; i++) {
      const p = phases[i];
      if (i > 0 && !reduced) {
        stage.classList.add('gl-out');
        glitch(true);
        await wait(T.glitch);
        if (!live_(t)) return;
      }
      show(p);
      if (i > 0 && !reduced) {
        stage.classList.add('gl-in');
        glitch(false);
        void wait(T.glitch).then(() => { if (live_(t)) stage.classList.remove('gl-in'); });
      }
      await wait(p.ms);
      if (!live_(t)) return;
    }
    finish();
  };
  void run(++token);

  return {
    skip(): void {
      if (dead || stage.dataset.phase === 'termine') return;
      const t = ++token;
      for (const x of timers) clearTimeout(x);
      timers.clear();
      show(fin);
      void wait(fin.ms).then(() => { if (live_(t)) finish(); });
    },
    stop(): void {
      dead = true;
      token++;
      for (const x of timers) clearTimeout(x);
      timers.clear();
      stage.classList.remove('gl-out', 'gl-in');
      stopCard();
      cancelWithin(host);
    },
  };
}
