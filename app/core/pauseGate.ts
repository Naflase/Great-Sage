import type { PauseGate } from "../brain/confirm.js";

/** Publishes changes to whether confirmation deadlines are suspended. */
export class PauseGateController implements PauseGate {
  private readonly listeners = new Set<(paused: boolean) => void>();
  private lastNotified = false;

  constructor(private readonly readPaused: () => boolean) {}

  paused(): boolean {
    return this.readPaused();
  }

  onChange(cb: (paused: boolean) => void, registerCleanup?: (unsubscribe: () => void) => void): () => void {
    this.listeners.add(cb);
    const unsubscribe = () => { this.listeners.delete(cb); };
    registerCleanup?.(unsubscribe);
    return unsubscribe;
  }

  notify(): void {
    const paused = this.paused();
    if (paused === this.lastNotified) return;
    this.lastNotified = paused;
    for (const listener of [...this.listeners]) {
      try {
        listener(paused);
      } catch {
        // A subscriber must not prevent other confirmations from observing the pause.
      }
    }
  }
}
