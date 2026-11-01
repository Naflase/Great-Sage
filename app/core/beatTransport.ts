import { lstat, readFile } from "node:fs/promises";
import { connect } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { PLAN_TIMEOUT_MS, TEXT_TIMEOUT_MS, WAIT_MS } from "./learnTypes.js";

/** Written by the app (beatServer.ts TOKEN_PATH): { version: 1, port, jeton }, mode 0600. Port 0 = the Sage is off. */
export const TOKEN_FILE = join(homedir(), "Library", "Application Support", "Grand Sage", "battements.json");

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

const PATH = /^\/(?:[a-z]+|apprendre\/[a-z]+)$/;
const STATUS_LINE = /^HTTP\/1\.[01] (\d{3})(?: |$)/;
const HEAD_MAX = 8_192;

export type LearnRoute = "attente" | "evenement" | "expliquer" | "feuille" | "verifier";

/**
 * The learn routes of the local door (plan 18, D2 and C1): request body limit in BYTES, rate cost and the time
 * budget shared by the client deadline and the server's socket timeout (C2). `answerMax` bounds what the client reads.
 */
export const LEARN_ROUTES: Readonly<Record<LearnRoute, { limit: number; cost: number; budgetMs: number; answerMax: number }>> = {
  attente: { limit: 2_048, cost: 1, budgetMs: WAIT_MS + 5_000, answerMax: 262_144 },
  evenement: { limit: 4_096, cost: 1, budgetMs: 5_000, answerMax: 1_024 },
  expliquer: { limit: 16_384, cost: 5, budgetMs: PLAN_TIMEOUT_MS + TEXT_TIMEOUT_MS + 5_000, answerMax: 65_536 },
  feuille: { limit: 49_152, cost: 1, budgetMs: PLAN_TIMEOUT_MS + 5_000, answerMax: 65_536 },
  verifier: { limit: 16_384, cost: 1, budgetMs: PLAN_TIMEOUT_MS + 5_000, answerMax: 4_096 },
};

/** The checked target of a local request, or null (never 127.0.0.1-only, a path outside PATH, a query or a bad token). */
function localTarget(url: string, token: string): { port: number; path: string } | null {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  const port = Number(u.port);
  if (u.protocol !== "http:" || u.hostname !== "127.0.0.1" || !Number.isInteger(port) || port < 1 || port > 65_535
    || !PATH.test(u.pathname) || u.search || u.hash || !TOKEN.test(token)) return null;
  return { port, path: u.pathname };
}

function requestHead(path: string, port: number, token: string, length: number): Buffer {
  return Buffer.from(`POST ${path} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nAuthorization: Bearer ${token}\r\n`
    + `Content-Type: application/json\r\nContent-Length: ${length}\r\nConnection: close\r\n\r\n`, "latin1");
}

/**
 * A raw TCP socket to 127.0.0.1 with a hand-written HTTP/1.1 request: VS Code's proxy support patches fetch and
 * node's http/https request in the extension host (never node:net), and a proxy must never see the token.
 * No Origin, no redirect followed, only the status line is read, 3 s total deadline by default. Errors never carry the token.
 * Returns the HTTP status; rejects when the Sage is unreachable.
 */
export function postLocal(url: string, token: string, body: string, deadlineMs = 3_000): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const target = localTarget(url, token);
    if (!target) return reject(new Error("adresse refusée"));
    const { port } = target;
    const payload = Buffer.from(body, "utf8");
    const head = requestHead(target.path, port, token, payload.length);
    const socket = connect({ host: "127.0.0.1", port });
    let done = false;
    let received = "";
    const finish = (status: number | null, why = "Grand Sage injoignable"): void => {
      if (done) return;
      done = true;
      clearTimeout(deadline);
      socket.destroy();
      if (status === null) reject(new Error(why)); else resolve(status);
    };
    const deadline = setTimeout(() => finish(null, "délai dépassé"), deadlineMs);
    socket.on("error", () => finish(null));
    socket.on("close", () => finish(null));
    socket.on("connect", () => socket.write(Buffer.concat([head, payload])));
    socket.on("data", (chunk: Buffer) => {
      received += chunk.toString("latin1");
      const end = received.indexOf("\r\n");
      if (end < 0) {
        if (received.length > 1_024) finish(null, "réponse invalide");
        return;
      }
      const m = STATUS_LINE.exec(received.slice(0, end));
      finish(m ? Number(m[1]) : null, "réponse invalide");
    });
  });
}

/**
 * Same door and protections as postLocal (loopback only, token header, no proxy, no redirect followed), but reads
 * the answer: status and a body of at most `maxBytes` (Content-Length required, no chunked encoding). Rejects past
 * `deadlineMs`, on a bigger or malformed answer, when the Sage is unreachable or when `signal` aborts. Errors never carry the token.
 */
export function requestLocal(url: string, token: string, body: string, deadlineMs: number, maxBytes: number,
  signal?: AbortSignal): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const target = localTarget(url, token);
    if (!target || !(maxBytes >= 0) || !(deadlineMs > 0)) return reject(new Error("adresse refusée"));
    if (signal?.aborted) return reject(new Error("Grand Sage injoignable"));
    const { port } = target;
    const payload = Buffer.from(body, "utf8");
    const socket = connect({ host: "127.0.0.1", port });
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    let expected: { headEnd: number; length: number; status: number } | null = null;
    const finish = (r: { status: number; body: string } | null, why = "Grand Sage injoignable"): void => {
      if (done) return;
      done = true;
      clearTimeout(deadline);
      signal?.removeEventListener("abort", onAbort);
      socket.destroy();
      if (r === null) reject(new Error(why)); else resolve(r);
    };
    const onAbort = (): void => finish(null);
    const deadline = setTimeout(() => finish(null, "délai dépassé"), deadlineMs);
    signal?.addEventListener("abort", onAbort, { once: true });
    socket.on("error", () => finish(null));
    socket.on("close", () => finish(null));
    socket.on("connect", () => socket.write(Buffer.concat([requestHead(target.path, port, token, payload.length), payload])));
    socket.on("data", (chunk: Buffer) => {
      if (done) return;
      size += chunk.length;
      chunks.push(chunk);
      const all = Buffer.concat(chunks);
      if (!expected) {
        const headEnd = all.indexOf("\r\n\r\n");
        if (headEnd < 0) {
          if (all.length > HEAD_MAX) finish(null, "réponse invalide");
          return;
        }
        if (headEnd > HEAD_MAX) return finish(null, "réponse invalide");
        const lines = all.subarray(0, headEnd).toString("latin1").split("\r\n");
        const m = STATUS_LINE.exec(lines[0] ?? "");
        let length: number | null = null;
        let chunked = false;
        for (const line of lines.slice(1)) {
          const colon = line.indexOf(":");
          const name = line.slice(0, colon).trim().toLowerCase();
          const value = line.slice(colon + 1).trim();
          if (name === "content-length") {
            if (!/^\d{1,9}$/.test(value) || (length !== null && length !== Number(value))) return finish(null, "réponse invalide");
            length = Number(value);
          } else if (name === "transfer-encoding") chunked = true;
        }
        if (!m || chunked || length === null || length > maxBytes) return finish(null, "réponse invalide");
        expected = { headEnd: headEnd + 4, length, status: Number(m[1]) };
      }
      const got = all.length - expected.headEnd;
      if (got > expected.length) return finish(null, "réponse invalide");
      if (got === expected.length) {
        finish({ status: expected.status, body: all.subarray(expected.headEnd).toString("utf8") });
      } else if (size > HEAD_MAX + maxBytes) finish(null, "réponse invalide");
    });
  });
}
