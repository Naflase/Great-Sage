import { lstat, readFile } from "node:fs/promises";
import { connect } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";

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

const PATH = /^\/[a-z]+$/;
const STATUS_LINE = /^HTTP\/1\.[01] (\d{3})(?: |$)/;

/**
 * A raw TCP socket to 127.0.0.1 with a hand-written HTTP/1.1 request: VS Code's proxy support patches fetch and
 * node's http/https request in the extension host (never node:net), and a proxy must never see the token.
 * No Origin, no redirect followed, only the status line is read, 3 s total deadline by default. Errors never carry the token.
 * Returns the HTTP status; rejects when the Sage is unreachable.
 */
export function postLocal(url: string, token: string, body: string, deadlineMs = 3_000): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const u = new URL(url);
    const port = Number(u.port);
    if (u.protocol !== "http:" || u.hostname !== "127.0.0.1" || !Number.isInteger(port) || port < 1 || port > 65_535
      || !PATH.test(u.pathname) || u.search || !TOKEN.test(token)) return reject(new Error("adresse refusée"));
    const payload = Buffer.from(body, "utf8");
    const head = `POST ${u.pathname} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nAuthorization: Bearer ${token}\r\n`
      + `Content-Type: application/json\r\nContent-Length: ${payload.length}\r\nConnection: close\r\n\r\n`;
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
    socket.on("connect", () => socket.write(Buffer.concat([Buffer.from(head, "latin1"), payload])));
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
