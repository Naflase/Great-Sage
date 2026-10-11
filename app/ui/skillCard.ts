import { t } from '../core/i18n.js';
type Frame = 'dial' | 'horizon' | 'capsule' | 'badge' | 'hex' | 'diamond';
type SkillCardOptions = {
  id: string; kanji: string; nom: string; code: string; micro: string[];
  accent?: string; frame?: Frame; schema: string;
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
    /@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\}\s*)+)\}/g,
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
  const schema = embedSchema(opts.schema, prefix);
  const animation = (selector: string, name: string, timing = 'ease-out') => `${scope} ${selector} { animation: ${prefix}-${name} var(--d) ${timing} infinite both; }`;
  const keyframe = (name: string, body: string) => `@keyframes ${prefix}-${name} { ${body} }`;
  return `<svg xmlns="http://www.w3.org/2000/svg" id="${prefix}" data-skill-id="${escape(opts.id)}" viewBox="0 0 960 360" role="img" aria-labelledby="${prefix}-title">
<title id="${prefix}-title">${escape(opts.nom)}</title>
<style>
${scope} { --d: 8s; --acc: ${acc}; --ice: #bff7f0; }
${scope} text { font-family: "Hiragino Mincho ProN", "Yu Mincho", Georgia, serif; }
${scope} .mono { font-family: Menlo, "SF Mono", monospace; }
${scope} .sans { font-family: -apple-system, Helvetica, Arial, sans-serif; }
${scope} .stroke { fill: none; stroke-linejoin: round; }
${scope} .draw { opacity: 0; stroke-dasharray: 1; stroke-dashoffset: 1; stroke-linecap: butt; }
${scope} .schema .ln { opacity: 0; stroke-dashoffset: 1; stroke-dasharray: 1; stroke-linecap: butt; }
${scope} .band, ${scope} .vtag, ${scope} .lab, ${scope} .k-main, ${scope} .k-r, ${scope} .k-c, ${scope} .cap, ${scope} .micro, ${scope} .sweep { opacity: 0; }
${scope} .band { transform-box: fill-box; transform-origin: center; }
${scope} .wipe { width: 0; }
${scope} .cap { letter-spacing: 6px; }
${animation('.whole', 'whole', 'ease-in-out')}
${animation('.band', 'band', 'cubic-bezier(.2,.8,.2,1)')}
${animation('.edge', 'edge')}
${animation('.corner', 'corner')}
${animation('.vtag', 'vtag')}
${animation('.lab', 'label')}
${animation('.ring', 'ring')}
${animation('.ticks', 'ticks')}
${animation('.schema .ln', 'line', 'ease-in-out')}
${animation('.wipe', 'wipe')}
${animation('.k-main', 'main', 'steps(1)')}
${animation('.k-r', 'red', 'steps(1)')}
${animation('.k-c', 'cyan', 'steps(1)')}
${animation('.cap', 'caption')}
${animation('.micro', 'micro')}
${animation('.sweep', 'sweep', 'ease-in-out')}
${keyframe('whole', '0%,86% { opacity: 1 } 96%,100% { opacity: 0 }')}
${keyframe('band', '0%,4% { transform: scaleY(.012); opacity: 0 } 6% { opacity: 1 } 16%,100% { transform: scaleY(1); opacity: 1 }')}
${keyframe('edge', '0%,15.9% { opacity: 0; stroke-dashoffset: 1 } 16% { opacity: 1; stroke-dashoffset: 1 } 22%,100% { opacity: 1; stroke-dashoffset: 0 }')}
${keyframe('corner', '0%,16% { opacity: 0; stroke-dashoffset: 1 } 17% { opacity: 1; stroke-dashoffset: 1 } 26%,100% { opacity: 1; stroke-dashoffset: 0 }')}
${keyframe('vtag', '0%,18% { opacity: 0; transform: translateX(-10px) } 28%,100% { opacity: 1; transform: translateX(0) }')}
${keyframe('label', '0%,16% { opacity: 0; transform: translateY(6px) } 26%,100% { opacity: 1; transform: translateY(0) }')}
${keyframe('ring', '0%,20% { opacity: 0; stroke-dashoffset: 1 } 21% { opacity: 1; stroke-dashoffset: 1 } 34%,100% { opacity: 1; stroke-dashoffset: 0 }')}
${keyframe('ticks', '0%,44% { opacity: 0; stroke-dashoffset: 1 } 54%,100% { opacity: 1; stroke-dashoffset: 0 }')}
${keyframe('line', '0%,26% { opacity: 0; stroke-dashoffset: 1 } 27% { opacity: 1; stroke-dashoffset: 1 } 44%,100% { opacity: 1; stroke-dashoffset: 0 }')}
${keyframe('wipe', '0%,30% { width: 0 } 42%,100% { width: 470px }')}
${keyframe('main', '0%,30% { opacity: 0 } 31% { opacity: 1; transform: translate(0,0) } 34% { transform: translate(-6px,2px) } 36% { transform: translate(5px,-1px) } 40%,100% { opacity: 1; transform: translate(0,0) }')}
${keyframe('red', '0%,30% { opacity: 0 } 31% { opacity: .85; transform: translate(-9px,1px) } 36% { transform: translate(-11px,-2px) } 44%,100% { opacity: .75; transform: translate(-3px,0) }')}
${keyframe('cyan', '0%,30% { opacity: 0 } 31% { opacity: .85; transform: translate(9px,-1px) } 36% { transform: translate(12px,2px) } 44%,100% { opacity: .75; transform: translate(3px,0) }')}
${keyframe('caption', '0%,40% { opacity: 0; letter-spacing: 14px } 52%,100% { opacity: 1; letter-spacing: 6px }')}
${keyframe('micro', '0%,48% { opacity: 0 } 58%,100% { opacity: .75 }')}
${keyframe('sweep', '0%,58% { opacity: 0; transform: translateX(-260px) } 59% { opacity: 1 } 70%,100% { opacity: 0; transform: translateX(1200px) }')}
${schema.css}
@media (prefers-reduced-motion: reduce) {
${scope} * { animation: none !important; }
${scope} .whole, ${scope} .band, ${scope} .draw, ${scope} .schema .ln, ${scope} .schema .m, ${scope} .vtag, ${scope} .lab, ${scope} .k-main, ${scope} .cap, ${scope} .micro { opacity: 1 !important; transform: none !important; stroke-dashoffset: 0 !important; }
${scope} .k-r { opacity: .75 !important; transform: translateX(-3px) !important; }
${scope} .k-c { opacity: .75 !important; transform: translateX(3px) !important; }
${scope} .wipe { width: 470px !important; }
${scope} .sweep { opacity: 0 !important; }
}
</style>
<defs>
<clipPath id="${prefix}-name"><rect class="wipe" x="430" y="150" width="470" height="110"/></clipPath>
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
<g class="family-frame" transform="translate(300 206)" stroke="var(--acc)" stroke-width="1.25">${familyFrame(opts.frame ?? 'dial')}</g>
${schema.svg}
<text class="mono cap" x="440" y="156" font-size="11" fill="var(--acc)">${escape(opts.code)}</text>
<g clip-path="url(#${prefix}-name)">${['r', 'c', 'main'].map((layer, i) => `<text class="k-${layer}" x="440" y="238" font-size="84" font-weight="900" fill="${['#ff5a78', '#4dd8ff', '#f4f4f2'][i]}">${escape(opts.kanji)}</text>`).join('')}</g>
<text class="sans cap" x="442" y="270" font-size="14" font-weight="600" fill="#d6e6f1">${escape(opts.nom)}</text>
<text class="mono micro" x="442" y="292" font-size="8" fill="var(--acc)" letter-spacing="1.2">${opts.micro.map((line, i) => `<tspan x="442" dy="${i === 0 ? 0 : 14}">${escape(line)}</tspan>`).join('')}</text>
<g clip-path="url(#${prefix}-band)"><rect class="sweep" x="-80" y="40" width="160" height="280" fill="url(#${prefix}-light)"/></g>
</g></svg>`;
}
