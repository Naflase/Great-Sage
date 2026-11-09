// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { playFin } from '../onboardingFin.js';
import { FIN_CSS } from '../onboardingFinCss.js';

const flush = async (n = 60): Promise<void> => { for (let i = 0; i < n; i++) await Promise.resolve(); };
let host: HTMLElement;
beforeEach(() => { document.head.innerHTML = ''; document.body.innerHTML = '<div id="h"></div>'; host = document.getElementById('h')!; });
afterEach(() => vi.useRealTimers());

/** Instant time source that records the phase seen at every wait. */
function instant() {
  const phases: string[] = [];
  const waitMs = async (): Promise<void> => {
    const p = host.dataset.phase ?? '';
    if (p && phases[phases.length - 1] !== p) phases.push(p);
  };
  return { phases, waitMs };
}
/** Manual time source: each wait stays pending until released. */
function manual() {
  const pending: Array<() => void> = [];
  const waitMs = (): Promise<void> => new Promise(res => { pending.push(res); });
  const release = async (): Promise<void> => { pending.splice(0).forEach(r => r()); await flush(); };
  return { waitMs, release, pending };
}

describe('playFin', () => {
  it('plays Réussite, each skill card then effect, Grand Sage, init, Terminé (3 skills)', async () => {
    const t = instant(); const onDone = vi.fn();
    playFin(host, { skills: ['eveil-mesure', 'aube', 'nom-recu'], reduced: false, onDone, waitMs: t.waitMs });
    await flush();
    expect(t.phases).toEqual(['reussite', 'competence', 'effet', 'competence', 'effet', 'competence', 'effet', 'grand-sage', 'init', 'termine']);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(host.getAttribute('role')).toBe('status');
    expect(host.getAttribute('aria-live')).toBe('polite');
  });

  it('handles 5 skills with the right counts on the final card', async () => {
    const t = instant(); const onDone = vi.fn();
    playFin(host, { skills: ['eveil-eclair', 'nuit', 'voix-choisie', 'nom-recu', 'perseverance'], reduced: false, onDone, waitMs: t.waitMs });
    await flush(200);
    expect(t.phases.filter(p => p === 'competence')).toHaveLength(5);
    expect(host.dataset.phase).toBe('termine');
    const text = host.textContent!;
    expect(text).toContain('6 COMPÉTENCES');
    expect(text).toContain('5 EFFETS DÉBLOQUÉS'); // every birth skill has a real effect now
    expect(text).toContain('TERMINÉ');
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('shows the renamed 再試 · Nouvel essai from BIRTH_SKILLS', async () => {
    const m = manual();
    playFin(host, { skills: ['perseverance'], reduced: true, onDone: () => {}, waitMs: m.waitMs });
    await m.release(); // -> card
    expect(host.querySelector('svg[data-skill-id="perseverance"]')!.textContent).toContain('再試');
    await m.release(); // -> effect
    expect(host.textContent).toContain('再試');
    expect(host.textContent).toContain('NOUVEL ESSAI');
    expect(host.textContent).toContain('EFFET DÉBLOQUÉ');
    expect(host.textContent).toContain('Une tentative de plus');
  });

  it('every birth card carries its own frame (naissance-<id>) instead of the family frame', async () => {
    const ids = ['eveil-eclair', 'eveil-mesure', 'eveil-patient', 'aube', 'plein-jour', 'crepuscule', 'nuit', 'voix-choisie', 'nom-recu', 'perseverance', 'contemplation'];
    for (const id of ids) {
      const m = manual();
      playFin(host, { skills: [id], reduced: true, onDone: () => {}, waitMs: m.waitMs });
      await m.release(); // -> card
      const card = host.querySelector(`svg[data-skill-id="${id}"]`)!;
      expect(card.querySelector('.skill-frame')?.getAttribute('data-frame'), id).toBe(`naissance-${id}`);
      expect(card.querySelector('.family-frame, svg.schema'), id).toBeNull();
    }
  });

  it('Voix choisie is announced as an unlocked, real effect (the « Voix » menu entry), never « À VENIR »', async () => {
    for (const id of ['voix-choisie']) {
      document.body.innerHTML = '<div id="h"></div>'; host = document.getElementById('h')!;
      const m = manual();
      playFin(host, { skills: [id], reduced: true, onDone: () => {}, waitMs: m.waitMs });
      await m.release(); await m.release(); // card, then effect
      expect(host.dataset.phase).toBe('effet');
      expect(host.querySelector('.tag')!.textContent).toBe('EFFET DÉBLOQUÉ');
      expect(host.textContent).not.toContain('À VENIR');
      expect(host.textContent).toContain('« Voix »');
      expect(host.querySelector('.dm')).not.toBeNull(); // same demo
    }
  });

  it('Nom reçu is announced as an unlocked, real effect', async () => {
    const m = manual();
    playFin(host, { skills: ['nom-recu'], reduced: true, onDone: () => {}, waitMs: m.waitMs });
    await m.release(); await m.release();
    expect(host.dataset.phase).toBe('effet');
    expect(host.querySelector('.tag')!.textContent).toBe('EFFET DÉBLOQUÉ');
    expect(host.textContent).toContain('Je t\'écoute');
  });

  it('shows at most 5 cards for 6 earned skills but counts all of them', async () => {
    const t = instant();
    playFin(host, { skills: ['eveil-eclair', 'nuit', 'voix-choisie', 'nom-recu', 'perseverance', 'contemplation'], reduced: false, onDone: () => {}, waitMs: t.waitMs });
    await flush(300);
    expect(t.phases.filter(p => p === 'competence')).toHaveLength(5);
    expect(host.textContent).toContain('7 COMPÉTENCES');
    expect(host.textContent).toContain('6 EFFETS DÉBLOQUÉS');
  });

  it('skip jumps straight to Terminé and still calls onDone once', async () => {
    const m = manual(); const onDone = vi.fn();
    const h = playFin(host, { skills: ['aube', 'nom-recu'], reduced: false, onDone, waitMs: m.waitMs });
    await flush();
    expect(host.dataset.phase).toBe('reussite');
    h.skip();
    expect(host.dataset.phase).toBe('termine');
    expect(host.textContent).toContain('3 COMPÉTENCES');
    expect(host.textContent).toContain('2 EFFETS DÉBLOQUÉS'); // aube and nom-recu are real effects
    await m.release(); await m.release();
    expect(host.dataset.phase).toBe('termine');
    expect(onDone).toHaveBeenCalledTimes(1);
    h.skip();
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('stop prevents further DOM updates and onDone, and is safe twice', async () => {
    const m = manual(); const onDone = vi.fn();
    const h = playFin(host, { skills: ['aube'], reduced: false, onDone, waitMs: m.waitMs });
    await flush();
    const before = host.innerHTML;
    h.stop(); h.stop();
    await m.release(); await m.release(); await m.release();
    expect(host.innerHTML).toBe(before);
    expect(onDone).not.toHaveBeenCalled();
    h.skip();
    expect(host.innerHTML).toBe(before);
  });

  it('stop clears default timers', async () => {
    vi.useFakeTimers();
    const onDone = vi.fn();
    const h = playFin(host, { skills: ['aube'], reduced: false, onDone });
    await vi.advanceTimersByTimeAsync(100);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    h.stop();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(onDone).not.toHaveBeenCalled();
  });

  it('runs on real timers to completion with the default clock', async () => {
    vi.useFakeTimers();
    const onDone = vi.fn();
    playFin(host, { skills: ['nuit'], reduced: true, onDone });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('ignores unknown, hostile and duplicate skill ids', async () => {
    const t = instant(); const onDone = vi.fn();
    const hostile = '<img src=x onerror=alert(1)>';
    playFin(host, { skills: [hostile, 'hate', '__proto__', 'aube', 'aube', 'constructor'], reduced: false, onDone, waitMs: t.waitMs });
    await flush();
    expect(host.querySelector('img')).toBeNull();
    expect(host.innerHTML).not.toContain('onerror');
    expect(host.textContent).toContain('2 COMPÉTENCES');
    expect(host.textContent).toContain('1 EFFET DÉBLOQUÉ');
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('announces a short plain-text summary per phase', async () => {
    const m = manual();
    playFin(host, { skills: ['aube'], reduced: false, onDone: () => {}, waitMs: m.waitMs });
    await flush();
    const live = host.querySelector('.fin-live')!;
    expect(live.textContent).toBe('Configuration réussie');
    await m.release(); await m.release(); // glitch out then show card
    expect(live.textContent).toBe("Compétence acquise : Né de l'aube");
  });

  it('reduced mode: no glitch, no rays, no animated transition classes, same texts', async () => {
    const seenClasses = new Set<string>();
    const obs = new MutationObserver(() => host.querySelectorAll('*').forEach(e => e.classList.forEach(c => seenClasses.add(c))));
    obs.observe(host, { subtree: true, childList: true, attributes: true });
    const t = instant();
    const waits: number[] = [];
    playFin(host, { skills: ['aube'], reduced: true, onDone: () => {}, waitMs: async ms => { waits.push(ms); await t.waitMs(); host.querySelectorAll('*').forEach(e => e.classList.forEach(c => seenClasses.add(c))); } });
    await flush();
    for (const c of ['gl-out', 'gl-in', 'rays', 'neb', 'flash', 'burst', 'gl']) expect(seenClasses.has(c)).toBe(false);
    expect(host.classList.contains('fin-reduced')).toBe(true);
    expect(waits.every(ms => ms === 1500)).toBe(true);
    expect(t.phases).toContain('grand-sage');
    expect(host.textContent).toContain('了');
  });

  it('normal mode uses the glitch classes on transitions', async () => {
    const m = manual();
    playFin(host, { skills: ['aube'], reduced: false, onDone: () => {}, waitMs: m.waitMs });
    await flush();
    await m.release();
    expect(host.querySelector('.sc')!.classList.contains('gl-out')).toBe(true);
    await m.release();
    expect(host.querySelector('.sc')!.classList.contains('gl-in')).toBe(true);
  });

  it('Grand Sage: a bounded local burst replaces the full-screen white flash', async () => {
    const m = manual();
    playFin(host, { skills: [], reduced: false, onDone: () => {}, waitMs: m.waitMs });
    await flush();
    await m.release(); await m.release(); // Réussite, glitch out, Grand Sage shown
    expect(host.dataset.phase).toBe('grand-sage');
    const gs = host.querySelector('.gs')!;
    expect(gs).not.toBeNull();
    expect(gs.querySelector('.burst')).not.toBeNull();
    expect(gs.querySelector('.flash')).toBeNull();
    expect(FIN_CSS).not.toMatch(/\.flash|finFlash|background: #fff;/);
    expect(FIN_CSS).toMatch(/\.gs \.burst \{[^}]*width: 46vmin[^}]*border-radius: 50%/);
  });

  it('glitch hook: once per half screen change, soft (translate + opacity), same red / cyan, no steps(1)', async () => {
    const calls: Array<{ kf: Keyframe[]; ms: number }> = [];
    const proto = HTMLElement.prototype as unknown as { animate: unknown };
    const prev = proto.animate;
    proto.animate = function (kf: Keyframe[], o: { duration: number }) {
      calls.push({ kf, ms: o.duration });
      return { finished: Promise.resolve(), finish() {}, cancel() {}, playState: 'running' };
    };
    try {
      const m = manual();
      playFin(host, { skills: ['aube'], reduced: false, onDone: () => {}, waitMs: m.waitMs });
      await flush();
      expect(host.querySelector('.gl i.r')).not.toBeNull();
      expect(host.querySelector('.gl i.c')).not.toBeNull();
      expect(calls).toHaveLength(0); // the first screen does not glitch
      await m.release(); // leaves screen 1: out
      expect(calls.length).toBe(1 + 2); // the screen + the two bands
      await m.release(); // screen 2 shown: in
      expect(calls.length).toBe(2 * 3);
      for (const c of calls) {
        expect(c.ms).toBe(500);
        expect(c.kf.length).toBeLessThanOrEqual(3); // at most 2 changes in 0.5 s
        for (const f of c.kf) expect(Object.keys(f).every(k => ['opacity', 'transform', 'offset'].includes(k))).toBe(true);
      }
    } finally { proto.animate = prev; }
    expect(FIN_CSS).not.toMatch(/steps\(1\)|glOut|glIn/);
    expect(FIN_CSS).toMatch(/\.gl i\.r \{[^}]*255,77,109/);
    expect(FIN_CSS).toMatch(/\.gl i\.c \{[^}]*77,216,255/);
  });

  it('reduced: no ghost bands and the glitch never plays', async () => {
    const t = instant();
    playFin(host, { skills: ['aube'], reduced: true, onDone: () => {}, waitMs: t.waitMs });
    await flush();
    expect(host.querySelector('.gl')).toBeNull();
  });

  it('plays the skill card entrance once after it is in the DOM, never in reduced motion, and stops it on leaving', async () => {
    const seen: Array<{ inDom: boolean; stopped: boolean }> = [];
    const proto = HTMLElement.prototype as unknown as { animate: unknown };
    const sproto = (SVGElement.prototype as unknown as { animate: unknown });
    const prevH = proto.animate, prevS = sproto.animate;
    let cancels = 0;
    const fake = function (this: Element) {
      if (this.closest('svg[data-skill-id]')) seen.push({ inDom: document.body.contains(this), stopped: false });
      return { finished: new Promise(() => {}), finish() {}, cancel() { cancels++; }, playState: 'running' };
    };
    proto.animate = fake; sproto.animate = fake;
    try {
      const m = manual();
      const h = playFin(host, { skills: ['aube'], reduced: false, onDone: () => {}, waitMs: m.waitMs });
      await flush();
      await m.release(); await m.release(); // Réussite, glitch out, card shown
      expect(host.dataset.phase).toBe('competence');
      expect(seen.length).toBeGreaterThan(0);
      expect(seen.every(s => s.inDom)).toBe(true);
      const before = cancels;
      h.skip(); // « Passer »: the card animation is stopped
      expect(cancels).toBeGreaterThan(before);
    } finally { proto.animate = prevH; sproto.animate = prevS; }
    seen.length = 0;
    document.body.innerHTML = '<div id="h"></div>'; host = document.getElementById('h')!;
    const r = instant();
    playFin(host, { skills: ['aube'], reduced: true, onDone: () => {}, waitMs: r.waitMs });
    await flush();
    expect(seen).toHaveLength(0);
  });
});
