import type { Mode } from "../brain/policy.js";
import type { TaskOutcome } from "../brain/events.js";
import { type Gain, type GrowthData, count, record } from "./growth.js";
import { type NamingRequest, acceptNaming, createEmergent, evolveEmergent, fuseEmergents, nextNaming, observeTask } from "./emergent.js";
import type { Acquisition } from "./obtention.js";
import { isNetworkFailure } from "./retry.js";
import type { CounterKey, ToolUse } from "./skillTypes.js";
import type { Input } from "./types.js";

/** A task that ends after the app has run this long counts one long session (Résistance à la fatigue), once per launch. */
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
  readonly nameSkill: ((req: NamingRequest) => Promise<unknown>) | undefined;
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
    this.taskTools = [];
    if (mine && heard) this.bump(this.keyboard ? "demandesClavier" : "demandesVoix");
    if (mine && continued) this.bump("dialogues");
  }

  tool(t: ToolUse): void {
    this.taskTools.push(t);
  }

  /** End of a user's task (never an improvement): counters, network failures, long session, emergent observation. */
  finishTask(t: TaskEnd): void {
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
      safely(() => this.nameNext()); // hand-edited data must never keep the brain event from going through
    }
  }

  /** One naming at a time (spec compétences §5): a new emergent skill (one a day), an evolution or a fusion. */
  private nameNext(): void {
    const d = this.host.data();
    if (this.naming || !this.host.growth || !d) return;
    const req = nextNaming(d, new Date(this.host.now()));
    if (!req) return;
    this.naming = true;
    const asked = this.host.nameSkill ? this.host.nameSkill(req).catch(() => null) : Promise.resolve(null);
    void asked.then((raw) => {
      this.naming = false;
      const cur = this.host.data();
      if (!cur) return;
      let made = false;
      safely(() => {
        const naming = acceptNaming(raw), at = new Date(this.host.now());
        const taken = (k: string) => this.host.phraseTaken(k);
        const r = req.kind === "nouvelle" ? createEmergent(cur, req.key, naming, taken, at)
          : req.kind === "evolution" ? evolveEmergent(cur, req.id, naming, at)
          : fuseEmergents(cur, req.ids, naming, taken, at);
        if (r) {
          this.apply({ data: r.data, unlocked: [r.acquisition] });
          made = true;
        }
      });
      if (!made) return;
      this.host.named(); // otherwise it waits for rest like any announcement
      this.nameNext(); // an evolution or a fusion may follow
    });
  }
}
