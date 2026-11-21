// Sliding-window rate limiter for Riot's web API, shared by the maintainer scripts and the app's profiles.
// The clock is handed in, so tests drive it with a fake one.

export const LIMITS = [{ count: 20, ms: 1000 }, { count: 100, ms: 120_000 }] as const;  // a developer key's limits
export const MARGIN_MS = 50;              // added to each window, so clock jitter never lets one call too many through

export interface Clock { now(): number; sleep(ms: number): Promise<void> }
export interface Limiter { wait(): Promise<void> }

/** Sliding windows: a call goes out only when every window holds fewer than `count` calls. */
export function createLimiter(o: Clock, limits: ReadonlyArray<{ count: number; ms: number }> = LIMITS): Limiter {
  const sent: number[] = [];   // times of the calls still inside the longest window, oldest first
  const longest = Math.max(...limits.map((l) => l.ms)) + MARGIN_MS;
  return {
    async wait(): Promise<void> {
      for (;;) {
        const t = o.now();
        while (sent.length > 0 && sent[0] <= t - longest) sent.shift();
        let until = t;
        for (const { count, ms } of limits) {
          const recent = sent.filter((s) => s > t - ms - MARGIN_MS);
          if (recent.length >= count) until = Math.max(until, recent[recent.length - count] + ms + MARGIN_MS);
        }
        if (until <= t) break;
        await o.sleep(until - t);
      }
      sent.push(o.now());
    },
  };
}
