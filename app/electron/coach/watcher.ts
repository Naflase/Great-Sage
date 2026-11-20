// Polls the Live Client API while a game may be running and turns its answers into CoachEvents.
// Polling is gated: the feature must be wanted, and either the front app is a game or a game is
// already being followed (alt-tab must not lose it). One request at a time; a certificate that
// keeps failing stops the watcher for the session. Logs carry codes and counts only: a game's start, end,
// loss and recovery, and the reason code of a refused answer each time it changes (never a tick, a name or a body).
import type { Category } from "../../core/activity.js";
import { parseLive, type Parsed } from "../../core/coach/liveData.js";
import { INITIAL_SESSION, POLL_IDLE_MS, POLL_LIVE_MS, stepSession, type CoachEvent, type SessionPhase, type SessionState } from "../../core/coach/session.js";
import type { LiveClient, PeerInfo } from "./liveClient.js";

const TLS_FAILURES_MAX = 3;

export interface Watcher { start(): void; stop(): void; setFront(c: Category): void; subscribe(l: (e: CoachEvent) => void): () => void; phase(): SessionPhase }

export function createWatcher(o: { client: LiveClient; wanted(): boolean; now(): number; onTlsFailure(code: string, peer: PeerInfo | null): void; log?(line: string): void }): Watcher {
  let state: SessionState = INITIAL_SESSION;
  let front: Category = "autre";
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running = false;
  let inFlight = false;
  let halted = false;
  let tlsRun = 0;
  let refused: string | null = null;
  const listeners = new Set<(e: CoachEvent) => void>();

  const emit = (e: CoachEvent): void => {
    for (const l of [...listeners]) {
      try { l(e); } catch { o.log?.("listener-error"); }
    }
  };

  const schedule = (): void => {
    if (!running || halted) return;
    timer = setTimeout(() => { timer = null; void poll(); }, state.phase === "idle" ? POLL_IDLE_MS : POLL_LIVE_MS);
  };

  async function poll(): Promise<void> {
    if (!running || halted || inFlight) return;
    if (!o.wanted() || (front !== "jeu" && state.phase === "idle")) { schedule(); return; }
    inFlight = true;
    let input: Parsed | { kind: "down" };
    try {
      const r = await o.client.get();
      if (!running) return;
      tlsRun = r.kind === "tls" ? tlsRun + 1 : 0;
      if (r.kind === "tls") {
        o.log?.(`tls ${r.code} ${tlsRun}`);
        if (tlsRun >= TLS_FAILURES_MAX) {
          halted = true;
          o.onTlsFailure(r.code, r.peer);
          return;
        }
      }
      input = r.kind === "ok" ? parseLive(r.status, r.body) : r.kind === "tooBig" ? { kind: "invalid" } : { kind: "down" };
    } finally {
      inFlight = false;
    }
    const code = input.kind === "other" ? `other/${input.reason}` : input.kind === "invalid" ? "invalid" : null;
    if (code !== null && code !== refused) o.log?.(`refused ${code}`);
    if (input.kind !== "down") refused = code;
    const before = state.phase;
    const step = stepSession(state, input, o.now());
    state = step.state;
    const told = step.events.filter((e) => e.type !== "tick").map((e) => e.type);
    if (told.length > 0) o.log?.(`events ${told.join(",")}`);
    if (state.phase === "lost" ? before !== "lost" : before === "lost" && state.phase === "live") o.log?.(`phase ${state.phase}`);
    step.events.forEach(emit);
    schedule();
  }

  return {
    start() {
      if (running) return;
      running = true;
      void poll();
    },
    stop() {
      running = false;
      if (timer) clearTimeout(timer);
      timer = null;
    },
    setFront(c) { front = c; },
    subscribe(l) {
      listeners.add(l);
      return () => { listeners.delete(l); };
    },
    phase: () => state.phase,
  };
}
