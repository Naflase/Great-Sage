// @vitest-environment happy-dom
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { playCard, skillCardSvg } from '../skillCard.js';
import { cancelWithin, skip } from '../motion.js';
import { SKILL_SCHEMAS } from '../assets/skills/index.js';
const reference = resolve('..', 'docs/superpowers/specs/onboarding-mockups/schemas');
const assets = resolve('ui/assets/skills');
const parse = (s: string) => new DOMParser().parseFromString(s, 'image/svg+xml');
const xmlCheck = (s: string) => execFileSync('python3', ['-c', 'import sys,xml.etree.ElementTree as E; E.fromstring(sys.stdin.read())'], { input: s });
const opts = { id: 'horloge', kanji: '時計', nom: 'HORLOGE', code: 'ID 034', micro: ['ACQUISITION'], schema: '<svg viewBox="0 0 400 400"><path class="ln" pathLength="1" d="M0 0L10 10"/></svg>' };
const css = (doc: Document) => [...doc.querySelectorAll('style')].map(s => s.textContent).join('\n');
describe('skill schemas', () => {
  it('copies 15 valid drawings unchanged and inlines their strings', () => {
    const names = readdirSync(reference).filter(n => /^skill-.*\.svg$/.test(n));
    expect(names).toHaveLength(15);
    expect(Object.keys(SKILL_SCHEMAS)).toHaveLength(15);
    for (const name of names) {
      const markup = readFileSync(resolve(assets, name), 'utf8');
      expect(markup).toBe(readFileSync(resolve(reference, name), 'utf8'));
      expect(SKILL_SCHEMAS[name.slice(6, -4)]).toBe(markup);
      xmlCheck(markup);
      const doc = parse(markup);
      expect(doc.documentElement.getAttribute('viewBox')).toBe('0 0 400 400');
      expect(doc.querySelector('text')).toBeNull();
      for (const ln of doc.querySelectorAll('.ln')) {
        expect(ln.hasAttribute('transform')).toBe(false);
        expect(ln.hasAttribute('stroke-dasharray')).toBe(false);
      }
    }
  });
});
describe('skillCardSvg', () => {
  it('escapes hostile text in every option', () => {
    const hostile = '<script>"\'&';
    const markup = skillCardSvg({ ...opts, id: hostile, kanji: hostile, nom: hostile, code: hostile, micro: [hostile], accent: hostile });
    xmlCheck(markup);
    expect(markup).toContain('&lt;script&gt;&quot;&apos;&amp;');
    const doc = parse(markup);
    expect(doc.querySelector('script')).toBeNull();
    expect([...doc.querySelectorAll('text')].filter(e => e.textContent === hostile).length).toBeGreaterThanOrEqual(5);
    expect(markup).not.toContain('--acc: <');
  });
  it('rejects non-SVG and strips scripts, events and external links', () => {
    for (const schema of ['<div/>', '<svg/>', '<svg></svg><svg></svg>']) expect(() => skillCardSvg({ ...opts, schema })).toThrow();
    const markup = skillCardSvg({ ...opts, schema: '<svg xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 400 400"><script>alert(1)</script><g onclick="bad()"><image href="https://evil.test/a"/><image href="&#x68;ttps://evil.test/c" onload="bad()"/><use xlink:href="//evil.test/b"/><use href="#local"/></g></svg>' });
    expect(markup).not.toMatch(/<script|onclick|onload|evil\.test/);
    expect(markup).toContain('href="#local"');
  });
  it('reads a schema keyframes block at once, however it is nested (CodeQL js/redos)', () => {
    const schema = `<svg viewBox="0 0 400 400"><style>@keyframes a{${'x{} '.repeat(26)}{</style><g class="m"/></svg>`;
    const start = performance.now();
    skillCardSvg({ ...opts, schema });
    expect(performance.now() - start).toBeLessThan(200);
  });
  it('uses six distinct frames and 60 radial strokes for default dial', () => {
    const doc = parse(skillCardSvg(opts));
    expect(doc.documentElement.getAttribute('viewBox')).toBe('0 0 960 360');
    expect(doc.querySelectorAll('.radial-tick')).toHaveLength(60);
    const frames = ['dial', 'horizon', 'capsule', 'badge', 'hex', 'diamond'] as const;
    expect(new Set(frames.map(frame => parse(skillCardSvg({ ...opts, frame })).querySelector('.family-frame')!.innerHTML)).size).toBe(6);
    for (const frame of frames.slice(1)) expect(parse(skillCardSvg({ ...opts, frame })).querySelector('.radial-tick')).toBeNull();
  });

  it('is byte-identical to the card made before per-skill frames, without a skill', async () => {
    await expect(skillCardSvg({ ...opts, schema: SKILL_SCHEMAS.aube, frame: 'hex' })).toMatchFileSnapshot('./__snapshots__/skillCard.horloge-hex.svg');
    await expect(skillCardSvg(opts)).toMatchFileSnapshot('./__snapshots__/skillCard.horloge.svg');
    // a skill without its own frame changes nothing either
    await expect(skillCardSvg({ ...opts, skill: 'analyste' })).toMatchFileSnapshot('./__snapshots__/skillCard.horloge.svg');
  });
  it('keeps definitions, selectors and keyframes local to each card', () => {
    const schema = SKILL_SCHEMAS.aube;
    const first = parse(skillCardSvg({ ...opts, id: 'first', schema }));
    const second = parse(skillCardSvg({ ...opts, id: 'second', schema }));
    const ids = new Set([...first.querySelectorAll('[id]')].map(e => e.id));
    for (const element of second.querySelectorAll('[id]')) expect(ids.has(element.id)).toBe(false);
    expect(css(first)).not.toMatch(/(?:^|\n)\s*(?:\*|:root|svg)\s*\{/);
    const rootId = first.documentElement.id;
    for (const motion of first.querySelectorAll('.m')) {
      expect(css(first)).toContain(`#${rootId} [data-timeline="${motion.getAttribute('data-timeline')}"]`);
    }
  });
  it('nests the viewport, hides strokes at t=0 and schedules every moving piece', () => {
    expect(Object.values(SKILL_SCHEMAS)).toHaveLength(15);
    for (const schema of Object.values(SKILL_SCHEMAS)) {
      const markup = skillCardSvg({ ...opts, schema });
      xmlCheck(markup);
      const doc = parse(markup);
      expect(doc.querySelector('svg.schema')?.getAttribute('viewBox')).toBe('0 0 400 400');
      expect(markup).not.toContain('animation-delay');
      const styles = css(doc);
      expect(styles).toMatch(/\.schema \.ln[^{}]*\{[^}]*stroke-linecap:\s*butt/);
      expect(styles).toContain('--d: 8s');
      const names = [...doc.querySelectorAll('.schema .m')].map(e => e.getAttribute('data-timeline'));
      expect(names.every(Boolean)).toBe(true);
      expect(new Set(names).size).toBe(names.length);
      for (const name of names) {
        expect(styles).toContain(`@keyframes ${name}`);
        expect(styles).not.toContain(`@keyframes ${name} { 0%,49.99% { opacity: 0; transform: none } 50% { opacity: 1 } 50%{transform:none}`);
      }
      expect(styles).toContain('prefers-reduced-motion: reduce');
      expect(styles).toMatch(/animation:\s*none !important/);
    }
  });
});

const keyframesOf = (markup: string) => [...markup.matchAll(/@keyframes[^{]*\{((?:[^{}]*\{[^{}]*\})+\s*)\}/g)].map(m => m[1]).join('\n');
describe('skill card frame (lot 4)', () => {
  it('no longer animates width, letter-spacing, stroke-dashoffset or steps(1)', () => {
    for (const schema of [opts.schema, ...Object.values(SKILL_SCHEMAS)]) {
      const markup = skillCardSvg({ ...opts, schema });
      const styles = css(parse(markup));
      expect(keyframesOf(markup)).not.toMatch(/width|letter-spacing|stroke-dashoffset/);
      expect(styles.match(/width\s*:\s*0|letter-spacing|stroke-dashoffset|stroke-dasharray/)?.[0]).toBeUndefined();
      // the frame itself has no CSS animation any more: only the schema pieces keep theirs
      if (schema === opts.schema) expect(styles).not.toMatch(/steps\(/); // the 15 drawings keep theirs until lot 4b
      expect(styles).not.toMatch(/\.(?:whole|band|edge|corner|vtag|lab|ring|ticks|wipe|k-main|k-r|k-c|cap|micro|sweep)\b[^{}]*\{[^}]*animation:/);
    }
  });
  it('is already in its final state without any animation', () => {
    const styles = css(parse(skillCardSvg(opts)));
    expect(styles).toMatch(/\.sweep[^{}]*\{[^}]*opacity:\s*0/);
    expect(styles).not.toMatch(/\.band[^{}]*\{[^}]*opacity:\s*0/);
    expect(styles).toMatch(/\.k-r[^{}]*\{[^}]*opacity:\s*\.75/);
  });
});

describe('playCard', () => {
  const calls: Array<{ el: Element; kf: Keyframe[]; o: KeyframeAnimationOptions }> = [];
  const original = (Element.prototype as unknown as { animate?: unknown }).animate;
  const mount = () => {
    document.body.innerHTML = '<div id="sage"></div>';
    const svg = document.importNode(parse(skillCardSvg(opts)).documentElement, true);
    document.getElementById('sage')!.append(svg);
    return svg;
  };
  const stub = (delayMs = 0) => {
    calls.length = 0;
    (Element.prototype as unknown as { animate: unknown }).animate = function (this: Element, kf: Keyframe[], o: KeyframeAnimationOptions) {
      calls.push({ el: this, kf, o });
      return { finished: new Promise<void>(r => setTimeout(r, delayMs)), finish() {}, cancel() {} };
    };
  };
  afterEach(() => {
    (Element.prototype as unknown as { animate?: unknown }).animate = original;
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });
  it('plays the entrance once with opacity / transform only and no width, letter-spacing or dashoffset', async () => {
    stub();
    const svg = mount();
    await playCard(svg).done;
    const classes = ['band', 'edge', 'corner', 'lab', 'vtag', 'ring', 'k-main', 'k-r', 'k-c', 'ticks', 'cap', 'micro', 'sweep'];
    for (const c of classes) expect(calls.some(x => x.el.classList.contains(c)), c).toBe(true);
    for (const { kf } of calls) for (const frame of kf) {
      for (const prop of Object.keys(frame)) expect(['opacity', 'transform', 'offset', 'easing']).toContain(prop);
    }
    const total = Math.max(...calls.map(x => Number(x.o.delay ?? 0) + Number(x.o.duration)));
    expect(total).toBeLessThanOrEqual(3000);
    // once: nothing is scheduled again
    const n = calls.length;
    await new Promise(r => setTimeout(r, 20));
    expect(calls.length).toBe(n);
  });
  it('does nothing under reduced motion (data-still or the OS setting)', async () => {
    stub();
    const svg = mount();
    document.getElementById('sage')!.dataset.still = 'on';
    await playCard(svg, { loop: true }).done;
    expect(calls).toHaveLength(0);
  });
  it('loops until stopped when asked', async () => {
    stub(1);
    const svg = mount();
    const h = playCard(svg, { loop: true });
    await new Promise(r => setTimeout(r, 40));
    h.stop();
    await h.done;
    const n = calls.length;
    expect(n).toBeGreaterThan(30);
    await new Promise(r => setTimeout(r, 20));
    expect(calls.length).toBe(n);
  });
});

describe('skill card with its own frame (cadres par compétence)', () => {
  const framed = { id: 'aurore', kanji: '暁', nom: 'AURORE', code: 'ID 048 · ACQUISITION', micro: ['UN BONJOUR DU MATIN'], skill: 'aurore', accent: '#7ff0e4' };
  it('replaces the family frame and the schema by the skill frame, in the same slot', () => {
    const doc = parse(skillCardSvg(framed));
    expect(doc.querySelector('parsererror')).toBeNull();
    const frame = doc.querySelector('.skill-frame')!;
    expect(frame.getAttribute('data-frame')).toBe('aurore');
    expect(frame.getAttribute('transform')).toBe('translate(300 206) scale(0.808)');
    expect(doc.querySelector('.family-frame')).toBeNull();
    expect(doc.querySelector('.ring, .radial-tick, svg.schema')).toBeNull();
    // a schema given anyway is not drawn over the frame
    expect(parse(skillCardSvg({ ...framed, schema: SKILL_SCHEMAS.aube })).querySelector('svg.schema')).toBeNull();
    xmlCheck(skillCardSvg(framed));
  });
  it('scopes the frame CSS to the card and keeps it animation-free and delay-free', () => {
    const doc = parse(skillCardSvg(framed));
    const rootId = doc.documentElement.id;
    const styles = css(doc);
    expect(styles).toContain(`#${rootId} .skill-frame .fillin { fill: var(--acc)`);
    expect(styles).not.toMatch(/animation-delay|@keyframes/);
    expect(styles).not.toMatch(/(?:^|\n)\s*\.skill-frame/);
    expect(styles).toContain('prefers-reduced-motion: reduce');
  });
  it('namespaces the frame clip paths per card', () => {
    const a = parse(skillCardSvg({ ...framed, id: 'a', skill: 'naissance-aube' }));
    const b = parse(skillCardSvg({ ...framed, id: 'b', skill: 'naissance-aube' }));
    const ids = new Set([...a.querySelectorAll('[id]')].map(e => e.id));
    for (const e of b.querySelectorAll('[id]')) expect(ids.has(e.id)).toBe(false);
  });
  it('sizes a long kanji to end before the vertical tag, as in the mockup', () => {
    const size = (kanji: string) => parse(skillCardSvg({ ...framed, kanji })).querySelector('.k-main')!.getAttribute('font-size');
    expect([size('暁'), size('電光覚醒'), size('夜の支配者')]).toEqual(['84', '76', '62']);
  });
  it('needs a schema when there is no frame', () => {
    expect(() => skillCardSvg({ ...framed, skill: 'analyste' })).toThrow();
  });
});

describe('playCard with a skill frame', () => {
  type Call = { el: Element; kf: Keyframe[]; o: KeyframeAnimationOptions; cancelled: boolean };
  const calls: Call[] = [];
  const original = (Element.prototype as unknown as { animate?: unknown }).animate;
  const mount = (skill: string) => {
    document.body.innerHTML = '<div id="sage"></div>';
    const svg = document.importNode(parse(skillCardSvg({ ...opts, skill })).documentElement, true);
    document.getElementById('sage')!.append(svg);
    return svg;
  };
  const stub = () => {
    calls.length = 0;
    (Element.prototype as unknown as { animate: unknown }).animate = function (this: Element, kf: Keyframe[], o: KeyframeAnimationOptions) {
      const call: Call = { el: this, kf, o, cancelled: false };
      calls.push(call);
      return { finished: o.iterations === Infinity ? new Promise<void>(() => {}) : Promise.resolve(),
        finish() { if (o.iterations === Infinity) throw new Error('InvalidStateError'); }, cancel() { call.cancelled = true; } };
    };
  };
  afterEach(() => {
    (Element.prototype as unknown as { animate?: unknown }).animate = original;
    document.body.innerHTML = '';
  });
  it('draws every stroke in its order, fades the fill in, then starts the frame motions until stop()', async () => {
    stub();
    const svg = mount('aurore');
    const h = playCard(svg);
    await h.done;
    const draws = calls.filter(c => c.el.closest('.skill-frame') && 'strokeDashoffset' in c.kf[0]);
    expect(draws.length).toBe(svg.querySelectorAll('.skill-frame .draw').length);
    const k = Number(svg.querySelector('.skill-frame .draw[data-k="1.4"]') ? 1.4 : 0);
    const arrow = draws.find(c => c.el.getAttribute('data-k') === String(k))!;
    expect([arrow.o.delay, arrow.o.duration]).toEqual([900 + k * 180, 1200]);
    const fill = calls.find(c => c.el.classList.contains('fillin'))!;
    expect([fill.o.delay, fill.o.duration]).toEqual([1900, 500]);
    const mo = calls.find(c => c.el.classList.contains('mo'))!;
    expect(mo.o.iterations).toBe(Infinity);
    expect([mo.o.delay, mo.o.duration]).toEqual([2600, 5000]);
    expect(mo.cancelled).toBe(false); // the entrance is over, the frame keeps its own motion
    h.stop();
    expect(mo.cancelled).toBe(true);
  });
  it('keeps the phases of the mockup (delays of the rails and the cells)', async () => {
    stub();
    await playCard(mount('pensee-parallele')).done;
    expect(calls.filter(c => c.el.classList.contains('mo')).map(c => c.o.delay)).toEqual([2600, 3300, 3900]);
    stub();
    await playCard(mount('calcul-parallele')).done;
    const cells = calls.filter(c => c.el.classList.contains('cell'));
    expect(cells).toHaveLength(7);
    expect(cells.every(c => c.o.iterations === Infinity && c.o.duration === 3400)).toBe(true);
  });
  const moOf = () => calls.filter(c => c.el.classList.contains('mo'));
  it('the motion kit stops the frame motions: cancelWithin(card) and skip()', async () => {
    stub();
    const svg = mount('aurore');
    const h = playCard(svg);
    await h.done;
    expect(moOf().every(c => !c.cancelled)).toBe(true);
    cancelWithin(svg);
    expect(moOf().length).toBeGreaterThan(0);
    expect(moOf().every(c => c.cancelled)).toBe(true);
    stub();
    const again = mount('maitre-temps');
    await playCard(again).done;
    skip();
    expect(moOf().length).toBeGreaterThan(0);
    expect(moOf().every(c => c.cancelled)).toBe(true);
  });
  it('stops the frame motions when reduced motion turns on while the card shows, and forgets the listener on stop()', async () => {
    stub();
    let listener: ((e: { matches: boolean }) => void) | null = null;
    const removed: unknown[] = [];
    vi.spyOn(window, 'matchMedia').mockImplementation(() => ({
      matches: false, addEventListener: (_: string, fn: (e: { matches: boolean }) => void) => { listener = fn; },
      removeEventListener: (_: string, fn: unknown) => { removed.push(fn); },
    }) as unknown as MediaQueryList);
    const svg = mount('aurore');
    const h = playCard(svg);
    await h.done;
    expect(listener).not.toBeNull();
    listener!({ matches: true });
    expect(moOf().every(c => c.cancelled)).toBe(true);
    h.stop();
    expect(removed).toContain(listener);
    vi.restoreAllMocks();
  });
  it('plays nothing under reduced motion: the frame stays drawn', async () => {
    stub();
    const svg = mount('maitre-temps');
    document.getElementById('sage')!.dataset.still = 'on';
    await playCard(svg).done;
    expect(calls).toHaveLength(0);
  });
});
