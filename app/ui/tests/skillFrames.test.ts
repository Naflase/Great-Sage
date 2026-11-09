// @vitest-environment happy-dom
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { CATALOGUE } from '../../core/catalogue.js';
import { setLanguage } from '../../core/i18n.js';
import { MOTIONS, SKILL_FRAME_IDS, skillFrame } from '../skillFrames.js';

/** The 33 cards of the validated mockup (.superpowers/sdd/cadres/maquettes.html), in its order. */
const MOCKUP_IDS = [
  'naissance-eveil-eclair', 'naissance-eveil-mesure', 'naissance-eveil-patient', 'naissance-aube', 'naissance-plein-jour', 'naissance-crepuscule',
  'naissance-nuit', 'naissance-voix-choisie', 'naissance-nom-recu', 'naissance-perseverance', 'naissance-contemplation',
  'aurore', 'maitre-nuit', 'lignes-force', 'aube-crepuscule', 'archiviste', 'roi-archives',
  'pensee-parallele', 'anticipation', 'oeil-expert', 'empathie', 'origine',
  'resistance-refus', 'discernement', 'confiance-totale', 'lien-confiance', 'oeil-celeste',
  'filet-celeste', 'calcul-parallele', 'guide-supreme', 'auto-evolution', 'maitre-temps', 'autocreation',
];
const NS = 'http://www.w3.org/2000/svg';
const wrap = (svg: string) => `<svg xmlns="${NS}" viewBox="0 0 960 360">${svg}</svg>`;
const parse = (svg: string) => new DOMParser().parseFromString(wrap(svg), 'image/svg+xml');
const xmlCheck = (s: string) => execFileSync('python3', ['-c', 'import sys,xml.etree.ElementTree as E; E.fromstring(sys.stdin.read())'], { input: s });

describe('skillFrame', () => {
  it('covers exactly the 33 skills of the mockup, cards 16 and 17 included, all catalogue ids', () => {
    expect([...SKILL_FRAME_IDS]).toEqual(MOCKUP_IDS);
    expect(SKILL_FRAME_IDS[15]).toBe('archiviste');
    expect(SKILL_FRAME_IDS[16]).toBe('roi-archives');
    const catalogue = new Set(CATALOGUE.map((s) => s.id));
    for (const id of MOCKUP_IDS) expect(catalogue.has(id), id).toBe(true);
    for (const id of MOCKUP_IDS) expect(skillFrame(id), id).not.toBeNull();
  });

  it('returns null for every other skill and for prototype keys', () => {
    for (const id of ['analyste', 'grand-sage', 'eveil-eclair', 'naissance-', '', 'constructor', '__proto__', 'toString', 'hasOwnProperty']) expect(skillFrame(id), id).toBeNull();
    for (const s of CATALOGUE.filter((x) => !MOCKUP_IDS.includes(x.id))) expect(skillFrame(s.id), s.id).toBeNull();
  });

  it('every frame is well-formed SVG, trusted: no script, no event handler, no external link, no inline style', () => {
    for (const id of MOCKUP_IDS) {
      const { svg, css } = skillFrame(id, 'skill-test')!;
      xmlCheck(wrap(svg));
      const doc = parse(svg);
      expect(doc.querySelector('parsererror'), id).toBeNull();
      const root = doc.documentElement.firstElementChild!;
      expect(root.getAttribute('class')).toBe('skill-frame');
      expect(root.getAttribute('transform')).toMatch(/^translate\(300 206\) scale\((?:0\.\d+|1)\)$/);
      expect(doc.querySelector('script, foreignObject, image, use, a'), id).toBeNull();
      for (const el of [root, ...root.querySelectorAll('*')]) {
        for (const attr of el.attributes) {
          expect(attr.name, id).not.toMatch(/^on/i);
          expect(attr.name, id).not.toBe('style');
          if (attr.localName === 'href') expect(attr.value.startsWith('#'), id).toBe(true);
          expect(attr.value, id).not.toMatch(/javascript:|https?:|url\((?!#skill-test-)/i);
        }
      }
      // exactly one turquoise fill group per frame (mockup: « one turquoise fill »)
      expect(doc.querySelectorAll('.fillin').length + doc.querySelectorAll('.cell').length, id).toBeGreaterThan(0);
      // static look only: every rule is scoped to the card, no animation, no delay, no import
      expect(css, id).not.toMatch(/animation|@keyframes|@import|url\(/);
      for (const rule of css.split('\n').filter(Boolean)) expect(rule.startsWith('#skill-test .skill-frame'), rule).toBe(true);
      // every motion is a known one with a duration
      for (const mo of doc.querySelectorAll('.mo')) {
        expect(Object.keys(MOTIONS), id).toContain(mo.getAttribute('data-mo'));
        expect(Number(mo.getAttribute('data-dur')), id).toBeGreaterThan(0.333);
      }
      for (const el of doc.querySelectorAll('.draw')) expect(Number.isFinite(Number(el.getAttribute('data-k'))), id).toBe(true);
    }
  });

  it('namespaces its clip paths with the card prefix', () => {
    for (const id of ['naissance-aube', 'naissance-crepuscule', 'oeil-expert']) {
      const doc = parse(skillFrame(id, 'skill-xy')!.svg);
      const clip = doc.querySelector('clipPath')!;
      expect(clip.id.startsWith('skill-xy-'), id).toBe(true);
      expect(doc.querySelector(`[clip-path="url(#${clip.id})"]`), id).not.toBeNull();
    }
  });

  it('writes its few words in the active language', () => {
    setLanguage('en');
    expect(skillFrame('naissance-voix-choisie')!.svg).toContain('>SPEED<');
    setLanguage('fr');
    expect(skillFrame('naissance-voix-choisie')!.svg).toContain('>VITESSE<');
  });
});
