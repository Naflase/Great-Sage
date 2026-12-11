export interface ConfirmRequest {
  id: string;
  kind: "action" | "continue";
  tool: string;
  detail: string;
  reason: string;
}

/** « oui pour tout »: yes, and the task's ordinary actions are accepted from now on. */
export type Answer = boolean | "all";

/** Asks the user (voice or buttons, provided by the app). Must resolve true or "all" only for an explicit yes. */
export type Confirmer = (req: ConfirmRequest, signal: AbortSignal) => Promise<Answer>;

/** Suspends the refusal delay (e.g. while a video is in front). `onChange` returns the unsubscribe function. */
export interface PauseGate {
  paused(): boolean;
  onChange(cb: (paused: boolean) => void, registerCleanup?: (unsubscribe: () => void) => void): () => void;
}

/**
 * No answer, an error, an abort or anything but `true` is a refusal (spec §5: 30 s without answer → cancel).
 * With a gate, the delay only runs while it is not paused; each release starts a full new delay of `ms`.
 * A pause never answers: only the confirmer, an abort or the delay settle the question.
 * A gate that throws (paused, onChange or its unsubscribe) is a refusal, settled once with nothing left armed.
 */
export function withTimeout(confirmer: Confirmer, ms: number, gate?: PauseGate): Confirmer {
  return (req, signal) =>
    new Promise<Answer>((resolve) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let unsubscribe: (() => void) | undefined;
      const onAbort = () => finish(false);
      const disarm = () => {
        if (timer !== undefined) clearTimeout(timer);
        timer = undefined;
      };
      const arm = () => {
        if (timer === undefined) timer = setTimeout(() => finish(false), ms); // already running: keep it (idempotent)
      };
      const follow = (paused: boolean) => {
        if (settled) return;
        if (paused) disarm();
        else arm();
      };
      function finish(value: Answer) {
        if (settled) return;
        settled = true;
        disarm();
        signal.removeEventListener("abort", onAbort);
        resolve(value);
        const leave = unsubscribe;
        unsubscribe = undefined;
        try {
          leave?.();
        } catch {
          // a broken gate cannot keep the question open: it is already settled
        }
      }
      if (signal.aborted) return finish(false);
      signal.addEventListener("abort", onAbort);
      if (gate) {
        try {
          const registered = gate.onChange(follow, (leave) => { unsubscribe = leave; });
          if (typeof registered === "function") unsubscribe = registered;
          follow(gate.paused());
        } catch {
          return finish(false); // a broken gate is a refusal, never an endless wait
        }
      } else arm();
      confirmer(req, signal).then((v) => finish(v === "all" ? "all" : v === true), () => finish(false));
    });
}
