// @vitest-environment happy-dom
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { skillCardSvg } from '../skillCard.js';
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
  it('uses six distinct frames and 60 radial strokes for default dial', () => {
    const doc = parse(skillCardSvg(opts));
    expect(doc.documentElement.getAttribute('viewBox')).toBe('0 0 960 360');
    expect(doc.querySelectorAll('.radial-tick')).toHaveLength(60);
    const frames = ['dial', 'horizon', 'capsule', 'badge', 'hex', 'diamond'] as const;
    expect(new Set(frames.map(frame => parse(skillCardSvg({ ...opts, frame })).querySelector('.family-frame')!.innerHTML)).size).toBe(6);
    for (const frame of frames.slice(1)) expect(parse(skillCardSvg({ ...opts, frame })).querySelector('.radial-tick')).toBeNull();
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
      expect(styles).toMatch(/\.draw[^{}]*\{[^}]*opacity:\s*0[^}]*stroke-dasharray:\s*1[^}]*stroke-dashoffset:\s*1[^}]*stroke-linecap:\s*butt/);
      expect(styles).toMatch(/\.schema \.ln[^{}]*\{[^}]*opacity:\s*0[^}]*stroke-dashoffset:\s*1/);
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
      expect(styles).toMatch(/stroke-dashoffset:\s*0 !important/);
      expect(styles).toContain('width: 470px !important');
    }
  });
});
