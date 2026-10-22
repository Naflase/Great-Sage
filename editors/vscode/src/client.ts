import { MAX_BATCH } from "../../../app/core/beatRules.js";
import type { Beat, OpenProject } from "../../../app/core/beats.js";
import { TOKEN_FILE, postLocal, readTokenFile, requestLocal } from "../../../app/core/beatTransport.js";

export { TOKEN_FILE, readTokenFile };

export interface ClientDeps {
  readToken(): Promise<{ port: number; jeton: string } | null>;
  /** Returns the HTTP status; throws when the Sage is unreachable. */
  post(url: string, token: string, body: string): Promise<number>;
  /** Status and bounded body (learn routes, C1); throws when the Sage is unreachable, too slow or `signal` aborts. */
  request?(url: string, token: string, body: string, deadlineMs: number, maxBytes: number, signal?: AbortSignal): Promise<{ status: number; body: string }>;
}

const MAX_QUEUE = 500;

export const defaultClientDeps: ClientDeps & Required<Pick<ClientDeps, "request">> = {
  readToken: () => readTokenFile(TOKEN_FILE),
  post: (url, token, body) => postLocal(url, token, body),
  request: (url, token, body, deadlineMs, maxBytes, signal) => requestLocal(url, token, body, deadlineMs, maxBytes, signal),
};

/** Re-read at each send: the Sage may have restarted on another port. Port 0 = off, the token is never sent there. */
export async function sageTarget(d: Pick<ClientDeps, "readToken">): Promise<{ base: string; jeton: string } | null> {
  let t: { port: number; jeton: string } | null;
  try { t = await d.readToken(); } catch { t = null; }
  if (!t || !Number.isInteger(t.port) || t.port < 1 || t.port > 65_535) return null;
  return { base: `http://127.0.0.1:${t.port}`, jeton: t.jeton };
}

/** The seven fields of a heartbeat and nothing else, whatever object was pushed. */
const pick = (b: Beat): Beat => ({
  time: b.time, project: b.project, file: b.file, language: b.language, branch: b.branch, isWrite: b.isWrite, editor: b.editor,
});

/** 401/403 (token), 429 (rate) and 5xx keep the batch for later; any other answer removes it (400 = invalid, never resent). */
const keeps = (status: number): boolean => status === 401 || status === 403 || status === 429 || status >= 500;

export interface FlushOptions { stop?(): boolean; keep?(b: Beat): boolean }

export class BeatClient {
  private queue: Beat[] = [];
  private inFlight: Promise<boolean> | null = null;

  constructor(private readonly d: ClientDeps) {}

  get size(): number { return this.queue.length; }

  push(b: Beat): void {
    this.queue.push(b);
    if (this.queue.length > MAX_QUEUE) this.queue.splice(0, this.queue.length - MAX_QUEUE);
  }

  /** Removes every queued beat of a project (consent withdrawn). */
  drop(project: string): void {
    this.queue = this.queue.filter((b) => b.project !== project);
  }

  /**
   * true = the Sage answered. A flush while one runs returns the running one: a batch is never sent twice at once.
   * Before each batch: `stop()` ends the flush (pause), beats failing `keep` are removed unsent (consent withdrawn).
   */
  flush(o: FlushOptions = {}): Promise<boolean> {
    if (!this.inFlight) this.inFlight = this.run(o).finally(() => { this.inFlight = null; });
    return this.inFlight;
  }

  async sendDeps(project: string, actif: boolean, noms: string[]): Promise<boolean> {
    const status = await this.send("/dependances", JSON.stringify({ project, actif, noms }));
    return status !== null && status >= 200 && status < 300;
  }

  async sendProject(p: OpenProject): Promise<boolean> {
    const status = await this.send("/projet", JSON.stringify({ project: p.project, editor: p.editor }));
    return status !== null && status >= 200 && status < 300;
  }

  private async run(o: FlushOptions): Promise<boolean> {
    if (this.queue.length === 0) return true;
    const target = await this.target();
    if (!target) return false;
    for (;;) {
      if (o.stop?.()) return true;
      if (o.keep) this.queue = this.queue.filter(o.keep);
      if (this.queue.length === 0) return true;
      const batch = this.queue.slice(0, MAX_BATCH);
      let status: number;
      try {
        status = await this.d.post(`${target.base}/battement`, target.jeton, JSON.stringify({ battements: batch.map(pick) }));
      } catch {
        return false;
      }
      if (keeps(status)) return true;
      // Remove exactly the batch sent: beats pushed (or dropped by the cap) meanwhile stay as they are.
      const sent = new Set(batch);
      this.queue = this.queue.filter((b) => !sent.has(b));
    }
  }

  private async send(path: string, body: string): Promise<number | null> {
    const target = await this.target();
    if (!target) return null;
    try {
      return await this.d.post(`${target.base}${path}`, target.jeton, body);
    } catch {
      return null;
    }
  }

  private target(): Promise<{ base: string; jeton: string } | null> {
    return sageTarget(this.d);
  }
}
