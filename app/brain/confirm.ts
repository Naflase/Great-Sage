export interface ConfirmRequest {
  id: string;
  kind: "action" | "continue";
  tool: string;
  detail: string;
  reason: string;
}

/** Asks the user (voice or buttons, provided by the app). Must resolve true only for an explicit yes. */
export type Confirmer = (req: ConfirmRequest, signal: AbortSignal) => Promise<boolean>;

/** No answer, an error, an abort or anything but `true` is a refusal (spec §5: 30 s without answer → cancel). */
export function withTimeout(confirmer: Confirmer, ms: number): Confirmer {
  return (req, signal) =>
    new Promise<boolean>((resolve) => {
      let settled = false;
      const onAbort = () => finish(false);
      const timer = setTimeout(() => finish(false), ms);
      function finish(value: boolean) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      }
      if (signal.aborted) return finish(false);
      signal.addEventListener("abort", onAbort);
      confirmer(req, signal).then((v) => finish(v === true), () => finish(false));
    });
}
