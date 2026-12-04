import { t } from '../core/i18n.js';
import { all, cancelWithin, hold, loop, play, reduced } from './motion.js';
import { MOTIONS, skillFrame, type Motion } from './skillFrames.js';
type Frame = 'dial' | 'horizon' | 'capsule' | 'badge' | 'hex' | 'diamond';
type SkillCardOptions = {
  id: string; kanji: string; nom: string; code: string; micro: string[];
  accent?: string; frame?: Frame;
  /** Catalogue id: a skill with its own frame (skillFrames.ts) shows it instead of the family frame and the schema. */
  skill?: string;
  /** Trusted schema asset drawn inside the family frame; not needed (and not drawn) when the skill has its own frame. */
  schema?: string;
};

const escape = (value: string): string => value.replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
})[c]!);

/** Only the application's trusted schema assets are accepted here. Their drawing
 * stays intact; their standalone motion is retimed into the card's single loop. */
function embedSchema(markup: string, prefix: string): { svg: string; css: string } {
  if (!/^<svg[\s\S]*<\/svg>$/.test(markup.trim())) throw new Error('Expected an SVG schema');
  const doc = new DOMParser().parseFromString(markup.trim(), 'image/svg+xml');
  const root = doc.documentElement;
  if (root.localName !== 'svg' || doc.querySelector('parsererror') || doc.children.length !== 1) {
    throw new Error('Invalid SVG schema');
  }
  for (const script of root.querySelectorAll('script')) script.remove();
  for (const element of [root, ...root.querySelectorAll('*')]) {
    for (const attr of [...element.attributes]) {
      if (/^on/i.test(attr.name) || (attr.localName === 'href' && !attr.value.trim().startsWith('#'))) {
        element.removeAttributeNode(attr);
      }
    }
  }
  const styles = [...root.querySelectorAll('style')];
  const keyframes = new Map<string, string>();
  const sourceCss = styles.map(s => s.textContent ?? '').join('\n').replace(
    // the spaces between blocks belong to the next block's `[^{}]*`: no `\s*` inside the repeat (CodeQL js/redos)
    /@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})+\s*)\}/g,
    (_, name: string, body: string) => { keyframes.set(name, body); return ''; },
  );
  const rules = [...sourceCss.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(m => !m[1].includes('@') && !m[1].includes('*{'));
  let css = '';
  // Every instance, including repeated rays/stars, receives its own timeline.
  [...root.querySelectorAll('.m')].forEach((piece, index) => {
    const declarations: Record<string, string> = {};
    for (const [, selector, body] of rules) {
      if (selector.trim().startsWith('*')) continue;
      if (piece.matches(selector.trim())) {
        for (const declaration of body.split(';')) {
          const colon = declaration.indexOf(':');
          if (colon > 0) declarations[declaration.slice(0, colon).trim()] = declaration.slice(colon + 1).trim();
        }
      }
    }
    const name = `${prefix}-motion-${index}`;
    piece.setAttribute('data-timeline', name);
    const start = 50 + Math.min(index * .7, 12);
    const body = keyframes.get(declarations['animation-name']) ?? '0%{transform:none}100%{transform:none}';
    // Move the original local 0–100% interval after the draw-on; never use delays.
    const retimed = body.replace(/((?:[\d.]+%|from|to)(?:\s*,\s*(?:[\d.]+%|from|to))*)\s*\{/g, (_, offsets: string) =>
      offsets.split(',').map(offset => {
        const progress = offset.trim() === 'to' ? 100 : offset.trim() === 'from' ? 0 : parseFloat(offset);
        return `${+(start + progress * (96 - start) / 100).toFixed(3)}%`;
      }).join(',') + '{',
    );
    const origin = declarations['transform-origin'] ?? '200px 200px';
    const box = declarations['transform-box'] ?? 'view-box';
    const timing = declarations['animation-timing-function'] ?? 'ease-in-out';
    css += `#${prefix} [data-timeline="${name}"] { opacity: 0; transform-box: ${box}; transform-origin: ${origin}; animation: ${name} var(--d) ${timing} infinite both; }\n`;
    css += `@keyframes ${name} { 0%,${start - .01}% { opacity: 0; transform: none } ${start}% { opacity: 1 } ${retimed} }\n`;
  });
  for (const style of styles) style.remove();
  // Inline styles in the reference assets only supply per-piece delays.
  for (const element of [root, ...root.querySelectorAll('[style]')]) element.removeAttribute('style');
  // Namespace local definitions so multiple cards can coexist in the renderer.
  const ids = new Map<string, string>();
  for (const element of root.querySelectorAll('[id]')) {
    const old = element.id;
    const next = `${prefix}-schema-${ids.size}`;
    ids.set(old, next);
    element.id = next;
  }
  for (const element of root.querySelectorAll('*')) {
    for (const attr of [...element.attributes]) {
      let value = attr.value.replace(/url\(#([^)]*)\)/g, (all, id: string) => ids.has(id) ? `url(#${ids.get(id)})` : all);
      if (attr.localName === 'href' && ids.has(value.slice(1))) value = `#${ids.get(value.slice(1))}`;
      if (value !== attr.value) element.setAttributeNS(attr.namespaceURI, attr.name, value);
    }
  }
  root.setAttribute('class', 'schema');
  root.setAttribute('viewBox', '0 0 400 400');
  root.setAttribute('x', '196'); root.setAttribute('y', '102');
  root.setAttribute('width', '208'); root.setAttribute('height', '208');
  return { svg: new XMLSerializer().serializeToString(root), css };
}

function familyFrame(frame: Frame): string {
  const path = (d: string) => `<path class="ring stroke draw" pathLength="1" d="${d}"/>`;
  switch (frame) {
    case 'horizon': return path('M-86 16 A86 86 0 0 1 86 16 M-94 16 H94');
    case 'capsule': return `<rect class="ring stroke draw" pathLength="1" x="-94" y="-64" width="188" height="128" rx="64"/>` + path('M-62 76 V86 M-48 74 V88 M-34 76 V86 M34 76 V86 M48 74 V88 M62 76 V86');
    case 'badge': return path('M-78 -86 H54 L78 -62 V86 H-78 Z');
    case 'hex': return path('M0 -92 L80 -46 V46 L0 92 L-80 46 V-46 Z M0 -83 L72 -41 V41 L0 83 L-72 41 V-41 Z');
    case 'diamond': return path('M0 -96 L84 0 L0 96 L-84 0 Z');
    default: return `<circle class="ring stroke draw" pathLength="1" r="76"/>` + Array.from({ length: 60 }, (_, i) => {
      const angle = i * Math.PI / 30;
      const inner = i % 5 === 0 ? 80 : 83;
      return `<line class="ticks radial-tick stroke draw" pathLength="1" x1="${(Math.sin(angle) * inner).toFixed(3)}" y1="${(-Math.cos(angle) * inner).toFixed(3)}" x2="${(Math.sin(angle) * 89).toFixed(3)}" y2="${(-Math.cos(angle) * 89).toFixed(3)}"/>`;
    }).join('');
  }
}

export function skillCardSvg(opts: SkillCardOptions): string {
  // Encoding, rather than interpolating an arbitrary ID into CSS selectors/URLs.
  const prefix = `skill-${Array.from(opts.id, c => c.codePointAt(0)!.toString(16)).join('-') || 'card'}`;
  const scope = `#${prefix}`;
  const acc = /^#[\da-f]{3}(?:[\da-f]{3})?$/i.test(opts.accent ?? '') ? opts.accent! : '#6dffa0';
  const own = opts.skill === undefined ? null : skillFrame(opts.skill, prefix);
  if (!own && typeof opts.schema !== 'string') throw new Error('Expected an SVG schema');
  const schema = own ? { svg: '', css: own.css } : embedSchema(opts.schema!, prefix);
  // A card with its own frame takes the mockup's text column: the kanji ends before the vertical tag, a tighter caption.
  const kanjiSize = !own ? 84 : [...opts.kanji].length >= 5 ? 62 : [...opts.kanji].length === 4 ? 76 : 84;
  const nameAt = own ? { size: 15, microY: 285, micro: 8.5, ls: 0.8, dy: 9.5 } : { size: 14, microY: 292, micro: 8, ls: 1.2, dy: 14 };
  const frame = own ? own.svg : `<g class="family-frame" transform="translate(300 206)" stroke="var(--acc)" stroke-width="1.25">${familyFrame(opts.frame ?? 'dial')}</g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" id="${prefix}" data-skill-id="${escape(opts.id)}" viewBox="0 0 960 360" role="img" aria-labelledby="${prefix}-title">
<title id="${prefix}-title">${escape(opts.nom)}</title>
<style>
${scope} { --d: 8s; --acc: ${acc}; --ice: #bff7f0; }
${scope} text { font-family: "Hiragino Mincho ProN", "Yu Mincho", Georgia, serif; }
${scope} .mono { font-family: Menlo, "SF Mono", monospace; }
${scope} .sans { font-family: -apple-system, Helvetica, Arial, sans-serif; }
${scope} .stroke { fill: none; stroke-linejoin: round; stroke-linecap: butt; }
${scope} .schema .ln { stroke-linecap: butt; }
${scope} :is(.band, .edge, .corner, .ring, .k-main, .k-r, .k-c) { transform-box: fill-box; transform-origin: center; }
${scope} .k-r { opacity: .75; transform: translateX(-3px); }
${scope} .k-c { opacity: .75; transform: translateX(3px); }
${scope} .micro { opacity: .75; }
${scope} .sweep { opacity: 0; }
${schema.css}
@media (prefers-reduced-motion: reduce) {
${scope} .schema .m { animation: none !important; opacity: 1 !important; transform: none !important; }
}
[data-still="on"] ${scope} .schema .m { animation: none !important; opacity: 1 !important; transform: none !important; }
</style>
<defs>
<clipPath id="${prefix}-name"><rect x="430" y="150" width="470" height="110"/></clipPath>
<clipPath id="${prefix}-band"><rect x="0" y="40" width="960" height="280"/></clipPath>
<linearGradient id="${prefix}-light" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
</defs>
<g class="whole">
<rect class="band" x="0" y="40" width="960" height="280" fill="#000"/>
<g class="stroke" stroke="var(--acc)" stroke-width="2">
<path class="edge draw" pathLength="1" d="M0 40 H960"/><path class="edge draw" pathLength="1" d="M0 320 H960"/>
<path class="corner draw" pathLength="1" d="M130 136 V120 H146 M830 136 V120 H814 M130 284 V300 H146 M830 284 V300 H814"/>
</g>
<g class="lab" text-anchor="middle" fill="#fff"><text class="sans" x="480" y="84" font-size="15" font-weight="700" letter-spacing="1.5">${escape(t('ui.skillCard.acquired'))}</text><text x="480" y="108" font-size="15" letter-spacing="5">- 獲得 -</text></g>
<g class="vtag sans" fill="var(--acc)" font-size="9" letter-spacing="3"><text transform="translate(163 200) rotate(90)" text-anchor="middle">獲得スキル</text><text transform="translate(797 200) rotate(90)" text-anchor="middle">SKILL ACQUIRED</text></g>
${frame}
${schema.svg}
<text class="mono cap" x="440" y="156" font-size="11" fill="var(--acc)">${escape(opts.code)}</text>
<g clip-path="url(#${prefix}-name)">${['r', 'c', 'main'].map((layer, i) => `<text class="k-${layer}" x="440" y="238" font-size="${kanjiSize}" font-weight="900" fill="${['#ff5a78', '#4dd8ff', '#f4f4f2'][i]}">${escape(opts.kanji)}</text>`).join('')}</g>
<text class="sans cap" x="442" y="270" font-size="${nameAt.size}" font-weight="600" fill="#d6e6f1">${escape(opts.nom)}</text>
<text class="mono micro" x="442" y="${nameAt.microY}" font-size="${nameAt.micro}" fill="var(--acc)" letter-spacing="${nameAt.ls}">${opts.micro.map((line, i) => `<tspan x="442" dy="${i === 0 ? 0 : nameAt.dy}">${escape(line)}</tspan>`).join('')}</text>
<g clip-path="url(#${prefix}-band)"><rect class="sweep" x="-80" y="40" width="160" height="280" fill="url(#${prefix}-light)"/></g>
</g></svg>`;
}

/** The card's entrance: opacity / transform only, played through the motion kit (reduced motion and
 * skip() are honoured there). The base CSS is already the final state, so a card that is never
 * played, or played under reduced motion, simply shows its finished frame. ~2.8 s, once. */
type Step = { sel: string; kf: Keyframe[]; at: number; ms: number; easing?: string };
const STEPS: Step[] = [
  { sel: '.band', kf: [{ transform: 'scaleY(.012)', opacity: 0 }, { transform: 'scaleY(1)', opacity: 1 }], at: 0, ms: 450, easing: 'cubic-bezier(.2,.8,.2,1)' },
  { sel: '.edge', kf: [{ opacity: 0, transform: 'scaleX(0)' }, { opacity: 1, transform: 'scaleX(1)' }], at: 450, ms: 450 },
  { sel: '.corner', kf: [{ opacity: 0, transform: 'scale(.85)' }, { opacity: 1, transform: 'scale(1)' }], at: 450, ms: 450 },
  { sel: '.lab', kf: [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'translateY(0)' }], at: 450, ms: 450 },
  { sel: '.vtag', kf: [{ opacity: 0, transform: 'translateX(-10px)' }, { opacity: 1, transform: 'translateX(0)' }], at: 450, ms: 450 },
  { sel: '.ring', kf: [{ opacity: 0, transform: 'rotate(-40deg)' }, { opacity: 1, transform: 'rotate(0deg)' }], at: 900, ms: 450 },
  { sel: '.schema .ln', kf: [{ opacity: 0 }, { opacity: 1 }], at: 900, ms: 450 },
  { sel: '.k-main', kf: [{ opacity: 0, transform: 'translateX(-16px)' }, { opacity: 1, transform: 'translateX(0)' }], at: 1350, ms: 400 },
  { sel: '.k-r', kf: [{ opacity: 0, transform: 'translate(-9px,1px)' }, { opacity: .85, transform: 'translate(-11px,-2px)', offset: .5 }, { opacity: .75, transform: 'translate(-3px,0)' }], at: 1350, ms: 400, easing: 'linear' },
  { sel: '.k-c', kf: [{ opacity: 0, transform: 'translate(9px,-1px)' }, { opacity: .85, transform: 'translate(12px,2px)', offset: .5 }, { opacity: .75, transform: 'translate(3px,0)' }], at: 1350, ms: 400, easing: 'linear' },
  { sel: '.ticks', kf: [{ opacity: 0 }, { opacity: 1 }], at: 1750, ms: 400 },
  { sel: '.cap', kf: [{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'translateY(0)' }], at: 1750, ms: 400 },
  { sel: '.micro', kf: [{ opacity: 0 }, { opacity: .75 }], at: 1750, ms: 400 },
  { sel: '.sweep', kf: [{ opacity: 0, transform: 'translateX(-260px)' }, { opacity: 1, offset: .1 }, { opacity: 0, transform: 'translateX(1200px)' }], at: 2150, ms: 600, easing: 'ease-in-out' },
];
const LOOP_HOLD = 4650, LOOP_FADE = 600; // 2.75 s entrance + hold + fade = the 8 s cycle

/** The skill frame's drawing, as the validated mockup: every stroke draws itself in its order (data-k), the dotted / dashed
 * ones and the few words fade in, the fill arrives last. Finite, so the card's single entrance still ends at ~2.75 s. */
const DRAW_EASE = 'cubic-bezier(.45,0,.2,1)';
const FADE: Keyframe[] = [{ opacity: 0 }, { opacity: 1 }];
const SOFT = ['dotted', 'dashed', 'ley', 'grain'];
function frameEntrance(svg: Element): Array<Promise<void>> {
  const out: Array<Promise<void>> = [];
  for (const el of svg.querySelectorAll('.skill-frame .draw')) {
    const at = 900 + Number(el.getAttribute('data-k') ?? 0) * 180;
    const c = el.classList;
    if (c.contains('grain')) out.push(play(el, FADE, { duration: 500, delay: 1600, easing: 'ease' }));
    else if (SOFT.some(x => c.contains(x))) out.push(play(el, FADE, { duration: 600, delay: at }));
    else if (!c.contains('travel') && !c.contains('pulse-trail')) out.push(play(el, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: 1200, delay: at, easing: DRAW_EASE }));
  }
  for (const el of svg.querySelectorAll('.skill-frame .fillin')) out.push(play(el, FADE, { duration: 500, delay: 1900 }));
  for (const el of svg.querySelectorAll('.skill-frame :is(.gap, .tiny, .seal)')) out.push(play(el, FADE, { duration: 500, delay: 1800 }));
  return out;
}
/** Then the frame's own endless motion, started with the entrance (same delays as the mockup) and kept after it, until stop().
 * Owned by the motion kit (skip() and cancelWithin() stop it); never started under reduced motion. */
function frameMotion(svg: Element): Animation[] {
  const out: Animation[] = [];
  const run = (el: Element, kf: Keyframe[], o: KeyframeAnimationOptions) => { const a = loop(el, kf, o); if (a) out.push(a); };
  for (const el of svg.querySelectorAll('.skill-frame .mo')) {
    const name = el.getAttribute('data-mo') as Motion;
    if (!Object.hasOwn(MOTIONS, name)) continue;
    // ease-in-out on every segment, as a CSS animation-timing-function
    run(el, MOTIONS[name].map(k => ({ ...k, easing: 'ease-in-out' })), { duration: Number(el.getAttribute('data-dur')) * 1000, delay: Number(el.getAttribute('data-delay') ?? 2.6) * 1000, easing: 'linear' });
  }
  for (const el of svg.querySelectorAll('.skill-frame :is(.travel, .pulse-trail)')) run(el, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: 3000, delay: 2600, easing: 'linear', fill: 'both' });
  for (const el of svg.querySelectorAll('.skill-frame .grain')) run(el, [{ strokeDashoffset: 9 }, { strokeDashoffset: 0 }], { duration: 1000, delay: 2200, easing: 'linear' });
  for (const el of svg.querySelectorAll('.skill-frame .cell')) {
    run(el, [{ offset: 0, opacity: 0 }, { offset: .3, opacity: .9 }, { offset: .55, opacity: .9 }, { offset: 1, opacity: 0 }].map(k => ({ ...k, easing: 'ease-in-out' })),
      { duration: 3400, delay: Number(el.getAttribute('data-delay') ?? 0) * 1000, easing: 'linear', fill: 'both' });
  }
  return out;
}

export type CardPlayback = { done: Promise<void>; stop: () => void };

/** Plays the entrance of a card made by skillCardSvg. The caller chooses: once (default) or loop
 * (replays every ~8 s until stop()). done resolves when it ends; stop() settles at the final frame. */
export function playCard(svg: Element, options: { loop?: boolean } = {}): CardPlayback {
  let stopped = false;
  const noop: CardPlayback = { done: Promise.resolve(), stop: () => { stopped = true; } };
  if (reduced() || typeof svg.animate !== 'function') return noop;
  let motion: Animation[] = [];
  const still = (): void => { for (const a of motion) { try { a.cancel(); } catch { /* already gone */ } } motion = []; };
  // Reduced motion turned on while the card shows: back to the final state at once.
  let query: MediaQueryList | null = null;
  const onQuery = (e: { matches: boolean }): void => { if (e.matches) { cancelWithin(svg); still(); } };
  if (svg.querySelector('.skill-frame') && typeof matchMedia === 'function') {
    try { query = matchMedia('(prefers-reduced-motion: reduce)'); query.addEventListener('change', onQuery); } catch { query = null; }
  }
  const forget = (): void => { query?.removeEventListener('change', onQuery); query = null; };
  const entrance = (): Promise<void> => all([...STEPS.flatMap(step =>
    [...svg.querySelectorAll(step.sel)].map(el => play(el, step.kf, { duration: step.ms, delay: step.at, easing: step.easing ?? 'ease-out' }))), ...frameEntrance(svg)]);
  const run = async (): Promise<void> => {
    do {
      cancelWithin(svg); // back to the base (final) state, then every piece goes to its start frame at once
      still();
      motion = frameMotion(svg);
      await entrance();
      if (stopped || !options.loop) break;
      await hold(LOOP_HOLD);
      if (stopped) break;
      await play(svg.querySelector('.whole'), [{ opacity: 1 }, { opacity: 0 }], { duration: LOOP_FADE, easing: 'ease-in-out' });
    } while (!stopped);
    cancelWithin(svg, new Set(motion)); // the entrance settles at its final frame; the frame's own motion goes on until stop()
  };
  const done = run();
  return { done, stop: () => { stopped = true; cancelWithin(svg); still(); forget(); } };
}
