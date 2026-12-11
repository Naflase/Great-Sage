import type { Mode } from "../brain/policy.js";
import type { MorningInfo, RitualInput } from "../brain/ritual.js";
import type { ProjectSnapshot } from "../electron/projectState.js";
import type { Category } from "./activity.js";
import type { OpenProject } from "./beats.js";
import type { Ability } from "./catalogue.js";
import { t } from "./i18n.js";
import type { Line } from "./lines.js";
import type { Moment } from "./moments.js";
import { norm } from "./quick.js";
import { type HabitQuestion, type RitualKind, dayHabits, dayKey, eveningDue, greetingStillValid, nextQuestion, nightDue, onMoment,
  repriseDue } from "./rituals.js";
import { askLine, greetingLine, preferenceLine, projectLine, repriseLine, routineLine, routineWhen, taskLine } from "./ritualLines.js";
import { EMPTY_RITUALS, RECENT_GREETINGS, type ProjectTasks, type RitualData } from "./ritualStore.js";
import { type RitualCommand, type RoutineCommand, isRoutineCommand } from "./ritualWords.js";
import { SCHEDULES_MAX, type ParsedSchedule, addSchedule, dueSchedules, findSchedule, removeSchedule } from "./schedules.js";
import { TASKS_PER_SOURCE, type Task, nextTask, openTasks, strikesFrom } from "./tasks.js";
import { TOPICS_MAX, cleanCity, cleanTaskText, cleanTitle, cleanTopic } from "./untrusted.js";

/** What the rituals need from outside the core (main.ts wires them; tests pass fakes). */
export interface RitualPorts {
  store: { load(): RitualData; save(d: RitualData): boolean | void; /** Erases the file and its set-aside copies; false when it could not (locked). */ forget?(): boolean };
  snapshot(dir: string): Promise<ProjectSnapshot | null>;
  /** brain/ritual.ts writeRitual: Claude without tools; null → the local phrase. */
  write(i: RitualInput): Promise<Line | null>;
  /** brain/ritual.ts searchMorning: only the city and the topics leave the Mac. */
  search(p: { ville: string | null; sujets: string[] }): Promise<MorningInfo | null>;
  /** Times of activity (beats and journal entries, D8). */
  activity(): number[];
  /** settings.json rituels.soir and rituels.projetsExclus. */
  settings(): { soir: boolean; exclus: string[] };
  /** D6: opens a folder of the « projets » page in the editor that sent /projet. */
  openProject(dir: string, editor: string | null): void;
}

/** What the orchestrator lends the rituals: its clock, its screen and what it knows of the user. */
export interface RitualHost {
  now(): number;
  /** Offers the morning learning review after the greeting and its habit question. */
  learnReview?(): void;
  /** At rest and no video in front: a ritual may start (and call Claude) now. */
  free(): boolean;
  silent(): boolean;
  category(): Category;
  abilities(): ReadonlySet<Ability>;
  /** An unsolicited ritual line: told now when free, otherwise queued with the announcements. */
  tell(line: Line): void;
  /** The answer to a phrase the user said. */
  answer(line: Line): void;
  /** Opens the ring menu on the « projets » page (the choices are read back with projectNames()). */
  showProjects(): void;
  /** Yesterday's tasks (journal), the usual habits, the tone, the name to say (null when not allowed). */
  yesterday(): string[];
  habits(): string[];
  tone(): string;
  name(): { name: string; reading: string | null } | null;
  /** Project summaries kept in memory (folder → summary, date) and folders of recent heartbeats, newest first. */
  summaries(): Record<string, { resume: string; maj: string }>;
  beatDirs(): string[];
  /** Maître du temps: a yes/no question of the routines on the habit channel; the answer comes back through answerRoutine. */
  ask(key: RoutineQuestion, line: Line): void;
  /** Maître du temps: a scheduled routine starts as an ordinary task, in the mode given (never classified). */
  run(r: { command: string; mode: Mode }): void;
}

/** The two questions of the routines: save the routine just dictated, run this one in Exécution. */
export type RoutineQuestion = "routine-save" | "routine-exec";

/** main.ts calls Orchestrator.tick() this often. */
export const TICK_MS = 60_000;
export const PROJECT_CHECK_MS = 5 * 60_000;
export const RECENT_PROJECTS = 3;
/** A night, evening or return ritual that could not be shown is dropped after this delay. */
export const PENDING_MS = 10 * 60_000;
/** Without the editor's signal, « quel projet ? » waits this long in `code` (the signal may simply be late). */
export const SIGNAL_GRACE_MS = 30_000;
const PROJECTS_IN_PROMPT = 5;
const TASKS_IN_PROMPT = 5;
const TASKS_LISTED = 5;
const MANUAL = "manuel";

type PendingKind = RitualKind | "choix";
interface Pending { kind: PendingKind; since: number; day: string; dir?: string }

const EMPTY_TASKS: ProjectTasks = { dictees: [], rayees: [], refusees: [] };
const joinLines = (lines: Line[]): Line => ({ jp: lines.map((l) => l.jp).join(""), fr: lines.map((l) => l.fr).join(" ") });
const clean = (texts: string[]): string[] => texts.map(cleanTaskText).filter((s): s is string => s !== null);
/** The name shown for a folder: its last segment, cleaned (never the path). */
export const projectName = (dir: string): string | null => cleanTaskText(dir.slice(dir.lastIndexOf("/") + 1));

/** Greetings, night and evening rituals, the code resume and the project tasks (plan 17). Never logs a path, a task or a city. */
export class RitualRunner {
  private loaded: RitualData | null = null;
  private pending = new Map<PendingKind, Pending>();
  private running = new Set<PendingKind>();
  private snaps = new Map<string, { at: number; snap: ProjectSnapshot | null; tasks: Task[] }>();
  /** The snapshot being taken per project: a second check meanwhile waits for it instead of starting another. */
  private inflight = new Map<string, Promise<void>>();
  private current: OpenProject | null = null;
  private editor: string | null = null;
  private choices: string[] = [];
  private opening: string | null = null;
  private signalDay: string | null = null;
  private chooseDay: string | null = null;
  private codeSince: number | null = null;
  /** The day a greeting was told: its habit question comes once the Sage is at rest again. */
  private questionDay: string | null = null;
  private reviewDay: string | null = null;
  /** A « oui » asked for the city or the topics: the next phrase answers, the learning review waits. */
  private freeAnswer: string | null = null;
  /** Maître du temps: the routine reformulated and waiting for « oui », the due ones waiting for rest (id → since), the one asked for Exécution. */
  private proposal: ParsedSchedule | null = null;
  private routinesDue = new Map<string, number>();
  private execAsked: string | null = null;

  constructor(private readonly ports: RitualPorts, private readonly host: RitualHost) {}

  private get data(): RitualData {
    if (!this.loaded) {
      try { this.loaded = this.ports.store.load(); } catch { this.loaded = structuredClone(EMPTY_RITUALS); }
    }
    return this.loaded;
  }

  private saveWarning(): void {
    this.host.answer({ jp: "了。保存できませんでした。", fr: t("ritualStore.writeFailed") });
  }

  private update(change: (d: RitualData) => RitualData): boolean {
    this.loaded = change(this.data);
    try {
      if (this.ports.store.save(this.loaded) === false) {
        this.host.answer({ jp: "了。保存できませんでした。", fr: t("ritualStore.locked") });
        return false;
      }
      return true;
    } catch {
      this.saveWarning();
      return false;
    }
  }

  private stamp(s: Partial<RitualData["stamps"]>): void {
    this.update((d) => ({ ...d, stamps: { ...d.stamps, ...s } }));
  }

  private settings(): { soir: boolean; exclus: string[] } {
    try { return this.ports.settings(); } catch { return { soir: true, exclus: [] }; }
  }

  private excluded(dir: string): boolean {
    return this.settings().exclus.includes(dir);
  }

  private has(a: Ability): boolean {
    return this.host.abilities().has(a);
  }

  // ── triggers ────────────────────────────────────────────────────────────────────────────────

  moment(m: Moment): void {
    const kind = onMoment(m, this.data.stamps);
    if (kind) this.trigger({ kind, since: this.host.now(), day: dayKey(m.at) });
  }

  /** Every TICK_MS: night and evening rituals, the project choice without a signal, and what waits. */
  tick(now: number): void {
    this.resume();
    let activity: number[] = [];
    try { activity = this.ports.activity().filter((x) => Number.isFinite(x)); } catch { /* no habits known */ }
    const habits = dayHabits(activity, now);
    const lastActive = activity.reduce<number | null>((max, x) => (x <= now && (max === null || x > max) ? x : max), null);
    const s = this.data.stamps;
    const day = dayKey(now);
    if (this.has("pause-nuit") && nightDue(habits, lastActive, s, now)) this.trigger({ kind: "nuit", since: now, day });
    const nightToday = s.nuit !== null && dayKey(s.nuit) === day;
    if (this.has("matin-soir") && !nightToday && !this.running.has("soir")
      && eveningDue(habits, lastActive, s, this.settings().soir && this.data.prefs.soir !== false, now)) this.trigger({ kind: "soir", since: now, day });
    if (this.has("reprise-projet") && this.host.category() === "code" && this.codeSince !== null && now - this.codeSince >= SIGNAL_GRACE_MS
      && this.signalDay !== day && this.chooseDay !== day) this.trigger({ kind: "choix", since: now, day });
    if (this.has("routines")) {
      for (const r of dueSchedules(this.data.planifiees, new Date(now))) if (!this.routinesDue.has(r.id)) this.routinesDue.set(r.id, now);
      this.resumeRoutines();
    }
  }

  /** The category changed: a ritual waiting for the end of a video (or for the editor) may start. */
  categoryChanged(c: Category): void {
    if (c !== "code") this.codeSince = null;
    else this.codeSince ??= this.host.now();
    this.resume();
  }

  /** The editor's signal (D1): the current project for the task phrases, and the automatic resume with Ley Lines. */
  projectOpened(p: OpenProject): void {
    const now = this.host.now();
    const day = dayKey(now);
    this.signalDay = day;
    this.editor = p.editor;
    const dir = p.project !== null && !this.excluded(p.project) ? p.project : null;
    this.current = dir === null ? null : { project: dir, editor: p.editor };
    if (!this.has("reprise-projet")) return;
    if (p.project === null) {
      if (this.chooseDay !== day) this.trigger({ kind: "choix", since: now, day });
      return;
    }
    if (dir !== null && repriseDue(dir, this.data.stamps, now) && this.pending.get("reprise")?.dir !== dir) {
      this.trigger({ kind: "reprise", since: now, day, dir });
    }
  }

  private trigger(p: Pending): void {
    if (this.running.has(p.kind)) return;
    if (this.startable(p)) this.start(p);
    else this.pending.set(p.kind, p); // one per kind: the newest wins
  }

  private startable(p: Pending): boolean {
    return this.host.free() && (p.kind !== "reprise" && p.kind !== "choix" || this.host.category() === "code");
  }

  private valid(p: Pending, now: number): boolean {
    const today = dayKey(now) === p.day;
    // until noon (spec §5.8); a first opening after noon held by a video keeps a short grace
    if (p.kind === "bonjour") return today && (greetingStillValid(p.day, now) || (!greetingStillValid(p.day, p.since) && now - p.since < PENDING_MS));
    if (p.kind === "reprise") return today;
    return now - p.since < PENDING_MS;
  }

  /** Runs what waits and can start now (end of a video, back to rest); cheap and idempotent. */
  resume(): void {
    this.resumeRoutines();
    const now = this.host.now();
    for (const p of [...this.pending.values()]) {
      if (!this.valid(p, now)) this.pending.delete(p.kind);
      else if (this.startable(p)) {
        this.pending.delete(p.kind);
        this.start(p);
      }
    }
  }

  private start(p: Pending): void {
    const now = this.host.now();
    if (p.kind === "bonjour") {
      if (this.data.stamps.bonjour === p.day) return;
      this.stamp({ bonjour: p.day, rebonjour: now }); // R7: no « rebonjour » right after the morning greeting
    } else if (p.kind === "rebonjour") this.stamp({ rebonjour: now });
    else if (p.kind === "nuit") this.stamp({ nuit: now });
    else if (p.kind === "soir") this.stamp({ soir: p.day });
    else if (p.kind === "reprise" && p.dir) this.stamp({ reprise: { ...this.data.stamps.reprise, [p.dir]: p.day } });
    else if (p.kind === "choix") {
      this.chooseDay = p.day;
      this.askProject();
      return;
    }
    if (p.kind === "nuit") return this.host.tell(this.local("nuit", now));
    this.running.add(p.kind);
    void this.compose(p, now).catch(() => null).then((line) => {
      this.running.delete(p.kind);
      if (!line) return;
      this.host.tell(line);
      if (p.kind === "bonjour") {
        this.questionDay = p.day;
        this.reviewDay = p.day;
      }
    });
  }

  /** The ritual's text: Claude for the skills (D7), the local phrase otherwise or when Claude fails. */
  private async compose(p: Pending, now: number): Promise<Line | null> {
    const has = (a: Ability) => this.has(a);
    if (p.kind === "bonjour") {
      const level = has("matin-soir") ? "aube" : has("bonjour-matin") ? "aurore" : null;
      if (!level) return this.local("bonjour", now);
      const prefs = this.data.prefs;
      const ville = prefs.meteo === true ? prefs.ville : null;
      const sujets = prefs.actus ?? [];
      const info = ville !== null || sujets.length ? await this.ports.search({ ville, sujets }).catch(() => null) : null;
      const line = await this.written({ ...this.input(level), info });
      if (line) this.update((d) => ({ ...d, bonjours: [...d.bonjours, line.fr].slice(-RECENT_GREETINGS) }));
      return line ?? this.local("bonjour", now);
    }
    if (p.kind === "rebonjour") return (await this.written(this.input("rebonjour"))) ?? this.local("rebonjour", now);
    if (p.kind === "soir") {
      const prefs = this.data.prefs;
      const ville = prefs.meteoSoir === true ? prefs.ville : null;
      const info = ville !== null ? await this.ports.search({ ville, sujets: [] }).catch(() => null) : null;
      return (await this.written({ ...this.input("soir"), info })) ?? { jp: "一日が終わりに近づいています。", fr: t("ritual.soir.1") };
    }
    if (p.kind === "reprise" && p.dir) return this.resumeLine(p.dir, true);
    return null;
  }

  /** No Claude call for a line that would not be shown now: the local phrase waits with the announcements instead. */
  private async written(i: RitualInput): Promise<Line | null> {
    if (this.host.silent()) return null;
    return this.ports.write(i).catch(() => null);
  }

  private input(kind: RitualInput["kind"]): RitualInput {
    const taches = Object.entries(this.data.taches).slice(-PROJECTS_IN_PROMPT).flatMap(([dir, p]) => {
      const projet = projectName(dir);
      const open = openTasks({ fichier: [], dictees: p.dictees, todo: [] }, p.rayees).slice(0, TASKS_IN_PROMPT);
      return projet && open.length && !this.excluded(dir) ? [{ projet, taches: clean(open.map((x) => x.texte)) }] : [];
    });
    return { kind, hier: clean(this.host.yesterday()), taches, habitudes: clean(this.host.habits()), recents: [...this.data.bonjours],
      info: null, ton: this.host.tone(), nom: this.host.name()?.name ?? null };
  }

  /** A local phrase, a different one each day; the name only in the subtitle unless the user gave its reading. */
  private local(kind: "bonjour" | "rebonjour" | "nuit", now: number): Line {
    const n = this.host.name();
    const index = Math.floor(new Date(now).setHours(12, 0, 0, 0) / 86_400_000);
    const line = greetingLine(kind, index, kind === "bonjour" ? n?.name ?? "" : "");
    if (kind !== "bonjour" || !n) return line;
    return { ...line, jp: `${n.reading ? `${n.reading}。` : ""}${line.jp.slice(n.name.length + 1)}` };
  }

  // ── routines (Maître du temps) ───────────────────────────────────────────────────────────────

  /** A due routine starts once the Sage is free, like a ritual: held by a video, dropped after PENDING_MS. */
  private resumeRoutines(): void {
    const now = this.host.now();
    for (const [id, since] of [...this.routinesDue]) {
      if (!this.has("routines") || now - since >= PENDING_MS) this.routinesDue.delete(id);
      else if (this.host.free()) {
        this.routinesDue.delete(id);
        this.startRoutine(id, now);
      }
    }
  }

  /** Its run is saved at once (never twice in a minute); Analyse unless it may edit and the user says « oui » this time. */
  private startRoutine(id: string, now: number): void {
    const r = this.data.planifiees.find((x) => x.id === id);
    if (!r) return;
    const derniere = new Date(now).toISOString();
    this.update((d) => ({ ...d, planifiees: d.planifiees.map((x) => (x.id === id ? { ...x, derniere } : x)) }));
    if (!r.execution) return this.host.run({ command: r.commande, mode: "analyse" });
    this.execAsked = r.commande;
    // The only per-run consent to Exécution names what will run; the command is already clean, no angle bracket reaches the screen.
    this.host.ask("routine-exec", routineLine("execAsk", { commande: r.commande.replace(/[<>]/g, "") }));
  }

  /** « oui » / « non » to a routine question (voice or click). */
  answerRoutine(key: RoutineQuestion, ok: boolean): void {
    if (key === "routine-exec") {
      const command = this.execAsked;
      this.execAsked = null;
      if (command !== null) this.host.run({ command, mode: ok ? "execution" : "analyse" });
      return;
    }
    const p = this.proposal;
    this.proposal = null;
    if (!p) return;
    if (!ok) return this.host.answer(routineLine("notSaved"));
    const list = addSchedule(this.data.planifiees, p, new Date(this.host.now()));
    if (list === "plein") return this.host.answer(routineLine("full", { max: SCHEDULES_MAX }));
    if (this.update((d) => ({ ...d, planifiees: list }))) this.host.answer(routineLine("saved"));
  }

  /** The question closed without an answer (Escape, timeout): nothing is saved; a routine asked for Exécution runs in Analyse. */
  dropRoutine(key: RoutineQuestion): void {
    if (key === "routine-save") this.proposal = null;
    else this.answerRoutine("routine-exec", false);
  }

  /** The routine question still waiting for its answer. */
  routineAsked(key: RoutineQuestion): boolean {
    return key === "routine-save" ? this.proposal !== null : this.execAsked !== null;
  }

  private routineCommand(c: RoutineCommand): boolean {
    const list = this.data.planifiees;
    if (c.kind === "planifie") {
      if (c.routine === null) this.host.answer(routineLine("unclear"));
      else if (list.length >= SCHEDULES_MAX) this.host.answer(routineLine("full", { max: SCHEDULES_MAX }));
      else {
        this.proposal = c.routine;
        this.host.ask("routine-save", routineLine("confirm", { when: routineWhen(c.routine), commande: c.routine.commande }));
      }
      return true;
    }
    if (c.kind === "listeRoutines") {
      const items = list.map((r, i) => t(r.execution ? "ritual.routine.itemEdits" : "ritual.routine.item", { n: i + 1, when: routineWhen(r), commande: r.commande }));
      this.host.answer(items.length ? routineLine("list", { count: items.length, items: items.join(" ; ") }) : routineLine("empty"));
      return true;
    }
    const found = findSchedule(list, c.ref);
    if (!found) this.host.answer(routineLine("unknown"));
    else if (c.kind === "supprimeRoutine") {
      if (this.update((d) => ({ ...d, planifiees: removeSchedule(d.planifiees, found.id) })))
        this.host.answer(routineLine("removed", { commande: found.commande }));
    } else {
      if (this.update((d) => ({ ...d, planifiees: d.planifiees.map((x) => (x.id === found.id ? { ...x, execution: c.on } : x)) })))
        this.host.answer(routineLine(c.on ? "execOn" : "execOff", { commande: found.commande }));
    }
    return true;
  }

  // ── habit questions ─────────────────────────────────────────────────────────────────────────

  /** The question to ask now (after a greeting, never over a video or a game, one a day, only for an owned skill), stamped; or null. */
  dueQuestion(): HabitQuestion | null {
    const now = this.host.now();
    const day = dayKey(now);
    const c = this.host.category();
    if (this.questionDay === null) {
      if (c !== "video" && c !== "jeu" && this.freeAnswer !== day) this.offerReview(day);
      return null;
    }
    if (this.questionDay !== day) { this.questionDay = null; return null; } // the day passed: tomorrow's greeting asks
    if (c === "video" || c === "jeu") return null;
    this.questionDay = null;
    let activity: number[] = [];
    try { activity = this.ports.activity(); } catch { /* no habits */ }
    // R11: only what a skill owned will use — weather and news feed Aurore / Aube et crépuscule, the evening review the latter
    const morning = this.has("bonjour-matin") || this.has("matin-soir");
    const useless: HabitQuestion[] = [...(morning ? [] : ["meteo", "actus"] as const), ...(this.has("matin-soir") ? [] : ["soir"] as const)];
    const q = nextQuestion([...this.data.asked, ...useless], dayHabits(activity, now), this.data.stamps, now);
    if (q) this.stamp({ question: day });
    else if (this.freeAnswer !== day) this.offerReview(day);
    return q;
  }

  private offerReview(day: string): void {
    if (this.reviewDay === null) return;
    const due = this.reviewDay === day;
    this.reviewDay = null;
    if (due) this.host.learnReview?.();
  }

  /** « oui » / « non » to a habit question (voice or click). */
  answer(q: HabitQuestion, ok: boolean): void {
    const asked = (d: RitualData): HabitQuestion[] => (d.asked.includes(q) ? d.asked : [...d.asked, q]);
    if (this.update((d) => ({ ...d, asked: asked(d), prefs: this.preference(d.prefs, q, ok) })))
      this.host.answer(ok ? this.followUp(q) : preferenceLine("saved"));
  }

  private preference(p: RitualData["prefs"], q: HabitQuestion, on: boolean): RitualData["prefs"] {
    if (q === "meteo") return { ...p, meteo: on, ...(on ? {} : { meteoSoir: false }) };
    if (q === "actus") return { ...p, actus: on ? p.actus ?? [] : null };
    return { ...p, soir: on };
  }

  /** After a « oui »: the city or the topics are asked when still missing. */
  private followUp(q: HabitQuestion): Line {
    const prefs = this.data.prefs;
    this.freeAnswer = dayKey(this.host.now());
    if (q === "meteo" && prefs.ville === null) return askLine("city");
    if (q === "actus" && !prefs.actus?.length) return askLine("topics");
    this.freeAnswer = null;
    return preferenceLine("saved");
  }

  /** « Tout oublier »: preferences, tasks and stamps are emptied (a locked file keeps its bytes, the store skips the save). */
  forgetAll(): boolean {
    this.pending.clear();
    this.questionDay = null;
    this.reviewDay = null;
    this.freeAnswer = null;
    this.choices = [];
    this.proposal = null;
    this.execAsked = null;
    this.routinesDue.clear();
    this.loaded = structuredClone(EMPTY_RITUALS);
    try {
      if (this.ports.store.forget) return this.ports.store.forget();
      this.ports.store.save(this.loaded);
    } catch { return false; }
    return true;
  }

  /** The folders of the « projets » page right now (D6): the only ones that can be opened. */
  offered(): string[] {
    return [...this.choices, ...(this.opening === null ? [] : [this.opening])];
  }

  // ── projects ────────────────────────────────────────────────────────────────────────────────

  private recentDirs(): string[] {
    let summaries: [string, { maj: string }][] = [];
    let beats: string[] = [];
    try { summaries = Object.entries(this.host.summaries()); } catch { /* none */ }
    try { beats = this.host.beatDirs(); } catch { /* none */ }
    const ordered = [...summaries.sort((a, b) => String(b[1].maj).localeCompare(String(a[1].maj))).map(([dir]) => dir), ...beats];
    const exclus = new Set(this.settings().exclus);
    return [...new Set(ordered)].filter((dir) => dir.startsWith("/") && !exclus.has(dir) && projectName(dir) !== null)
      .slice(0, RECENT_PROJECTS);
  }

  private askProject(): void {
    const dirs = this.recentDirs();
    if (!dirs.length) return;
    this.choices = dirs;
    this.host.showProjects();
  }

  /** Names on the « projets » page, in the order of its keys. */
  projectNames(): string[] {
    return this.choices.map((dir) => projectName(dir) ?? "");
  }

  /** Only a folder of the list shown can be opened. */
  pickProject(index: number): void {
    const dir = this.choices[index];
    this.choices = [];
    if (dir === undefined || this.excluded(dir)) return;
    this.opening = dir;
    try { this.ports.openProject(dir, this.editor); } finally { this.opening = null; }
  }

  /** A fresh snapshot at most once per PROJECT_CHECK_MS: the commits strike tasks (announced), the rest stays open. */
  private async check(dir: string): Promise<{ open: Task[]; struck: Task[] }> {
    const now = this.host.now();
    const cached = this.snaps.get(dir);
    let fresh = false;
    if (!cached || now - cached.at >= PROJECT_CHECK_MS) {
      const flight = this.inflight.get(dir);
      if (flight) await flight;
      else {
        const run = (async () => {
          let snap: ProjectSnapshot | null = null;
          try { snap = await this.ports.snapshot(dir); } catch { /* degraded: dictated tasks only */ }
          this.snaps.set(dir, { at: now, snap, tasks: [] });
        })();
        this.inflight.set(dir, run);
        try { await run; } finally { this.inflight.delete(dir); }
        fresh = true; // only the check that took the snapshot strikes from its commits
      }
    }
    const entry = this.snaps.get(dir) ?? { at: now, snap: null, tasks: [] };
    const p = this.data.taches[dir] ?? EMPTY_TASKS;
    const sources = { fichier: entry.snap?.fichier ?? [], dictees: p.dictees, todo: entry.snap?.todo ?? [] };
    entry.tasks = [...sources.fichier, ...sources.dictees, ...sources.todo];
    const open = openTasks(sources, p.rayees);
    if (!fresh || !entry.snap?.commits.length) return { open, struck: [] };
    const strikes = strikesFrom(open, entry.snap.commits, new Set(p.refusees), new Date(now).toISOString());
    if (!strikes.length) return { open, struck: [] };
    this.updateTasks(dir, (t) => ({ ...t, rayees: [...t.rayees, ...strikes] }));
    const ids = new Set(strikes.map((s) => s.id));
    return { open: open.filter((x) => !ids.has(x.id)), struck: open.filter((x) => ids.has(x.id)) };
  }

  private updateTasks(dir: string, change: (t: ProjectTasks) => ProjectTasks): boolean {
    return this.update((d) => ({ ...d, taches: { ...d.taches, [dir]: change(d.taches[dir] ?? EMPTY_TASKS) } }));
  }

  private struckLines(struck: Task[]): Line[] {
    return clean(struck.map((x) => x.texte)).map((task) => taskLine("struck", { task }));
  }

  /** Where the user was: summary kept in memory, git state, next task; Claude with Ley Lines, the local template otherwise. */
  private async resumeLine(dir: string, detailed: boolean): Promise<Line> {
    const { open, struck } = await this.check(dir);
    const nom = projectName(dir) ?? "";
    let resume: string | null = null;
    try { resume = cleanTitle(this.host.summaries()[dir]?.resume); } catch { /* none */ }
    const git = this.snaps.get(dir)?.snap?.git ?? null;
    const last = git?.dernier ? cleanTaskText(git.dernier.sujet) : null;
    const gitLine = git && git.modifies !== null && last ? repriseLine("git", { count: git.modifies, last }) : null;
    const next = nextTask(open);
    const suivante = next ? cleanTaskText(next.texte) : null;
    const local = [repriseLine("simple", { project: nom, resume: resume ?? "" }), ...(gitLine ? [gitLine] : []),
      suivante ? repriseLine("next", { task: suivante }) : repriseLine("none")];
    const written = detailed ? await this.written({ ...this.input("reprise"),
      projet: { nom, resume, git: gitLine?.fr ?? last, suivante } }) : null;
    return joinLines([...this.struckLines(struck), ...(written ? [written] : local)]);
  }

  // ── phrases ─────────────────────────────────────────────────────────────────────────────────

  /** A ritual phrase; false: not one after all (an unknown « X est fait »), the orchestrator sends it to Claude. */
  async command(c: RitualCommand): Promise<boolean> {
    if (c.kind === "ville" || c.kind === "actus") this.freeAnswer = null;
    if (isRoutineCommand(c)) return this.has("routines") && this.routineCommand(c); // without Maître du temps: an ordinary request
    switch (c.kind) {
      case "ville": {
        const ville = cleanCity(c.texte);
        if (ville === null) return false; // not a city after all: an ordinary request for the brain
        if (this.update((d) => ({ ...d, prefs: { ...d.prefs, ville } })))
          this.host.answer({ jp: "了解しました。", fr: t("ritual.city.saved", { city: ville }) });
        return true;
      }
      case "actus": {
        const sujets = [...new Set(c.sujets.map(cleanTopic).filter((s): s is string => s !== null))].slice(0, TOPICS_MAX);
        if (!sujets.length) this.host.answer({ jp: "話題が分かりませんでした。", fr: t("ritual.topics.unclear") });
        else {
          if (this.update((d) => ({ ...d, prefs: { ...d.prefs, actus: sujets }, asked: d.asked.includes("actus") ? d.asked : [...d.asked, "actus"] })))
            this.host.answer(preferenceLine("saved"));
        }
        return true;
      }
      case "arrete":
      case "active": {
        const on = c.kind === "active";
        const q = c.quoi;
        const saved = this.update((d) => ({ ...d, prefs: q === "meteo" && c.kind === "active" && c.moment
          ? { ...d.prefs, [c.moment === "matin" ? "meteo" : "meteoSoir"]: on }
          : this.preference(d.prefs, q, on), asked: d.asked.includes(q) ? d.asked : [...d.asked, q] }));
        if (saved) this.host.answer(on ? this.followUp(q) : preferenceLine("stopped", q));
        return true;
      }
    }
    const dir = this.current?.project ?? null;
    if (dir === null) {
      if (c.kind === "tacheFaite") return false; // « c'est fait » / « X est fait » with no project: an ordinary request
      this.host.answer(projectLine("noProject"));
      return true;
    }
    if (c.kind === "ajouteTache") return this.addTask(dir, c.texte);
    if (c.kind === "ouJenEtais") {
      this.host.answer(await this.resumeLine(dir, this.has("reprise-projet")));
      return true;
    }
    if (c.kind === "pasFinie") return this.unstrike(dir);
    const { open, struck } = await this.check(dir);
    const before = this.struckLines(struck);
    if (c.kind === "listeTaches") {
      const tasks = clean(open.map((x) => x.texte));
      const line = tasks.length ? taskLine("list", { count: tasks.length, tasks: tasks.slice(0, TASKS_LISTED).join(" ; ") }) : taskLine("empty");
      this.host.answer(joinLines([...before, line]));
      return true;
    }
    const wanted = c.texte === null ? null : norm(c.texte);
    const found = wanted === null ? nextTask(open)
      : open.find((x) => norm(x.texte) === wanted) ?? (wanted.length >= 4 ? open.find((x) => norm(x.texte).includes(wanted)) : undefined);
    if (!found) {
      if (c.kind === "tacheFaite" && c.texte !== null) { // « X est fait » is broad: not a task, an ordinary request
        if (before.length) this.host.tell(joinLines(before));
        return false;
      }
      this.host.answer(joinLines([...before, taskLine(c.kind === "tacheFaite" ? "empty" : "unknown")]));
      return true;
    }
    const task = cleanTaskText(found.texte) ?? "";
    let saved = true;
    if (c.kind === "supprimeTache" && found.source === "dictee") {
      saved = this.updateTasks(dir, (p) => ({ ...p, dictees: p.dictees.filter((x) => x.id !== found.id) }));
    } else { // a file or TODO task is never edited in the project: it is struck in the Sage's memory
      saved = this.updateTasks(dir, (p) => ({ ...p, rayees: [...p.rayees, { id: found.id, commit: MANUAL, at: new Date(this.host.now()).toISOString(), auto: false }] }));
    }
    if (saved) this.host.answer(joinLines([...before, taskLine(c.kind === "supprimeTache" ? "removed" : "done", { task })]));
    return true;
  }

  private addTask(dir: string, texte: string): boolean {
    const task = cleanTaskText(texte);
    if (task === null) return false;
    const p = this.data.taches[dir] ?? EMPTY_TASKS;
    if (p.dictees.length >= TASKS_PER_SOURCE) {
      this.host.answer({ jp: "タスクの上限に達しました。", fr: t("ritual.task.full", { max: TASKS_PER_SOURCE }) });
      return true;
    }
    const id = norm(task);
    const already = p.dictees.some((x) => x.id === id);
    if (already) this.host.answer(taskLine("added", { task }));
    else if (this.updateTasks(dir, (x) => ({ ...x, dictees: [...x.dictees, { id, texte: task, source: "dictee" }] })))
      this.host.answer(taskLine("added", { task }));
    return true;
  }

  /** « non, elle n'est pas finie »: the latest strike comes back; an automatic one is never struck again by that commit. */
  private unstrike(dir: string): boolean {
    const p = this.data.taches[dir] ?? EMPTY_TASKS;
    const last = p.rayees.at(-1);
    if (!last) {
      this.host.answer(taskLine("unknown"));
      return true;
    }
    if (!this.updateTasks(dir, (x) => ({ ...x, rayees: x.rayees.filter((s) => s !== last && !(s.id === last.id && s.commit === last.commit)),
      refusees: last.auto ? [...new Set([...x.refusees, `${last.id}|${last.commit}`])] : x.refusees }))) return true;
    const known = this.snaps.get(dir)?.tasks.find((x) => x.id === last.id);
    this.host.answer(taskLine("unstruck", { task: cleanTaskText(known?.texte ?? last.id) ?? "" }));
    return true;
  }
}
