import { t } from "./i18n.js";
import type { WorkData } from "./work.js";
import { timeSummary } from "./workTime.js";
import { observeBeats } from "./beatSignals.js";
import { codeInput, updateLevels, nextCodeNaming, createCodeSkill, evolveCodeSkill, fuseCodeSkill, fusionPartner } from "./languageSkills.js";
import type { Mode } from "../brain/policy.js";
import type { TaskOutcome } from "../brain/events.js";
import { type Gain, type GrowthData, count, record, codePoints } from "./growth.js";
import { acceptNaming, createEmergent, evolveEmergent, fuseEmergents, nextNaming, observeTask } from "./emergent.js";
import type { Acquisition } from "./obtention.js";
import { isNetworkFailure } from "./retry.js";
import type { CounterKey, ToolUse } from "./skillTypes.js";
import type { Input } from "./types.js";

/** A task that ends after the app has run this long counts one long session (Résistance à la fatigue), once per launch. */
export const WORK_GRACE_MS = 2 * 60_000;
export const WORK_CHECK_MS = 10 * 60_000;

export const LONG_SESSION_MS = 2 * 60 * 60_000;

/** Growth bookkeeping must never stop a brain event or an answer from going through. */
export function safely(work: () => void): void {
  try {
    work();
  } catch {
    // malformed progression data: the Sage keeps working, nothing is earned
  }
}

/** What the tracker needs from the orchestrator, which keeps the progression data, the announcements and the journal. */
export interface GrowthHost {
  /** settings.json objectif; none → nothing is counted. */
  readonly growth: { readonly objectif: number } | undefined;
  /** Names an emergent skill (isolated Claude call); none → local name. */
  readonly nameSkill: ((req: { lignes: string[]; consigne: string }) => Promise<unknown>) | undefined;
  work(): WorkData | null;
  now(): number;
  data(): GrowthData | null;
  /** Keeps and saves new data (a failed save is announced once, never thrown). */
  keep(d: GrowthData): void;
  /** What a gain brought, after it was kept: facts changed (the Mémoire window) and skills to announce at rest. */
  earned(unlocked: Acquisition[], facts: boolean): void;
  /** A phrase already said to open a shortcut is never an emergent phrase. */
  phraseTaken(k: string): boolean;
  /** A naming queued a new skill: played now if the Sage is at rest. */
  named(): void;
}

/** The end of a user's task, as far as growth is concerned. */
export interface TaskEnd {
  event: TaskOutcome;
  success: boolean;
  mode: Mode | null;
  command: string;
  files: string[];
  projet: string | undefined;
  attempts: number;
  netRetries: number;
  longue: boolean;
  testsFailed: boolean;
  firstFailure: string | null;
}

/** Counters, skills and namings earned by using the Sage (spec compétences §3, §5); it never speaks nor dispatches. */
export class GrowthTracker {
  /** Tool calls of the task in progress, every attempt (counters by tool, emergent signatures). */
  private taskTools: ToolUse[] = [];
  /** The request came after the keyboard shortcut rather than the wake word. */
  private keyboard = false;
  /** Network failures of user tasks, counted as overcome at the next success. */
  private networkFailures = 0;
  private readonly startedAt: number;
  private longSession = false;
  /** A naming call to Claude is in progress (one at a time). */
  private naming = false;
  private lastWorkCheck = -Infinity;
  private taskRunning = false;
  private workObservedAt = -Infinity;
  private observedWork: WorkData | null = null;
  private observedGrowth: GrowthData | null = null;

  constructor(private readonly host: GrowthHost) {
    this.startedAt = host.now();
  }

  apply(gain: Gain): void {
    const before = this.host.data();
    if (gain.data === before) return; // nothing earned: no rewrite of the file
    const facts = gain.data.preferences !== before?.preferences;
    this.host.keep(gain.data);
    this.host.earned(gain.unlocked, facts);
  }

  /** One more of a counter (spec compétences §3): the catalogue is checked at once, the announcement waits for rest. */
  bump(key: CounterKey, n = 1): void {
    const g = this.host.growth, d = this.host.data();
    if (!g || !d || n <= 0) return;
    safely(() => this.apply(count(d, key, n, g.objectif, new Date(this.host.now()).toISOString())));
  }

  /** The wake word or the keyboard shortcut: which one the next request came after. */
  input(input: Input): void {
    if (input.type === "hotkey") this.keyboard = true;
    else if (input.type === "heard" && input.heard.wake) this.keyboard = false;
  }

  /** A task starts (an improvement too: its tools are not kept past it); only a user's heard request is counted. */
  startTask(mine: boolean, heard: boolean, continued: boolean): void {
    this.taskRunning = true;
    this.taskTools = [];
    if (mine && heard) this.bump(this.keyboard ? "demandesClavier" : "demandesVoix");
    if (mine && continued) this.bump("dialogues");
  }

  tool(t: ToolUse): void {
    this.taskTools.push(t);
  }

  /** End of a user's task (never an improvement): counters, network failures, long session, emergent observation. */
  finishTask(t: TaskEnd): void {
    this.taskRunning = false;
    const g = this.host.growth, data = this.host.data();
    if (!g || !data) return;
    const { event, success } = t;
    if (t.mode) {
      const mode = t.mode;
      safely(() => this.apply(record(data, { type: "task", mode, success, files: t.files, tools: this.taskTools,
        at: new Date(this.host.now()), ...(t.projet ? { projet: t.projet } : {}), attempts: t.attempts, testsRepares: t.testsFailed },
        g.objectif, new Date(this.host.now()).toISOString())));
    }
    if (success && event.type === "done" && event.summary.jp.startsWith("告。")) this.bump("notices"); // a report card; never a failure
    if (!success && event.type !== "stopped") {
      this.bump("echecs");
      if (event.type === "failed" && isNetworkFailure(event.reason)) this.networkFailures++;
    }
    if (success && this.networkFailures + t.netRetries) { // earlier tasks that failed on the network + cuts retried inside this one
      this.bump("echecsReseau", this.networkFailures + t.netRetries);
      this.networkFailures = 0;
    }
    if (t.longue) this.bump("delais");
    if (!this.longSession && this.host.now() - this.startedAt >= LONG_SESSION_MS) {
      this.longSession = true;
      this.bump("sessionsLongues");
    }
    if (success && t.projet !== undefined) { // emergent skills learn from successful user tasks of a project only (« même projet »)
      const before = this.host.data();
      const observation = { projet: t.projet, commande: t.command, tools: this.taskTools, at: new Date(this.host.now()), echecAvant: t.firstFailure };
      safely(() => this.host.keep(observeTask(before!, observation)));
    }
    if (success) {
      this.observeWork(false, true);
      safely(() => this.nameNext()); // hand-edited data must never keep the brain event from going through
    }
  }

  /** Ends an improvement without counting it as the user's work. */
  endTask(): void { this.taskRunning = false; }

  observeWork(atRest: boolean, force = false): boolean {
    const work = this.host.work(), g = this.host.growth;
    if (!work || !g || !this.host.data()) return false;
    const at = this.host.now();
    const namingDue = atRest && !this.taskRunning && at - this.startedAt >= WORK_GRACE_MS && at - this.lastWorkCheck >= WORK_CHECK_MS;
    // Accepted beats can arrive every ten seconds. Batch them for at most a minute;
    // task completion, restored totals, dependency and progression changes bypass it.
    const recentlyObserved = !force && at >= this.workObservedAt && at - this.workObservedAt < 60_000
      && this.observedWork !== null
      && Object.keys(this.observedWork.anciens).length === Object.keys(work.anciens).length
      && Object.keys(work.anciens).every(day => this.observedWork!.anciens[day] === work.anciens[day])
      && this.observedWork?.dependances === work.dependances
      && this.observedGrowth === this.host.data();
    if (recentlyObserved && !namingDue) return false;
    safely(() => {
      const now = new Date(at);
      if (!recentlyObserved) {
        const summary = timeSummary(work.anciens, work.battements, now, work.dependances);
        this.apply(codePoints(this.host.data()!, summary.total, g.objectif, now.toISOString()));
        const current = this.host.data()!;
        const levels = updateLevels(current, codeInput(work, now));
        const observed = observeBeats(levels, work.battements, now);
        // Empty/repeated editor sessions should not rewrite an unchanged progression.
        if (JSON.stringify(observed) !== JSON.stringify(current)) this.host.keep(observed);
        this.workObservedAt = at;
        this.observedWork = work;
        this.observedGrowth = this.host.data();
      }
      if (!namingDue) return;
      this.lastWorkCheck = at;
      this.nameNext();
    });
    return true;
  }

  /** One naming at a time (spec compétences §5): a new emergent skill (one a day), an evolution or a fusion. */
  private nameNext(): void {
    const d = this.host.data();
    if (this.naming || this.taskRunning || !this.host.growth || !d) return;
    const now = new Date(this.host.now()), work = this.host.work();
    const req = nextNaming(d, now) ?? (work ? nextCodeNaming(d, codeInput(work, now), now) : null);
    if (!req) return;
    this.naming = true;
    const asked = this.host.nameSkill ? this.host.nameSkill(req).catch(() => null) : Promise.resolve(null);
    void asked.then((raw) => {
      const cur = this.host.data();
      if (!cur) { this.naming = false; return; }
      let made = false;
      safely(() => {
        const naming = acceptNaming(raw), at = new Date(this.host.now());
        const taken = (k: string) => this.host.phraseTaken(k);
        const r = req.kind === "nouvelle" ? createEmergent(cur, req.key, naming, taken, at)
          : req.kind === "evolution" ? evolveEmergent(cur, req.id, naming, at)
          : req.kind === "fusion" ? fuseEmergents(cur, req.ids, naming, taken, at)
          : req.kind === "code-creation" ? (this.host.work() ? createCodeSkill(cur, req, naming, codeInput(this.host.work()!, at), at) : null)
          : req.kind === "code-evolution" ? evolveCodeSkill(cur, req.id, naming, at)
          : (() => {
            const w = this.host.work(), lang = cur.langages.find(s => s.id === req.id);
            return w && lang && fusionPartner(cur, codeInput(w, at), lang, at) === req.partenaire
              ? fuseCodeSkill(cur, req.id, req.partenaire, naming, at) : null;
          })();
        if (r) {
          this.apply({ data: r.data, unlocked: [r.acquisition] });
          made = true;
        }
      });
      this.naming = false;
      if (!made) return;
      this.host.named(); // otherwise it waits for rest like any announcement
      this.nameNext(); // an evolution or a fusion may follow
    }).catch(() => {
      this.naming = false;
      console.error(t("growth.trackerNamingFailed"));
    });
  }
}
