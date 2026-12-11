export type MomentKind = "ouverture" | "retour";

export interface Moment { kind: MomentKind; at: number; absentMs: number | null }

export const MOMENT_MERGE_MS = 60_000;

export class MomentGate {
  private opened = false;
  private lastAt: number | null = null;
  private sleptAt: number | null = null;
  private seenAt: number | null = null;
  /** An unlock (or resume) seen before the opening: a locked start no longer holds it (unlocked during the intro). */
  private wokeEarly = false;

  constructor(private readonly options: { startLocked: boolean }) {}

  private monotonic(at: number): number {
    const safe = Number.isFinite(at) ? at : (this.seenAt ?? 0);
    const next = this.seenAt === null ? safe : Math.max(this.seenAt, safe);
    this.seenAt = next;
    return next;
  }

  /** App ready and onboarding over; a locked start holds the opening for wake. */
  open(at: number): Moment | null {
    at = this.monotonic(at);
    if (this.opened) return null;
    this.opened = true;
    if (this.options.startLocked && !this.wokeEarly) return null;
    this.lastAt = at;
    this.sleptAt = null;
    return { kind: "ouverture", at, absentMs: null };
  }

  /** Suspend and lock may both arrive: keep the beginning of the absence. */
  sleep(at: number): void {
    at = this.monotonic(at);
    this.sleptAt ??= at;
  }

  /** Resume/unlock emits the held opening or a return, merging nearby moments. */
  wake(at: number): Moment | null {
    at = this.monotonic(at);
    const absentMs = this.sleptAt === null ? null : Math.max(0, at - this.sleptAt);
    this.sleptAt = null;
    if (!this.opened) {
      this.wokeEarly = true;
      return null;
    }
    if (this.lastAt !== null && at - this.lastAt < MOMENT_MERGE_MS) return null;
    const kind: MomentKind = this.lastAt === null ? "ouverture" : "retour";
    this.lastAt = at;
    return { kind, at, absentMs: kind === "ouverture" ? null : absentMs };
  }
}
