import type { planRoadmap, planTrajet, showCode, verifyStep, writeSteps } from "../brain/learn.js";
import type { OpenProject } from "./beats.js";
import { t } from "./i18n.js";
import { canPropose, canVerify, markObjectifDemande, mayExplain, onProjectOpen, resetPlusTard, silentAnnounce, afterPlusTard,
  type LearnCtx } from "./learnDecide.js";
import { markReview, markSeen, markUnderstood, notionLabel, pickReview, reviewOffered, summary } from "./learnMemory.js";
import { cleanRoadmap, neutraliseFence } from "./learnProtocol.js";
import { currentStep, editRoadmap, markDone, proposalFor, roadmapFiles, undoLast } from "./learnRoadmap.js";
import { EMPTY_CACHE, EMPTY_LEARN, cacheGet, cacheKey, cachePut, forProject, type CacheEntry, type ExplainCache, type LearnData,
  type LearnProject } from "./learnStore.js";
import { LEARN_PAUSE_MS, ORDERS_MAX, WAIT_MS, type Animation, type ExplainRequest, type Extract, type Language, type LearnEvent,
  type Niveau, type Order, type ProjectMode, type Roadmap, type RoadmapRequest, type RoadmapStep, type VerifyRequest, type WaitRequest } from "./learnTypes.js";
import type { LearnCommand } from "./learnWords.js";
import type { Line } from "./lines.js";
import type { Output } from "./outputMode.js";
import { dayKey } from "./rituals.js";
import { taskLine } from "./ritualLines.js";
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
}

/** An order waits this long for the editor's next long wait, then it is dropped. */
export const ORDER_TTL_MS = 10 * 60_000;
/** An animation counts as playing (voice controls apply to it) this long after it was served. */
export const PLAYING_MS = 5 * 60_000;
/** Extracts and animations kept in memory for the panel's events (etape, question, montreCode). */
const SEEN_MAX = 20;
const DEFAULT_SETTINGS = { auto: true, niveau: "debutant" as Niveau, testsAuto: [] as string[], fichiersFeuille: [] as string[] };
const EMPTY_PROJECT: LearnProject = { mode: null, annonce: null, plusTard: 0, dernierPlusTard: null, objectifDemande: null, niveau: null,
  feuille: null, notions: {}, rayures: [], refusees: [] };
const ACK: Line = { jp: "了。", get fr() { return t("orchestrator.understood"); } };

interface Seen { projet: string; extrait: Extract | null; animation: Animation; lignes: number; revue: boolean }
interface Queued { order: Order; until: number }
type Explained = { animation: Animation | null; raison: "cache" | "nouveau" | "horsLigne" | "refuse" };

const iso = (now: number): string => new Date(now).toISOString();
const name = (dir: string): string => projectName(dir) ?? "";
const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1);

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
  private proposal: { projet: string; etape: string } | null = null;
  /** An announce not answered yet: at the next /projet it counts as « Plus tard ». */
  private announced: string | null = null;
  /** A project whose announce or proposal waits for the end of a video. */
  private held: string | null = null;
  private proposedDay = new Map<string, string>();
  private skipped = new Map<string, Set<string>>();
  private review: { projet: string; animation: Animation; lignes: number } | null = null;
  private laterReview: { projet: string; animation: Animation; lignes: number; day: string } | null = null;

  constructor(private readonly ports: LearnPorts, private readonly host: LearnHost) {}

  // ── data ────────────────────────────────────────────────────────────────────────────────────

  private get data(): LearnData {
    if (!this.loaded) {
      try { this.loaded = this.ports.store.load(); } catch { this.loaded = structuredClone(EMPTY_LEARN); }
    }
    return this.loaded;
  }

  private update(change: (d: LearnData) => LearnData): void {
    this.loaded = change(this.data);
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

  /** Roadmap file patterns (empty by default: nothing may be read). */
  allowedFiles(): readonly string[] {
    return roadmapFiles(this.settings().fichiersFeuille);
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
    const ready = this.take(key);
    if (ready.length || signal.aborted) return Promise.resolve(ready);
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
    let animation: Animation | null = null;
    try {
      const plan = await this.ports.brain.planTrajet(e, niveau);
      animation = plan ? await this.ports.brain.writeSteps(e, plan, niveau, langue) : null;
    } catch { animation = null; }
    if (animation) {
      this.putCache(key, { animation, vu: iso(this.host.now()), code: null, lignes: e.lignes.length });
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
    return { feuille: await this.plan(r.projet, p?.feuille?.objectif ?? null, r.fichiers) };
  }

  private async plan(dir: string, objectif: string | null, fichiers: { chemin: string; texte: string }[]): Promise<Roadmap | null> {
    let feuille: Roadmap | null = null;
    try {
      feuille = await this.ports.brain.planRoadmap({ projet: dir, objectif, fichiers, niveau: this.niveau(this.project(dir)), langue: this.language() });
    } catch { feuille = null; }
    if (!feuille) {
      this.host.tell({ jp: "告。後で再試行します。", fr: t("learn.retryLater") });
      return null;
    }
    const kept = feuille;
    this.change(dir, (p) => ({ ...p, feuille: kept }));
    this.push(dir, { type: "montrerFeuille", feuille: kept });
    return kept;
  }

  /** D14: read-only check of a step; a step that holds is struck (D15) and announced. */
  async verify(r: VerifyRequest): Promise<{ tient: boolean; raison: string } | null> {
    const p = this.project(r.projet);
    const step = p?.feuille?.etapes.find((s) => s.id === r.etape);
    if (!p || !p.feuille || !step || step.etat === "faite" || !canVerify(p, this.ctx(true))) return null;
    let res: { tient: boolean; raison: string } | null = null;
    try { res = await this.ports.brain.verifyStep(r.extrait, step, this.language()); } catch { res = null; }
    if (!res) return null;
    if (!res.tient) {
      this.host.tell({ jp: "告。まだです。", fr: t("learn.step.notYet", { raison: res.raison }) });
      return res;
    }
    const now = iso(this.host.now());
    const latest = this.project(r.projet);
    const done = latest?.feuille ? markDone(latest.feuille, step.id, "verif", now) : null;
    if (!done) return res;
    this.change(r.projet, (x) => ({ ...x, feuille: done.feuille, rayures: [...x.rayures, done.rayure].slice(-200) }));
    const n = done.feuille.etapes.findIndex((s) => s.id === step.id) + 1;
    this.host.tell({ jp: "告。ステップ完了。", fr: t("learn.step.done", { n, suivante: currentStep(done.feuille)?.titre ?? "" }) });
    return res;
  }

  event(e: LearnEvent): void {
    const now = this.host.now();
    switch (e.type) {
      case "choixProjet": return this.choose(e.projet, e.choix);
      case "proposition": return this.answerProposal(e.projet, e.etape, e.choix);
      case "etape": {
        const s = this.seen.get(e.cle);
        const step = s?.animation.etapes[e.n - 1];
        const out = this.host.output();
        if (step && out !== "ecrit" && out !== "silence") this.host.speak(step.texte); // voice output only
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
      case "objectif": void this.plan(e.projet, e.texte, []); return;
      case "enregistre": return; // step checks on save: T18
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
    this.current = o.project;
    const dir = o.project;
    if (dir === null) return;
    const now = this.host.now();
    if (this.announced !== null) { // no answer to the earlier announce: « Plus tard »
      const before = this.announced;
      this.announced = null;
      this.change(before, (p) => silentAnnounce(p, now));
    }
    const later = this.laterReview;
    if (later && later.day !== dayKey(now)) this.laterReview = null;
    else if (later && later.projet === dir) {
      this.laterReview = null;
      this.playReview(later);
    }
    this.consider(dir);
  }

  /** The end of a video: what waited for it is announced now. */
  resume(): void {
    const dir = this.held;
    if (dir === null || this.host.output() === "silence") return;
    this.held = null;
    this.consider(dir);
  }

  private consider(dir: string): void {
    const now = this.host.now();
    const p = this.project(dir);
    const line: Line = { jp: "告。新しいプロジェクトです。", fr: t("learn.announce", { projet: name(dir) }) };
    const action = onProjectOpen(p, this.ctx(true));
    switch (action) {
      case "annoncer":
      case "note": {
        const written = action === "note";
        this.change(dir, (x) => ({ ...x, annonce: x.annonce ?? iso(now) }));
        this.announced = dir;
        if (written) this.host.note(line); // C21: mute or game, a written note only, no panel
        else {
          this.push(dir, { type: "annonce", projet: dir });
          this.host.tell(line);
        }
        return;
      }
      case "demanderObjectif": return this.askGoal(dir, false);
      case "demanderObjectifNote": return this.askGoal(dir, true);
      case "attendre": this.held = dir; return;
      case "rien": return this.propose(dir);
    }
  }

  private askGoal(dir: string, written: boolean): void {
    this.change(dir, (p) => markObjectifDemande(p, new Date(this.host.now())));
    const line: Line = { jp: "問。何を作りたいですか？", fr: t("learn.goal.ask") };
    if (written) this.host.note(line);
    else this.host.tell(line);
  }

  /** The roadmap is started after the user accepts: the listed files if any, else « Que veux-tu construire ? ». */
  private startRoadmap(dir: string): void {
    const p = this.project(dir);
    if (!p || p.feuille || this.host.output() === "silence") return;
    const fichiers = this.allowedFiles();
    if (fichiers.length) this.push(dir, { type: "feuille", fichiers: [...fichiers] });
    else if (p.objectifDemande === null) this.askGoal(dir, this.host.output() === "ecrit");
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
    this.proposal = { projet: dir, etape: step.id };
    if (can === "note") {
      const n = p.feuille.etapes.indexOf(step) + 1;
      this.host.note({ jp: "告。次のステップ。", fr: t("learn.propose.note", { n, total: p.feuille.etapes.length, titre: step.titre }) });
    } else this.push(dir, { type: "proposer", proposition: proposalFor(step, 0) }); // C18: the extension measures it
  }

  private choose(dir: string, choix: ProjectMode | "plusTard"): void {
    if (this.announced === dir) this.announced = null;
    if (choix === "plusTard") return this.later(dir);
    this.change(dir, (p) => ({ ...(choix === "apprendre" ? resetPlusTard(p) : p), mode: choix, annonce: p.annonce ?? iso(this.host.now()) }));
    if (choix === "apprendre") this.startRoadmap(dir);
    else {
      if (this.proposal?.projet === dir) this.proposal = null;
      this.push(dir, { type: "arreter" });
      if (choix === "direct") this.host.tell({ jp: "了。", fr: t("learn.direct.on") });
    }
  }

  private later(dir: string): void {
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
    return this.alive(dir) || this.proposal?.projet === dir || this.announced === dir || this.awaitingValidation(dir) || this.playingNow() !== null;
  }

  /** Bare words (« lance », « passe », « compris », « c'est bon »…) only count in their own moment (C26). */
  accepts(c: LearnCommand): boolean {
    const dir = this.current;
    if (dir === null || !this.listening()) return false;
    switch (c.kind) {
      case "lancer": case "jeConnais": return this.proposal?.projet === dir;
      case "plusTard": return this.proposal?.projet === dir || this.announced === dir;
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
      case "plusTard":
        if (this.proposal?.projet === dir) this.answerProposal(dir, this.proposal.etape, "plusTard");
        else this.choose(dir, "plusTard");
        return null;
      case "jeConnais":
      case "lancer": {
        const p = this.proposal;
        if (!p || p.projet !== dir) return null;
        const step = this.project(dir)?.feuille?.etapes.find((s) => s.id === p.etape);
        this.answerProposal(dir, p.etape, c.kind);
        if (c.kind === "lancer" && step) this.push(dir, { type: "proposer", proposition: proposalFor(step, 0) });
        return null;
      }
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
      case "testsAuto":
        try { this.ports.saveTestsAuto(dir, c.on); } catch { /* the line still answers; the setting is the user's */ }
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
    this.change(dir, (p) => ({ ...p, mode: "direct" }));
    if (this.proposal?.projet === dir) this.proposal = null;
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
      refusees: [...new Set([...x.refusees, annulee.id])] }));
    const titre = feuille.etapes.find((s) => s.id === annulee.id)?.titre ?? "";
    return taskLine("unstruck", { task: titre });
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
    if (this.alive(r.projet)) this.playReview(r);
    else this.laterReview = { ...r, day: dayKey(this.host.now()) };
  }

  private playReview(r: { projet: string; animation: Animation; lignes: number }): void {
    this.remember({ projet: r.projet, extrait: null, animation: r.animation, lignes: r.lignes, revue: true });
    this.push(r.projet, { type: "jouer", animation: r.animation, numeros: range(r.lignes), niveau: 1 });
  }

  // ── forgetting ──────────────────────────────────────────────────────────────────────────────

  /** « Tout oublier »: notions, roadmaps and the cache are erased; false when a file is locked. */
  forgetAll(): boolean {
    this.loaded = structuredClone(EMPTY_LEARN);
    this.cacheData = structuredClone(EMPTY_CACHE);
    this.seen.clear();
    this.playing = null;
    this.proposal = null;
    this.announced = null;
    this.review = null;
    this.laterReview = null;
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
