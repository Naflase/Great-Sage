import { request } from "node:http";
import { connect } from "node:net";
import { chmodSync, lchmodSync, mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Beat, Dependencies } from "../../core/beats.js";
import { readOrCreateToken, startBeatServer, writeTokenFile, type BeatServerOptions } from "../beatServer.js";

const NOW = Date.parse("2026-09-29T10:00:00Z");
const valid: Beat = { time: NOW - 60_000, project: "/Users/u/proj", file: "src/app.ts", language: "typescript", branch: "main", isWrite: false, editor: "vscode" };
const deps: Dependencies = { project: "/Users/u/proj", actif: true, noms: ["react", "@types/node"] };
const HEX64 = /^[0-9a-f]{64}$/;

type Server = Awaited<ReturnType<typeof startBeatServer>>;
const open: Server[] = [];
afterEach(async () => {
  while (open.length) await open.pop()!.close();
});

function tokenFile(): string {
  return join(mkdtempSync(join(tmpdir(), "sage-beats-")), "Grand Sage", "battements.json");
}

async function start(extra: Partial<BeatServerOptions> = {}) {
  const file = extra.tokenFile ?? tokenFile();
  const onBeats = vi.fn<(b: Beat[]) => void>();
  const onDependencies = vi.fn<(d: Dependencies) => void>();
  const server = await startBeatServer({ tokenFile: file, now: () => NOW, onBeats, onDependencies, ...extra });
  open.push(server);
  const saved = JSON.parse(readFileSync(file, "utf8")) as { version: number; port: number; jeton: string };
  const good = { Authorization: "Bearer " + saved.jeton, "Content-Type": "application/json" };
  return { file, server, saved, good, onBeats: (extra.onBeats as typeof onBeats) ?? onBeats, onDependencies: (extra.onDependencies as typeof onDependencies) ?? onDependencies };
}

interface Answer { status: number; body: string; headers: Record<string, string | string[] | undefined> }

/** node:http sends exactly the headers given (Host included) — undici's fetch may not. */
function raw(port: number, method: string, path: string, headers: Record<string, string>, body?: string | Buffer): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, method, path, headers: { Host: `127.0.0.1:${port}`, ...headers }, setHost: false }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8"), headers: res.headers }));
    });
    req.on("error", reject);
    if (body !== undefined) req.end(body);
    else req.end();
  });
}

const beatsBody = (...beats: unknown[]) => JSON.stringify({ battements: beats });

describe("token file", () => {
  it("the token file is private", async () => {
    const { file, server, saved } = await start();
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(statSync(join(file, "..")).mode & 0o777).toBe(0o700);
    expect(saved).toEqual({ version: 1, port: server.port, jeton: expect.stringMatching(HEX64) });
  });

  it("the token survives a restart, the port may change", async () => {
    const first = await start();
    await open.pop()!.close();
    const second = await start({ tokenFile: first.file });
    expect(second.saved.jeton).toBe(first.saved.jeton);
    expect(second.saved.port).toBe(second.server.port);
  });

  it("a token file readable by others is replaced", async () => {
    const file = tokenFile();
    mkdirSync(join(file, ".."), { recursive: true });
    const old = "a".repeat(64);
    writeFileSync(file, JSON.stringify({ version: 1, port: 1, jeton: old }));
    chmodSync(file, 0o644);
    const { saved } = await start({ tokenFile: file });
    expect(saved.jeton).not.toBe(old);
    expect(saved.jeton).toMatch(HEX64);
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it("a token is never taken through a symlink", () => {
    const root = mkdtempSync(join(tmpdir(), "sage-beats-"));
    const target = join(root, "elsewhere.json");
    const old = "b".repeat(64);
    writeFileSync(target, JSON.stringify({ version: 1, port: 1, jeton: old }), { mode: 0o600 });
    chmodSync(target, 0o600);
    const link = join(root, "battements.json");
    symlinkSync(target, link);
    lchmodSync(link, 0o600); // macOS: the link itself looks private too
    expect(readOrCreateToken(link)).not.toBe(old);
  });

  it("reuses a valid private token, refuses a malformed one", () => {
    const file = join(mkdtempSync(join(tmpdir(), "sage-beats-")), "battements.json");
    writeTokenFile(file, { version: 1, port: 0, jeton: "c".repeat(64) });
    expect(readOrCreateToken(file)).toBe("c".repeat(64));
    writeTokenFile(file, { version: 1, port: 0, jeton: "C".repeat(64) });
    expect(readOrCreateToken(file)).toMatch(HEX64);
    expect(readOrCreateToken(file)).not.toBe("C".repeat(64));
  });

  it("a token left with a port (no clean shutdown) is replaced; a port 0 keeps it", () => {
    const file = join(mkdtempSync(join(tmpdir(), "sage-beats-")), "battements.json");
    writeTokenFile(file, { version: 1, port: 0, jeton: "d".repeat(64) });
    expect(readOrCreateToken(file)).toBe("d".repeat(64));
    writeTokenFile(file, { version: 1, port: 51234, jeton: "d".repeat(64) });
    const fresh = readOrCreateToken(file);
    expect(fresh).toMatch(HEX64);
    expect(fresh).not.toBe("d".repeat(64));
    writeFileSync(file, JSON.stringify({ version: 1, jeton: "e".repeat(64) }), { mode: 0o600 });
    expect(readOrCreateToken(file)).not.toBe("e".repeat(64));
  });

  it("a crash leaves the port: the next start rotates the token", async () => {
    const first = await start();
    // No close(): the file still holds the live port, as after a crash.
    const second = await start({ tokenFile: first.file });
    expect(second.saved.jeton).not.toBe(first.saved.jeton);
  });

  it("a failed port 0 rewrite at close is logged, never the token", async () => {
    const log = vi.fn<(line: string) => void>();
    const { file, server, saved } = await start({ log });
    open.pop();
    mkdirSync(join(`${file}.tmp`, "x"), { recursive: true }); // a folder at the temporary path: the rewrite fails
    await server.close();
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0][0]).toMatch(/^\[battements\] /);
    expect(log.mock.calls[0][0]).not.toContain(saved.jeton);
  });

  it("the server listens on 127.0.0.1 only", async () => {
    const { server } = await start();
    expect(server.address()).toBe("127.0.0.1");
  });
});

describe("requests", () => {
  type Row = [string, number, (port: number, good: Record<string, string>) => Promise<Answer>];
  const body = beatsBody(valid);
  const rows: Row[] = [
    ["404 on another path", 404, (p, g) => raw(p, "POST", "/autre", g, body)],
    ["405 on GET", 405, (p, g) => raw(p, "GET", "/battement", g)],
    ["405 on OPTIONS", 405, (p, g) => raw(p, "OPTIONS", "/battement", { ...g, Origin: "http://evil.test", "Access-Control-Request-Method": "POST" })],
    ["403 with an Origin", 403, (p, g) => raw(p, "POST", "/battement", { ...g, Origin: "http://evil.test" }, body)],
    ["403 with Sec-Fetch-Site", 403, (p, g) => raw(p, "POST", "/battement", { ...g, "Sec-Fetch-Site": "same-site" }, body)],
    ["403 with Host localhost", 403, (p, g) => raw(p, "POST", "/battement", { ...g, Host: `localhost:${p}` }, body)],
    ["403 with Host evil.test", 403, (p, g) => raw(p, "POST", "/battement", { ...g, Host: "evil.test" }, body)],
    ["401 without Authorization", 401, (p) => raw(p, "POST", "/battement", { "Content-Type": "application/json" }, body)],
    ["401 with 64 zeros", 401, (p, g) => raw(p, "POST", "/battement", { ...g, Authorization: "Bearer " + "0".repeat(64) }, body)],
    ["401 with a short token", 401, (p, g) => raw(p, "POST", "/battement", { ...g, Authorization: "Bearer abc" }, body)],
    ["415 with text/plain", 415, (p, g) => raw(p, "POST", "/battement", { ...g, "Content-Type": "text/plain" }, body)],
    ["413 with a 70 000-byte body", 413, (p, g) => raw(p, "POST", "/battement", g, "x".repeat(70_000))],
    ["400 on unreadable JSON", 400, (p, g) => raw(p, "POST", "/battement", g, "{")],
    ["400 on an empty batch", 400, (p, g) => raw(p, "POST", "/battement", g, '{"battements":[]}')],
  ];

  it.each(rows)("%s", async (_name, status, send) => {
    const { server, good, onBeats, onDependencies } = await start();
    const answer = await send(server.port, good);
    expect(answer.status).toBe(status);
    expect(answer.body).toBe("");
    expect(Object.keys(answer.headers).some((h) => h.startsWith("access-control-"))).toBe(false);
    expect(onBeats).not.toHaveBeenCalled();
    expect(onDependencies).not.toHaveBeenCalled();
  });

  it("200 on a valid beat, through fetch as the editor sends it", async () => {
    const { server, good, onBeats } = await start();
    const res = await fetch(`http://127.0.0.1:${server.port}/battement`, { method: "POST", headers: { ...good, "Content-Type": "application/json; charset=utf-8" }, body: beatsBody(valid) });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ recus: 1, refuses: 0 });
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    expect(onBeats).toHaveBeenCalledTimes(1);
    expect(onBeats).toHaveBeenCalledWith([valid]);
  });

  it("413 on a declared Content-Length over the limit, before any body byte", async () => {
    const { server, good, onBeats } = await start();
    const answer = await new Promise<number>((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port: server.port, method: "POST", path: "/battement", headers: { ...good, "Content-Length": "65537" } }, (res) => {
        resolve(res.statusCode ?? 0);
        res.resume();
        req.destroy();
      });
      req.on("error", (e) => (e.message.includes("socket hang up") ? undefined : reject(e)));
      req.flushHeaders();
    });
    expect(answer).toBe(413);
    expect(onBeats).not.toHaveBeenCalled();
  });

  it("413 when a chunked body streams past the limit", async () => {
    const { server, good, onDependencies } = await start();
    const answer = await new Promise<number>((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port: server.port, method: "POST", path: "/dependances", headers: { ...good, "Transfer-Encoding": "chunked" } }, (res) => {
        resolve(res.statusCode ?? 0);
        res.resume();
      });
      req.on("error", () => undefined);
      setTimeout(() => reject(new Error("no answer")), 3_000).unref();
      const chunk = "x".repeat(8_192);
      let sent = 0;
      const pump = () => {
        while (sent < 40 * 1024 && !req.destroyed) {
          sent += chunk.length;
          if (!req.write(chunk)) return void req.once("drain", pump);
        }
      };
      pump();
    });
    expect(answer).toBe(413);
    expect(onDependencies).not.toHaveBeenCalled();
  });

  it("a partly bad batch", async () => {
    const { server, good, onBeats } = await start();
    const answer = await raw(server.port, "POST", "/battement", good, beatsBody(valid, { ...valid, content: "x" }));
    expect(answer.status).toBe(200);
    expect(JSON.parse(answer.body)).toEqual({ recus: 1, refuses: 1 });
    expect(onBeats).toHaveBeenCalledWith([valid]);
  });

  it("does not echo request data in its answer", async () => {
    const { server, good } = await start();
    const answer = await raw(server.port, "POST", "/battement", good, beatsBody({ ...valid, content: "<script>alert(1)</script>" }));
    expect(answer.status).toBe(200);
    expect(answer.body).toBe('{"recus":0,"refuses":1}');
  });

  it("flood: the fourth beat over maxPerMinute 3 gets 429, and a batch that would overflow is refused whole", async () => {
    const { server, good, onBeats } = await start({ maxPerMinute: 3 });
    for (let i = 0; i < 3; i++) expect((await raw(server.port, "POST", "/battement", good, beatsBody(valid))).status).toBe(200);
    expect((await raw(server.port, "POST", "/battement", good, beatsBody(valid))).status).toBe(429);
    expect(onBeats).toHaveBeenCalledTimes(3);

    const other = await start({ maxPerMinute: 3 });
    expect((await raw(other.server.port, "POST", "/battement", other.good, beatsBody(valid, valid))).status).toBe(200);
    expect((await raw(other.server.port, "POST", "/battement", other.good, beatsBody(valid, valid))).status).toBe(429);
    expect(other.onBeats).toHaveBeenCalledTimes(1);
  });

  it("the rate window slides after 60 s", async () => {
    let now = NOW;
    const { server, good } = await start({ maxPerMinute: 1, now: () => now });
    expect((await raw(server.port, "POST", "/battement", good, beatsBody(valid))).status).toBe(200);
    expect((await raw(server.port, "POST", "/battement", good, beatsBody(valid))).status).toBe(429);
    now += 60_001;
    expect((await raw(server.port, "POST", "/battement", good, beatsBody({ ...valid, time: now - 1_000 }))).status).toBe(200);
  });

  it("/dependances: valid, inactive and invalid", async () => {
    const { server, good, onDependencies, onBeats } = await start();
    const a = await raw(server.port, "POST", "/dependances", good, JSON.stringify({ ...deps, noms: ["React", "@types/node", "a b"] }));
    expect(a.status).toBe(200);
    expect(JSON.parse(a.body)).toEqual({ recus: 1, refuses: 0 });
    expect(onDependencies).toHaveBeenLastCalledWith({ project: "/Users/u/proj", actif: true, noms: ["@types/node", "react"] });
    const b = await raw(server.port, "POST", "/dependances", good, JSON.stringify({ ...deps, actif: false }));
    expect(b.status).toBe(200);
    expect(onDependencies).toHaveBeenLastCalledWith({ project: "/Users/u/proj", actif: false, noms: [] });
    const c = await raw(server.port, "POST", "/dependances", good, JSON.stringify({ ...deps, extra: 1 }));
    expect(c.status).toBe(400);
    expect(onDependencies).toHaveBeenCalledTimes(2);
    expect(onBeats).not.toHaveBeenCalled();
  });

  it("a failing sink does not kill the server", async () => {
    const onBeats = vi.fn<(b: Beat[]) => void>(() => {
      throw new Error("disk full /secret/path");
    });
    const { server, good } = await start({ onBeats });
    const first = await raw(server.port, "POST", "/battement", good, beatsBody(valid));
    expect(first.status).toBe(200);
    expect(first.body).not.toContain("disk full");
    const second = await raw(server.port, "POST", "/battement", good, beatsBody(valid));
    expect(second.status).toBe(200);
    expect(onBeats).toHaveBeenCalledTimes(2);
  });

  it("all-refused requests still count against the rate limit", async () => {
    const { server, good } = await start({ maxPerMinute: 3 });
    const bad = beatsBody({ ...valid, content: "x" });
    for (let i = 0; i < 3; i++) expect((await raw(server.port, "POST", "/battement", good, bad)).status).toBe(200);
    expect((await raw(server.port, "POST", "/battement", good, bad)).status).toBe(429);
  });
});

describe("connections", () => {
  it("an idle connection that sends nothing is closed", async () => {
    const { server } = await start({ idleMs: 200 });
    const began = Date.now();
    const closedAfter = await new Promise<number>((resolve, reject) => {
      const s = connect(server.port, "127.0.0.1");
      s.on("error", () => undefined);
      s.on("close", () => resolve(Date.now() - began));
      setTimeout(() => reject(new Error("still open")), 3_000).unref();
    });
    expect(closedAfter).toBeLessThan(2_000);
  });

  it("close() leaves port 0 in the token file and keeps the token", async () => {
    const { file, saved } = await start();
    await open.pop()!.close();
    const after = JSON.parse(readFileSync(file, "utf8")) as typeof saved;
    expect(after).toEqual({ version: 1, port: 0, jeton: saved.jeton });
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });
});


describe("POST /projet", () => {
  const project = { project: "/projets/été calme", editor: "Visual Studio Code" };
  it("accepts the project and isolates a failing sink", async () => {
    const onProject = vi.fn();
    const { server, good } = await start({ onProject });
    expect((await raw(server.port, "POST", "/projet", good, JSON.stringify(project))).status).toBe(200);
    expect(onProject).toHaveBeenCalledWith(project);
    onProject.mockImplementation(() => { throw new Error("sink failed"); });
    expect((await raw(server.port, "POST", "/projet", good, JSON.stringify(project))).status).toBe(200);
  });
  it("requires the token and validates the body", async () => {
    const onProject = vi.fn();
    const { server, good } = await start({ onProject });
    expect((await raw(server.port, "POST", "/projet", { "Content-Type": "application/json" }, JSON.stringify(project))).status).toBe(401);
    expect((await raw(server.port, "POST", "/projet", good, JSON.stringify({ ...project, project: "src" }))).status).toBe(400);
    expect(onProject).not.toHaveBeenCalled();
  });
  it("shares the Host, Origin, body size and rate gates", async () => {
    const { server, good } = await start({ maxPerMinute: 1 });
    const body = JSON.stringify(project);
    for (const headers of [{ ...good, Host: "evil.test" }, { ...good, Origin: "http://evil.test" }, { ...good, "Sec-Fetch-Site": "same-site" }]) {
      expect((await raw(server.port, "POST", "/projet", headers, body)).status).toBe(403);
    }
    expect((await raw(server.port, "POST", "/projet", good, "x".repeat(2049))).status).toBe(413);
    expect((await raw(server.port, "POST", "/projet", good, body)).status).toBe(200);
    expect((await raw(server.port, "POST", "/dependances", good, JSON.stringify(deps))).status).toBe(429);
  });
});
