import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { validateBeats, validateDependencies, type Beat, type Dependencies } from "../core/beats.js";

/** Where the editor extension finds the port and the token (spec §5 bis): readable by the user only. */
export const TOKEN_PATH = join(homedir(), "Library", "Application Support", "Grand Sage", "battements.json");

export interface TokenFile { version: 1; port: number; jeton: string }

const TOKEN = /^[0-9a-f]{64}$/;

/**
 * Reuses the token only from a regular file (lstat: never through a symlink) owned by this user with mode 0600.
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
      if (saved && typeof saved.jeton === "string" && TOKEN.test(saved.jeton)) return saved.jeton;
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
  maxPerMinute?: number;
}

export interface BeatServer { port: number; address(): string; close(): Promise<void> }

const LIMITS: Record<string, number> = { "/battement": 64 * 1024, "/dependances": 32 * 1024 };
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

/** Reads at most `limit` bytes; past it the request is answered 413 and destroyed. null when refused. */
function readBody(req: IncomingMessage, res: ServerResponse, limit: number): Promise<Buffer | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    req.on("data", (chunk: Buffer) => {
      if (done) return;
      size += chunk.length;
      if (size > limit) {
        done = true;
        req.pause();
        res.writeHead(413, { "Content-Length": "0", Connection: "close" });
        res.end(() => req.destroy());
        resolve(null);
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!done) {
        done = true;
        resolve(Buffer.concat(chunks));
      }
    });
    req.on("error", () => {
      if (!done) {
        done = true;
        resolve(null);
      }
    });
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
  const accepted: { at: number; n: number }[] = [];
  let port = 0;

  const withinRate = (n: number): boolean => {
    const now = o.now();
    while (accepted.length && accepted[0]!.at <= now - WINDOW_MS) accepted.shift();
    const used = accepted.reduce((s, a) => s + a.n, 0);
    if (used + n > maxPerMinute) return false;
    accepted.push({ at: now, n });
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
    if (body === null) return refuse(res, 413);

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

  const server = createServer((req, res) => {
    handle(req, res).catch(() => refuse(res, 500));
  });
  server.headersTimeout = 5_000;
  server.requestTimeout = 5_000;
  server.maxHeadersCount = 30;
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
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
