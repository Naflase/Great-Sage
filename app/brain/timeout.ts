/**
 * Runs `work` with an AbortController that aborts after `ms`: null on timeout or on a throw.
 * The controller is aborted in every case once the race is over, so the isolated Claude call always stops.
 */
export async function withTimeout<T>(work: (abortController: AbortController) => Promise<T>, ms: number): Promise<T | null> {
  const abortController = new AbortController();
  const timer = setTimeout(() => abortController.abort(), ms);
  const timedOut = new Promise<null>((resolve) => abortController.signal.addEventListener("abort", () => resolve(null)));
  try {
    return await Promise.race([work(abortController), timedOut]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    abortController.abort();
  }
}
