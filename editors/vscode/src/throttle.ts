import { THROTTLE_MS } from "../../../app/core/beatRules.js";

export class Throttle {
  private readonly last = new Map<string, number>();

  constructor(private readonly ms = THROTTLE_MS) {}

  shouldSend(key: string, isWrite: boolean, now: number): boolean {
    const previous = this.last.get(key);
    if (!isWrite && previous !== undefined && now - previous < this.ms) return false;

    // Insertion order tracks the oldest key, even when an existing key is sent again.
    this.last.set(key, now);
    if (this.last.size > 2_000) {
      const oldest = this.last.keys().next();
      if (!oldest.done) this.last.delete(oldest.value);
    }
    return true;
  }
}
