import type { Confirmer } from "../brain/confirm.js";
import type { BrainEvent } from "../brain/events.js";
import type { Line } from "./lines.js";
import { INITIAL, reduce, toView } from "./state.js";
import type { Effect, Input, Phase, SageState, View } from "./types.js";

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
  run(command: string, confirmer: Confirmer, onEvent: (e: BrainEvent) => void): { stop(): void };
}

export interface OrchestratorOptions {
  listenTimeoutMs: number;
  onPhase?: (phase: Phase) => void;
  /** Quick commands ("lance YouTube") and how to open their target. */
  shortcuts?: Record<string, string>;
  open?: (target: string) => void;
}

/** Executes the effects of the pure state machine against the voice service, the screen and the brain. */
export class Orchestrator {
  private state: SageState = INITIAL;
  private subtitle: Line | null = null;
  private task: { stop(): void } | null = null;
  private pending = new Map<string, (ok: boolean) => void>();
  private listenTimer: ReturnType<typeof setTimeout> | undefined;
  private lastSayId: string | null = null;

  constructor(private readonly voice: VoicePort, private readonly ui: UiPort, private readonly brain: BrainPort,
    private readonly opts: OrchestratorOptions) {}

  get phase(): Phase {
    return this.state.phase;
  }

  refresh(): void {
    this.ui.render(toView(this.state, this.state.phase === "veille" ? null : this.subtitle, this.voice.online, this.voice.micOnline));
  }

  dispatch(input: Input): void {
    const before = this.state.phase;
    const { state, effects } = reduce(this.state, input, { shortcuts: this.opts.shortcuts });
    this.state = state;
    // A new conversation (listening or a new request) must not show the previous answer's subtitle.
    if (state.phase !== before && (state.phase === "ecoute" || state.phase === "reflexion")) this.subtitle = null;
    for (const e of effects) this.run(e);
    this.refresh();
    if (this.state.phase !== before) this.opts.onPhase?.(this.state.phase);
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
        this.task = this.brain.run(e.command, confirmer, (event) => {
          if (event.type === "done" || event.type === "failed" || event.type === "stopped") {
            this.task = null;
            for (const resolve of this.pending.values()) resolve(false);
            this.pending.clear();
          }
          this.dispatch({ type: "brain", event });
        });
        return;
      }
      case "stopTask":
        this.task?.stop();
        return;
      case "answer": {
        const resolve = this.pending.get(e.id);
        this.pending.delete(e.id);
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
