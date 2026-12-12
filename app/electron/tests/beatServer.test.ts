import { request } from "node:http";
import { connect } from "node:net";
import { chmodSync, lchmodSync, mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Beat, Dependencies } from "../../core/beats.js";
import type { Order } from "../../core/learnTypes.js";
import { LEARN_WAITS_MAX, readOrCreateToken, startBeatServer, writeTokenFile, type BeatServerOptions, type LearnPorts } from "../beatServer.js";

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

describe("/apprendre/*", () => {
  const FENETRE = "f0a1b2c3d4e5f607";
  const PROJET = "/Users/moi/projets/site";
  const lignes = Array.from({ length: 14 }, (_, i) => `  const v${i} = ${i};`);
  const extrait = {
    projet: PROJET, fichier: "src/app.ts", langage: "typescript", cle: "src/app.ts#App/run", empreinte: "0123456789abcdef",
    symbole: "run", debut: 10, numeros: lignes.map((_, i) => 10 + i), lignes, replieesAvant: 0, replieesApres: 0, appels: ["fetch"],
  };
  const bodies: Record<string, string> = {
    attente: JSON.stringify({ fenetre: FENETRE, projet: PROJET }),
    evenement: JSON.stringify({ type: "enregistre", projet: PROJET, fichier: "src/app.ts" }),
    expliquer: JSON.stringify({ fenetre: FENETRE, extrait, niveau: 1, zoom: "lignes" }),
    feuille: JSON.stringify({ fenetre: FENETRE, projet: PROJET, fichiers: [] }),
    verifier: JSON.stringify({ fenetre: FENETRE, projet: PROJET, etape: "etape-1", extrait }),
  };
  const limits: Record<string, number> = { attente: 2_048, evenement: 4_096, expliquer: 16_384, feuille: 49_152, verifier: 16_384 };
  const order: Order = { type: "annonce", projet: PROJET };

  function ports(over: Partial<LearnPorts> = {}) {
    return {
      wait: vi.fn<LearnPorts["wait"]>(async () => []),
      explain: vi.fn<LearnPorts["explain"]>(async () => ({ animation: null, raison: "horsLigne" as const })),
      roadmap: vi.fn<LearnPorts["roadmap"]>(async () => ({ feuille: null })),
      verify: vi.fn<LearnPorts["verify"]>(async () => ({ tient: true, raison: "ok" })),
      event: vi.fn<LearnPorts["event"]>(),
      allowedFiles: vi.fn<LearnPorts["allowedFiles"]>(() => []),
      context: vi.fn<LearnPorts["context"]>(() => ({ langue: "fr", mode: null })),
      paused: vi.fn<LearnPorts["paused"]>(() => false),
      ...over,
    };
  }

  it("paused and context are required ports (no silent default)", () => {
    const { paused: _p, context: _c, ...rest } = ports();
    // @ts-expect-error a learn option without paused must not compile
    const noPause: LearnPorts = { ...rest, context: () => ({ langue: "en", mode: null }) };
    // @ts-expect-error a learn option without context must not compile
    const noContext: LearnPorts = { ...rest, paused: () => false };
    expect([noPause, noContext]).toHaveLength(2);
  });
  const post = (port: number, route: string, headers: Record<string, string>, body = bodies[route]!) => raw(port, "POST", `/apprendre/${route}`, headers, body);
  /** A wait whose port never answers (until aborted). */
  const forever: LearnPorts["wait"] = (_r, signal) => new Promise((resolve) => signal.addEventListener("abort", () => resolve([])));

  describe.each(Object.keys(bodies))("/apprendre/%s shares the door", (route) => {
    it("401 without token, 403 with Origin, Sec-Fetch-Site or a wrong Host, 413 past its byte limit, 400 on bad JSON", async () => {
      const learn = ports();
      const { server, good } = await start({ learn, waitMs: 50 });
      const p = server.port;
      expect((await post(p, route, { "Content-Type": "application/json" })).status).toBe(401);
      expect((await post(p, route, { ...good, Authorization: "Bearer " + "0".repeat(64) })).status).toBe(401);
      expect((await post(p, route, { ...good, Origin: "http://evil.test" })).status).toBe(403);
      expect((await post(p, route, { ...good, "Sec-Fetch-Site": "same-site" })).status).toBe(403);
      expect((await post(p, route, { ...good, Host: `localhost:${p}` })).status).toBe(403);
      expect((await post(p, route, { ...good, "Content-Type": "text/plain" })).status).toBe(415);
      expect((await post(p, route, good, "x".repeat(limits[route]! + 1))).status).toBe(413);
      // the limit is in bytes: as many 3-byte characters as the limit has UTF-16 units is three times too big
      expect((await post(p, route, good, JSON.stringify({ x: "€".repeat(Math.ceil(limits[route]! / 3) + 1) }))).status).toBe(413);
      expect((await post(p, route, good, "{")).status).toBe(400);
      expect((await post(p, route, good, JSON.stringify({ fenetre: "a b", projet: "relatif", extra: 1 }))).status).toBe(400);
      for (const f of [learn.wait, learn.explain, learn.roadmap, learn.verify, learn.event]) expect(f).not.toHaveBeenCalled();
      expect((await post(p, route, good)).status).toBe(200);
    });
  });

  it("learn routes are absent without the learn option", async () => {
    const { server, good } = await start();
    for (const route of Object.keys(bodies)) expect((await post(server.port, route, good)).status).toBe(404);
  });

  it("an extract outside the closed list of languages is refused on both routes, the runner never hears of it", async () => {
    const learn = ports();
    const { server, good } = await start({ learn });
    for (const [fichier, langage] of [["prod.tfvars", "terraform"], ["a.yaml", "yaml"], ["notes.txt", "plaintext"], ["src/app.ts", "python"]]) {
      const bad = { ...extrait, fichier, langage, cle: `${fichier}#run` };
      expect((await post(server.port, "expliquer", good, JSON.stringify({ fenetre: FENETRE, extrait: bad, niveau: 1, zoom: "lignes" }))).status).toBe(400);
      expect((await post(server.port, "verifier", good, JSON.stringify({ fenetre: FENETRE, projet: PROJET, etape: "etape-1", extrait: bad }))).status).toBe(400);
    }
    expect(learn.explain).not.toHaveBeenCalled();
    expect(learn.verify).not.toHaveBeenCalled();
  });

  it("an unknown learn route is 404, a GET is 405", async () => {
    const { server, good } = await start({ learn: ports() });
    expect((await raw(server.port, "POST", "/apprendre/autre", good, "{}")).status).toBe(404);
    expect((await raw(server.port, "POST", "/apprendre/attente/x", good, bodies.attente)).status).toBe(404);
    expect((await raw(server.port, "POST", "/apprendre/attente?x=1", good, bodies.attente)).status).toBe(404);
    expect((await raw(server.port, "GET", "/apprendre/attente", good)).status).toBe(405);
  });

  it("the global pause refuses every learn route, without calling a port", async () => {
    const learn = ports({ paused: () => true });
    const { server, good } = await start({ learn });
    for (const route of Object.keys(bodies)) expect((await post(server.port, route, good)).status).toBe(503);
    for (const f of [learn.wait, learn.explain, learn.roadmap, learn.verify, learn.event]) expect(f).not.toHaveBeenCalled();
  });

  it("/apprendre/expliquer costs 5 units of the rate", async () => {
    const { server, good } = await start({ learn: ports(), maxPerMinute: 10 });
    expect((await post(server.port, "expliquer", good)).status).toBe(200);
    expect((await post(server.port, "expliquer", good)).status).toBe(200);
    expect((await post(server.port, "expliquer", good)).status).toBe(429);
    expect((await raw(server.port, "POST", "/projet", good, JSON.stringify({ project: PROJET, editor: "vscode" }))).status).toBe(429);
  });

  it("each route hands the validated request to its port and answers JSON", async () => {
    const learn = ports({ allowedFiles: vi.fn<LearnPorts["allowedFiles"]>(() => ["README.md"]), verify: async () => null });
    const { server, good } = await start({ learn });
    const ex = await post(server.port, "expliquer", good);
    expect(JSON.parse(ex.body)).toEqual({ animation: null, raison: "horsLigne" });
    expect(learn.explain).toHaveBeenCalledWith({ fenetre: FENETRE, extrait, niveau: 1, zoom: "lignes" });
    const fe = await post(server.port, "feuille", good, JSON.stringify({ fenetre: FENETRE, projet: PROJET, fichiers: [{ chemin: "README.md", texte: "# Site" }] }));
    expect(fe.status).toBe(200);
    expect(JSON.parse(fe.body)).toEqual({ feuille: null });
    expect(learn.allowedFiles).toHaveBeenCalledWith(PROJET); // the files allowed for this very project
    expect((await post(server.port, "feuille", good, JSON.stringify({ fenetre: FENETRE, projet: PROJET, fichiers: [{ chemin: ".env", texte: "x" }] }))).status).toBe(400);
    expect(JSON.parse((await post(server.port, "verifier", good)).body)).toBeNull();
    expect(JSON.parse((await post(server.port, "evenement", good)).body)).toEqual({ recus: 1, refuses: 0 });
    expect(learn.event).toHaveBeenCalledWith({ type: "enregistre", projet: PROJET, fichier: "src/app.ts" });
  });

  it("the entry files reach the runner as names only; a path, a sensitive name or content is refused", async () => {
    const learn = ports();
    const { server, good } = await start({ learn });
    const send = (fichiers: unknown) => post(server.port, "evenement", good, JSON.stringify({ type: "entrees", projet: PROJET, fichiers }));
    expect((await send(["README.md", "package.json"])).status).toBe(200);
    expect(learn.event).toHaveBeenCalledWith({ type: "entrees", projet: PROJET, fichiers: ["README.md", "package.json"] });
    for (const bad of [["/etc/passwd"], ["src/app.ts"], [".env"], [{ chemin: "README.md", texte: "# x" }], ["a", "b", "c", "d", "e", "f"]]) {
      expect((await send(bad)).status).toBe(400);
    }
    expect(learn.event).toHaveBeenCalledTimes(1);
  });

  it("a failing port never breaks the door", async () => {
    const boom = async () => { throw new Error("runner down"); };
    const learn = ports({ explain: boom, roadmap: boom, verify: boom, wait: boom, event: () => { throw new Error("x"); }, allowedFiles: () => { throw new Error("x"); } });
    const { server, good } = await start({ learn, waitMs: 50 });
    expect(JSON.parse((await post(server.port, "expliquer", good)).body)).toEqual({ animation: null, raison: "horsLigne" });
    expect(JSON.parse((await post(server.port, "feuille", good)).body)).toEqual({ feuille: null });
    expect(JSON.parse((await post(server.port, "verifier", good)).body)).toBeNull();
    expect((await post(server.port, "evenement", good)).status).toBe(200);
    expect(JSON.parse((await post(server.port, "attente", good)).body)).toEqual({ ordres: [], langue: "fr", mode: null });
  });

  it("a wait answers as soon as an order is queued, with the language and mode", async () => {
    const wait: LearnPorts["wait"] = () => new Promise((resolve) => setTimeout(() => resolve([order]), 100));
    const { server, good } = await start({ learn: ports({ wait, context: () => ({ langue: "en", mode: "apprendre" }) }) });
    const t0 = Date.now();
    const a = await post(server.port, "attente", good);
    expect(Date.now() - t0).toBeLessThan(500);
    expect(JSON.parse(a.body)).toEqual({ ordres: [order], langue: "en", mode: "apprendre" });
  });

  it("an invalid order from the runner is dropped, at most ORDERS_MAX are sent", async () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ type: "annonce", projet: `${PROJET}${i}` }) as Order);
    const { server, good } = await start({ learn: ports({ wait: async () => [{ type: "pirate" } as unknown as Order, ...many] }) });
    const a = JSON.parse((await post(server.port, "attente", good)).body) as { ordres: Order[] };
    expect(a.ordres).toEqual(many.slice(-5));
  });

  it("a throwing wait is held until WAIT_MS, never answered at once (no tight retry loop)", async () => {
    const wait = vi.fn<LearnPorts["wait"]>(async () => { throw new Error("runner down"); });
    const { server, good } = await start({ learn: ports({ wait }), waitMs: 400 });
    const t0 = Date.now();
    const a = await post(server.port, "attente", good);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(350);
    expect(JSON.parse(a.body)).toEqual({ ordres: [], langue: "fr", mode: null });
  });

  it("an editor that leaves right after its body never holds a wait slot", async () => {
    const signals: AbortSignal[] = [];
    const wait: LearnPorts["wait"] = async (r, s) => {
      if (r.fenetre === "derniere-fenetre") return [order];
      signals.push(s);
      return forever(r, s);
    };
    const { server, good, saved } = await start({ learn: ports({ wait }), waitMs: 10_000 });
    for (let i = 0; i < LEARN_WAITS_MAX + 4; i++) {
      const body = JSON.stringify({ fenetre: `fenetre-${String(i).padStart(4, "0")}`, projet: null });
      await new Promise<void>((resolve) => {
        const s = connect(server.port, "127.0.0.1", () => {
          s.end(`POST /apprendre/attente HTTP/1.1\r\nHost: 127.0.0.1:${server.port}\r\nAuthorization: Bearer ${saved.jeton}\r\n`
            + `Content-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
          s.destroy();
        });
        s.on("error", () => undefined);
        s.on("close", () => resolve());
      });
    }
    await new Promise((r) => setTimeout(r, 300));
    expect(signals.every((sig) => sig.aborted)).toBe(true);
    const last = await post(server.port, "attente", good, JSON.stringify({ fenetre: "derniere-fenetre", projet: null }));
    expect(last.status).toBe(200);
  });

  it("beats and /projet still answer while LEARN_WAITS_MAX waits are held", async () => {
    const wait = vi.fn<LearnPorts["wait"]>(forever);
    const { server, good, onBeats } = await start({ learn: ports({ wait }), waitMs: 10_000 });
    const held = Array.from({ length: LEARN_WAITS_MAX }, (_, i) =>
      post(server.port, "attente", good, JSON.stringify({ fenetre: `fenetre-${String(i).padStart(4, "0")}`, projet: null })).catch(() => null));
    await vi.waitFor(() => expect(wait).toHaveBeenCalledTimes(LEARN_WAITS_MAX));
    expect((await raw(server.port, "POST", "/battement", good, beatsBody(valid))).status).toBe(200);
    expect(onBeats).toHaveBeenCalled();
    expect((await raw(server.port, "POST", "/projet", good, JSON.stringify({ project: PROJET, editor: "vscode" }))).status).toBe(200);
    expect((await post(server.port, "attente", good, JSON.stringify({ fenetre: "une-de-trop", projet: null }))).status).toBe(503);
    await open.pop()!.close();
    await Promise.all(held);
  });

  it("closing the server releases a pending wait", async () => {
    let signal: AbortSignal | undefined;
    const { server, good } = await start({ learn: ports({ wait: (r, s) => { signal = s; return forever(r, s); } }), waitMs: 10_000 });
    const pending = post(server.port, "attente", good).then((a) => a.status, () => 0);
    await vi.waitFor(() => expect(signal).toBeDefined());
    const t0 = Date.now();
    await open.pop()!.close();
    await pending;
    expect(Date.now() - t0).toBeLessThan(2_000);
    expect(signal!.aborted).toBe(true);
  });

  it("an idle wait ends empty after WAIT_MS", async () => {
    let signal: AbortSignal | undefined;
    const { server, good } = await start({ learn: ports({ wait: (r, s) => { signal = s; return forever(r, s); } }), waitMs: 300 });
    const t0 = Date.now();
    const a = await post(server.port, "attente", good);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(250);
    expect(JSON.parse(a.body)).toEqual({ ordres: [], langue: "fr", mode: null });
    expect(signal?.aborted).toBe(true);
  });

  it("an idle wait is not cut by the idle socket timeout", async () => {
    const { server, good } = await start({ learn: ports({ wait: forever }), idleMs: 200, waitMs: 1_000 });
    const a = await post(server.port, "attente", good);
    expect(a.status).toBe(200);
    expect(JSON.parse(a.body)).toEqual({ ordres: [], langue: "fr", mode: null });
  });

  it("a wait held past requestTimeout (5 s) still answers", async () => {
    const { server, good } = await start({ learn: ports({ wait: forever }), waitMs: 6_500 });
    const a = await post(server.port, "attente", good);
    expect(a.status).toBe(200);
  }, 12_000);

  it("a second wait from the same window ends the first empty", async () => {
    const signals: AbortSignal[] = [];
    let n = 0;
    const wait: LearnPorts["wait"] = (r, s) => {
      signals.push(s);
      return ++n === 1 ? forever(r, s) : new Promise((resolve) => setTimeout(() => resolve([order]), 50));
    };
    const { server, good } = await start({ learn: ports({ wait }), waitMs: 5_000 });
    const first = post(server.port, "attente", good);
    await vi.waitFor(() => expect(signals).toHaveLength(1));
    const t0 = Date.now();
    const second = await post(server.port, "attente", good);
    const one = await first;
    expect(Date.now() - t0).toBeLessThan(1_000);
    expect(JSON.parse(one.body)).toEqual({ ordres: [], langue: "fr", mode: null });
    expect(JSON.parse(second.body).ordres).toEqual([order]);
    expect(signals[0]!.aborted).toBe(true);
  });

  it("a client that leaves aborts its wait and does not leak it", async () => {
    const signals: AbortSignal[] = [];
    const wait: LearnPorts["wait"] = async (r, s) => {
      if (r.fenetre === "derniere-fenetre") return [order];
      signals.push(s);
      return forever(r, s);
    };
    const { server, good } = await start({ learn: ports({ wait }), waitMs: 10_000 });
    for (let i = 0; i < LEARN_WAITS_MAX + 4; i++) {
      const body = JSON.stringify({ fenetre: `fenetre-${String(i).padStart(4, "0")}`, projet: null });
      const req = request({ host: "127.0.0.1", port: server.port, method: "POST", path: "/apprendre/attente", headers: { ...good, Host: `127.0.0.1:${server.port}` }, setHost: false });
      req.on("error", () => undefined);
      req.end(body);
      await vi.waitFor(() => expect(signals).toHaveLength(i + 1));
      req.destroy();
      await vi.waitFor(() => expect(signals[i]!.aborted).toBe(true));
    }
    // none left held: past LEARN_WAITS_MAX vanished windows, a new one is still accepted (not 503) and answered
    const last = await post(server.port, "attente", good, JSON.stringify({ fenetre: "derniere-fenetre", projet: null }));
    expect(last.status).toBe(200);
    expect(JSON.parse(last.body).ordres).toEqual([order]);
  });

  it("100 concurrent waits from different windows are bounded, the door still answers", async () => {
    const wait = vi.fn<LearnPorts["wait"]>(forever);
    const { server, good } = await start({ learn: ports({ wait }), waitMs: 1_500 });
    const all = Array.from({ length: 100 }, (_, i) =>
      post(server.port, "attente", good, JSON.stringify({ fenetre: `fenetre-${String(i).padStart(4, "0")}`, projet: null })).then((a) => a.status, () => 0));
    const statuses = await Promise.all(all);
    expect(wait.mock.calls.length).toBeLessThanOrEqual(LEARN_WAITS_MAX);
    expect(statuses.filter((s) => s === 200).length).toBeLessThanOrEqual(LEARN_WAITS_MAX);
    expect(statuses.every((s) => s === 200 || s === 503 || s === 0)).toBe(true);
    expect((await raw(server.port, "POST", "/projet", good, JSON.stringify({ project: PROJET, editor: "vscode" }))).status).toBe(200);
  }, 15_000);
});
