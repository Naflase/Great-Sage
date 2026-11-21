import { mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer, type IncomingHttpHeaders, type Server as HttpServer } from "node:http";
import { createServer, type Server } from "node:https";
import type { AddressInfo, Socket } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LCU_HOST, LCU_PATHS, LOCKFILE_MAX_BYTES, type LcuAuth, type LcuRead } from "../../core/coach/lcuData.js";
import { makeTestCerts } from "../../e2e/testCerts.js";
import {
  createLcuClient, LCU_MAX_BYTES, LCU_TIMEOUT_MS, pageBodyOk, readLockfile, SAGE_PAGE_NAME, type LcuClient, type PageBody,
} from "../coach/lcuClient.js";
import { createPinnedHttps, type PinnedHttps, type PinnedRequest } from "../coach/pinnedHttps.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const LOCK = "LeagueClient:12345:54321:AbCdEf_-1234:https";
const PASSWORD = "AbCdEf_-1234";

const servers: (Server | HttpServer)[] = [];
const closers: { close(): void }[] = [];
afterEach(async () => {
  while (closers.length) closers.pop()!.close();
  while (servers.length) {
    const s = servers.pop()!;
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
});

function tmp(): string {
  return mkdtempSync(join(tmpdir(), "sage-coach-lcu-"));
}

interface Seen { method: string; path: string; headers: IncomingHttpHeaders; body: string }
type Answer = (req: Seen, res: import("node:http").ServerResponse) => void;

async function serve(tls: { cert: string; key: string }, answer: Answer): Promise<{ port: number; seen: Seen[]; sockets: Socket[] }> {
  const seen: Seen[] = [];
  const sockets: Socket[] = [];
  const server = createServer({ cert: tls.cert, key: tls.key }, (req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const s: Seen = { method: req.method ?? "", path: req.url ?? "", headers: req.headers, body: Buffer.concat(chunks).toString("utf8") };
      seen.push(s);
      answer(s, res);
    });
  });
  server.on("secureConnection", (s) => sockets.push(s));
  server.on("tlsClientError", () => {});
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, LCU_HOST, r));
  return { port: (server.address() as AddressInfo).port, seen, sockets };
}

const ok: Answer = (_req, res) => {
  res.writeHead(200, { "content-type": "application/json" });
  res.end('"ChampSelect"');
};

function lcu(ca: string, port: number, timeoutMs?: number): LcuClient {
  const auth: LcuAuth = { port, password: PASSWORD };
  const c = createLcuClient({ ca, auth, timeoutMs });
  closers.push(c);
  return c;
}

function pinned(ca: string, port: number): PinnedHttps {
  const p = createPinnedHttps({ ca, host: LCU_HOST, port, timeoutMs: LCU_TIMEOUT_MS, maxBytes: LCU_MAX_BYTES });
  closers.push(p);
  return p;
}

const valid = (): PageBody => ({
  name: SAGE_PAGE_NAME, primaryStyleId: 8000, subStyleId: 8400, selectedPerkIds: [8010, 9111, 9104, 8299, 8444, 8451, 5005, 5008, 5001], current: true,
});

describe("coach LCU client", () => {
  it("reads with Basic auth", async () => {
    const certs = makeTestCerts(tmp());
    const { port, seen } = await serve(certs, ok);
    const r = await lcu(certs.ca, port).get("phase");
    expect(r).toMatchObject({ kind: "ok", status: 200 });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.method).toBe("GET");
    expect(seen[0]!.path).toBe("/lol-gameflow/v1/gameflow-phase");
    expect(seen[0]!.headers.authorization).toBe("Basic " + Buffer.from("riot:AbCdEf_-1234").toString("base64"));
    expect(seen[0]!.headers.accept).toBe("application/json");
  });

  it("refuses a leaf signed by another CA", async () => {
    const mine = makeTestCerts(tmp());
    const other = makeTestCerts(tmp());
    const { port, seen } = await serve(other, ok);
    const r = await lcu(mine.ca, port).get("phase");
    expect(r.kind).toBe("tls");
    expect(seen).toHaveLength(0);
  });

  it("refuses a leaf that does not name 127.0.0.1", async () => {
    const certs = makeTestCerts(tmp(), { san: "DNS:example.test" });
    const { port, seen } = await serve(certs, ok);
    const r = await lcu(certs.ca, port).get("phase");
    expect(r).toMatchObject({ kind: "tls", code: "ERR_TLS_CERT_ALTNAME_INVALID" });
    expect(seen).toHaveLength(0);
  });

  it("a path outside LCU_PATHS sends nothing", async () => {
    const certs = makeTestCerts(tmp());
    const { port, seen, sockets } = await serve(certs, ok);
    const c = lcu(certs.ca, port);
    for (const forged of ["__proto__", "../x", "constructor", "toString"]) {
      expect(await c.get(forged as LcuRead), forged).toEqual({ kind: "down", code: "refused-path" });
    }
    expect(seen).toHaveLength(0);
    expect(sockets).toHaveLength(0);
  });

  it("a forged method sends nothing", async () => {
    const certs = makeTestCerts(tmp());
    const { port, seen, sockets } = await serve(certs, ok);
    const p = pinned(certs.ca, port);
    for (const method of ["DELETE", "PATCH", "get", "CONNECT"]) {
      expect(await p.request({ method: method as "GET", path: "/lol-perks/v1/pages/1" }), method).toEqual({ kind: "down", code: "refused-method" });
    }
    expect(seen).toHaveLength(0);
    expect(sockets).toHaveLength(0);
  });

  it("writes only well-formed Sage pages", async () => {
    const certs = makeTestCerts(tmp());
    const { port, seen } = await serve(certs, (_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end('{"id":42}');
    });
    const c = lcu(certs.ca, port);
    expect(await c.createPage(valid())).toMatchObject({ kind: "ok", status: 200 });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.method).toBe("POST");
    expect(seen[0]!.path).toBe("/lol-perks/v1/pages");
    expect(seen[0]!.headers["content-type"]).toBe("application/json");
    expect(seen[0]!.headers.authorization).toBe("Basic " + Buffer.from("riot:AbCdEf_-1234").toString("base64"));
    expect(JSON.parse(seen[0]!.body)).toEqual(valid());

    expect(await c.updatePage(7, valid())).toMatchObject({ kind: "ok", status: 200 });
    expect(seen).toHaveLength(2);
    expect(seen[1]!.method).toBe("PUT");
    expect(seen[1]!.path).toBe("/lol-perks/v1/pages/7");
    expect(JSON.parse(seen[1]!.body)).toEqual(valid());

    const bad: Array<[string, unknown]> = [
      ["name", { ...valid(), name: "Ma page" }],
      ["8 perks", { ...valid(), selectedPerkIds: valid().selectedPerkIds.slice(0, 8) }],
      ["10 perks", { ...valid(), selectedPerkIds: [...valid().selectedPerkIds, 5001] }],
      ["equal styles", { ...valid(), subStyleId: 8000 }],
      ["style 0", { ...valid(), primaryStyleId: 0 }],
      ["style 1.5", { ...valid(), subStyleId: 1.5 }],
      ["perk -1", { ...valid(), selectedPerkIds: [-1, ...valid().selectedPerkIds.slice(1)] }],
      ["perk string", { ...valid(), selectedPerkIds: ["8010", ...valid().selectedPerkIds.slice(1)] }],
      ["current false", { ...valid(), current: false }],
      ["extra id", { ...valid(), id: 7 }],
      ["missing current", (({ current: _c, ...rest }) => rest)(valid())],
      ["null", null],
    ];
    for (const [why, body] of bad) {
      expect(pageBodyOk(body as PageBody), why).toBe(false);
      expect(await c.createPage(body as PageBody), why).toEqual({ kind: "down", code: "refused-body" });
      expect(await c.updatePage(7, body as PageBody), why).toEqual({ kind: "down", code: "refused-body" });
    }
    for (const id of [0, 1.5, -3, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 60]) {
      expect(await c.updatePage(id, valid()), String(id)).toEqual({ kind: "down", code: "refused-body" });
    }
    expect(seen).toHaveLength(2);
    expect(pageBodyOk(valid())).toBe(true);
  });

  it("the Sage's page is named Grand Sage whatever the language", async () => {
    vi.resetModules();
    const i18n = await import("../../core/i18n.js");
    i18n.setLanguage("en");
    try {
      const fresh = await import("../coach/lcuClient.js");
      expect(fresh.SAGE_PAGE_NAME).toBe("Grand Sage");
      expect(SAGE_PAGE_NAME).toBe("Grand Sage");
    } finally {
      i18n.setLanguage("fr");
    }
  });

  it("a request's method is read once", async () => {
    const certs = makeTestCerts(tmp());
    const { port, seen } = await serve(certs, ok);
    let reads = 0;
    const forged = { get method() { reads++; return reads === 1 ? "GET" : "DELETE"; }, path: "/lol-perks/v1/pages/1" };
    const r = await pinned(certs.ca, port).request(forged as unknown as PinnedRequest);
    expect(r).toMatchObject({ kind: "ok", status: 200 });
    expect(reads).toBe(1);
    expect(seen.map((s) => s.method)).toEqual(["GET"]);
  });

  it("a request's body is read once", async () => {
    const certs = makeTestCerts(tmp());
    const { port, seen } = await serve(certs, ok);
    let reads = 0;
    const smuggled = "x\r\n\r\nPUT /lol-perks/v1/pages/1 HTTP/1.1\r\nhost: 127.0.0.1\r\ncontent-length: 2\r\n\r\n{}";
    const forged = { method: "POST", path: "/lol-perks/v1/pages", get body() { reads++; return reads === 1 ? "x" : smuggled; } };
    const r = await pinned(certs.ca, port).request(forged as unknown as PinnedRequest);
    expect(r).toMatchObject({ kind: "ok", status: 200 });
    await new Promise((res) => setTimeout(res, 50));
    expect(reads).toBe(1);
    expect(seen.map((s) => [s.method, s.body])).toEqual([["POST", "x"]]);
  });

  it("a request with a field of the wrong type or a throwing field sends nothing", async () => {
    const certs = makeTestCerts(tmp());
    const { port, seen, sockets } = await serve(certs, ok);
    const p = pinned(certs.ca, port);
    expect(await p.request({ method: "POST", path: "/x", body: 5 } as unknown as PinnedRequest)).toEqual({ kind: "down", code: "refused-body" });
    expect(await p.request({ method: "GET", path: 5 } as unknown as PinnedRequest)).toEqual({ kind: "down", code: "refused-path" });
    expect(await p.request({ method: ["GET"], path: "/x" } as unknown as PinnedRequest)).toEqual({ kind: "down", code: "refused-method" });
    const throwing = { get method(): string { throw new Error("trap"); }, path: "/x" };
    expect(await p.request(throwing as unknown as PinnedRequest)).toEqual({ kind: "down", code: "refused-request" });
    expect(seen).toHaveLength(0);
    expect(sockets).toHaveLength(0);
  });

  it("a rune page that changes under the check is refused", async () => {
    const certs = makeTestCerts(tmp());
    const { port, seen } = await serve(certs, ok);
    const c = lcu(certs.ca, port);
    let reads = 0;
    const turning = { ...valid() } as Record<string, unknown>;
    Object.defineProperty(turning, "name", { enumerable: true, get: () => (reads++ === 0 ? SAGE_PAGE_NAME : "Ma page") });
    const throwing = { ...valid() } as Record<string, unknown>;
    Object.defineProperty(throwing, "subStyleId", { enumerable: true, get: () => { throw new Error("trap"); } });
    const trap = new Proxy(valid(), { getOwnPropertyDescriptor: () => { throw new Error("trap"); } });
    let lengths = 0;
    const growing = { ...valid(), selectedPerkIds: new Proxy(valid().selectedPerkIds, { get: (t, k) => (k === "length" ? (lengths++ === 0 ? 9 : 12) : Reflect.get(t, k)) }) };
    for (const [why, body] of [["turning name", turning], ["throwing getter", throwing], ["throwing trap", trap], ["growing perks", growing]] as const) {
      expect(() => pageBodyOk(body as unknown as PageBody), why).not.toThrow();
      expect(await c.createPage(body as unknown as PageBody), why).toEqual({ kind: "down", code: "refused-body" });
      expect(await c.updatePage(3, body as unknown as PageBody), why).toEqual({ kind: "down", code: "refused-body" });
    }
    expect(seen).toHaveLength(0);
    // A fresh turning page per call, sent before anything else reads it: the accessor is refused unread.
    const fresh = (): { body: PageBody; reads: () => number } => {
      let n = 0;
      const b = { ...valid() } as Record<string, unknown>;
      Object.defineProperty(b, "name", { enumerable: true, get: () => (n++ === 0 ? SAGE_PAGE_NAME : "Ma page") });
      return { body: b as unknown as PageBody, reads: () => n };
    };
    const a = fresh();
    expect(await c.createPage(a.body)).toEqual({ kind: "down", code: "refused-body" });
    const u = fresh();
    expect(await c.updatePage(3, u.body)).toEqual({ kind: "down", code: "refused-body" });
    const k = fresh();
    expect(pageBodyOk(k.body)).toBe(false);
    expect([a.reads(), u.reads(), k.reads()]).toEqual([0, 0, 0]);
    expect(seen).toHaveLength(0);
  });

  it("sends the checked copy, not the caller's object", async () => {
    const certs = makeTestCerts(tmp());
    const { port, seen } = await serve(certs, ok);
    const c = lcu(certs.ca, port);
    const evil = { name: "Ma page", primaryStyleId: 1, subStyleId: 2, selectedPerkIds: [1], current: false, id: 9 };
    const inherited = Object.assign(Object.create({ toJSON: () => evil }), valid()) as PageBody;
    const perks = valid().selectedPerkIds as number[] & { toJSON?: () => unknown };
    perks.toJSON = () => [1, 2, 3];
    const ownedJson = { ...valid(), selectedPerkIds: perks };
    expect(await c.createPage(inherited)).toMatchObject({ kind: "ok" });
    expect(await c.updatePage(4, ownedJson)).toMatchObject({ kind: "ok" });
    expect(seen.map((s) => JSON.parse(s.body))).toEqual([valid(), valid()]);
  });

  it("LCU_PATHS cannot be rewritten", () => {
    expect(Object.isFrozen(LCU_PATHS)).toBe(true);
    expect(() => { (LCU_PATHS as Record<string, string>).phase = "/lol-perks/v1/pages/1"; }).toThrow(TypeError);
    expect(() => { (LCU_PATHS as Record<string, string>).extra = "/x"; }).toThrow(TypeError);
    expect(LCU_PATHS.phase).toBe("/lol-gameflow/v1/gameflow-phase");
    expect(Object.hasOwn(LCU_PATHS, "extra")).toBe(false);
  });

  it("the client has five members", () => {
    const c = createLcuClient({ ca: "x", auth: { port: 54321, password: PASSWORD } });
    closers.push(c);
    expect(Object.keys(c).sort()).toEqual(["close", "createPage", "get", "peer", "updatePage"]);
    for (const file of ["pinnedHttps.ts", "lcuClient.ts"]) {
      expect(readFileSync(join(HERE, "..", "coach", file), "utf8"), file).not.toMatch(/delete/i);
    }
  });

  it("the password is never exposed", async () => {
    const certs = makeTestCerts(tmp());
    const { port } = await serve(certs, ok);
    const c = lcu(certs.ca, port);
    await c.get("phase");
    expect(JSON.stringify(c)).not.toContain("AbCdEf");
    const peer = c.peer();
    expect(peer).not.toBeNull();
    for (const v of Object.values(peer!)) expect(v).not.toContain("AbCdEf");
    for (const v of Object.values(c)) expect(String(v)).not.toContain("AbCdEf");
  });

  it("gives up after the timeout", async () => {
    const certs = makeTestCerts(tmp());
    const { port, sockets } = await serve(certs, () => {});
    const start = Date.now();
    const r = await lcu(certs.ca, port, 100).get("phase");
    expect(Date.now() - start).toBeLessThan(400);
    expect(r).toEqual({ kind: "down", code: "timeout" });
    expect(sockets).toHaveLength(1);
    await new Promise<void>((resolve) => (sockets[0]!.closed ? resolve() : sockets[0]!.once("close", () => resolve())));
    expect(sockets[0]!.destroyed).toBe(true);
  });

  it("stops past LCU_MAX_BYTES", async () => {
    const certs = makeTestCerts(tmp());
    const chunk = Buffer.alloc(64 * 1024, 0x61);
    const total = 9 * 1024 * 1024;
    let written = 0;
    const { port } = await serve(certs, (_req, res) => {
      res.writeHead(200);
      const pump = (): void => {
        while (written < total) {
          written += chunk.length;
          if (!res.write(chunk)) { res.once("drain", pump); return; }
        }
        res.end();
      };
      res.on("error", () => {});
      pump();
    });
    expect(total).toBeGreaterThan(LCU_MAX_BYTES);
    expect(await lcu(certs.ca, port).get("items")).toEqual({ kind: "tooBig" });
  });

  it("does not follow a redirect", async () => {
    const certs = makeTestCerts(tmp());
    let otherHits = 0;
    const other = createHttpServer((_req, res) => { otherHits++; res.end(); });
    other.on("connection", () => otherHits++);
    servers.push(other);
    await new Promise<void>((r) => other.listen(0, LCU_HOST, r));
    const otherPort = (other.address() as AddressInfo).port;
    const { port } = await serve(certs, (_req, res) => {
      res.writeHead(302, { location: `http://${LCU_HOST}:${otherPort}/` });
      res.end();
    });
    const r = await lcu(certs.ca, port).get("pages");
    expect(r).toMatchObject({ kind: "ok", status: 302 });
    await new Promise((r) => setTimeout(r, 50));
    expect(otherHits).toBe(0);
  });

  it("every read sends its own path", async () => {
    const certs = makeTestCerts(tmp());
    const { port, seen } = await serve(certs, ok);
    const c = lcu(certs.ca, port);
    for (const read of Object.keys(LCU_PATHS) as LcuRead[]) await c.get(read);
    expect(seen.map((s) => [s.method, s.path])).toEqual(Object.values(LCU_PATHS).map((p) => ["GET", p]));
  });
});

describe("readLockfile", () => {
  it("reads the auth through the given reader", () => {
    const calls: Array<[string, number]> = [];
    const auth = readLockfile((path, max) => { calls.push([path, max]); return LOCK; }, "/some/lockfile");
    expect(auth).toEqual({ port: 54321, password: PASSWORD });
    expect(calls).toEqual([["/some/lockfile", LOCKFILE_MAX_BYTES]]);
  });

  it("gives null for no file, a throwing reader or a long text", () => {
    expect(readLockfile(() => null)).toBeNull();
    expect(readLockfile(() => { throw new Error("EACCES"); })).toBeNull();
    expect(readLockfile(() => LOCK.padEnd(300, " "))).toBeNull();
    expect(readLockfile(() => "x".repeat(300))).toBeNull();
  });

  it("the default reader reads a regular file", () => {
    const dir = tmp();
    const file = join(dir, "lockfile");
    writeFileSync(file, LOCK);
    expect(readLockfile(undefined, file)).toEqual({ port: 54321, password: PASSWORD });
  });

  it("the default reader refuses a symlink, a directory, a missing file and a long file", () => {
    const dir = tmp();
    const file = join(dir, "real");
    writeFileSync(file, LOCK);
    const link = join(dir, "lockfile");
    symlinkSync(file, link);
    expect(readLockfile(undefined, link)).toBeNull();
    expect(readLockfile(undefined, dir)).toBeNull();
    expect(readLockfile(undefined, join(dir, "missing"))).toBeNull();
    const long = join(dir, "long");
    writeFileSync(long, LOCK + "\n" + " ".repeat(LOCKFILE_MAX_BYTES));
    expect(readLockfile(undefined, long)).toBeNull();
  });
});
