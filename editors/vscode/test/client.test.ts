import { chmodSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { BEAT_KEYS, type Beat } from "../../../app/core/beats.js";
import { BeatClient, readTokenFile, type ClientDeps } from "../src/client.js";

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
