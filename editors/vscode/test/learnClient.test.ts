import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Extract, Order } from "../../../app/core/learnTypes.js";
import { startBeatServer, type LearnPorts } from "../../../app/electron/beatServer.js";
import { defaultClientDeps, readTokenFile, type ClientDeps } from "../src/client.js";
import { BACKOFF_MAX_MS, LearnClient, type LearnClientDeps } from "../src/learn/client.js";

const JETON = "a".repeat(64);
const FENETRE = "f0a1b2c3d4e5f607";
const PROJET = "/Users/moi/projets/site";
const lignes = Array.from({ length: 14 }, (_, i) => `  const v${i} = ${i};`);
const extrait = (over: Partial<Extract> = {}): Extract => ({
  projet: PROJET, fichier: "src/app.ts", langage: "typescript", cle: "src/app.ts#App/run", empreinte: "0123456789abcdef",
  symbole: "run", debut: 10, numeros: lignes.map((_, i) => 10 + i), lignes, replieesAvant: 0, replieesApres: 0, appels: [], ...over,
});
const annonce: Order = { type: "annonce", projet: PROJET };
const waitAnswer = (ordres: unknown[]) => JSON.stringify({ ordres, langue: "en", mode: "apprendre" });

type Answer = { status: number; body: string } | Error;

function setup(answer: (url: string, body: string) => Answer | Promise<Answer>, paused = () => false) {
  const calls: { url: string; token: string; body: string; deadline: number; max: number }[] = [];
  const stop = new AbortController();
  let limit = Infinity;
  const sleeps: number[] = [];
  const deps: LearnClientDeps = {
    readToken: vi.fn(async () => ({ port: 4000, jeton: JETON })),
    post: vi.fn(async () => 200),
    request: vi.fn(async (url, token, body, deadline, max) => {
      calls.push({ url, token, body, deadline, max });
      if (calls.length >= limit) stop.abort();
      const a = await answer(url, body);
      if (a instanceof Error) throw a;
      return a;
    }),
  };
  // a real macrotask: the loop never starves the timers of the test
  const sleep = vi.fn(async (ms: number) => { sleeps.push(ms); await new Promise((r) => setImmediate(r)); });
  /** A signal that aborts on the n-th request (checked inside it: the loop may never yield to a timer). */
  const stopAfter = (n: number): AbortSignal => { limit = n; return stop.signal; };
  return { client: new LearnClient(deps, FENETRE, { paused, sleep }), deps, calls, sleeps, stopAfter };
}

describe("LearnClient", () => {
  it("the pause and the request transport are required (no silent default)", () => {
    const deps: ClientDeps = { readToken: async () => null, post: async () => 200 };
    // @ts-expect-error without the extension's pause the client must not compile
    expect(() => new LearnClient({ ...deps, request: async () => ({ status: 200, body: "{}" }) }, FENETRE)).toThrow();
    // @ts-expect-error a dependency set without request must not compile
    expect(() => new LearnClient(deps, FENETRE, { paused: () => false })).toThrow();
  });

  it("long wait: valid orders are handed over, an invalid one ignored, language and mode kept", async () => {
    const got: Order[] = [];
    const { client, calls } = setup(() => ({ status: 200, body: waitAnswer([{ type: "pirate" }, annonce, { type: "annonce", projet: "relatif" }]) }));
    const stop = new AbortController();
    await client.loop(() => PROJET, (o) => { got.push(o); stop.abort(); }, stop.signal);
    expect(got).toEqual([annonce]);
    expect(client.context).toEqual({ langue: "en", mode: "apprendre" });
    expect(calls[0]!.url).toBe("http://127.0.0.1:4000/apprendre/attente");
    expect(calls[0]!.token).toBe(JETON);
    expect(JSON.parse(calls[0]!.body)).toEqual({ fenetre: FENETRE, projet: PROJET });
    expect(calls[0]!.deadline).toBe(26_000); // the server's budget + 1 s: the server gives up first
  });

  it("a malformed answer (too many orders, bad language, not JSON) counts as an error", async () => {
    const bodies = [waitAnswer(Array(6).fill(annonce)), JSON.stringify({ ordres: [], langue: "de", mode: null }), "{", "null"];
    let i = 0;
    const got: Order[] = [];
    const { client, sleeps, stopAfter } = setup(() => ({ status: 200, body: bodies[i++] ?? waitAnswer([]) }));
    await client.loop(() => null, (o) => got.push(o), stopAfter(5));
    expect(got).toEqual([]);
    expect(sleeps.slice(0, 4)).toEqual([5_000, 10_000, 20_000, 40_000]);
  });

  it("network error: back off 5 s, 10 s… never past 60 s; a good answer resets it", async () => {
    let n = 0;
    const { client, sleeps, stopAfter } = setup(() => (++n === 8 ? { status: 200, body: waitAnswer([]) } : new Error("ECONNREFUSED")));
    await client.loop(() => null, () => undefined, stopAfter(10));
    expect(sleeps.slice(0, 7)).toEqual([5_000, 10_000, 20_000, 40_000, 60_000, 60_000, 60_000]);
    expect(sleeps[7]).toBe(1_000); // an empty answer that came back at once
    expect(sleeps[8]).toBe(5_000); // the backoff starts over
    expect(Math.max(...sleeps)).toBeLessThanOrEqual(BACKOFF_MAX_MS);
  });

  it("401, 429, 503 and 5xx are errors too (backoff, no order)", async () => {
    const statuses = [401, 403, 429, 503, 500];
    let i = 0;
    const { client, sleeps, stopAfter } = setup(() => ({ status: statuses[i++] ?? 500, body: waitAnswer([annonce]) }));
    const got: Order[] = [];
    await client.loop(() => null, (o) => got.push(o), stopAfter(5));
    expect(got).toEqual([]);
    expect(sleeps.length).toBeGreaterThanOrEqual(4);
  });

  it("a runner answering empty at once is not hammered", async () => {
    const { client, sleeps, stopAfter } = setup(() => ({ status: 200, body: waitAnswer([]) }));
    await client.loop(() => null, () => undefined, stopAfter(4));
    expect(sleeps.slice(0, 3)).toEqual([1_000, 1_000, 1_000]);
  });

  it("pause: no request at all, from the loop or any call", async () => {
    let paused = true;
    const { client, deps, sleeps } = setup(() => ({ status: 200, body: waitAnswer([]) }), () => paused);
    const stop = new AbortController();
    const loop = client.loop(() => PROJET, () => undefined, stop.signal);
    await vi.waitFor(() => expect(sleeps.length).toBeGreaterThan(3));
    stop.abort();
    await loop;
    expect(await client.explain({ extrait: extrait(), niveau: 1, zoom: "lignes" })).toEqual({ animation: null, raison: "pause" });
    expect(await client.verify({ projet: PROJET, etape: "etape-1", extrait: extrait() })).toBeNull();
    expect(await client.roadmap(PROJET, [])).toBeNull();
    expect(await client.event({ type: "enregistre", projet: PROJET, fichier: "src/app.ts" })).toBe(false);
    expect(deps.request).not.toHaveBeenCalled();
    expect(deps.readToken).not.toHaveBeenCalled();
    paused = false;
  });

  it("orders received while the pause began are dropped", async () => {
    let paused = false;
    const got: Order[] = [];
    const { client, calls } = setup(() => { paused = true; return { status: 200, body: waitAnswer([annonce]) }; }, () => paused);
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 50);
    await client.loop(() => null, (o) => got.push(o), stop.signal);
    expect(calls).toHaveLength(1);
    expect(got).toEqual([]);
  });

  it("the Sage off (no token file or port 0): nothing is sent, the token never leaves", async () => {
    const { client, deps } = setup(() => ({ status: 200, body: "{}" }));
    deps.readToken = vi.fn(async () => ({ port: 0, jeton: JETON }));
    expect(await client.event({ type: "enregistre", projet: PROJET, fichier: "src/app.ts" })).toBe(false);
    deps.readToken = vi.fn(async () => null);
    expect(client.reachable).toBe(false);
    expect(await client.explain({ extrait: extrait(), niveau: 1, zoom: "lignes" })).toEqual({ animation: null, raison: "injoignable" });
    expect(deps.request).not.toHaveBeenCalled();
  });

  it("the client never sends a path outside the project", async () => {
    const { client, deps } = setup(() => ({ status: 200, body: JSON.stringify({ animation: null, raison: "horsLigne" }) }));
    for (const fichier of ["/etc/passwd", "../x.ts", ".env", "src/../../x.ts", "C:\\\\x.ts"]) {
      expect(await client.explain({ extrait: extrait({ fichier, cle: `${fichier}#run` }), niveau: 1, zoom: "lignes" })).toEqual({ animation: null, raison: "rejet" });
      expect(await client.verify({ projet: PROJET, etape: "etape-1", extrait: extrait({ fichier, cle: `${fichier}#run` }) })).toBeNull();
      expect(await client.event({ type: "enregistre", projet: PROJET, fichier })).toBe(false);
      expect(await client.roadmap(PROJET, [{ chemin: fichier, texte: "x" }])).toBeNull();
    }
    expect(await client.explain({ extrait: extrait({ projet: "relatif" }), niveau: 1, zoom: "lignes" })).toEqual({ animation: null, raison: "rejet" });
    expect(deps.request).not.toHaveBeenCalled();
  });

  it("a body over the route's byte limit is never sent", async () => {
    const { client, deps } = setup(() => ({ status: 200, body: JSON.stringify({ feuille: null }) }));
    // 8 000 bytes each, valid alone; JSON doubles every backslash and newline, so five of them pass 49 152 bytes
    const texte = ("\\".repeat(99) + "\n").repeat(80);
    const fichiers = Array.from({ length: 5 }, (_, i) => ({ chemin: `docs/f${i}.md`, texte }));
    expect(await client.roadmap(PROJET, fichiers)).toBeNull();
    expect(deps.request).not.toHaveBeenCalled();
  });

  it("explain: the animation is cleaned against the extract sent, a bad reason refused", async () => {
    const anim = {
      cle: "autre#x", empreinte: "ffffffffffffffff", titre: "Lire", recap: "r", idee: "i", surTonCode: "s", notions: ["variables"], exemple: true,
      etapes: [{ ligne: 1, texte: "Un", variables: [], appel: null }, { ligne: 99, texte: "Hors", variables: [], appel: null }],
    };
    let reply = { animation: anim as unknown, raison: "nouveau" };
    const { client, calls } = setup(() => ({ status: 200, body: JSON.stringify(reply) }));
    const out = await client.explain({ extrait: extrait(), niveau: 2, zoom: "lignes" });
    expect(out?.raison).toBe("nouveau");
    expect(out?.animation?.cle).toBe("src/app.ts#App/run");
    expect(out?.animation?.empreinte).toBe("0123456789abcdef");
    expect(out?.animation?.etapes.map((s) => s.ligne)).toEqual([1]);
    expect(calls[0]!.url).toBe("http://127.0.0.1:4000/apprendre/expliquer");
    expect(calls[0]!.deadline).toBe(61_000);
    reply = { animation: null, raison: "pirate" };
    expect(await client.explain({ extrait: extrait(), niveau: 2, zoom: "lignes" })).toEqual({ animation: null, raison: "rejet" });
    reply = { animation: null, raison: "horsLigne" };
    expect(await client.explain({ extrait: extrait(), niveau: 2, zoom: "lignes" })).toEqual({ animation: null, raison: "horsLigne" });
  });

  it("each failure has its reason, and the Sage's reachability follows the answers", async () => {
    let reply: Answer = new Error("ECONNREFUSED");
    const { client } = setup(() => reply);
    const raison = async (signal?: AbortSignal) => (await client.explain({ extrait: extrait(), niveau: 1, zoom: "lignes" }, signal)).raison;
    expect([await raison(), client.reachable]).toEqual(["injoignable", false]);
    for (const [status, expected] of [[429, "occupe"], [503, "sagePause"], [400, "rejet"], [401, "rejet"], [500, "rejet"]] as const) {
      reply = { status, body: "" };
      expect([await raison(), client.reachable], String(status)).toEqual([expected, true]);
    }
    reply = { status: 200, body: JSON.stringify({ animation: null, raison: "refuse" }) };
    expect(await raison()).toBe("refuse");
    reply = new Error("aborted");
    const ac = new AbortController();
    ac.abort();
    expect([await raison(ac.signal), client.reachable]).toEqual(["annule", true]); // given up: says nothing about the Sage
    const now = vi.spyOn(Date, "now");
    let clock = 0;
    now.mockImplementation(() => (clock += 70_000));
    expect([await raison(), client.reachable]).toEqual(["delai", true]);
    now.mockRestore();
  });

  it("the client never sends a file outside the closed list of languages", async () => {
    const { client, deps } = setup(() => ({ status: 200, body: "{}" }));
    for (const [fichier, langage] of [["prod.tfvars", "terraform"], ["a.yaml", "yaml"], ["a.json", "json"], ["notes.txt", "plaintext"], ["src/app.ts", "python"]]) {
      const e = extrait({ fichier, langage, cle: `${fichier}#run` });
      expect((await client.explain({ extrait: e, niveau: 1, zoom: "lignes" })).raison).toBe("rejet");
      expect(await client.verify({ projet: PROJET, etape: "etape-1", extrait: e })).toBeNull();
    }
    expect(deps.request).not.toHaveBeenCalled();
  });

  it("verify and roadmap answers are validated", async () => {
    let reply: unknown = { tient: "oui", raison: "x" };
    const { client } = setup(() => ({ status: 200, body: JSON.stringify(reply) }));
    expect(await client.verify({ projet: PROJET, etape: "etape-1", extrait: extrait() })).toBeNull();
    reply = { tient: true, raison: "x".repeat(1_000) };
    expect((await client.verify({ projet: PROJET, etape: "etape-1", extrait: extrait() }))?.raison).toHaveLength(400);
    reply = { feuille: { objectif: "Un site", etapes: [{ id: "a", titre: "Une", minutes: 5, fichiers: [], symbole: null, etat: "a_faire" }], validee: false, maj: "2026-10-23T08:00:00.000Z" } };
    expect(await client.roadmap(PROJET, [])).toBeNull(); // fewer steps than ROADMAP_MIN
    reply = { feuille: null };
    expect(await client.roadmap(PROJET, [])).toBeNull();
  });
});

describe("LearnClient through the real door", () => {
  const servers: { close(): Promise<void> }[] = [];
  afterEach(async () => { while (servers.length) await servers.pop()!.close(); });

  it("waits, explains and sends an event end to end", async () => {
    const tokenFile = join(mkdtempSync(join(tmpdir(), "sage-learn-client-")), "Grand Sage", "battements.json");
    const event = vi.fn<LearnPorts["event"]>();
    const learn: LearnPorts = {
      wait: async () => [annonce], explain: async () => ({ animation: null, raison: "horsLigne" }), roadmap: async () => ({ feuille: null }),
      verify: async () => ({ tient: true, raison: "ok" }), event, allowedFiles: () => [], context: () => ({ langue: "fr", mode: "apprendre" }),
      paused: () => false,
    };
    servers.push(await startBeatServer({ tokenFile, now: () => Date.now(), onBeats: () => undefined, onDependencies: () => undefined, learn }));
    const client = new LearnClient({ ...defaultClientDeps, readToken: () => readTokenFile(tokenFile) }, FENETRE, { paused: () => false });
    const got: Order[] = [];
    const stop = new AbortController();
    await client.loop(() => PROJET, (o) => { got.push(o); stop.abort(); }, stop.signal);
    expect(got).toEqual([annonce]);
    expect(client.context).toEqual({ langue: "fr", mode: "apprendre" });
    expect(await client.explain({ extrait: extrait(), niveau: 1, zoom: "lignes" })).toEqual({ animation: null, raison: "horsLigne" });
    expect(await client.verify({ projet: PROJET, etape: "etape-1", extrait: extrait() })).toEqual({ tient: true, raison: "ok" });
    expect(await client.event({ type: "enregistre", projet: PROJET, fichier: "src/app.ts" })).toBe(true);
    expect(event).toHaveBeenCalledWith({ type: "enregistre", projet: PROJET, fichier: "src/app.ts" });
  });

  it("stop aborts a wait in flight at once", async () => {
    const tokenFile = join(mkdtempSync(join(tmpdir(), "sage-learn-client-")), "Grand Sage", "battements.json");
    let signal: AbortSignal | undefined;
    const learn: LearnPorts = {
      wait: (_r, s) => { signal = s; return new Promise((resolve) => s.addEventListener("abort", () => resolve([]))); },
      explain: async () => ({ animation: null, raison: "horsLigne" }), roadmap: async () => ({ feuille: null }), verify: async () => null,
      event: () => undefined, allowedFiles: () => [], context: () => ({ langue: "en", mode: null }), paused: () => false,
    };
    servers.push(await startBeatServer({ tokenFile, now: () => Date.now(), onBeats: () => undefined, onDependencies: () => undefined, learn }));
    const client = new LearnClient({ ...defaultClientDeps, readToken: () => readTokenFile(tokenFile) }, FENETRE, { paused: () => false });
    const stop = new AbortController();
    const loop = client.loop(() => null, () => undefined, stop.signal);
    await vi.waitFor(() => expect(signal).toBeDefined());
    const t0 = Date.now();
    stop.abort();
    await loop;
    expect(Date.now() - t0).toBeLessThan(1_000);
    await vi.waitFor(() => expect(signal?.aborted).toBe(true));
  });
});
