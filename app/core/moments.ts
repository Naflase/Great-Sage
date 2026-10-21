export type MomentKind = "ouverture" | "retour";

export interface Moment { kind: MomentKind; at: number }

export const MOMENT_MERGE_MS = 60_000;

export class MomentGate {
  private opened = false;
  private lastAt: number | null = null;
  /** An unlock (or resume) seen before the opening: a locked start no longer holds it (unlocked during the intro). */
  private wokeEarly = false;

  constructor(private readonly options: { startLocked: boolean }) {}

  /** App ready and onboarding over; a locked start holds the opening for wake. */
  open(at: number): Moment | null {
    if (this.opened) return null;
    this.opened = true;
    if (this.options.startLocked && !this.wokeEarly) return null;
    this.lastAt = at;
    return { kind: "ouverture", at };
  }

  /** Resume/unlock emits the held opening or a return, merging nearby moments. */
  wake(at: number): Moment | null {
    if (!this.opened) {
      this.wokeEarly = true;
      return null;
    }
    if (this.lastAt !== null && at - this.lastAt < MOMENT_MERGE_MS) return null;
    const kind: MomentKind = this.lastAt === null ? "ouverture" : "retour";
    this.lastAt = at;
    return { kind, at };
  }
}
