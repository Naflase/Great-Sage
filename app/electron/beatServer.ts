import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { validateBeats, validateDependencies, validateOpenProject, type Beat, type Dependencies, type OpenProject } from "../core/beats.js";

/** Where the editor extension finds the port and the token (spec §5 bis): readable by the user only. */
export const TOKEN_PATH = join(homedir(), "Library", "Application Support", "Grand Sage", "battements.json");

export interface TokenFile { version: 1; port: number; jeton: string }

const TOKEN = /^[0-9a-f]{64}$/;

/**
 * Reuses the token only from a regular file (lstat: never through a symlink) owned by this user with mode 0600,
 * and only after a clean shutdown (port 0). A file still holding a port means the last run crashed: that port may
 * since belong to another process the extension would hand the token to, so the token is rotated.
 * A folder that already exists keeps its mode (Electron's userData): the file mode is the guarantee.
 */
export function readOrCreateToken(file: string): string {
  const dir = dirname(file);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    chmodSync(dir, 0o700);
  }
  try {
    const st = lstatSync(file);
    const uid = process.getuid?.();
    if (st.isFile() && (uid === undefined || st.uid === uid) && (st.mode & 0o777) === 0o600) {
      const saved = JSON.parse(readFileSync(file, "utf8")) as Partial<TokenFile> | null;
      if (saved && saved.port === 0 && typeof saved.jeton === "string" && TOKEN.test(saved.jeton)) return saved.jeton;
    }
  } catch {
    // missing or unreadable: a fresh token
  }
  return randomBytes(32).toString("hex");
}

/** Atomic write; the temporary file is created exclusively (never through a planted symlink) with mode 0600. */
export function writeTokenFile(file: string, t: TokenFile): void {
  const tmp = `${file}.tmp`;
  rmSync(tmp, { force: true });
  writeFileSync(tmp, JSON.stringify(t) + "\n", { mode: 0o600, flag: "wx" });
  chmodSync(tmp, 0o600);
  renameSync(tmp, file);
}

export interface BeatServerOptions {
  tokenFile: string;
  now(): number;
  onBeats(beats: Beat[]): void;
  onDependencies(d: Dependencies): void;
  onProject?(p: OpenProject): void;
  maxPerMinute?: number;
  /** A connection with no traffic for this long is destroyed (default 10 000 ms). */
  idleMs?: number;
  /** Diagnostics, one line each; never given the token (default: stderr). */
  log?(line: string): void;
}

export interface BeatServer { port: number; address(): string; close(): Promise<void> }

const LIMITS: Record<string, number> = { "/battement": 64 * 1024, "/dependances": 32 * 1024, "/projet": 2048 };
const WINDOW_MS = 60_000;

/** Every refusal has no body: nothing from the request is ever sent back. */
function refuse(res: ServerResponse, status: number): void {
  if (res.headersSent) return;
  res.writeHead(status, { "Content-Length": "0", Connection: "close", "Cache-Control": "no-store" });
  res.end();
}

function answer(res: ServerResponse, recus: number, refuses: number): void {
  const body = JSON.stringify({ recus, refuses });
  res.writeHead(200, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": String(Buffer.byteLength(body)),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(body);
}

function sameSecret(given: string | undefined, expected: Buffer): boolean {
  const a = Buffer.from(given ?? "", "utf8");
  if (a.length !== expected.length) return false;
  return timingSafeEqual(a, expected);
}

/** Reads at most `limit` bytes; past it the request is answered 413 and destroyed. Always settles. */
function readBody(req: IncomingMessage, res: ServerResponse, limit: number): Promise<Buffer | "too-big" | "broken"> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    const settle = (v: Buffer | "too-big" | "broken") => {
      if (done) return;
      done = true;
      resolve(v);
    };
    req.on("data", (chunk: Buffer) => {
      if (done) return;
      size += chunk.length;
      if (size > limit) {
        req.pause();
        res.writeHead(413, { "Content-Length": "0", Connection: "close" });
        res.end(() => req.destroy());
        settle("too-big");
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => settle(Buffer.concat(chunks)));
    req.once("error", () => settle("broken"));
    req.once("close", () => settle("broken"));
  });
}

/**
 * The local door for editor heartbeats. Bound to 127.0.0.1, token required, browser requests refused
 * (Origin, Sec-Fetch-Site, a Host other than 127.0.0.1:<port> — DNS rebinding), sizes and rate bounded.
 */
export async function startBeatServer(o: BeatServerOptions): Promise<BeatServer> {
  const jeton = readOrCreateToken(o.tokenFile);
  const expected = Buffer.from(`Bearer ${jeton}`, "utf8");
  const maxPerMinute = o.maxPerMinute ?? 1200;
  const idleMs = o.idleMs ?? 10_000;
  // Pruned on every call and only pushed below maxPerMinute, so it holds at most maxPerMinute entries.
  const accepted: { at: number; n: number }[] = [];
  let used = 0;
  let port = 0;

  /** A request costs its beats, and at least 1: a batch of refused beats is not free. */
  const withinRate = (beats: number): boolean => {
    const n = Math.max(1, beats);
    const now = o.now();
    while (accepted.length && accepted[0]!.at <= now - WINDOW_MS) used -= accepted.shift()!.n;
    if (used + n > maxPerMinute) return false;
    accepted.push({ at: now, n });
    used += n;
    return true;
  };

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const path = req.url ?? "";
    const limit = Object.hasOwn(LIMITS, path) ? LIMITS[path] : undefined;
    if (limit === undefined) return refuse(res, 404);
    if (req.method !== "POST") return refuse(res, 405);
    const h = req.headers;
    if (h.host !== `127.0.0.1:${port}` || h.origin !== undefined || h["sec-fetch-site"] !== undefined) return refuse(res, 403);
    if (!sameSecret(h.authorization, expected)) return refuse(res, 401);
    const type = (h["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();
    if (type !== "application/json") return refuse(res, 415);
    const declared = h["content-length"];
    if (declared !== undefined && Number(declared) > limit) {
      refuse(res, 413);
      req.resume();
      return;
    }
    const body = await readBody(req, res, limit);
    if (body === "too-big") return refuse(res, 413);
    if (body === "broken") return refuse(res, 400);

    let parsed: unknown;
    try {
      parsed = JSON.parse(body.toString("utf8"));
    } catch {
      return refuse(res, 400);
    }

    if (path === "/battement") {
      const result = validateBeats(parsed, o.now());
      if (!result) return refuse(res, 400);
      if (!withinRate(result.beats.length)) return refuse(res, 429);
      if (result.beats.length) {
        try {
          o.onBeats(result.beats);
        } catch {
          // the data was valid: the sink's failure is the Sage's own problem, not the sender's
        }
      }
      return answer(res, result.beats.length, result.refused);
    }

    if (path === "/projet") {
      const p = validateOpenProject(parsed);
      if (!p) return refuse(res, 400);
      if (!withinRate(1)) return refuse(res, 429);
      try {
        o.onProject?.(p);
      } catch {
        // same as above
      }
      return answer(res, 1, 0);
    }

    const d = validateDependencies(parsed);
    if (!d) return refuse(res, 400);
    if (!withinRate(1)) return refuse(res, 429);
    try {
      o.onDependencies(d);
    } catch {
      // same as above
    }
    return answer(res, 1, 0);
  }

  // connectionsCheckingInterval: slow header drippers are cut about headersTimeout after they start.
  const server = createServer({ connectionsCheckingInterval: 1_000 }, (req, res) => {
    handle(req, res).catch(() => refuse(res, 500));
  });
  server.headersTimeout = 5_000;
  server.requestTimeout = 5_000;
  server.maxHeadersCount = 30;
  // A local process without the token must not be able to hold sockets open and exhaust descriptors.
  server.maxConnections = 32;
  server.on("connection", (socket) => {
    socket.setTimeout(idleMs, () => socket.destroy());
  });
  server.on("clientError", (_err, socket) => {
    if (socket.writable) socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
    else socket.destroy();
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  port = (server.address() as AddressInfo).port;
  try {
    writeTokenFile(o.tokenFile, { version: 1, port, jeton });
  } catch (e) {
    server.close();
    throw e;
  }

  return {
    port,
    address: () => (server.address() as AddressInfo).address,
    // Port 0 tells the extension the Sage is off: while it is down another process could bind the old
    // port and receive the token. Known limit: the client does not authenticate the server (deferred).
    close: () =>
      new Promise<void>((resolve) => {
        try {
          writeTokenFile(o.tokenFile, { version: 1, port: 0, jeton });
        } catch (e) {
          // The server still closes; the next start sees the stale port and rotates the token. Only the error code.
          const code = (e as { code?: unknown } | null)?.code;
          (o.log ?? ((l: string) => process.stderr.write(l)))(`[battements] port 0 non écrit à l'arrêt (${typeof code === "string" ? code : "erreur"})\n`);
        }
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
