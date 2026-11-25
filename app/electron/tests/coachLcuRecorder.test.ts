import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { LCU_HOST, LCU_PATHS, STATIC_READS, type LcuRead } from "../../core/coach/lcuData.js";
import { rawChampSelect, rawEog, rawStatics } from "../../core/tests/coachLcuFixture.js";
import { makeTestCerts } from "../../e2e/testCerts.js";
import { createLcuClient } from "../coach/lcuClient.js";
import type { LiveResponse } from "../coach/pinnedHttps.js";
import {
  createLcuRecorder, EOG_RECORD_SAMPLES, LCU_RECORD_EVERY_MS, LIVE_READS, readLcuRecording, recordRound, writeLcuRecording, type LcuRecordedLine,
} from "../coach/lcuRecorder.js";

const dirs: string[] = [];
const servers: Server[] = [];
function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), "coach-lcu-rec-"));
  dirs.push(d);
  return d;
}
afterEach(async () => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  while (servers.length) {
    const s = servers.pop()!;
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
});
const ok = (body: string): LiveResponse => ({ kind: "ok", status: 200, body });

/** A fake client that records its calls and answers each read with `body[read]` (or a 404). */
function fake(bodies: Partial<Record<LcuRead, string>>): { client: { get(read: LcuRead): Promise<LiveResponse> }; calls: LcuRead[] } {
  const calls: LcuRead[] = [];
  return {
    calls,
    client: { get: async (read) => { calls.push(read); const b = bodies[read]; return b === undefined ? { kind: "ok", status: 404, body: "" } : ok(b); } },
  };
}
const champSelectBodies = (): Partial<Record<LcuRead, string>> => ({
  phase: '"ChampSelect"', champSelect: JSON.stringify(rawChampSelect()), gameflow: "{}", pages: "[]", inventory: '{"ownedPageCount":20}',
  champions: JSON.stringify(rawStatics().champions), items: JSON.stringify(rawStatics().items), perks: "[]", styles: "[]",
  summoner: "{}", region: '{"region":"EUW"}',
});

describe("LCU recorder", () => {
  it("recordRound uses get only: phase, then the live reads, then the static reads once", async () => {
    const { client, calls } = fake(champSelectBodies());
    const rec = createLcuRecorder({ dir: tmp(), peer: () => null });
    const statics = { done: false };
    expect(await recordRound(client, rec, 0, statics)).toBe("champSelect");
    expect(calls).toEqual(["phase", ...LIVE_READS, ...STATIC_READS]);
    expect(statics.done).toBe(true);
    calls.length = 0;
    await recordRound(client, rec, 1000, statics);
    expect(calls).toEqual(["phase", ...LIVE_READS]);
    // Nothing but the read method is ever needed: a client without createPage / updatePage is accepted.
    expect(Object.keys(client)).toEqual(["get"]);
  });

  it("outside champion select and loading only the phase is read", async () => {
    for (const phase of ['"Lobby"', '"None"', '"ReadyCheck"', '"Matchmaking"']) {
      const { client, calls } = fake({ phase });
      expect(await recordRound(client, createLcuRecorder({ dir: tmp(), peer: () => null }), 0, { done: false })).not.toBeNull();
      expect(calls).toEqual(["phase"]);
    }
    for (const phase of ['"GameStart"', '"InProgress"']) {
      const { client, calls } = fake({ ...champSelectBodies(), phase });
      await recordRound(client, createLcuRecorder({ dir: tmp(), peer: () => null }), 0, { done: false });
      expect(calls).toEqual(["phase", ...LIVE_READS, ...STATIC_READS]);
    }
  });

  it("a phase that cannot be read gives null and reads nothing else", async () => {
    const calls: LcuRead[] = [];
    const client = { get: async (read: LcuRead): Promise<LiveResponse> => { calls.push(read); return { kind: "down", code: "ECONNREFUSED" }; } };
    expect(await recordRound(client, createLcuRecorder({ dir: tmp(), peer: () => null }), 0, { done: false })).toBeNull();
    expect(calls).toEqual(["phase"]);
  });

  it("three rounds at 0, 1000 and 2100 ms give samples at 0 and 2100 for each read", async () => {
    const { client } = fake(champSelectBodies());
    const rec = createLcuRecorder({ dir: tmp(), peer: () => null });
    const statics = { done: false };
    for (const now of [50_000, 51_000, 52_100]) await recordRound(client, rec, now, statics);
    const lines = readLcuRecording(rec.stop()!);
    expect(LCU_RECORD_EVERY_MS).toBe(2000);
    for (const read of ["phase", ...LIVE_READS] as const) {
      expect(lines.filter((l) => l.kind === "sample" && l.read === read).map((l) => (l as { t: number }).t)).toEqual([0, 2100]);
    }
    for (const read of STATIC_READS) {
      expect(lines.filter((l) => l.kind === "sample" && l.read === read).map((l) => (l as { t: number }).t)).toEqual([0]);
    }
  });

  it("nothing recorded while the client never answers 200: no file", async () => {
    const dir = tmp();
    const rec = createLcuRecorder({ dir, peer: () => null });
    rec.offer("phase", { kind: "down", code: "ECONNREFUSED" }, 0);
    rec.offer("phase", { kind: "ok", status: 401, body: "" }, 2);
    expect(rec.stop()).toBeNull();
    expect(readdirSync(dir)).toEqual([]);
  });

  it("ten refusals of one read in a row give one gap, and a gap of another read is its own", () => {
    const rec = createLcuRecorder({ dir: tmp(), peer: () => null });
    rec.offer("phase", ok('"Lobby"'), 0);
    for (let i = 1; i <= 10; i++) rec.offer("champSelect", { kind: "ok", status: 404, body: "" }, i * 100);
    rec.offer("gameflow", { kind: "ok", status: 404, body: "" }, 1500);
    const gaps = readLcuRecording(rec.stop()!).filter((l) => l.kind === "gap");
    expect(gaps).toEqual([{ kind: "gap", t: 100, code: "status404" }, { kind: "gap", t: 1500, code: "status404" }]);
  });

  it("the header says source lcu, is not anonymised and keeps the peer", () => {
    const peer = { subject: "CN=x", issuer: "CN=y", validTo: "z", san: "IP:127.0.0.1", fingerprint256: "AA" };
    const rec = createLcuRecorder({ dir: tmp(), peer: () => peer });
    rec.offer("phase", ok('"Lobby"'), 0);
    expect(readLcuRecording(rec.stop()!)[0]).toMatchObject({ kind: "header", v: 1, source: "lcu", anonymised: false, synthetic: false, peer });
  });

  it("a password given to the client never appears in the file", async () => {
    const dir = tmp();
    const certs = makeTestCerts(tmp());
    const MARKER = "AbCdEfMarker_-9876";
    const server = createServer({ cert: certs.cert, key: certs.key }, (req, res) => {
      const path = req.url ?? "";
      const read = (Object.keys(LCU_PATHS) as LcuRead[]).find((k) => LCU_PATHS[k] === path);
      res.writeHead(read ? 200 : 404, { "content-type": "application/json" });
      res.end(read ? (champSelectBodies()[read] ?? "{}") : "");
    });
    server.on("tlsClientError", () => {});
    servers.push(server);
    await new Promise<void>((r) => server.listen(0, LCU_HOST, r));
    const client = createLcuClient({ ca: certs.ca, auth: { port: (server.address() as AddressInfo).port, password: MARKER } });
    try {
      const rec = createLcuRecorder({ dir, peer: () => client.peer() });
      expect(await recordRound(client, rec, 0, { done: false })).toBe("champSelect");
      const path = rec.stop()!;
      const raw = readFileSync(path);
      const text = gunzipSync(raw).toString("utf8");
      const basic = Buffer.from(`riot:${MARKER}`).toString("base64");
      expect(text).toContain("champSelect");
      for (const needle of [MARKER, basic, "Basic ", "authorization", "riot:"]) {
        expect(text.toLowerCase().includes(needle.toLowerCase())).toBe(false);
        expect(raw.includes(needle)).toBe(false);
      }
      // The header carries the certificate seen, the only thing the file says about the connection.
      expect(readLcuRecording(path)[0]).toMatchObject({ kind: "header", peer: expect.objectContaining({ san: expect.any(String) }) });
    } finally {
      client.close();
    }
  });

  it("the folder is 0700 and the file is 0600", () => {
    const dir = join(tmp(), "data", "coach", "enregistrements");
    const rec = createLcuRecorder({ dir, peer: () => null });
    rec.offer("phase", ok('"Lobby"'), 0);
    const path = rec.stop()!;
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    expect(path).toMatch(/lcu-\d{8}-\d{6}\.jsonl\.gz$/);
  });

  it("stops at maxBytes and the file still reads", () => {
    const rec = createLcuRecorder({ dir: tmp(), peer: () => null, maxBytes: 400 });
    for (let i = 0; i < 50; i++) rec.offer("phase", ok(`"${"x".repeat(200)}${Math.random()}"`), i * 5000);
    const path = rec.stop()!;
    expect(statSync(path).size).toBeLessThanOrEqual(400);
    expect(readLcuRecording(path)[0]!.kind).toBe("header");
  });

  it("a body that is not JSON is stored byte for byte", () => {
    const rec = createLcuRecorder({ dir: tmp(), peer: () => null });
    rec.offer("champSelect", ok("{oops"), 0);
    expect((readLcuRecording(rec.stop()!)[1] as { body: string }).body).toBe("{oops");
  });

  it("readLcuRecording(writeLcuRecording(x)) round-trips and refuses a plan 21 recording", () => {
    const path = join(tmp(), "x.jsonl.gz");
    const lines: LcuRecordedLine[] = [
      { kind: "header", v: 1, source: "lcu", startedAt: "2026-01-01T00:00:00.000Z", anonymised: false, synthetic: true, peer: null },
      { kind: "sample", t: 0, read: "phase", status: 200, body: '"Lobby"' },
      { kind: "gap", t: 5, code: "EPIPE" },
    ];
    writeLcuRecording(path, lines);
    expect(readLcuRecording(path)).toEqual(lines);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    const live = join(tmp(), "live.jsonl.gz");
    writeFileSync(live, gzipSync(`${JSON.stringify({ kind: "header", v: 1, startedAt: "", anonymised: false, synthetic: false, peer: null })}\n`));
    expect(() => readLcuRecording(live)).toThrow();
  });
});

describe("LCU recorder at the end of a game (to confirm (plan 24 T14))", () => {
  /**
   * A fake client: the phase follows `phases`, one per round (the last one repeats); the end-of-game stats answer with
   * the next status of `eog` (200 once it runs out). It records each read and each property of it that is touched.
   */
  function scripted(phases: string[], eog: number[] = []) {
    const calls: LcuRead[] = [];
    const touched = new Set<PropertyKey>();
    let p = 0;
    let e = 0;
    const target = {
      get: async (read: LcuRead): Promise<LiveResponse> => {
        calls.push(read);
        if (read === "phase") return ok(JSON.stringify(phases[Math.min(p++, phases.length - 1)]));
        if (read === "eog") { const status = eog[e++] ?? 200; return status === 200 ? ok(JSON.stringify(rawEog())) : { kind: "ok", status, body: "" }; }
        const b = champSelectBodies()[read];
        return b === undefined ? { kind: "ok", status: 404, body: "" } : ok(b);
      },
    };
    const client = new Proxy(target, { get(t, k, r) { touched.add(k); return Reflect.get(t, k, r); } });
    return { client, calls, touched };
  }
  // The recorder's own cadence: a round, then LCU_RECORD_EVERY_MS of sleep, plus 0-300 ms of latency, never regular.
  const LATENCY = [130, 0, 270, 45, 300, 88, 212, 17, 164, 251];
  async function rounds(f: ReturnType<typeof scripted>, n: number, statics: { done: boolean; eog?: number } = { done: false }) {
    const rec = createLcuRecorder({ dir: tmp(), peer: () => null });
    const perRound: LcuRead[][] = [];
    let now = 50_000;
    for (let i = 0; i < n; i++) {
      const before = f.calls.length;
      await recordRound(f.client, rec, now, statics);
      perRound.push(f.calls.slice(before));
      now += LCU_RECORD_EVERY_MS + LATENCY[i % LATENCY.length]!;
    }
    const lines = rec.stop() ? readLcuRecording(rec.path!) : [];
    const eogSamples = lines.filter((l) => l.kind === "sample" && l.read === "eog");
    return { perRound, eogSamples, lines, statics };
  }

  it("three rounds in end of game record three eog samples, a fourth none", async () => {
    expect(EOG_RECORD_SAMPLES).toBe(3);
    const f = scripted(["WaitingForStats", "PreEndOfGame", "EndOfGame", "EndOfGame"]);
    const { perRound, eogSamples, statics } = await rounds(f, 4);
    expect(perRound).toEqual([["phase", "eog"], ["phase", "eog"], ["phase", "eog"], ["phase"]]);
    expect(eogSamples).toHaveLength(3);
    expect(eogSamples.every((l) => l.kind === "sample" && l.status === 200 && JSON.parse(l.body).gameLength === 1201)).toBe(true);
    expect(statics.eog).toBe(3);
    expect(statics.done).toBe(false);   // the static lists are read in champion select or loading only
  });

  it("404, 404, 200, 200, 200 give three samples, then none: only an answer counts", async () => {
    const f = scripted(["EndOfGame"], [404, 404, 200, 200, 200]);
    const { perRound, eogSamples, lines } = await rounds(f, 7);
    expect(perRound).toEqual([...Array(5).fill(["phase", "eog"]), ["phase"], ["phase"]]);
    expect(eogSamples).toHaveLength(3);
    expect(lines.filter((l) => l.kind === "gap")).toEqual([{ kind: "gap", t: 0, code: "status404" }]);
  });

  it("leaving end of game and coming back records again", async () => {
    const f = scripted(["EndOfGame", "EndOfGame", "EndOfGame", "EndOfGame", "Lobby", "EndOfGame", "EndOfGame", "EndOfGame", "EndOfGame"]);
    const { perRound, eogSamples } = await rounds(f, 9);
    const end = [["phase", "eog"], ["phase", "eog"], ["phase", "eog"], ["phase"]];
    expect(perRound).toEqual([...end, ["phase"], ...end]);
    expect(eogSamples).toHaveLength(6);
  });

  it("a phase that cannot be read in end of game does not start the count again", async () => {
    let n = 0;
    const answers: Array<LiveResponse> = [ok('"EndOfGame"'), { kind: "down", code: "ECONNRESET" }, ok('"EndOfGame"'), ok('"EndOfGame"'), ok('"EndOfGame"')];
    const calls: LcuRead[] = [];
    const client = { get: async (read: LcuRead): Promise<LiveResponse> => { calls.push(read); return read === "phase" ? answers[n++]! : ok(JSON.stringify(rawEog())); } };
    const rec = createLcuRecorder({ dir: tmp(), peer: () => null });
    const statics = { done: false, eog: 0 };
    for (let i = 0; i < answers.length; i++) await recordRound(client, rec, 50_000 + i * (LCU_RECORD_EVERY_MS + LATENCY[i]!), statics);
    expect(calls.filter((r) => r === "eog")).toHaveLength(3);
    expect(statics.eog).toBe(3);
  });

  it("in champion select no eog is read, and the count starts again", async () => {
    const f = scripted(["ChampSelect", "InProgress"]);
    const statics = { done: false, eog: 2 };
    const { perRound } = await rounds(f, 2, statics);
    expect(perRound).toEqual([["phase", ...LIVE_READS, ...STATIC_READS], ["phase", ...LIVE_READS]]);
    expect(statics.eog).toBe(0);
  });

  it("only get is called, through a whole game", async () => {
    const f = scripted(["ChampSelect", "InProgress", "WaitingForStats", "EndOfGame", "EndOfGame", "EndOfGame", "Lobby"], [404]);
    await rounds(f, 8);
    expect(f.calls).toContain("eog");
    expect([...f.touched]).toEqual(["get"]);
  });
});
