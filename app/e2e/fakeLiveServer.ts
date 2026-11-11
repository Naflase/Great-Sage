// Test-only stand-in for the game's Live Client Data API: HTTPS on 127.0.0.1 with a throwaway CA,
// replaying a recording against a replay clock. It never leaves the test process.
import { createServer, type Server } from "node:https";
import type { AddressInfo, Socket } from "node:net";
import type { RecordedLine } from "../electron/coach/recorder.js";
import { LIVE_HOST, LIVE_PATH } from "../electron/coach/liveClient.js";
import { makeTestCerts } from "./testCerts.js";

export type FakeMode = "ok" | "down" | "loading" | "slow" | "garbage" | "huge";
export interface FakeLive {
  readonly port: number; readonly ca: string; hits: number;
  setTime(ms: number): void;
  mode(m: FakeMode): void;
  close(): Promise<void>;
}

const SLOW_MS = 3000;
const HUGE_BYTES = 3 * 1024 * 1024;

export function scripted(samples: ReadonlyArray<{ t: number; raw: unknown }>): RecordedLine[] {
  return [
    { kind: "header", v: 1, startedAt: new Date(0).toISOString(), anonymised: true, synthetic: true, peer: null },
    ...samples.map((s): RecordedLine => ({ kind: "sample", t: s.t, status: 200, body: JSON.stringify(s.raw) })),
  ];
}

export async function startFakeLive(opts: { lines: readonly RecordedLine[]; dir: string }): Promise<FakeLive> {
  const certs = makeTestCerts(opts.dir);
  const samples = opts.lines.flatMap((l) => (l.kind === "sample" ? [l] : [])).sort((a, b) => a.t - b.t);
  let clock = 0;
  let current: FakeMode = "ok";
  let server: Server | null = null;
  let port = 0;
  const sockets = new Set<Socket>();
  const timers = new Set<NodeJS.Timeout>();

  const make = (): Server => {
    const s = createServer({ cert: certs.cert, key: certs.key }, (req, res) => {
      if (req.method !== "GET" || req.url !== LIVE_PATH) { res.writeHead(404).end(); return; }
      fake.hits++;
      const send = (status: number, body: string | Buffer): void => {
        res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(body) }).end(body);
      };
      if (current === "loading") { send(404, JSON.stringify({ error: "Resource not found" })); return; }
      if (current === "garbage") { send(200, "{oops"); return; }
      if (current === "huge") { send(200, Buffer.alloc(HUGE_BYTES, 0x20)); return; }
      const reply = (): void => {
        const sample = samples.filter((x) => x.t <= clock).pop();
        if (sample) send(sample.status, sample.body); else send(404, JSON.stringify({ error: "Resource not found" }));
      };
      if (current === "slow") {
        const timer = setTimeout(() => { timers.delete(timer); if (!res.destroyed) reply(); }, SLOW_MS);
        timers.add(timer);
        return;
      }
      reply();
    });
    s.on("connection", (sock) => { sockets.add(sock); sock.on("close", () => sockets.delete(sock)); });
    return s;
  };

  const listen = (): Promise<void> => new Promise((resolve, reject) => {
    server = make();
    server.once("error", reject);
    server.listen(port, LIVE_HOST, () => { port = (server!.address() as AddressInfo).port; resolve(); });
  });

  const stop = (): Promise<void> => new Promise((resolve) => {
    const s = server;
    server = null;
    for (const t of timers) clearTimeout(t);
    timers.clear();
    if (!s) { resolve(); return; }
    s.close(() => resolve());
    s.closeAllConnections();
    for (const sock of sockets) sock.destroy();
  });

  await listen();
  const fake: FakeLive = {
    port, ca: certs.ca, hits: 0,
    setTime(ms) { clock = ms; },
    mode(m) {
      const was = current;
      current = m;
      if (m === "down" && was !== "down") void stop();
      else if (was === "down" && m !== "down" && !server) void listen();
    },
    close: stop,
  };
  return fake;
}
