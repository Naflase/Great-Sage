import { lstat, readFile } from "node:fs/promises";
import { request } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { MAX_BATCH } from "../../../app/core/beatRules.js";
import type { Beat } from "../../../app/core/beats.js";

export interface ClientDeps {
  readToken(): Promise<{ port: number; jeton: string } | null>;
  /** Returns the HTTP status; throws when the Sage is unreachable. */
  post(url: string, token: string, body: string): Promise<number>;
}

/** Written by the app (beatServer.ts TOKEN_PATH): { version: 1, port, jeton }, mode 0600. Port 0 = the Sage is off. */
export const TOKEN_FILE = join(homedir(), "Library", "Application Support", "Grand Sage", "battements.json");

const MAX_QUEUE = 500;
const TOKEN = /^[0-9a-f]{64}$/;

/** Tolerant: anything but a small regular file (never a link) owned by this user, unreadable by others, gives null. */
export async function readTokenFile(file: string): Promise<{ port: number; jeton: string } | null> {
  try {
    const st = await lstat(file);
    const uid = process.getuid?.();
    if (!st.isFile() || (uid !== undefined && st.uid !== uid) || (st.mode & 0o077) !== 0 || st.size > 4_096) return null;
    const raw = JSON.parse(await readFile(file, "utf8")) as { version?: unknown; port?: unknown; jeton?: unknown } | null;
    if (!raw || raw.version !== 1 || typeof raw.jeton !== "string" || !TOKEN.test(raw.jeton)) return null;
    const { port } = raw;
    if (typeof port !== "number" || !Number.isInteger(port) || port < 0 || port > 65_535) return null;
    return { port, jeton: raw.jeton };
  } catch {
    return null;
  }
}

/**
 * node:http straight to 127.0.0.1 with no agent: never the global fetch, which VS Code patches for proxies (a proxy
 * must never see the token). No Origin, no redirect followed, 3 s timeout. Errors never carry the token.
 */
export const defaultClientDeps: ClientDeps = {
  readToken: () => readTokenFile(TOKEN_FILE),
  post: (url, token, body) => new Promise<number>((resolve, reject) => {
    const u = new URL(url);
    if (u.protocol !== "http:" || u.hostname !== "127.0.0.1" || !u.port) return reject(new Error("adresse refusée"));
    const req = request({
      host: "127.0.0.1", port: Number(u.port), path: u.pathname, method: "POST", agent: false, timeout: 3_000,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) },
    }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on("timeout", () => req.destroy(new Error("délai dépassé")));
    req.on("error", () => reject(new Error("Grand Sage injoignable")));
    req.end(body);
  }),
};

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

  /** Re-read at each send: the Sage may have restarted on another port. Port 0 = off, the token is never sent there. */
  private async target(): Promise<{ base: string; jeton: string } | null> {
    let t: { port: number; jeton: string } | null;
    try { t = await this.d.readToken(); } catch { t = null; }
    if (!t || !Number.isInteger(t.port) || t.port < 1 || t.port > 65_535) return null;
    return { base: `http://127.0.0.1:${t.port}`, jeton: t.jeton };
  }
}
