// Test-only stand-in for the League client (LCU): HTTPS on 127.0.0.1 with a throwaway CA, Basic auth
// checked like the real client is documented to, the paths of lcuData.ts, and rune pages that can be
// created or replaced but never deleted. It never leaves the test process and is not shipped.
// to confirm (T19): every behaviour here is written from public documentation, not from a recording.
import { writeFileSync } from "node:fs";
import { createServer, type Server } from "node:https";
import type { AddressInfo, Socket } from "node:net";
import { join } from "node:path";
import { LCU_HOST, LCU_PATHS, LCU_USER, pagePath } from "../core/coach/lcuData.js";
import { rawChampSelect, rawEog, rawGameflow, rawPages, rawStatics, SECRET_PUUID } from "../core/tests/coachLcuFixture.js";
import { makeTestCerts, type TestCerts } from "./testCerts.js";

export interface FakeLcuState {
  phase: string; gameflow: unknown; champSelect: unknown; pages: Array<Record<string, unknown>>; ownedPageCount: number;
  summoner: unknown; region: unknown; champions: unknown; items: unknown; perks: unknown; styles: unknown;
  /** Plan 24: the end-of-game stats block; null answers 404 (« not ready »). to confirm (plan 24 T14) */
  eog: unknown;
}
export interface FakeLcu {
  readonly port: number; readonly ca: string; readonly password: string;
  lockfile(dir: string): string;
  set(p: Partial<FakeLcuState>): void;
  readonly writes: Array<{ method: string; path: string; body: unknown; status: number }>;
  /** Every GET path asked for, in order, answered or refused. */
  readonly paths: string[];
  hits: number; refusedAuth: number;
  close(): Promise<void>;
}

const PASSWORD = "FakeLcuPassword_0123456789";
const BODY_MAX = 64 * 1024;

function defaults(): FakeLcuState {
  const statics = rawStatics();
  return {
    phase: "None", gameflow: rawGameflow(420), champSelect: rawChampSelect(),
    pages: rawPages([
      { id: 1, name: "Précision", isEditable: false, isDeletable: false, order: 0 },
      { id: 2, name: "Domination", isEditable: false, isDeletable: false, order: 1 },
      { id: 5, name: "Ma page", current: true, order: 2 },
    ]),
    ownedPageCount: 3,
    summoner: { puuid: SECRET_PUUID }, region: { region: "EUW" },
    champions: statics.champions, items: statics.items, perks: statics.perks, styles: statics.styles,
    eog: rawEog(),
  };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Each answer 0 to 300 ms late, from a seeded generator so a failure replays: a real client never answers like a clock. */
export const LATENCY_MAX_MS = 300;
function latencyFrom(seed: number): () => number {
  let x = seed;
  return () => { x = (x * 1103515245 + 12345) % 2147483648; return x % (LATENCY_MAX_MS + 1); };
}

export async function startFakeLcu(o: { dir: string; state?: Partial<FakeLcuState>; certs?: TestCerts; latency?: { seed: number } }): Promise<FakeLcu> {
  const delay = o.latency ? latencyFrom(o.latency.seed) : () => 0;
  const certs = o.certs ?? makeTestCerts(o.dir);
  const state: FakeLcuState = { ...defaults(), ...o.state };
  const sockets = new Set<Socket>();
  const expected = `Basic ${Buffer.from(`${LCU_USER}:${PASSWORD}`).toString("base64")}`;
  const writes: FakeLcu["writes"] = [];
  const paths: string[] = [];

  const reads = (): Record<string, unknown> => ({
    [LCU_PATHS.phase]: state.phase, [LCU_PATHS.gameflow]: state.gameflow, [LCU_PATHS.champSelect]: state.champSelect,
    [LCU_PATHS.summoner]: state.summoner, [LCU_PATHS.region]: state.region, [LCU_PATHS.champions]: state.champions,
    [LCU_PATHS.items]: state.items, [LCU_PATHS.perks]: state.perks, [LCU_PATHS.styles]: state.styles,
    [LCU_PATHS.pages]: state.pages, [LCU_PATHS.inventory]: { ownedPageCount: state.ownedPageCount },
    ...(state.eog === null ? {} : { [LCU_PATHS.eog]: state.eog }),
  });

  const server: Server = createServer({ cert: certs.cert, key: certs.key }, (req, res) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => { size += c.length; if (size <= BODY_MAX) chunks.push(c); });
    req.on("end", () => {
      const method = req.method ?? "";
      const path = req.url ?? "";
      let entry: FakeLcu["writes"][number] | null = null;
      const send = (status: number, body?: unknown): void => {
        if (entry) entry.status = status;
        const text = body === undefined ? "" : JSON.stringify(body);
        const answer = (): void => {
          if (!res.destroyed) res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(text) }).end(text);
        };
        const ms = delay();
        if (ms > 0) setTimeout(answer, ms); else answer();
      };
      let body: unknown;
      if (method !== "GET") {
        const raw = Buffer.concat(chunks).toString("utf8");
        try { body = raw === "" ? undefined : JSON.parse(raw); } catch { body = raw; }
        entry = { method, path, body, status: 0 };
        writes.push(entry);
      }
      fake.hits++;
      if (method === "GET") paths.push(path);
      if (req.headers.authorization !== expected) { fake.refusedAuth++; send(401); return; }

      if (method === "GET") {
        const table = reads();
        if (Object.hasOwn(table, path)) send(200, table[path]); else send(404);
        return;
      }
      if (method === "DELETE") { send(405); return; }
      const editable = state.pages.filter((p) => p.isEditable === true);
      if (method === "POST" && path === LCU_PATHS.pages) {
        if (!isRecord(body) || editable.length >= state.ownedPageCount) { send(400); return; }
        const page = { ...body, id: Math.max(0, ...state.pages.map((p) => Number(p.id))) + 1, isEditable: true };
        state.pages = [...state.pages, page];
        send(200, page);
        return;
      }
      if (method === "PUT") {
        const found = state.pages.find((p) => p.isEditable === true && path === pagePath(Number(p.id)));
        if (!found || !isRecord(body)) { send(400); return; }
        const page = { ...body, id: found.id, isEditable: true };
        state.pages = state.pages.map((p) => (p === found ? page : p));
        send(200, page);
        return;
      }
      send(404);
    });
  });
  server.on("connection", (s) => { sockets.add(s); s.on("close", () => sockets.delete(s)); });
  const port = await new Promise<number>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, LCU_HOST, () => resolve((server.address() as AddressInfo).port));
  });

  const fake: FakeLcu = {
    port, ca: certs.ca, password: PASSWORD, writes, paths, hits: 0, refusedAuth: 0,
    lockfile(dir) {
      const path = join(dir, "lockfile");
      writeFileSync(path, `LeagueClient:1:${port}:${PASSWORD}:https`);
      return path;
    },
    set(p) { Object.assign(state, p); },
    close: () => new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
      for (const s of sockets) s.destroy();
    }),
  };
  return fake;
}
