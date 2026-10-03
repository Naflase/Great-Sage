import { THROTTLE_MS } from "../../../app/core/beatRules.js";

export class Throttle {
  private readonly last = new Map<string, number>();

  constructor(private readonly ms = THROTTLE_MS) {}

  shouldSend(key: string, isWrite: boolean, now: number): boolean {
    const previous = this.last.get(key);
    if (!isWrite && previous !== undefined && now - previous < this.ms) return false;

    // Least recently sent first: delete before set moves a key sent again to the end of the insertion order.
    this.last.delete(key);
    this.last.set(key, now);
    if (this.last.size > 2_000) {
      const oldest = this.last.keys().next();
      if (!oldest.done) this.last.delete(oldest.value);
    }
    return true;
  }
}
