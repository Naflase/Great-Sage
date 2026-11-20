import { execFileSync } from "node:child_process";
import { X509Certificate } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { createServer as createHttpServer, type Server as HttpServer } from "node:http";
import { createServer, type Server } from "node:https";
import type { AddressInfo, Socket } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { RIOT_ROOT_CA_PEM, RIOT_ROOT_CA_SHA256 } from "../../core/coach/riotRootCa.js";
import { makeTestCerts, type TestCerts } from "../../e2e/testCerts.js";
import { createLiveClient, LIVE_HOST, MAX_BODY_BYTES, type LiveClient } from "../coach/liveClient.js";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const servers: (Server | HttpServer)[] = [];
const clients: LiveClient[] = [];
afterEach(async () => {
  while (clients.length) clients.pop()!.close();
  while (servers.length) {
    const s = servers.pop()!;
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
});

function tmp(): string {
  return mkdtempSync(join(tmpdir(), "sage-coach-tls-"));
}

function selfSignedLeaf(): { cert: string; key: string } {
  const dir = tmp();
  execFileSync("/usr/bin/openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=Self Leaf",
    "-addext", "subjectAltName=IP:127.0.0.1", "-keyout", "k.pem", "-out", "c.pem"], { cwd: dir, stdio: "ignore" });
  return { cert: readFileSync(join(dir, "c.pem"), "utf8"), key: readFileSync(join(dir, "k.pem"), "utf8") };
}

type Handler = Parameters<typeof createServer>[1];
async function serve(tls: { cert: string; key: string }, handler: Handler): Promise<{ port: number; hits: () => number; sockets: Socket[] }> {
  let hits = 0;
  const sockets: Socket[] = [];
  const server = createServer({ cert: tls.cert, key: tls.key }, (req, res) => {
    hits++;
    handler!(req, res);
  });
  server.on("secureConnection", (s) => sockets.push(s));
  server.on("tlsClientError", () => {});
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, LIVE_HOST, r));
  return { port: (server.address() as AddressInfo).port, hits: () => hits, sockets };
}

function client(ca: string, port: number, timeoutMs?: number): LiveClient {
  const c = createLiveClient({ ca, port, timeoutMs });
  clients.push(c);
  return c;
}

const json: Handler = (_req, res) => {
  res.writeHead(200, { "content-type": "application/json" });
  res.end('{"a":1}');
};

describe("coach live client", () => {
  it("returns the body when the leaf is signed by the given CA", async () => {
    const certs = makeTestCerts(tmp());
    const { port } = await serve(certs, json);
    const c = client(certs.ca, port);
    expect(await c.get()).toEqual({ kind: "ok", status: 200, body: '{"a":1}' });
    expect(c.peer()?.san).toBe("IP Address:127.0.0.1");
    expect(c.peer()?.fingerprint256).toBe(new X509Certificate(certs.cert).fingerprint256);
  });

  it("refuses a leaf signed by another CA", async () => {
    const mine: TestCerts = makeTestCerts(tmp());
    const other = makeTestCerts(tmp());
    const { port, hits } = await serve(other, json);
    const r = await client(mine.ca, port).get();
    expect(r.kind).toBe("tls");
    expect(hits()).toBe(0);
  });

  it("refuses a self-signed leaf", async () => {
    const mine = makeTestCerts(tmp());
    const { port, hits } = await serve(selfSignedLeaf(), json);
    const r = await client(mine.ca, port).get();
    expect(r.kind).toBe("tls");
    expect(hits()).toBe(0);
  });

  it("refuses a leaf that does not name 127.0.0.1", async () => {
    const certs = makeTestCerts(tmp(), { san: "DNS:example.test" });
    const { port, hits } = await serve(certs, json);
    const r = await client(certs.ca, port).get();
    expect(r).toMatchObject({ kind: "tls", code: "ERR_TLS_CERT_ALTNAME_INVALID" });
    if (r.kind !== "tls") throw new Error("expected tls");
    expect(r.peer).not.toBeNull();
    expect(r.peer!.san).toBe("DNS:example.test");
    expect(hits()).toBe(0);
  });

  it("reports down when nothing listens", async () => {
    const certs = makeTestCerts(tmp());
    const { port } = await serve(certs, json);
    const s = servers.pop()!;
    await new Promise((r) => s.close(r));
    expect(await client(certs.ca, port).get()).toEqual({ kind: "down", code: "ECONNREFUSED" });
  });

  it("gives up after the timeout", async () => {
    const certs = makeTestCerts(tmp());
    const { port, sockets } = await serve(certs, () => {});
    const start = Date.now();
    const r = await client(certs.ca, port, 100).get();
    expect(Date.now() - start).toBeLessThan(400);
    expect(r).toEqual({ kind: "down", code: "timeout" });
    expect(sockets).toHaveLength(1);
    await new Promise<void>((resolve) => (sockets[0]!.closed ? resolve() : sockets[0]!.once("close", () => resolve())));
    expect(sockets[0]!.destroyed).toBe(true);
  });

  it("stops reading past MAX_BODY_BYTES", async () => {
    const certs = makeTestCerts(tmp());
    const chunk = Buffer.alloc(64 * 1024, 0x61);
    const total = 3 * 1024 * 1024;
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
    expect(total).toBeGreaterThan(MAX_BODY_BYTES);
    expect(await client(certs.ca, port).get()).toEqual({ kind: "tooBig" });
  });

  it("does not follow a redirect", async () => {
    const certs = makeTestCerts(tmp());
    let otherHits = 0;
    const other = createHttpServer((_req, res) => { otherHits++; res.end(); });
    other.on("connection", () => otherHits++);
    servers.push(other);
    await new Promise<void>((r) => other.listen(0, LIVE_HOST, r));
    const otherPort = (other.address() as AddressInfo).port;
    const { port } = await serve(certs, (_req, res) => {
      res.writeHead(302, { location: `http://${LIVE_HOST}:${otherPort}/` });
      res.end();
    });
    const r = await client(certs.ca, port).get();
    expect(r).toMatchObject({ kind: "ok", status: 302 });
    await new Promise((r) => setTimeout(r, 50));
    expect(otherHits).toBe(0);
  });

  it("the bundled root parses and matches its fingerprint", () => {
    const root = new X509Certificate(RIOT_ROOT_CA_PEM);
    expect(root.fingerprint256).toBe(RIOT_ROOT_CA_SHA256);
    // Riot publishes an X.509 v1 root: it carries no basicConstraints extension, so Node
    // reports `ca === false`. What makes it a root is that it issued and signed itself.
    expect(root.subject).toBe(root.issuer);
    expect(root.checkIssued(root)).toBe(true);
    expect(root.verify(root.publicKey)).toBe(true);
    expect(root.subject).toContain("Riot Games");
    expect(Date.parse(root.validTo)).toBeGreaterThan(Date.now());
  });

  it("no source disables TLS verification", () => {
    const banned: (string | RegExp)[] = [/rejectUnauthorized\s*:\s*false/, "NODE_TLS_REJECT_UNAUTHORIZED", "ignore-certificate-errors", "setCertificateVerifyProc"];
    const hit = (text: string, b: string | RegExp): boolean => (typeof b === "string" ? text.includes(b) : b.test(text));
    for (const spelling of ["rejectUnauthorized:false", "rejectUnauthorized : false", "rejectUnauthorized: false"]) expect(hit(spelling, banned[0]), spelling).toBe(true);
    const found: string[] = [];
    let scanned = 0;
    for (const top of ["brain", "core", "electron", "ui", "scripts", "e2e"]) {
      for (const entry of readdirSync(join(APP, top), { recursive: true, withFileTypes: true })) {
        if (!entry.isFile() || !/\.(ts|cts)$/.test(entry.name)) continue;
        const path = join(entry.parentPath, entry.name);
        if (relative(APP, path).split("/").includes("tests")) continue;
        scanned++;
        const text = readFileSync(path, "utf8");
        for (const b of banned) if (hit(text, b)) found.push(`${relative(APP, path)}: ${String(b)}`);
      }
    }
    expect(scanned).toBeGreaterThan(50);
    expect(found).toEqual([]);
  });
});
