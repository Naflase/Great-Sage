import type { Confirmer } from "../brain/confirm.js";
import type { BrainEvent } from "../brain/events.js";
import { type Gain, type GrowthData, addShortcut, forget, growthView, learn, record } from "./growth.js";
import {
  ALREADY_KNOWN, EVOLUTION_LINE, MEMORISED, NOTHING_TO_FORGET, SITE_NOT_ADDED, appAddedLine, appNotFoundLine,
  corruptLine, forgotLine, knowledgeLine, progressLine, siteAddedLine, siteNotFoundLine, skillLine,
} from "./growthLines.js";
import type { Line } from "./lines.js";
import type { GrowthCommand } from "./memory.js";
import { INITIAL, reduce, toView } from "./state.js";
import type { Celebration, Effect, Input, Phase, SageState, View } from "./types.js";

export interface VoicePort {
  speak(id: string, text: string): Promise<{ path: string; duration: number } | null>;
  setListening(on: boolean): void;
  readonly online: boolean;
  /** The service is up and its microphone started (spec §7: otherwise the mini core is crossed out). */
  readonly micOnline: boolean;
}

export interface UiPort {
  render(view: View): void;
  /** Play `audioPath` (or only show the subtitle for `ms` when null), then call Orchestrator.speechDone(id). */
  play(id: string, audioPath: string | null, ms: number): void;
  readonly canConfirm: boolean;
}

export interface BrainPort {
  run(command: string, confirmer: Confirmer, onEvent: (e: BrainEvent) => void, preferences?: string[]): { stop(): void };
}

export interface GrowthPort {
  load(): GrowthData;
  save(d: GrowthData): void;
  readonly objectif: number;
  /** Set when data/croissance.json was unreadable and put aside. */
  readonly warning: string | null;
  /** Proper name of an installed app, or null. */
  findApp(name: string): string | null;
  lookupSite(name: string): Promise<string | null>;
}

export interface OrchestratorOptions {
  listenTimeoutMs: number;
  onPhase?: (phase: Phase) => void;
  /** Quick commands ("lance YouTube") and how to open their target. */
  shortcuts?: Record<string, string>;
  open?: (target: string) => void;
  growth?: GrowthPort;
  onEvolved?: () => void;
}

/** Executes the effects of the pure state machine against the voice service, the screen and the brain. */
export class Orchestrator {
  private state: SageState = INITIAL;
  private subtitle: Line | null = null;
  private task: { stop(): void } | null = null;
  private pending = new Map<string, (ok: boolean) => void>();
  private listenTimer: ReturnType<typeof setTimeout> | undefined;
  private lastSayId: string | null = null;
  private growthData: GrowthData | null = null;
  private announcements: Array<{ line: Line; celebration: Celebration | null }> = [];
  private taskFiles: string[] = [];
  private pendingSites = new Map<string, { name: string; url: string }>();

  constructor(private readonly voice: VoicePort, private readonly ui: UiPort, private readonly brain: BrainPort,
    private readonly opts: OrchestratorOptions) {
    if (opts.growth) {
      this.growthData = opts.growth.load();
      if (opts.growth.warning) this.announcements.push({ line: corruptLine(opts.growth.warning), celebration: null });
    }
  }

  get evolved(): boolean {
    return this.growthData?.evolution != null;
  }

  /** Voice shortcuts first, settings.json wins on the same name. */
  private get shortcuts(): Record<string, string> {
    return { ...(this.growthData?.raccourcis ?? {}), ...(this.opts.shortcuts ?? {}) };
  }

  private get growthViewNow() {
    return this.growthData && this.opts.growth ? growthView(this.growthData, this.opts.growth.objectif) : null;
  }

  /** Plays queued announcements (skills, evolution, warnings) one by one, only while the Sage is at rest. */
  flushAnnouncements(): void {
    if (this.state.phase !== "veille") return;
    const next = this.announcements.shift();
    if (next) this.dispatch({ type: "announce", line: next.line, celebration: next.celebration });
  }

  /** Menu entry "Croissance". */
  showGrowth(): void {
    if (this.state.phase === "veille" || this.state.phase === "annonce") this.growthCommand({ kind: "croissance" });
  }

  private apply(gain: Gain): void {
    this.growthData = gain.data;
    this.opts.growth?.save(gain.data);
    for (const u of gain.unlocked) this.announcements.push({ line: skillLine(u.nom), celebration: { kind: "skill", nom: u.nom } });
    if (gain.evolved) {
      this.announcements.push({ line: EVOLUTION_LINE, celebration: { kind: "evolution" } });
      this.opts.onEvolved?.();
    }
  }

  private announce(line: Line, celebration: Celebration | null = null): void {
    this.dispatch({ type: "announce", line, celebration });
  }

  private growthCommand(cmd: GrowthCommand): void {
    const g = this.opts.growth;
    if (!g || !this.growthData) return this.announce(knowledgeLine([]));
    const now = new Date().toISOString();
    const d = this.growthData;
    switch (cmd.kind) {
      case "retiens": {
        const r = learn(d, cmd.texte, g.objectif, now);
        this.apply(r);
        return this.announce(r.added ? MEMORISED(cmd.texte) : ALREADY_KNOWN);
      }
      case "oublie": {
        const r = forget(d, cmd.texte);
        if (r.removed) {
          this.growthData = r.data;
          g.save(r.data);
        }
        return this.announce(r.removed ? forgotLine(r.removed) : NOTHING_TO_FORGET);
      }
      case "sais":
        return this.announce(knowledgeLine(d.preferences.map((p) => p.texte)), { kind: "croissance" });
      case "croissance":
        return this.announce(progressLine(growthView(d, g.objectif)), { kind: "croissance" });
      case "ajouteApp": {
        const app = g.findApp(cmd.name);
        if (!app) return this.announce(appNotFoundLine(cmd.name));
        this.apply(addShortcut(d, app, `app:${app}`, g.objectif, now));
        return this.announce(appAddedLine(app));
      }
      case "ajouteSite":
        void g.lookupSite(cmd.name).then((url) => {
          if (!url) return this.announce(siteNotFoundLine(cmd.name));
          this.pendingSites.set(`site:${cmd.name}`, { name: cmd.name, url });
          this.dispatch({ type: "siteFound", name: cmd.name, url });
        });
        return;
    }
  }

  get phase(): Phase {
    return this.state.phase;
  }

  refresh(): void {
    this.ui.render(toView(this.state, this.state.phase === "veille" ? null : this.subtitle, this.voice.online,
      this.voice.micOnline, this.growthViewNow));
  }

  dispatch(input: Input): void {
    const before = this.state.phase;
    const { state, effects } = reduce(this.state, input, { shortcuts: this.shortcuts });
    this.state = state;
    // A new conversation (listening or a new request) must not show the previous answer's subtitle.
    if (state.phase !== before && (state.phase === "ecoute" || state.phase === "reflexion")) this.subtitle = null;
    for (const e of effects) this.run(e);
    this.refresh();
    if (this.state.phase !== before) this.opts.onPhase?.(this.state.phase);
    if (this.state.phase === "veille") this.flushAnnouncements();
  }

  /** Called by the screen when a phrase finished playing (or its subtitle time elapsed). */
  speechDone(id: string): void {
    if (id === this.lastSayId) this.voice.setListening(true); // an older phrase ending must not reopen the mic
    this.dispatch({ type: "speechEnded", id });
  }

  private run(e: Effect): void {
    switch (e.type) {
      case "startTask": {
        const confirmer: Confirmer = (req) => {
          if (!this.ui.canConfirm && !this.voice.online) return Promise.resolve(false);
          return new Promise<boolean>((resolve) => this.pending.set(req.id, resolve));
        };
        this.taskFiles = [];
        this.task = this.brain.run(e.command, confirmer, (event) => {
          if (event.type === "tool" && event.file) this.taskFiles.push(event.file);
          if ((event.type === "done" || event.type === "failed" || event.type === "stopped") && this.growthData && this.opts.growth) {
            const mode = event.type === "done" ? event.mode : this.state.mode;
            const success = event.type === "done" && event.summary.status === "success";
            if (mode) {
              this.apply(record(this.growthData, { type: "task", mode, success, files: this.taskFiles },
                this.opts.growth.objectif, new Date().toISOString()));
            }
          }
          if (event.type === "done" || event.type === "failed" || event.type === "stopped") {
            this.task = null;
            for (const resolve of this.pending.values()) resolve(false);
            this.pending.clear();
          }
          this.dispatch({ type: "brain", event });
        }, this.growthData?.preferences.map((p) => p.texte) ?? []);
        return;
      }
      case "stopTask":
        this.task?.stop();
        return;
      case "answer": {
        const site = this.pendingSites.get(e.id);
        if (site) {
          this.pendingSites.delete(e.id);
          if (e.ok && this.growthData && this.opts.growth) {
            this.apply(addShortcut(this.growthData, site.name, site.url, this.opts.growth.objectif, new Date().toISOString()));
            this.announce(siteAddedLine(site.name));
          } else {
            this.announce(SITE_NOT_ADDED);
          }
          return;
        }
        const resolve = this.pending.get(e.id);
        this.pending.delete(e.id);
        if (resolve && this.growthData && this.opts.growth) {
          this.apply(record(this.growthData, { type: "confirmation" }, this.opts.growth.objectif, new Date().toISOString()));
        }
        resolve?.(e.ok);
        return;
      }
      case "listenTimer":
        clearTimeout(this.listenTimer);
        if (e.on) this.listenTimer = setTimeout(() => this.dispatch({ type: "listenTimeout" }), this.opts.listenTimeoutMs);
        return;
      case "say":
        void this.say(e.id, { jp: e.jp, fr: e.fr });
        return;
      case "open":
        this.opts.open?.(e.target);
        return;
      case "growth":
        this.growthCommand(e.command);
        return;
    }
  }

  private async say(id: string, line: Line): Promise<void> {
    this.subtitle = line;
    this.lastSayId = id;
    this.voice.setListening(false); // the Sage must not hear itself
    const spoken = await this.voice.speak(id, line.jp).catch(() => null);
    const ms = spoken ? Math.round(spoken.duration * 1000) : Math.max(2500, line.fr.length * 60);
    this.refresh();
    this.ui.play(id, spoken?.path ?? null, ms);
  }
}
