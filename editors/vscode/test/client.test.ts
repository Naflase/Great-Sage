import { chmodSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { BEAT_KEYS, type Beat } from "../../../app/core/beats.js";
import { createServer, type IncomingHttpHeaders } from "node:http";
import { createServer as createNetServer, type AddressInfo, type Socket } from "node:net";
import { startBeatServer } from "../../../app/electron/beatServer.js";
import { BeatClient, defaultClientDeps, readTokenFile, type ClientDeps } from "../src/client.js";

const JETON = "a".repeat(64);
const beat = (i: number): Beat => ({ time: i, project: "/p", file: `f${i}.ts`, language: "typescript", branch: null, isWrite: false, editor: "vscode" });

function setup(answer: (url: string, body: string) => number | Promise<number> = () => 200, port = 4000) {
  const posts: { url: string; token: string; body: string }[] = [];
  const deps: ClientDeps = {
    readToken: vi.fn(async () => ({ port, jeton: JETON })),
    post: vi.fn(async (url, token, body) => { posts.push({ url, token, body }); return answer(url, body); }),
  };
  return { client: new BeatClient(deps), deps, posts };
}
const sent = (body: string) => (JSON.parse(body) as { battements: Beat[] }).battements;

describe("BeatClient", () => {
  it("Sage hors ligne : flush faux, file gardée", async () => {
    const { client } = setup(() => { throw new Error("ECONNREFUSED"); });
    client.push(beat(1));
    expect(await client.flush()).toBe(false);
    expect(client.size).toBe(1);
  });
  it("garde au plus 500 battements, les plus anciens partent", async () => {
    const { client, posts } = setup();
    for (let i = 0; i < 600; i++) client.push(beat(i));
    expect(client.size).toBe(500);
    await client.flush();
    expect(sent(posts[0].body)[0].time).toBe(100);
  });
  it("sans fichier de jeton : rien n'est envoyé", async () => {
    const { client, deps } = setup();
    deps.readToken = vi.fn(async () => null);
    client.push(beat(1));
    expect(await client.flush()).toBe(false);
    expect(deps.post).not.toHaveBeenCalled();
  });
  it("port 0 = Sage éteint : rien n'est envoyé, jamais le jeton", async () => {
    const { client, deps } = setup(() => 200, 0);
    client.push(beat(1));
    expect(await client.flush()).toBe(false);
    expect(await client.sendDeps("/p", true, ["react"])).toBe(false);
    expect(deps.post).not.toHaveBeenCalled();
    expect(client.size).toBe(1);
  });
  it("Sage redémarré sur un autre port : l'URL suit", async () => {
    const { client, deps, posts } = setup();
    let port = 1;
    deps.readToken = vi.fn(async () => ({ port: port++, jeton: JETON }));
    client.push(beat(1));
    await client.flush();
    client.push(beat(2));
    await client.flush();
    expect(posts.map((p) => p.url)).toEqual(["http://127.0.0.1:1/battement", "http://127.0.0.1:2/battement"]);
    expect(posts[0].token).toBe(JETON);
  });
  it("120 battements : trois envois de 50, 50 et 20", async () => {
    const { client, posts } = setup();
    for (let i = 0; i < 120; i++) client.push(beat(i));
    expect(await client.flush()).toBe(true);
    expect(posts.map((p) => sent(p.body).length)).toEqual([50, 50, 20]);
    expect(client.size).toBe(0);
  });
  it.each([[400, 0], [404, 0], [405, 0], [413, 0], [415, 0], [401, 1], [403, 1], [429, 1], [500, 1], [503, 1]])(
    "réponse %i → %i battement(s) gardé(s)", async (status, kept) => {
      const { client } = setup(() => status);
      client.push(beat(1));
      expect(await client.flush()).toBe(true);
      expect(client.size).toBe(kept);
    });
  it("un lot gardé arrête l'envoi des suivants", async () => {
    const { client, posts } = setup(() => 503);
    for (let i = 0; i < 120; i++) client.push(beat(i));
    await client.flush();
    expect(posts).toHaveLength(1);
    expect(client.size).toBe(120);
  });
  it("un flush pendant un flush rend la même promesse (pas de double envoi)", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const { client, posts } = setup(async () => { await gate; return 200; });
    client.push(beat(1));
    const a = client.flush();
    const b = client.flush();
    expect(b).toBe(a);
    release();
    await Promise.all([a, b]);
    expect(posts).toHaveLength(1);
  });
  it("un battement ajouté pendant l'envoi n'est pas perdu", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const { client, posts } = setup(async () => { await gate; return 200; });
    client.push(beat(1));
    const a = client.flush();
    client.push(beat(2));
    release();
    await a;
    expect(posts.flatMap((p) => sent(p.body).map((b) => b.time))).toEqual([1, 2]);
    expect(client.size).toBe(0);
  });
  it("le corps est { battements } avec seulement les 7 champs", async () => {
    const { client, posts } = setup();
    client.push({ ...beat(1), contenu: "SECRET" } as Beat);
    await client.flush();
    const body = JSON.parse(posts[0].body) as Record<string, unknown>;
    expect(Object.keys(body)).toEqual(["battements"]);
    expect(Object.keys(sent(posts[0].body)[0]).sort()).toEqual([...BEAT_KEYS].sort());
    expect(posts[0].body).not.toContain("SECRET");
  });
  it("drop(project) retire les battements d'un projet refusé", () => {
    const { client } = setup();
    client.push(beat(1));
    client.push({ ...beat(2), project: "/q" });
    client.drop("/p");
    expect(client.size).toBe(1);
  });
  it("flush({ keep }) n'envoie jamais un battement refusé et le retire", async () => {
    const { client, posts } = setup();
    client.push(beat(1));
    client.push({ ...beat(2), project: "/q" });
    await client.flush({ keep: (b) => b.project === "/q" });
    expect(posts.flatMap((p) => sent(p.body).map((b) => b.project))).toEqual(["/q"]);
    expect(client.size).toBe(0);
  });
  it("flush({ stop }) s'arrête entre deux lots (pause pendant l'envoi)", async () => {
    let paused = false;
    const { client, posts } = setup(() => { paused = true; return 200; });
    for (let i = 0; i < 120; i++) client.push(beat(i));
    expect(await client.flush({ stop: () => paused })).toBe(true);
    expect(posts).toHaveLength(1);
    expect(client.size).toBe(70);
  });
  it("sendDeps envoie { project, actif, noms } à /dependances", async () => {
    const { client, posts } = setup();
    expect(await client.sendDeps("/p", true, ["react", "vite"])).toBe(true);
    expect(posts[0].url).toBe("http://127.0.0.1:4000/dependances");
    expect(JSON.parse(posts[0].body)).toEqual({ project: "/p", actif: true, noms: ["react", "vite"] });
    const { client: c2 } = setup(() => 500);
    expect(await c2.sendDeps("/p", false, [])).toBe(false);
  });
});

describe("readTokenFile", () => {
  const dir = mkdtempSync(join(tmpdir(), "gs-token-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const write = (name: string, content: string, mode = 0o600) => {
    const file = join(dir, name);
    writeFileSync(file, content);
    chmodSync(file, mode);
    return file;
  };
  it("lit le port et le jeton d'un fichier réservé à l'utilisateur", async () => {
    const file = write("ok.json", JSON.stringify({ version: 1, port: 5123, jeton: JETON }));
    expect(await readTokenFile(file)).toEqual({ port: 5123, jeton: JETON });
    expect(await readTokenFile(write("off.json", JSON.stringify({ version: 1, port: 0, jeton: JETON })))).toEqual({ port: 0, jeton: JETON });
  });
  it("refuse un fichier absent, illisible, mal formé, trop ouvert ou un lien", async () => {
    expect(await readTokenFile(join(dir, "missing.json"))).toBeNull();
    expect(await readTokenFile(write("bad.json", "{oops"))).toBeNull();
    expect(await readTokenFile(write("short.json", JSON.stringify({ version: 1, port: 5123, jeton: "abc" })))).toBeNull();
    expect(await readTokenFile(write("port.json", JSON.stringify({ version: 1, port: 70_000, jeton: JETON })))).toBeNull();
    const open = write("open.json", JSON.stringify({ version: 1, port: 5123, jeton: JETON }), 0o644);
    expect(await readTokenFile(open)).toBeNull();
    const target = write("target.json", JSON.stringify({ version: 1, port: 5123, jeton: JETON }));
    symlinkSync(target, join(dir, "link.json"));
    expect(await readTokenFile(join(dir, "link.json"))).toBeNull();
  });
});

describe("defaultClientDeps.post", () => {
  it("POST direct à 127.0.0.1 (sans proxy ni Origin), rend le statut", async () => {
    let seen: { method?: string; url?: string; headers?: IncomingHttpHeaders; body?: string } = {};
    const server = createServer((req, res) => {
      let body = "";
      req.on("data", (c) => { body += c; });
      req.on("end", () => {
        seen = { method: req.method, url: req.url, headers: req.headers, body };
        res.writeHead(429, { "Content-Length": "0" }).end();
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as AddressInfo).port;
    // VS Code patches the global fetch for proxies: it must never carry the token.
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const proxy = process.env.HTTP_PROXY;
    process.env.HTTP_PROXY = "http://127.0.0.1:9";
    try {
      expect(await defaultClientDeps.post(`http://127.0.0.1:${port}/battement`, JETON, "{\"a\":1}")).toBe(429);
    } finally {
      if (proxy === undefined) delete process.env.HTTP_PROXY; else process.env.HTTP_PROXY = proxy;
      await new Promise((r) => server.close(r));
    }
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
    expect(seen.method).toBe("POST");
    expect(seen.url).toBe("/battement");
    expect(seen.body).toBe('{"a":1}');
    expect(seen.headers?.authorization).toBe(`Bearer ${JETON}`);
    expect(seen.headers?.["content-type"]).toBe("application/json");
    expect(seen.headers?.host).toBe(`127.0.0.1:${port}`);
    expect(seen.headers?.origin).toBeUndefined();
  });
  it("injoignable : rejette sans jamais citer le jeton", async () => {
    const server = createServer();
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as AddressInfo).port;
    await new Promise((r) => server.close(r));
    const err = await defaultClientDeps.post(`http://127.0.0.1:${port}/battement`, JETON, "{}").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(String((err as Error).message) + String((err as Error).stack)).not.toContain(JETON);
  });
  it("refuse toute autre adresse que 127.0.0.1", async () => {
    await expect(defaultClientDeps.post("http://example.com:80/battement", JETON, "{}")).rejects.toThrow();
    await expect(defaultClientDeps.post("http://localhost:80/battement", JETON, "{}")).rejects.toThrow();
  });
});

describe("envoi réel au serveur du Sage (beatServer.ts)", () => {
  it("la requête écrite à la main est acceptée : 200, battement et dépendances reçus", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gs-real-"));
    const tokenFile = join(dir, "battements.json");
    const received: Beat[] = [];
    const deps: unknown[] = [];
    const server = await startBeatServer({ tokenFile, now: Date.now, onBeats: (b) => received.push(...b), onDependencies: (d) => deps.push(d) });
    try {
      const token = await readTokenFile(tokenFile);
      expect(token?.port).toBe(server.port);
      const statuses: number[] = [];
      const client = new BeatClient({
        readToken: () => readTokenFile(tokenFile),
        post: async (url, jeton, body) => { const s = await defaultClientDeps.post(url, jeton, body); statuses.push(s); return s; },
      });
      const b: Beat = { time: Date.now(), project: "/home/u/projet", file: "src/a.ts", language: "typescript", branch: "main", isWrite: true, editor: "vscode" };
      client.push(b);
      expect(await client.flush()).toBe(true);
      expect(statuses).toEqual([200]);
      expect(received).toEqual([b]);
      expect(client.size).toBe(0);
      expect(await client.sendDeps("/home/u/projet", true, ["react"])).toBe(true);
      expect(deps).toEqual([{ project: "/home/u/projet", actif: true, noms: ["react"] }]);
      // A wrong token: 401, the beat is kept.
      const wrong = new BeatClient({ readToken: async () => ({ port: server.port, jeton: "b".repeat(64) }), post: defaultClientDeps.post });
      wrong.push(b);
      expect(await wrong.flush()).toBe(true);
      expect(wrong.size).toBe(1);
    } finally {
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("defaultClientDeps.post — délai total", () => {
  it("un serveur muet : rejet en 3 s au plus, sans le jeton", async () => {
    const sockets: Socket[] = [];
    const server = createNetServer((s) => { sockets.push(s); s.on("data", () => undefined); });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as AddressInfo).port;
    const start = Date.now();
    const err = await defaultClientDeps.post(`http://127.0.0.1:${port}/battement`, JETON, "{}").catch((e: unknown) => e);
    expect(Date.now() - start).toBeLessThan(4_000);
    expect(err).toBeInstanceOf(Error);
    expect(String((err as Error).message) + String((err as Error).stack)).not.toContain(JETON);
    sockets.forEach((s) => s.destroy());
    await new Promise((r) => server.close(r));
  }, 8_000);
  it("une réponse qui n'est pas HTTP : rejet", async () => {
    const sockets: Socket[] = [];
    const server = createNetServer((s) => { sockets.push(s); s.on("error", () => undefined); s.end("SSH-2.0-nope\r\n"); });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as AddressInfo).port;
    await expect(defaultClientDeps.post(`http://127.0.0.1:${port}/battement`, JETON, "{}")).rejects.toThrow("réponse invalide");
    sockets.forEach((s) => s.destroy());
    await new Promise((r) => server.close(r));
  });
});
