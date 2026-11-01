import type { planRoadmap, planTrajet, showCode, verifyStep, writeSteps } from "../brain/learn.js";
import type { OpenProject } from "./beats.js";
import { t } from "./i18n.js";
import { canPropose, canVerify, testsPermission, markObjectifDemande, mayExplain, onProjectOpen, resetPlusTard, silentAnnounce, afterPlusTard,
  unanswered, type LearnCtx } from "./learnDecide.js";
import { markReview, markSeen, markUnderstood, notionLabel, pickReview, reviewOffered, summary } from "./learnMemory.js";
import { cleanRoadmap, matchesPattern, neutraliseFence } from "./learnProtocol.js";
import { canAskToRead, currentStep, editRoadmap, markDone, proposalFor, roadmapFiles, stepsFromCommits, undoLast } from "./learnRoadmap.js";
import { EMPTY_CACHE, EMPTY_LEARN, cacheGet, cacheKey, cachePut, forProject, type CacheEntry, type ExplainCache, type LearnData,
  type LearnProject } from "./learnStore.js";
import { GOAL_MAX, LEARN_PAUSE_MS, ORDERS_MAX, PLUS_TARD_MAX, ROADMAP_FILES_MAX, VERIFY_MIN_MS, WAIT_MS, type Animation, type ExplainRequest, type Extract, type Language, type LearnEvent,
  type Niveau, type Order, type ProjectMode, type Roadmap, type RoadmapRequest, type RoadmapStep, type VerifyRequest, type WaitRequest } from "./learnTypes.js";
import { matchLearnCommand, type LearnCommand } from "./learnWords.js";
import type { Line } from "./lines.js";
import type { Output } from "./outputMode.js";
import { dayKey } from "./rituals.js";
import { taskLine } from "./ritualLines.js";
import { cleanShort } from "./untrusted.js";
import { projectName } from "./ritualRunner.js";

/** What the learn mode needs from outside the core (main.ts wires them, T16; tests pass fakes). */
export interface LearnPorts {
  store: { load(): LearnData; save(d: LearnData): void; forget?(): boolean };
  cache: { load(): ExplainCache; save(c: ExplainCache): void; forget?(): boolean };
  /** brain/learn.ts: isolated Claude calls without tools; each gives null when offline or refused, never throws. */
  brain: { planRoadmap: typeof planRoadmap; planTrajet: typeof planTrajet; writeSteps: typeof writeSteps; verifyStep: typeof verifyStep; showCode: typeof showCode };
  /** settings.json apprentissage.* (auto false only stops the automatic announce, it is no pause). */
  settings(): { auto: boolean; niveau: Niveau; testsAuto: string[]; fichiersFeuille: string[] };
  saveTestsAuto(projet: string, on: boolean): void;
  language(): Language;
  /** The Sage's global pause (main.ts): every learn route is refused while it holds. Absent: never paused. */
  paused?(): boolean;
}

/** What the orchestrator lends the learn mode: its clock, where it answers and how it speaks. */
export interface LearnHost {
  now(): number;
  output(): Output;
  /** An unsolicited line: told now when free, otherwise queued with the announcements (written in mute). */
  tell(line: Line): void;
  /** A written note only (mute, game): never a voice, never a panel. */
  note(line: Line): void;
  /** A step text read while the panel plays (voice output only). */
  speak(text: string): void;
  /** A free question on the conversation path; `context` frames the extract as data. */
  ask(question: string, context: string): void;
  /** « Je peux lire … ? » with Oui · Oui pour tout · Non, answered through LearnRunner.answerRead; false when it cannot be shown now. */
  askRead?(line: Line): boolean;
}

/** An order waits this long for the editor's next long wait, then it is dropped. */
export const ORDER_TTL_MS = 10 * 60_000;
/** An animation counts as playing (voice controls apply to it) this long after it was served. */
export const PLAYING_MS = 5 * 60_000;
/** After « Que veux-tu construire ? », the next spoken phrase that is no command is the goal, within this delay. */
export const GOAL_WINDOW_MS = 2 * 60_000;
/** Extracts and animations kept in memory for the panel's events (etape, question, montreCode). */
const SEEN_MAX = 20;
const DEFAULT_SETTINGS = { auto: true, niveau: "debutant" as Niveau, testsAuto: [] as string[], fichiersFeuille: [] as string[] };
const EMPTY_PROJECT: LearnProject = { mode: null, annonce: null, plusTard: 0, dernierPlusTard: null, objectifDemande: null, niveau: null,
  feuille: null, notions: {}, rayures: [], refusees: [] };

interface Seen { projet: string; extrait: Extract | null; animation: Animation; lignes: number; revue: boolean }
interface Queued { order: Order; until: number }
type Explained = { animation: Animation | null; raison: "cache" | "nouveau" | "horsLigne" | "refuse" };

const iso = (now: number): string => new Date(now).toISOString();
const name = (dir: string): string => projectName(dir) ?? "";
/** Voice output (no video in front, no mute nor game): the only output where a panel may open unasked. */
const voiced = (o: Output): boolean => o !== "ecrit" && o !== "silence";
const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1);
/** A step about tests (D14): only such a step may ask to run the project's tests. */
const aboutTests = (s: RoadmapStep): boolean =>
  /\btests?\b/i.test(s.titre) || s.fichiers.some((f) => /(^|\/)(test|tests|__tests__)\//.test(f));

/**
 * The learn mode (plan 18): announce on the editor's /projet, the editor's long wait, explanations (cache first, at most two
 * Claude calls), roadmap, notions, step checks. Never reads the project's disk, never logs a path, a line of code or a body.
 */
export class LearnRunner {
  private loaded: LearnData | null = null;
  private cacheData: ExplainCache | null = null;
  private current: string | null = null;
  private pauseJusqua: number | null = null;
  private queues = new Map<string, Queued[]>();
  private waiters = new Map<string, { projet: string | null; done: (o: Order[]) => void }>();
  private lastWait = new Map<string, number>();
  private seen = new Map<string, Seen>();
  private playing: { cle: string; at: number } | null = null;
  /** The step proposed (until the end of its day, or until the editor says « lancer »). */
  private proposal: { projet: string; etape: string; day: string } | null = null;
  /** The project announced this session and not answered yet (voice « plus tard »); the count itself lives in the data. */
  private announced: string | null = null;
  private goalWait: { projet: string; until: number } | null = null;
  /** A goal given during a video: planned at its end (nothing is called in silence). */
  private pendingGoal: { projet: string; texte: string } | null = null;
  /** Bumped by « mode direct », « pas pour ce projet » and forgetAll: a call finishing after it is dropped. */
  private generation = 0;
  private inflight = new Map<string, Promise<Animation | null>>();
  /** The store could not be read: nothing is written over it this session. */
  private blocked = false;
  /** A project whose announce or proposal waits for the end of a video. */
  private held: string | null = null;
  private proposedDay = new Map<string, string>();
  private skipped = new Map<string, Set<string>>();
  private review: { projet: string; animation: Animation; lignes: number } | null = null;
  private laterReview: { projet: string; animation: Animation; lignes: number; day: string } | null = null;
  /** D14: when a check was last asked per `projet|etape`, and the fingerprint last checked (never the same code twice). */
  private askedVerify = new Map<string, number>();
  private checked = new Map<string, string>();
  /** Roadmap reads: files allowed once (« Oui » or « Oui pour tout »), files refused this session, the question waiting. */
  private readOnce = new Map<string, Set<string>>();
  private readRefused = new Map<string, Set<string>>();
  private readAsk: { projet: string; fichier: string; entree?: true } | null = null;
  /** T19: projects whose editor was asked for its entry files this session; files offered (whatever the answer); the offer under way. */
  private entriesAsked = new Set<string>();
  private offered = new Map<string, Set<string>>();
  private entries: { projet: string; rest: string[]; allowed: string[] } | null = null;

  constructor(private readonly ports: LearnPorts, private readonly host: LearnHost) {}

  // ── data ────────────────────────────────────────────────────────────────────────────────────

  private get data(): LearnData {
    if (!this.loaded) {
      try { this.loaded = this.ports.store.load(); } catch { this.loaded = structuredClone(EMPTY_LEARN); this.blocked = true; }
    }
    return this.loaded;
  }

  private update(change: (d: LearnData) => LearnData): void {
    this.loaded = change(this.data);
    if (this.blocked) return; // never an empty store written over unreadable data
    try { this.ports.store.save(this.loaded); } catch { /* kept for the session */ }
  }

  private project(dir: string | null): LearnProject | null {
    return dir !== null && Object.hasOwn(this.data.projets, dir) ? this.data.projets[dir] : null;
  }

  private change(dir: string, f: (p: LearnProject) => LearnProject): LearnProject {
    const next = f(this.project(dir) ?? structuredClone(EMPTY_PROJECT));
    this.update((d) => ({ ...d, projets: { ...d.projets, [dir]: next } }));
    return next;
  }

  private get cache(): ExplainCache {
    if (!this.cacheData) {
      try { this.cacheData = this.ports.cache.load(); } catch { this.cacheData = structuredClone(EMPTY_CACHE); }
    }
    return this.cacheData;
  }

  private putCache(key: string, e: CacheEntry): void {
    this.cacheData = cachePut(this.cache, key, e, new Date(this.host.now()));
    try { this.ports.cache.save(this.cacheData); } catch { /* kept for the session */ }
  }

  /** A cache read refreshes `vu` (least recently seen is evicted first) and never leaves it in the future. */
  private readCache(key: string): CacheEntry | null {
    const now = this.host.now();
    const e = cacheGet(this.cache, key, new Date(now));
    if (e) this.putCache(key, { ...e, vu: iso(now) });
    return e;
  }

  private settings(): typeof DEFAULT_SETTINGS {
    try { return { ...DEFAULT_SETTINGS, ...this.ports.settings() }; } catch { return DEFAULT_SETTINGS; }
  }

  private language(): Language {
    try { return this.ports.language() === "en" ? "en" : "fr"; } catch { return "fr"; }
  }

  private niveau(p: LearnProject | null): Niveau {
    return p?.niveau ?? this.settings().niveau;
  }

  private ctx(alive: boolean): LearnCtx {
    return { now: this.host.now(), output: this.host.output(), auto: this.settings().auto !== false, pauseJusqua: this.pauseJusqua,
      extensionVivante: alive, fichiersFeuille: this.allowedFiles().length };
  }

  // ── the editor's side (beatServer ports) ────────────────────────────────────────────────────

  /** Roadmap file patterns: the ones the user gave, plus files allowed once (any project, roadmap() keeps the project's). */
  allowedFiles(): readonly string[] {
    return [...new Set([...roadmapFiles(this.settings().fichiersFeuille), ...[...this.readOnce.values()].flatMap((s) => [...s])])];
  }

  /** The global pause only: « pause une heure » and `auto: false` leave the user's clicks working. */
  paused(): boolean {
    try { return this.ports.paused?.() === true; } catch { return true; }
  }

  context(projet: string | null): { langue: Language; mode: ProjectMode | null } {
    return { langue: this.language(), mode: this.project(projet)?.mode ?? null };
  }

  private alive(projet: string): boolean {
    for (const w of this.waiters.values()) if (w.projet === projet) return true;
    const at = this.lastWait.get(projet);
    return at !== undefined && this.host.now() - at < 2 * WAIT_MS;
  }

  private take(projet: string | null): Order[] {
    if (projet === null) return [];
    const now = this.host.now();
    const list = (this.queues.get(projet) ?? []).filter((q) => q.until > now).map((q) => q.order);
    this.queues.delete(projet);
    return list;
  }

  private push(projet: string, order: Order): void {
    const now = this.host.now();
    const list = [...(this.queues.get(projet) ?? []).filter((q) => q.until > now), { order, until: now + ORDER_TTL_MS }].slice(-ORDERS_MAX);
    this.queues.set(projet, list);
    for (const [fenetre, w] of this.waiters) {
      if (w.projet !== projet) continue;
      this.waiters.delete(fenetre);
      w.done(this.take(projet));
      return;
    }
  }

  wait(r: WaitRequest, signal: AbortSignal): Promise<Order[]> {
    const key = r.projet;
    if (key !== null) this.lastWait.set(key, this.host.now());
    if (signal.aborted) return Promise.resolve([]); // an aborted wait only says the editor is there: the queue stays
    const ready = this.take(key);
    if (ready.length) return Promise.resolve(ready);
    this.waiters.get(r.fenetre)?.done([]);
    return new Promise((resolve) => {
      const entry = { projet: key, done: (o: Order[]) => { signal.removeEventListener("abort", stop); resolve(o); } };
      const stop = () => {
        if (this.waiters.get(r.fenetre) === entry) this.waiters.delete(r.fenetre);
        if (key !== null) this.lastWait.set(key, this.host.now());
        resolve([]);
      };
      this.waiters.set(r.fenetre, entry);
      signal.addEventListener("abort", stop, { once: true });
    });
  }

  /** D10: cache first; otherwise planTrajet then writeSteps (two calls), cached. Offline: a cached animation, else « je réessaie ». */
  async explain(r: ExplainRequest): Promise<Explained> {
    const e = r.extrait;
    const p = this.project(e.projet);
    if (!mayExplain(p, this.ctx(true), true)) return { animation: null, raison: "refuse" };
    const niveau = this.niveau(p), langue = this.language();
    const key = cacheKey(e.projet, e.empreinte, e.lignes, niveau, langue);
    const hit = this.readCache(key);
    if (hit) return this.served(e, hit.animation, r.niveau, "cache");
    const gen = this.generation;
    // two clicks at once on the same lines share one pair of calls
    let job = this.inflight.get(key);
    if (!job) {
      job = (async () => {
        try {
          const plan = await this.ports.brain.planTrajet(e, niveau);
          return plan ? await this.ports.brain.writeSteps(e, plan, niveau, langue) : null;
        } catch { return null; }
      })();
      const mine = job;
      this.inflight.set(key, mine);
      void mine.then(() => { if (this.inflight.get(key) === mine) this.inflight.delete(key); });
    }
    const animation = await job;
    if (gen !== this.generation || !mayExplain(this.project(e.projet), this.ctx(true), true)) return { animation: null, raison: "refuse" };
    if (animation) {
      if (!cacheGet(this.cache, key, new Date(this.host.now()))) this.putCache(key, { animation, vu: iso(this.host.now()), code: null, lignes: e.lignes.length });
      return this.served(e, animation, r.niveau, "nouveau");
    }
    const other = this.sameLines(e);
    if (other) return this.served(e, other.animation, r.niveau, "horsLigne");
    this.host.tell({ jp: "告。後で再試行します。", fr: t("learn.retryLater") });
    return { animation: null, raison: "horsLigne" };
  }

  /** Another level or language of the very same lines (offline fallback): never an animation of other code. */
  private sameLines(e: Extract): CacheEntry | null {
    const prefix = cacheKey(e.projet, e.empreinte, e.lignes, "debutant", "fr").split("|").slice(0, -2).join("|") + "|";
    for (const key of Object.keys(this.cache.entrees)) {
      if (!key.startsWith(prefix)) continue;
      const hit = this.readCache(key);
      if (hit && hit.animation.cle === e.cle) return hit;
    }
    return null;
  }

  private served(e: Extract, animation: Animation, niveau: 1 | 2 | 3, raison: Explained["raison"]): Explained {
    this.remember({ projet: e.projet, extrait: e, animation, lignes: e.lignes.length, revue: false });
    if (niveau === 3) this.change(e.projet, (p) => markReview(p, animation.notions, new Date(this.host.now())));
    return { animation, raison };
  }

  private remember(s: Seen): void {
    this.seen.delete(s.animation.cle);
    this.seen.set(s.animation.cle, s);
    while (this.seen.size > SEEN_MAX) this.seen.delete(this.seen.keys().next().value as string);
    this.playing = { cle: s.animation.cle, at: this.host.now() };
  }

  /** D7: the roadmap from the files the extension read (only the allowed patterns, checked by the server) and the goal. */
  async roadmap(r: RoadmapRequest): Promise<{ feuille: Roadmap | null }> {
    if (this.host.output() === "silence") return { feuille: null };
    const p = this.project(r.projet);
    // a file allowed once for another project is never read for this one; an allowed-once file is used here
    const given = roadmapFiles(this.settings().fichiersFeuille);
    const once = this.readOnce.get(r.projet);
    const fichiers = r.fichiers.filter((f) => once?.has(f.chemin) || given.some((g) => matchesPattern(f.chemin, g)));
    for (const f of fichiers) once?.delete(f.chemin);
    if (once?.size === 0) this.readOnce.delete(r.projet);
    return { feuille: await this.plan(r.projet, p?.feuille?.objectif ?? null, fichiers) };
  }

  private async plan(dir: string, objectif: string | null, fichiers: { chemin: string; texte: string }[]): Promise<Roadmap | null> {
    // only for a project in learn mode (a goal typed in the panel sets it, see the objectif event)
    if (this.host.output() === "silence" || this.project(dir)?.mode !== "apprendre") return null;
    const gen = this.generation;
    let feuille: Roadmap | null = null;
    try {
      feuille = await this.ports.brain.planRoadmap({ projet: dir, objectif, fichiers, niveau: this.niveau(this.project(dir)), langue: this.language() });
    } catch { feuille = null; }
    if (gen !== this.generation || this.project(dir)?.mode === "non" || this.project(dir)?.mode === "direct") return null;
    if (!feuille) {
      this.host.tell({ jp: "告。後で再試行します。", fr: t("learn.retryLater") });
      return null;
    }
    const kept = feuille;
    this.change(dir, (p) => ({ ...p, feuille: kept }));
    // the roadmap exists: the goal field still queued for the panel is no longer asked
    if (this.goalWait?.projet === dir) this.goalWait = null;
    const queued = this.queues.get(dir);
    if (queued) this.queues.set(dir, queued.filter((q) => q.order.type !== "objectif"));
    // no panel in a video or a game (C21): a written note says it is ready
    if (voiced(this.host.output())) this.push(dir, { type: "montrerFeuille", feuille: kept });
    else this.host.note({ jp: "告。ロードマップ。", fr: t("learn.roadmap.title", { objectif: kept.objectif }) });
    return kept;
  }

  /** D14: read-only check of a step (once per fingerprint); a step that holds is struck (D15) and announced. */
  async verify(r: VerifyRequest): Promise<{ tient: boolean; raison: string } | null> {
    const p = this.project(r.projet);
    const step = p?.feuille?.etapes.find((s) => s.id === r.etape);
    if (!p || !p.feuille || !step || step.etat === "faite" || !canVerify(p, this.ctx(true))) return null;
    const key = `${r.projet}|${step.id}`;
    if (this.checked.get(key) === r.extrait.empreinte) return null;
    this.checked.set(key, r.extrait.empreinte);
    const gen = this.generation;
    let res: { tient: boolean; raison: string } | null = null;
    try { res = await this.ports.brain.verifyStep(r.extrait, step, this.language()); } catch { res = null; }
    if (!res || gen !== this.generation) {
      if (this.checked.get(key) === r.extrait.empreinte) this.checked.delete(key); // offline: the same code may be checked later
      return null;
    }
    if (!res.tient) {
      this.host.tell({ jp: "告。まだです。", fr: t("learn.step.notYet", { raison: res.raison }) });
      return res;
    }
    this.validate(r.projet, [{ id: step.id, commit: "verif" }]);
    return res;
  }

  /** D14: the commits of a project (the ritual's git snapshot) strike the steps they name, like tasks. */
  commits(projet: string, commits: { hash: string; sujet: string }[]): void {
    const p = this.project(projet);
    if (!p?.feuille || !commits.length || this.paused() || !canVerify(p, this.ctx(true))) return;
    const strikes = stepsFromCommits(p.feuille, commits, new Set(p.refusees), iso(this.host.now()));
    if (strikes.length) this.validate(projet, strikes);
  }

  /** D15: each step is done and struck (automatic, reversible), the last one announced, the next step proposed. */
  private validate(dir: string, steps: { id: string; commit: string }[]): void {
    const now = iso(this.host.now());
    let last: { n: number; suivante: string } | null = null;
    this.change(dir, (x) => {
      let feuille = x.feuille;
      const rayures = [...x.rayures];
      for (const s of steps) {
        const done = feuille ? markDone(feuille, s.id, s.commit, now) : null;
        if (!done) continue;
        feuille = done.feuille;
        rayures.push(done.rayure);
        last = { n: feuille.etapes.findIndex((e) => e.id === s.id) + 1, suivante: currentStep(feuille)?.titre ?? "" };
      }
      return { ...x, feuille, rayures: rayures.slice(-200) };
    });
    const done = last as { n: number; suivante: string } | null;
    if (!done) return;
    this.host.tell({ jp: "告。ステップ完了。", fr: t("learn.step.done", done) });
    this.propose(dir, true);
  }

  /** D14: a save (debounced by the editor) of a file of a step not done asks the editor for a check, at most every VERIFY_MIN_MS. */
  private saved(dir: string, fichier: string): void {
    const p = this.project(dir);
    const step = p?.feuille?.etapes.find((s) => s.etat !== "faite" && s.fichiers.includes(fichier));
    if (!p || !step || this.paused() || !canVerify(p, this.ctx(this.alive(dir)))) return;
    const key = `${dir}|${step.id}`, now = this.host.now();
    const last = this.askedVerify.get(key);
    if (last !== undefined && now - last < VERIFY_MIN_MS) return;
    this.askedVerify.set(key, now);
    const tests = aboutTests(step) ? testsPermission(dir, this.settings().testsAuto) : "non";
    this.push(dir, { type: "verifier", etape: step.id, fichier, symbole: step.symbole, tests });
  }

  event(e: LearnEvent): void {
    const now = this.host.now();
    switch (e.type) {
      case "choixProjet": return this.choose(e.projet, e.choix);
      case "proposition": return this.answerProposal(e.projet, e.etape, e.choix);
      case "etape": {
        const s = this.seen.get(e.cle);
        const step = s?.animation.etapes[e.n - 1];
        if (step && voiced(this.host.output())) this.host.speak(step.texte); // voice output only
        return;
      }
      case "fin": {
        const s = this.seen.get(e.cle);
        if (!s) return;
        if (e.choix === "rejouer") { this.playing = { cle: e.cle, at: now }; return; }
        const at = new Date(now);
        this.change(s.projet, (p) => e.choix === "aRevoir" ? markReview(p, s.animation.notions, at)
          : s.revue ? markUnderstood(p, s.animation.notions, at) : markSeen(p, s.animation.notions, at));
        if (this.playing?.cle === e.cle) this.playing = null;
        return;
      }
      case "niveau": {
        const s = this.seen.get(e.cle);
        if (s && e.n === 3) this.change(s.projet, (p) => markReview(p, s.animation.notions, new Date(now)));
        return;
      }
      case "montreCode": void this.showCode(e.cle); return;
      case "question": {
        const s = this.seen.get(e.cle);
        if (s?.extrait) this.host.ask(e.texte, this.framed(s.extrait));
        return;
      }
      case "tests": {
        const key = ({ ok: "learn.tests.ok", echec: "learn.tests.fail", absent: "learn.tests.none", delai: "learn.tests.timeout", refuse: null } as const)[e.resultat];
        if (key) this.host.tell({ jp: "告。", fr: t(key) });
        return;
      }
      case "feuilleModif": {
        const feuille = cleanRoadmap(e.feuille, 1);
        if (feuille && this.project(e.projet)) this.change(e.projet, (p) => ({ ...p, feuille }));
        return;
      }
      case "objectif": {
        if (this.goalWait?.projet === e.projet) this.goalWait = null;
        const mode = this.project(e.projet)?.mode ?? null;
        if (mode === "direct" || mode === "non") return;
        // a goal typed in the panel is an explicit yes to the learn mode
        if (mode === null) this.change(e.projet, (p) => ({ ...resetPlusTard(p), mode: "apprendre", annonce: p.annonce ?? iso(now) }));
        if (this.host.output() === "silence") this.pendingGoal = { projet: e.projet, texte: e.texte };
        else void this.plan(e.projet, e.texte, []);
        return;
      }
      case "enregistre": return this.saved(e.projet, e.fichier);
      case "entrees": return this.entriesFound(e.projet, e.fichiers);
    }
  }

  /** The extract for a free question: after the data warning, between fences, `<` and `>` escaped (never an instruction). */
  private framed(e: Extract): string {
    const data = JSON.stringify({ projet: name(e.projet), symbole: e.symbole, langage: e.langage, lignes: e.lignes.map(neutraliseFence) })
      .replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
    return `${t("brain.learn.fence")}\n<data>\n${data}\n</data>`;
  }

  /** « Montre le code »: one call on an explicit request only, cached with the animation. */
  private async showCode(cle: string): Promise<void> {
    const s = this.seen.get(cle);
    if (!s?.extrait || this.host.output() === "silence") return;
    const e = s.extrait;
    const key = cacheKey(e.projet, e.empreinte, e.lignes, this.niveau(this.project(e.projet)), this.language());
    const hit = this.readCache(key);
    let lignes = hit?.code ?? null;
    if (!lignes) {
      try { lignes = await this.ports.brain.showCode(e, null, this.language()); } catch { lignes = null; }
      if (!lignes) {
        this.host.tell({ jp: "告。後で再試行します。", fr: t("learn.retryLater") });
        return;
      }
      const base = hit ?? { animation: s.animation, vu: iso(this.host.now()), code: null, lignes: s.lignes };
      this.putCache(key, { ...base, code: lignes });
    }
    this.push(e.projet, { type: "code", cle, lignes });
  }

  // ── the announce, proposals and answers ─────────────────────────────────────────────────────

  /** The editor's /projet: announce once (D13), ask the goal once, or propose the current step. */
  projectOpened(o: OpenProject): void {
    if (this.goalWait && this.goalWait.projet !== o.project) this.goalWait = null; // another project: the question is over
    this.current = o.project;
    const dir = o.project;
    if (dir === null) return;
    const now = this.host.now();
    const known = this.project(dir);
    // an announce of another day left unanswered counts as « Plus tard » (a focus back the same day counts nothing)
    if (known && unanswered(known, now)) {
      if (this.announced === dir) this.announced = null;
      const counted = this.change(dir, (p) => silentAnnounce(p, now));
      if (counted.plusTard >= PLUS_TARD_MAX) this.host.tell({ jp: "問。このプロジェクトでは学習モードをやめますか？", fr: t("learn.announce.offerOff") });
    }
    const later = this.laterReview;
    if (later && later.day !== dayKey(now)) this.laterReview = null;
    else if (later && later.projet === dir && voiced(this.host.output())) {
      this.laterReview = null;
      this.playReview(later);
    }
    this.consider(dir);
    this.nextEntry();
  }

  /** The end of a video: what waited for it is announced now. */
  resume(): void {
    const goal = this.pendingGoal;
    if (goal && this.host.output() !== "silence") {
      this.pendingGoal = null;
      void this.plan(goal.projet, goal.texte, []);
    }
    this.nextEntry();
    const dir = this.held;
    if (dir === null || this.host.output() === "silence") return;
    this.held = null;
    this.consider(dir);
  }

  private consider(dir: string): void {
    // nobody could answer in a panel (no learn client waits): nothing is announced nor proposed yet
    if (!this.alive(dir)) return;
    const now = this.host.now();
    const p = this.project(dir);
    const line: Line = { jp: "告。新しいプロジェクトです。", fr: t("learn.announce", { projet: name(dir) }) };
    const action = onProjectOpen(p, this.ctx(true));
    switch (action) {
      case "annoncer":
      case "note": {
        const written = action === "note";
        this.change(dir, (x) => ({ ...x, annonce: iso(now) }));
        this.announced = dir;
        if (written) this.host.note(line); // C21: mute or game, a written note only, no panel
        else {
          this.push(dir, { type: "annonce", projet: dir });
          this.host.tell(line);
        }
        return;
      }
      case "demanderObjectif": return this.offerEntries(dir);
      case "demanderObjectifNote": return this.askGoal(dir, true);
      case "attendre": this.held = dir; return;
      case "rien": return this.propose(dir);
    }
  }

  /** Asked by voice or note, with the panel's goal field when a learn client waits; the next spoken phrase may answer. */
  private askGoal(dir: string, written: boolean): void {
    if (this.host.output() === "silence") return;
    const now = this.host.now();
    const line: Line = { jp: "問。何を作りたいですか？", fr: t("learn.goal.ask") };
    if (!written && this.alive(dir)) this.push(dir, { type: "objectif" });
    if (written) this.host.note(line);
    else this.host.tell(line);
    // marked once delivered; asked again another day without an answer (onProjectOpen)
    this.change(dir, (p) => markObjectifDemande(p, new Date(now)));
    this.goalWait = { projet: dir, until: now + GOAL_WINDOW_MS };
  }

  /**
   * The phrase heard right after « Que veux-tu construire ? » (learn mode, same project, within GOAL_WINDOW_MS): a goal
   * candidate, cleaned, and the window closes. Nothing is planned until the user confirms it (acceptGoal); the orchestrator
   * asks « Ton objectif : … ? » and hands the phrase to Claude on « non ».
   */
  takeGoal(command: string): string | null {
    const w = this.goalWait;
    if (!w) return null;
    if (this.host.now() > w.until || w.projet !== this.current || this.project(w.projet)?.mode !== "apprendre") {
      this.goalWait = null;
      return null;
    }
    if (matchLearnCommand(command)) return null;
    const texte = cleanShort(command, GOAL_MAX);
    if (texte === null) return null;
    this.goalWait = null;
    return texte;
  }

  /** « Oui » to the goal candidate: the roadmap of the current project is planned from it. */
  acceptGoal(objectif: string): void {
    const dir = this.current;
    const texte = cleanShort(objectif, GOAL_MAX);
    if (dir === null || texte === null || this.project(dir)?.mode !== "apprendre") return;
    this.event({ type: "objectif", projet: dir, texte });
  }

  /** The roadmap is started after the user accepts: the listed files if any, else « Que veux-tu construire ? ». */
  private startRoadmap(dir: string): void {
    const p = this.project(dir);
    if (!p || p.feuille || this.host.output() === "silence") return;
    const fichiers = this.allowedFiles();
    if (fichiers.length) this.push(dir, { type: "feuille", fichiers: [...fichiers] });
    else this.offerEntries(dir);
  }

  /** T19: once a session, the editor is asked which usual entry files exist (names only); otherwise the goal is asked. */
  private offerEntries(dir: string): void {
    // an offer already under way for this project (a focus back, « apprends-moi » again): it goes on, never mixed with the goal
    if (this.entries?.projet === dir || this.readAsk?.projet === dir) return this.nextEntry();
    if (this.host.output() !== "ecrit" && this.alive(dir) && !this.entriesAsked.has(dir)) {
      this.entriesAsked.add(dir);
      this.push(dir, { type: "entrees" });
      return;
    }
    this.askGoalOnce(dir);
  }

  /** « Que veux-tu construire ? », at most once a day while no roadmap exists. */
  private askGoalOnce(dir: string): void {
    const p = this.project(dir);
    if (!p || p.feuille || this.host.output() === "silence") return;
    if (p.objectifDemande === null || dayKey(Date.parse(p.objectifDemande) || 0) !== dayKey(this.host.now())) {
      this.askGoal(dir, this.host.output() === "ecrit");
    }
  }

  /** The first step not done, past the ones answered « Je connais » this session. */
  private nextStep(dir: string, feuille: Roadmap): RoadmapStep | null {
    const skipped = this.skipped.get(dir);
    return feuille.etapes.find((s) => s.etat !== "faite" && !skipped?.has(s.id)) ?? null;
  }

  /** At most one proposal a day per project, never during a video, a pause, or in mode direct / non. */
  private propose(dir: string, force = false): void {
    const p = this.project(dir);
    if (!p?.feuille?.validee) return;
    const day = dayKey(this.host.now());
    if (!force && this.proposedDay.get(dir) === day) return;
    const step = this.nextStep(dir, p.feuille);
    if (!step) return;
    const can = canPropose(p, this.ctx(true));
    if (can === "attendre") { this.held = dir; return; }
    if (can === "non") return;
    this.proposedDay.set(dir, day);
    this.proposal = { projet: dir, etape: step.id, day };
    if (can === "note") {
      const n = p.feuille.etapes.indexOf(step) + 1;
      this.host.note({ jp: "告。次のステップ。", fr: t("learn.propose.note", { n, total: p.feuille.etapes.length, titre: step.titre }) });
    } else this.push(dir, { type: "proposer", proposition: proposalFor(step, 0) }); // C18: the extension measures it
  }

  private choose(dir: string, choix: ProjectMode | "plusTard"): void {
    if (this.announced === dir) this.announced = null;
    if (this.goalWait?.projet === dir) this.goalWait = null; // any choice ends « Que veux-tu construire ? »
    if (choix === "plusTard") return this.later(dir);
    this.change(dir, (p) => ({ ...(choix === "apprendre" ? resetPlusTard(p) : p), mode: choix, annonce: p.annonce ?? iso(this.host.now()) }));
    if (choix === "apprendre") this.startRoadmap(dir);
    else {
      this.generation++;
      if (this.proposal?.projet === dir) this.proposal = null;
      if (this.entries?.projet === dir) this.entries = null;
      this.push(dir, { type: "arreter" });
      if (choix === "direct") this.host.tell({ jp: "了。", fr: t("learn.direct.on") });
    }
  }

  private later(dir: string): void {
    if (this.goalWait?.projet === dir) this.goalWait = null;
    let offer = false;
    this.change(dir, (p) => {
      const r = afterPlusTard(p, this.host.now());
      offer = r.proposerDesactiver;
      return r.projet;
    });
    if (this.proposal?.projet === dir) this.proposal = null;
    if (offer) this.host.tell({ jp: "問。このプロジェクトでは学習モードをやめますか？", fr: t("learn.announce.offerOff") });
  }

  private answerProposal(dir: string, etape: string, choix: "lancer" | "plusTard" | "jeConnais"): void {
    if (choix === "plusTard") return this.later(dir);
    if (this.proposal?.projet === dir && this.proposal.etape === etape) this.proposal = null;
    this.change(dir, resetPlusTard);
    if (choix === "lancer") return;
    // « Je connais »: its notions are seen (when an animation of it is known), and the next step is proposed
    const symbole = this.project(dir)?.feuille?.etapes.find((s) => s.id === etape)?.symbole ?? null;
    const notions = symbole === null ? [] : [...this.seen.values()]
      .filter((s) => s.projet === dir && (s.animation.cle.endsWith(`#${symbole}`) || s.animation.cle.endsWith(`/${symbole}`)))
      .flatMap((s) => s.animation.notions);
    if (notions.length) this.change(dir, (p) => markSeen(p, notions, new Date(this.host.now())));
    const skipped = this.skipped.get(dir) ?? new Set<string>();
    skipped.add(etape);
    this.skipped.set(dir, skipped);
    this.propose(dir, true);
  }

  // ── voice ───────────────────────────────────────────────────────────────────────────────────

  /** The project the editor last said is open. */
  currentProject(): string | null {
    return this.current;
  }

  /** The proposal still pending for this project today. */
  private proposed(dir: string): { projet: string; etape: string } | null {
    const p = this.proposal;
    if (!p || p.projet !== dir) return null;
    if (p.day !== dayKey(this.host.now())) { this.proposal = null; return null; }
    return p;
  }

  private playingNow(): Seen | null {
    const p = this.playing;
    if (!p || this.host.now() - p.at > PLAYING_MS) return null;
    return this.seen.get(p.cle) ?? null;
  }

  private awaitingValidation(dir: string): boolean {
    const f = this.project(dir)?.feuille;
    return !!f && !f.validee;
  }

  /** Learn context (T8 carry-over): the only time the orchestrator reads a phrase as a learn command. */
  listening(): boolean {
    const dir = this.current;
    if (dir === null) return false;
    return this.alive(dir) || this.proposed(dir) !== null || this.announced === dir || this.awaitingValidation(dir) || this.playingNow() !== null;
  }

  /** Bare words (« lance », « passe », « compris », « c'est bon »…) only count in their own moment (C26). */
  accepts(c: LearnCommand): boolean {
    const dir = this.current;
    if (dir === null || !this.listening()) return false;
    switch (c.kind) {
      case "lancer": case "jeConnais": return this.proposed(dir) !== null;
      case "plusTard": return this.proposed(dir) !== null || this.announced === dir;
      case "rejoue": case "ralentis": case "passe": case "compris": case "aRevoir": case "plusDeDetails": case "montreCode": case "zoom":
        return this.playingNow() !== null;
      case "cestBon": case "ajouteEtape": return this.awaitingValidation(dir);
      default: return true;
    }
  }

  /** A learn phrase (already accepted); null: done, nothing particular to say. */
  command(c: LearnCommand): Line | null {
    const dir = this.current;
    if (dir === null) return null;
    const playing = this.playingNow();
    switch (c.kind) {
      case "expliqueCa": this.push(dir, { type: "expliquerCurseur" }); return null;
      case "pauseHeure":
        this.pauseJusqua = this.host.now() + LEARN_PAUSE_MS;
        return { jp: "了。", fr: t("learn.paused") };
      case "pasCeProjet": this.choose(dir, "non"); return null;
      case "plusTard": {
        const p = this.proposed(dir);
        if (p) this.answerProposal(dir, p.etape, "plusTard");
        else this.choose(dir, "plusTard");
        return null;
      }
      case "jeConnais": {
        const p = this.proposed(dir);
        if (p) this.answerProposal(dir, p.etape, "jeConnais");
        return null;
      }
      case "lancer": { // the editor starts it; the proposal stays until it says « lancer » (« plus tard » still works)
        const p = this.proposed(dir);
        if (!p) return null;
        this.change(dir, resetPlusTard);
        this.push(dir, { type: "lancer", etape: p.etape });
        return null;
      }
      case "memoire": this.showMemory(); return null;
      case "rejoue": this.push(dir, { type: "controle", action: "rejouer" }); return null;
      case "ralentis": this.push(dir, { type: "controle", action: "ralentir" }); return null;
      case "passe": this.push(dir, { type: "controle", action: "passer" }); return null;
      case "zoom": this.push(dir, { type: "controle", action: "zoom", vers: c.vers }); return null;
      case "compris": case "aRevoir":
        if (playing) this.event({ type: "fin", cle: playing.animation.cle, choix: c.kind });
        return null;
      case "plusDeDetails":
        if (playing) this.push(playing.projet, { type: "jouer", animation: playing.animation,
          numeros: playing.extrait?.numeros ?? range(playing.lignes), niveau: 2 });
        return null;
      case "montreCode": if (playing) void this.showCode(playing.animation.cle); return null;
      case "niveau":
        this.change(dir, (p) => ({ ...p, niveau: c.niveau }));
        return { jp: "了。", fr: t("learn.level.set", { niveau: t(`learn.level.${c.niveau}`) }) };
      case "feuille": {
        const f = this.project(dir)?.feuille;
        if (f) this.push(dir, { type: "montrerFeuille", feuille: f });
        return null;
      }
      case "cestBon": case "ajouteEtape": {
        const f = this.project(dir)?.feuille;
        if (!f) return null;
        const now = iso(this.host.now());
        const next = c.kind === "cestBon" ? editRoadmap(f, { type: "valider" }, now)
          : editRoadmap(f, { type: "ajouter", titre: c.titre, apres: f.etapes.at(-1)?.id ?? null }, now);
        this.change(dir, (p) => ({ ...p, feuille: next }));
        this.push(dir, { type: "montrerFeuille", feuille: next });
        if (c.kind === "cestBon") this.propose(dir, true);
        return null;
      }
      case "lireToutNon": return this.stopReadingAll();
      case "testsAuto":
        try { this.ports.saveTestsAuto(dir, c.on); } catch { // unsafe project or a full list: never claim it was saved
          return { jp: "告。設定を保存できませんでした。", fr: t("learn.testsAuto.failed") };
        }
        return { jp: "了。", fr: t(c.on ? "learn.testsAuto.on" : "learn.testsAuto.off") };
    }
  }

  /** « Ce que je sais » (C3): the notions of the current project for the panel. */
  showMemory(): void {
    const dir = this.current;
    const p = this.project(dir);
    if (dir !== null && p) this.push(dir, { type: "montrerMemoire", resume: summary(p) });
  }

  /** « Mode direct » / « apprends-moi » (D13): also the mode of the current project. */
  modeWord(w: "learn" | "direct"): void {
    const dir = this.current;
    if (dir === null) return;
    if (w === "learn") {
      this.change(dir, (p) => ({ ...resetPlusTard(p), mode: "apprendre", annonce: p.annonce ?? iso(this.host.now()) }));
      if (this.announced === dir) this.announced = null;
      this.startRoadmap(dir);
      return;
    }
    this.generation++;
    if (this.goalWait?.projet === dir) this.goalWait = null;
    this.change(dir, (p) => ({ ...p, mode: "direct" }));
    if (this.proposal?.projet === dir) this.proposal = null;
    if (this.entries?.projet === dir) this.entries = null;
    this.push(dir, { type: "arreter" });
  }

  /**
   * « Ce n'est pas fini » (D15): the latest automatic step strike comes back, unless a task was struck after it
   * (`after`: ISO time of the latest task strike, the ritual path then handles the phrase).
   */
  undoLastStep(after: string | null = null): Line | null {
    const dir = this.current;
    const p = this.project(dir);
    if (dir === null || !p?.feuille) return null;
    const undone = undoLast(p.feuille, p.rayures);
    if (!undone || (after !== null && Date.parse(undone.annulee.at) <= Date.parse(after))) return null;
    const { feuille, annulee } = undone;
    this.change(dir, (x) => ({ ...x, feuille, rayures: x.rayures.filter((s) => s !== annulee && !(s.id === annulee.id && s.at === annulee.at)),
      // strikesFrom refuses `${id}|${commit}`: that very commit never strikes the step again
      refusees: [...new Set([...x.refusees, `${annulee.id}|${annulee.commit}`])] }));
    const titre = feuille.etapes.find((s) => s.id === annulee.id)?.titre ?? "";
    return taskLine("unstruck", { task: titre });
  }

  // ── asking before reading a file for the roadmap (T19) ──────────────────────────────────────

  /**
   * The Sage would like to read `fichier` of the current project: read at once after « Oui pour tout », else asked
   * (Oui · Oui pour tout · Non). Never a sensitive or ignored file, nothing outside the learn mode, never again after « Non »
   * this session. True when it was asked or sent to the editor.
   */
  askToRead(fichier: string): boolean {
    const dir = this.current;
    const p = this.project(dir);
    if (dir === null || p?.mode !== "apprendre" || !canAskToRead(fichier) || this.readRefused.get(dir)?.has(fichier)) return false;
    if (p.lireTout) return this.allowRead(dir, fichier);
    if (!this.showReadQuestion(fichier)) return false;
    this.readAsk = { projet: dir, fichier };
    return true;
  }

  /** « Je peux lire … ? »: false when it cannot be shown now (a video, a task, another question). */
  private showReadQuestion(fichier: string): boolean {
    if (!this.host.askRead || this.host.output() === "silence") return false;
    try { return this.host.askRead({ jp: "問。このファイルを読んでもいいですか？", fr: t("learn.read.ask", { fichier }) }); } catch { return false; }
  }

  /** The learn pause (« pause une heure ») or the Sage's global pause: nothing is offered. */
  private resting(): boolean {
    return this.paused() || (this.pauseJusqua !== null && this.host.now() < this.pauseJusqua);
  }

  /**
   * T19: the editor's answer to `entrees`, names only. The ones never offered this session (at most ROADMAP_FILES_MAX, never a
   * sensitive file) are asked one at a time; nothing in mode direct, during a pause, for another project or once a roadmap exists.
   */
  private entriesFound(dir: string, fichiers: string[]): void {
    const p = this.project(dir);
    if (dir !== this.current || p?.mode !== "apprendre" || p.feuille || this.resting() || this.entries?.projet === dir) return;
    const offered = this.offered.get(dir), refused = this.readRefused.get(dir);
    const rest = [...new Set(fichiers)]
      .filter((f) => !f.includes("/") && canAskToRead(f) && !offered?.has(f) && !refused?.has(f))
      .slice(0, ROADMAP_FILES_MAX);
    this.entries = { projet: dir, rest, allowed: [] };
    this.nextEntry();
  }

  /** The orchestrator is free again (end of a phrase, a task or a question): an entry file that could not be asked is asked now. */
  retryEntries(): void {
    this.nextEntry();
  }

  /** The next entry file is asked (or read at once after « Oui pour tout »); at the end, the accepted ones are read, else the goal is asked. */
  private nextEntry(): void {
    const e = this.entries;
    if (!e || this.readAsk) return;
    const p = this.project(e.projet);
    if (e.projet !== this.current || p?.mode !== "apprendre" || p.feuille) {
      this.entries = null;
      if (e.rest.length) this.entriesAsked.delete(e.projet); // the rest is offered at the project's next opening
      return;
    }
    if (this.resting()) return;
    const offered = this.offered.get(e.projet) ?? new Set<string>();
    this.offered.set(e.projet, offered);
    while (e.rest.length) {
      const fichier = e.rest[0];
      if (!p.lireTout && !this.showReadQuestion(fichier)) return; // asked again at the end of the video or the next opening
      e.rest.shift();
      offered.add(fichier);
      if (!p.lireTout) { this.readAsk = { projet: e.projet, fichier, entree: true }; return; }
      e.allowed.push(fichier);
    }
    this.entries = null;
    if (!e.allowed.length) return this.askGoalOnce(e.projet);
    this.readOnce.set(e.projet, new Set([...(this.readOnce.get(e.projet) ?? []), ...e.allowed]));
    this.push(e.projet, { type: "feuille", fichiers: e.allowed });
  }

  /** The answer to askToRead: « oui » reads once, « tout » also stops asking for this project, « non » is kept this session. */
  answerRead(choix: "oui" | "tout" | "non"): void {
    const a = this.readAsk;
    this.readAsk = null;
    if (!a || this.project(a.projet)?.mode !== "apprendre") return; // « mode direct » meanwhile: nothing is read
    if (choix === "non") this.readRefused.set(a.projet, (this.readRefused.get(a.projet) ?? new Set()).add(a.fichier));
    else {
      if (choix === "tout") this.change(a.projet, (p) => ({ ...p, lireTout: true }));
      if (a.entree && this.entries?.projet === a.projet) this.entries.allowed.push(a.fichier);
      else this.allowRead(a.projet, a.fichier);
    }
    if (a.entree) this.nextEntry();
  }

  private allowRead(dir: string, fichier: string): boolean {
    this.readOnce.set(dir, (this.readOnce.get(dir) ?? new Set()).add(fichier));
    this.push(dir, { type: "feuille", fichiers: [fichier] });
    return true;
  }

  /** « Oui pour tout » holds for the current project (the menu shows it then). */
  readsAll(): boolean {
    return this.project(this.current)?.lireTout === true;
  }

  /** Revoked from the menu or by voice: every file is asked again. */
  stopReadingAll(): Line | null {
    const dir = this.current;
    if (dir === null || !this.project(dir)) return null;
    this.change(dir, ({ lireTout: _, ...p }) => p);
    return { jp: "了。", fr: t("learn.read.allOff") };
  }

  // ── the morning review (D17; T17 wires it to the ritual) ───────────────────────────────────

  private cachedFor(projet: string | null, notion: string): { animation: Animation; lignes: number } | null {
    const now = new Date(this.host.now());
    const keys = projet === null ? Object.keys(this.cache.entrees) : forProject(this.cache, projet);
    for (const key of keys) {
      const e = cacheGet(this.cache, key, now);
      if (e?.animation.notions.includes(notion)) return { animation: e.animation, lignes: e.lignes };
    }
    return null;
  }

  /** At most one a day: the oldest notion to review marked another day, with an animation in cache. */
  offerReview(): Line | null {
    const now = this.host.now();
    const pick = pickReview(this.data, (notion) => this.cachedFor(null, notion) !== null, now);
    if (!pick) return null;
    const found = this.cachedFor(pick.projet, pick.notion) ?? this.cachedFor(null, pick.notion);
    if (!found) return null;
    this.update((d) => reviewOffered(d, now));
    this.review = { projet: pick.projet, ...found };
    return { jp: "問。昨日の復習をしますか？", fr: t("learn.review.offer", { notion: notionLabel(pick.notion) }) };
  }

  /** « Oui »: played in the editor if it waits now, else at the first /projet of the day. « Pas maintenant »: the day is closed. */
  answerReview(ok: boolean): void {
    const r = this.review;
    this.review = null;
    if (!r || !ok) return;
    // no panel in a video or a game: it waits for the first /projet of the day with the voice back
    if (this.alive(r.projet) && voiced(this.host.output())) this.playReview(r);
    else this.laterReview = { ...r, day: dayKey(this.host.now()) };
  }

  /** From the cache: no line numbers, the extension re-extracts by `cle` and checks the fingerprint (reextraire). */
  private playReview(r: { projet: string; animation: Animation; lignes: number }): void {
    this.remember({ projet: r.projet, extrait: null, animation: r.animation, lignes: r.lignes, revue: true });
    this.push(r.projet, { type: "jouer", animation: r.animation, numeros: range(r.lignes), niveau: 1, reextraire: true });
  }

  // ── forgetting ──────────────────────────────────────────────────────────────────────────────

  /** « Tout oublier »: notions, roadmaps and the cache are erased; false when a file is locked. */
  forgetAll(): boolean {
    this.generation++;
    this.inflight.clear();
    this.goalWait = null;
    this.pendingGoal = null;
    this.blocked = false;
    this.loaded = structuredClone(EMPTY_LEARN);
    this.cacheData = structuredClone(EMPTY_CACHE);
    this.seen.clear();
    this.playing = null;
    this.proposal = null;
    this.announced = null;
    this.review = null;
    this.laterReview = null;
    this.readOnce.clear();
    this.readAsk = null;
    this.entries = null;
    let ok = true;
    for (const [port, empty] of [[this.ports.store, EMPTY_LEARN], [this.ports.cache, EMPTY_CACHE]] as const) {
      try {
        if (port.forget) ok = port.forget() && ok;
        else (port.save as (d: unknown) => void)(structuredClone(empty));
      } catch { ok = false; }
    }
    return ok;
  }
}
