import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Category } from "../../core/activity.js";
import type { LcuAuth, LcuRead } from "../../core/coach/lcuData.js";
import type { PregameInput } from "../../core/coach/pregame.js";
import { fullChampSelect, rawChampSelect, rawGameflow, rawStatics, SECRET_PUUID } from "../../core/tests/coachLcuFixture.js";
import type { LcuClient } from "../coach/lcuClient.js";
import { createLcuWatcher, LCU_FAILURES_MAX, LCU_POLL_IDLE_MS, LCU_POLL_SELECT_MS, type LcuNotice, type LcuWatcher } from "../coach/lcuWatcher.js";
import type { LiveResponse } from "../coach/pinnedHttps.js";

// Claim under test: the watcher follows champion select through the League client only while it is wanted and the front
// app is a game (or a select is followed), one request at a time, and turns the client's answers into the pre-game inputs;
// a client that fails, lies or changes stops it or is said once, never with the password, the port or a body in a log.

const PASSWORD = "SecretLockPassword_42";
const PORT = 54321;
const AUTH: LcuAuth = { port: PORT, password: PASSWORD };
const J = JSON.stringify;

interface Fake {
  phase: string; flow: unknown; select: unknown;
  /** Overrides one read's answer. */
  answer?: (read: LcuRead) => LiveResponse | null;
}

let watcher: LcuWatcher | null = null;
beforeEach(() => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] }); });
afterEach(() => { watcher?.stop(); watcher = null; vi.useRealTimers(); });

/** Each answer comes 0 to 300 ms late, seeded so a failure replays. */
function latency(seed = 7): () => number {
  let x = seed;
  return () => { x = (x * 1103515245 + 12345) % 2147483648; return x % 301; };
}

function setup(over: { wanted?: () => boolean; front?: Category; lockfile?: () => LcuAuth | null; identity?: () => boolean } = {}) {
  const fake: Fake = { phase: "None", flow: rawGameflow(420), select: rawChampSelect() };
  const statics = rawStatics();
  const calls: Array<{ read: LcuRead; at: number }> = [];
  const lockReads = { n: 0 };
  const connects: LcuAuth[] = [];
  const closed = { n: 0 };
  let inFlight = 0;
  let maxInFlight = 0;
  const delay = latency();
  const body = (read: LcuRead): unknown => ({
    phase: fake.phase, gameflow: fake.flow, champSelect: fake.select, champions: statics.champions, items: statics.items,
    perks: statics.perks, styles: statics.styles, summoner: { puuid: SECRET_PUUID }, region: { region: "EUW" }, pages: [], inventory: {},
  } as Record<LcuRead, unknown>)[read];
  const client = (): LcuClient => ({
    get(read) {
      calls.push({ read, at: Date.now() });
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      return new Promise<LiveResponse>((resolve) => setTimeout(() => {
        inFlight--;
        resolve(fake.answer?.(read) ?? { kind: "ok", status: 200, body: J(body(read)) });
      }, delay()));
    },
    createPage: () => Promise.resolve({ kind: "down", code: "unused" }),
    updatePage: () => Promise.resolve({ kind: "down", code: "unused" }),
    peer: () => null,
    close: () => { closed.n++; },
  });
  const inputs: PregameInput[] = [];
  const notices: LcuNotice[] = [];
  const logs: string[] = [];
  const w = createLcuWatcher({
    lockfile: over.lockfile ?? (() => { lockReads.n++; return AUTH; }),
    connect: (a) => { connects.push(a); return client(); },
    wanted: over.wanted ?? (() => true), wantsIdentity: over.identity ?? (() => true), now: () => Date.now(),
    onNotice: (n) => notices.push(n), log: (l) => logs.push(l),
  });
  w.setFront(over.front ?? "jeu");
  w.subscribe((i) => inputs.push(i));
  watcher = w;
  const kinds = () => inputs.map((i) => i.type);
  const reads = (r: LcuRead) => calls.filter((c) => c.read === r);
  return { fake, w, calls, reads, inputs, kinds, notices, logs, lockReads, connects, closed, max: () => maxInFlight };
}

async function advance(ms: number): Promise<void> {
  for (let left = ms; left > 0; left -= 50) await vi.advanceTimersByTimeAsync(Math.min(50, left));
}

describe("createLcuWatcher", () => {
  it("the poll constants keep their values", () => {
    expect([LCU_POLL_IDLE_MS, LCU_POLL_SELECT_MS, LCU_FAILURES_MAX]).toEqual([3000, 1000, 3]);
  });

  it("coach off: no lockfile read, no request", async () => {
    const s = setup({ wanted: () => false });
    s.w.start();
    await advance(30_000);
    expect(s.lockReads.n).toBe(0);
    expect(s.calls).toEqual([]);
  });

  it("front not a game and nothing followed: no lockfile read, no request", async () => {
    const s = setup({ front: "code" });
    s.w.start();
    await advance(30_000);
    expect(s.lockReads.n).toBe(0);
    expect(s.calls).toEqual([]);
  });

  it("no lockfile: silent, no notice, tried again at the next idle poll", async () => {
    let n = 0;
    const s = setup({ lockfile: () => { n++; return null; } });
    s.w.start();
    await advance(9_500);
    expect(n).toBeGreaterThanOrEqual(3);
    expect(n).toBeLessThanOrEqual(4);
    expect(s.calls).toEqual([]);
    expect(s.notices).toEqual([]);
    expect(s.logs).toEqual([]);
    expect(s.inputs).toEqual([]);
  });

  it("the phase is polled every 3 s and the select every 1 s, never two requests at once", async () => {
    const s = setup();
    s.w.start();
    await advance(12_000);
    const idle = s.reads("phase").map((c) => c.at);
    expect(idle.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < idle.length; i++) {
      expect(idle[i] - idle[i - 1]).toBeGreaterThanOrEqual(LCU_POLL_IDLE_MS);
      expect(idle[i] - idle[i - 1]).toBeLessThanOrEqual(LCU_POLL_IDLE_MS + 300);
    }
    s.fake.phase = "ChampSelect";
    await advance(4_000);
    const from = Date.now();
    await advance(20_000);
    const selects = s.reads("champSelect").filter((c) => c.at >= from).map((c) => c.at);
    const phases = s.reads("phase").filter((c) => c.at >= from).map((c) => c.at);
    // about one select a second (1000 ms plus 0-300 ms latency per round, latency never shortening it)
    expect(selects.length).toBeGreaterThanOrEqual(15);
    expect(selects.length).toBeLessThanOrEqual(20);
    for (let i = 1; i < selects.length; i++) expect(selects[i] - selects[i - 1]).toBeGreaterThanOrEqual(LCU_POLL_SELECT_MS);
    // the phase still about every 3 s
    expect(phases.length).toBeGreaterThanOrEqual(5);
    expect(phases.length).toBeLessThanOrEqual(7);
    for (let i = 1; i < phases.length; i++) expect(phases[i] - phases[i - 1]).toBeGreaterThanOrEqual(LCU_POLL_IDLE_MS);
    expect(s.max()).toBe(1);
  });

  it("a ranked select gives select inputs, then loading once, then nothing until the next select", async () => {
    const s = setup();
    s.fake.phase = "ChampSelect";
    s.w.start();
    await advance(5_000);
    expect(s.kinds()[0]).toBe("gone");   // a new run starts clean
    expect(s.kinds().slice(1).every((k) => k === "select")).toBe(true);
    expect(s.kinds().length).toBeGreaterThanOrEqual(4);
    const first = s.inputs[1] as Extract<PregameInput, { type: "select" }>;
    expect(first.view).toMatchObject({ timer: "banPick", side: "ORDER", position: "TOP", champion: 86 });
    // the client's lists, once per connection, before the first select
    for (const r of ["gameflow", "champions", "items", "perks", "styles", "summoner", "region"] as const) expect(s.reads(r)).toHaveLength(1);
    expect(s.reads("champions")[0].at).toBeLessThan(s.reads("champSelect")[0].at);
    expect(s.w.lists()?.champions.get(86)?.key).toBe("Garen");
    expect(s.w.platform()).toBe("euw1");
    expect(s.w.me()).toBe(SECRET_PUUID);
    expect(s.w.phase()).toBe("champSelect");
    s.fake.select = fullChampSelect();
    s.fake.phase = "InProgress";
    await advance(5_000);
    const n = s.inputs.length;
    expect(s.kinds().filter((k) => k === "loading")).toHaveLength(1);
    expect(s.kinds().at(-1)).toBe("loading");
    await advance(30_000);
    expect(s.inputs).toHaveLength(n);   // the game: no select, no second loading
    const selectsBefore = s.reads("champSelect").length;
    await advance(10_000);
    expect(s.reads("champSelect")).toHaveLength(selectsBefore);
    s.fake.phase = "ChampSelect";
    s.fake.select = rawChampSelect();
    await advance(5_000);
    expect(s.kinds().slice(n)[0]).toBe("gone");
    expect(s.kinds().slice(n).slice(1).every((k) => k === "select")).toBe(true);
    expect(s.reads("gameflow")).toHaveLength(2);   // read again for each select
    expect(s.reads("champions")).toHaveLength(1);  // the lists: once per connection
  });

  it("an ARAM select (450) gives no input", async () => {
    const s = setup();
    s.fake.flow = rawGameflow(450, 12);
    s.fake.phase = "ChampSelect";
    s.w.start();
    await advance(10_000);
    expect(s.inputs).toEqual([]);
    expect(s.reads("champSelect")).toEqual([]);
    expect(s.reads("gameflow")).toHaveLength(1);
    s.fake.phase = "InProgress";
    await advance(10_000);
    expect(s.inputs).toEqual([]);
  });

  it("another queue on the Rift's map (URF, 1900) gives no input", async () => {
    const s = setup();
    s.fake.flow = rawGameflow(1900, 11);
    s.fake.phase = "ChampSelect";
    s.w.start();
    await advance(10_000);
    expect(s.inputs).toEqual([]);
    expect(s.reads("champSelect")).toEqual([]);
  });

  it("a Rift queue on another map gives no input", async () => {
    const s = setup();
    s.fake.flow = rawGameflow(420, 12);
    s.fake.phase = "ChampSelect";
    s.w.start();
    await advance(10_000);
    expect(s.inputs).toEqual([]);
  });

  it("a dodge gives gone", async () => {
    const s = setup();
    s.fake.phase = "ChampSelect";
    s.w.start();
    await advance(4_000);
    s.fake.phase = "Lobby";
    await advance(4_000);
    expect(s.kinds().at(-1)).toBe("gone");
    const n = s.inputs.length;
    await advance(10_000);
    expect(s.inputs).toHaveLength(n);
  });

  it("a game left at the end gives gone after the loading", async () => {
    const s = setup();
    s.fake.phase = "ChampSelect";
    s.w.start();
    await advance(4_000);
    s.fake.phase = "InProgress";
    await advance(4_000);
    s.fake.phase = "EndOfGame";
    await advance(4_000);
    expect(s.kinds().at(-1)).toBe("loading");
    s.fake.phase = "Lobby";
    await advance(4_000);
    expect(s.kinds().at(-1)).toBe("gone");
  });

  it("one timeout mid-select: no gone, the select goes on (R31)", async () => {
    const s = setup();
    s.fake.phase = "ChampSelect";
    s.w.start();
    await advance(4_000);
    const n = s.inputs.length;
    let once = true;
    s.fake.answer = (read) => (read === "champSelect" && once ? ((once = false), { kind: "down", code: "timeout" }) : null);
    await advance(6_000);
    expect(once).toBe(false);
    expect(s.closed.n).toBe(1);             // the connection was dropped and made again
    expect(s.lockReads.n).toBe(2);
    expect(s.kinds().slice(n)).not.toContain("gone");
    expect(s.kinds().slice(n).filter((k) => k === "select").length).toBeGreaterThanOrEqual(3);
  });

  it("two failed reads in a row mid-select, then answers: no gone", async () => {
    const s = setup();
    s.fake.phase = "ChampSelect";
    s.w.start();
    await advance(4_000);
    const n = s.inputs.length;
    let left = LCU_FAILURES_MAX - 1;
    s.fake.answer = () => (left > 0 ? (left--, { kind: "down", code: "ECONNRESET" }) : null);
    await advance(8_000);
    expect(s.kinds().slice(n)).not.toContain("gone");
    expect(s.kinds().at(-1)).toBe("select");
  });

  it("failed reads mid-select between good answers never add up to an end", async () => {
    const s = setup();
    s.fake.phase = "ChampSelect";
    s.w.start();
    await advance(4_000);
    const n = s.inputs.length;
    let k = 0;
    s.fake.answer = (read) => (read === "champSelect" && ++k % 2 === 0 ? { kind: "down", code: "timeout" } : null);
    await advance(20_000);
    expect(k).toBeGreaterThan(2 * LCU_FAILURES_MAX);
    expect(s.kinds().slice(n)).not.toContain("gone");
  });

  it("a failed read mid-select and the lockfile gone: gone at the next read", async () => {
    let lock: LcuAuth | null = AUTH;
    const s = setup({ lockfile: () => lock });
    s.fake.phase = "ChampSelect";
    s.w.start();
    await advance(4_000);
    s.fake.answer = () => ({ kind: "down", code: "ECONNREFUSED" });
    lock = null;
    await advance(2_500);
    expect(s.kinds().at(-1)).toBe("gone");
  });

  it("a failed read mid-select and the phase no longer champion select: gone", async () => {
    const s = setup();
    s.fake.phase = "ChampSelect";
    s.w.start();
    await advance(4_000);
    let once = true;
    s.fake.answer = (read) => (read === "champSelect" && once ? ((once = false), { kind: "down", code: "timeout" }) : null);
    s.fake.phase = "Lobby";
    await advance(2_500);
    expect(s.kinds().at(-1)).toBe("gone");
  });

  it("a client gone during the loading screen: back to idle, no gone, nothing read while the front is elsewhere", async () => {
    const s = setup();
    s.fake.phase = "ChampSelect";
    s.w.start();
    await advance(4_000);
    s.fake.phase = "InProgress";
    await advance(4_000);
    expect(s.kinds().at(-1)).toBe("loading");
    const n = s.inputs.length;
    s.fake.answer = () => ({ kind: "down", code: "ECONNREFUSED" });
    await advance(4_000);
    expect(s.inputs).toHaveLength(n);
    s.w.setFront("code");
    const reads = s.lockReads.n;
    await advance(20_000);
    expect(s.lockReads.n).toBe(reads);
    expect(s.inputs).toHaveLength(n);
  });

  it("a champion select read « not found »: the phase is read at once, a dodge seen within one poll (R33)", async () => {
    const s = setup();
    s.fake.phase = "ChampSelect";
    s.w.start();
    await advance(4_000);
    let armed = true;
    s.fake.answer = (read) => {
      if (read === "phase" && armed) {   // right after a phase read: the next one is 3 s away
        armed = false;
        // between this round (its select read ends within 300 ms) and the next (1 s after it)
        setTimeout(() => { s.fake.phase = "Lobby"; s.fake.select = null; }, 700);
      }
      if (read === "champSelect" && s.fake.select === null) return { kind: "ok", status: 404, body: "" };
      return null;
    };
    await advance(1_300);
    expect(armed).toBe(false);
    expect(s.fake.select).toBeNull();
    const n = s.inputs.length;
    expect(s.kinds().at(-1)).toBe("select");
    await advance(1_400);   // one select poll, well before the phase's own 3 s check
    expect(s.kinds().slice(n)).toEqual(["gone"]);
  });

  it("unreadable answers counted only in a row: any answer read well starts the count again", async () => {
    const s = setup();
    let n = 0;
    s.fake.answer = (read) => (read === "phase" ? (++n % 3 === 0 ? null : { kind: "ok", status: 200, body: "42" }) : null);
    s.w.start();
    await advance(40_000);
    expect(n).toBeGreaterThan(9);
    expect(s.notices).toEqual([]);
  });

  it("a client gone mid-select gives gone after LCU_FAILURES_MAX failed reads and the lockfile is read again", async () => {
    const s = setup();
    s.fake.phase = "ChampSelect";
    s.w.start();
    await advance(4_000);
    const reads = s.lockReads.n;
    expect(reads).toBe(1);
    s.fake.answer = () => ({ kind: "down", code: "ECONNREFUSED" });
    await advance(1_000);
    expect(s.kinds().at(-1)).toBe("select");   // one refused read is not the end
    await advance(4_000);
    expect(s.kinds().at(-1)).toBe("gone");
    expect(s.closed.n).toBeGreaterThanOrEqual(LCU_FAILURES_MAX);
    s.fake.answer = undefined;
    await advance(8_000);
    expect(s.lockReads.n).toBeGreaterThan(reads);
    expect(s.kinds().at(-1)).toBe("select");   // the select is followed again on the new connection
    expect(s.reads("champions")).toHaveLength(1);   // the same lockfile (port and password): the same client, its lists kept
    expect(s.notices).toEqual([]);
  });

  it("one timeout right before the phase turns to loading: the loading step still has the lists (B-I3)", async () => {
    const s = setup();
    const atLoading: Array<{ lists: boolean; me: string | null; platform: string | null }> = [];
    s.w.subscribe((i) => { if (i.type === "loading") atLoading.push({ lists: s.w.lists() !== null, me: s.w.me(), platform: s.w.platform() }); });
    s.fake.phase = "ChampSelect";
    s.w.start();
    await advance(4_000);
    let once = true;
    s.fake.answer = (read) => {
      if (read === "champSelect" && once) { once = false; s.fake.phase = "InProgress"; return { kind: "down", code: "timeout" }; }
      return null;
    };
    await advance(4_000);
    expect(once).toBe(false);
    expect(s.kinds().filter((k) => k === "loading")).toHaveLength(1);
    expect(atLoading).toEqual([{ lists: true, me: SECRET_PUUID, platform: "euw1" }]);
    for (const r of ["champions", "items", "perks", "styles", "summoner", "region"] as const) expect(s.reads(r)).toHaveLength(1);
  });

  it("League closed (the lockfile gone): nothing of the previous client is held; the same client back is read afresh", async () => {
    let lock: LcuAuth | null = AUTH;
    const s = setup({ lockfile: () => lock });
    s.fake.phase = "ChampSelect";
    s.w.start();
    await advance(4_000);
    expect(s.w.lists()).not.toBeNull();
    expect(s.w.me()).toBe(SECRET_PUUID);
    s.fake.answer = () => ({ kind: "down", code: "ECONNREFUSED" });
    lock = null;
    await advance(2_500);
    expect(s.kinds().at(-1)).toBe("gone");
    expect([s.w.lists(), s.w.me(), s.w.platform(), s.w.client()]).toEqual([null, null, null, null]);
    // the same port and password again (a restart that kept them): its lists and identity are read again, never reused
    s.fake.answer = undefined;
    lock = AUTH;
    await advance(5_000);
    expect(s.kinds().at(-1)).toBe("select");
    expect(s.reads("champions")).toHaveLength(2);
    expect(s.reads("summoner")).toHaveLength(2);
    expect(s.w.me()).toBe(SECRET_PUUID);
  });

  it("a new lockfile (another port or password): the lists are read again", async () => {
    let lock: LcuAuth = AUTH;
    const s = setup({ lockfile: () => lock });
    s.fake.phase = "ChampSelect";
    s.w.start();
    await advance(4_000);
    let once = true;
    s.fake.answer = (read) => (read === "champSelect" && once ? ((once = false), { kind: "down", code: "ECONNRESET" }) : null);
    lock = { port: PORT + 1, password: PASSWORD };   // the client restarted
    await advance(4_000);
    expect(s.reads("champions")).toHaveLength(2);
    once = true;
    lock = { port: PORT + 1, password: `${PASSWORD}x` };
    await advance(4_000);
    expect(s.reads("champions")).toHaveLength(3);
    expect(s.kinds().at(-1)).toBe("select");
  });

  it("the loading screen lost to a failed read, then the lobby: gone at the first lobby phase (A-M6)", async () => {
    const s = setup();
    s.fake.phase = "ChampSelect";
    s.w.start();
    await advance(4_000);
    s.fake.phase = "InProgress";
    await advance(4_000);
    expect(s.kinds().at(-1)).toBe("loading");
    const n = s.inputs.length;
    let once = true;
    s.fake.answer = () => (once ? ((once = false), { kind: "down", code: "timeout" }) : null);
    await advance(7_000);
    expect(once).toBe(false);
    expect(s.inputs).toHaveLength(n);   // the game may go on: nothing said while the phase says so
    s.fake.phase = "Lobby";             // the game never started: back in the lobby
    await advance(4_000);
    expect(s.kinds().slice(n)).toEqual(["gone"]);
    await advance(10_000);
    expect(s.kinds().slice(n)).toEqual(["gone"]);   // once
  });

  it("identity not wanted (profils off): no summoner or region read, none held; wanted again, read again (A-M3)", async () => {
    let identity = false;
    const s = setup({ identity: () => identity });
    s.fake.phase = "ChampSelect";
    s.w.start();
    await advance(5_000);
    expect(s.kinds().at(-1)).toBe("select");
    expect(s.w.lists()).not.toBeNull();
    expect(s.reads("summoner")).toEqual([]);
    expect(s.reads("region")).toEqual([]);
    expect([s.w.me(), s.w.platform()]).toEqual([null, null]);
    identity = true;
    await advance(3_000);
    expect(s.reads("summoner")).toHaveLength(1);
    expect([s.w.me(), s.w.platform()]).toEqual([SECRET_PUUID, "euw1"]);
    identity = false;
    expect([s.w.me(), s.w.platform()]).toEqual([null, null]);   // dropped at once
    identity = true;
    expect(s.w.me()).toBeNull();   // dropped from memory, not merely hidden: read again before it is known
    await advance(3_000);
    expect(s.reads("summoner")).toHaveLength(2);
    expect(s.w.me()).toBe(SECRET_PUUID);
  });

  it("a champion select answering « not found » while the phase still says champion select: one shape notice (B-I4)", async () => {
    const s = setup();
    s.fake.phase = "ChampSelect";
    s.fake.answer = (read) => (read === "champSelect" ? { kind: "ok", status: 404, body: "" } : null);
    s.w.start();
    await advance(15_000);
    expect(s.notices).toEqual(["shape"]);
    expect(s.kinds().filter((k) => k === "gone")).toHaveLength(1);   // only the run's own start: never taken for a dodge
    await advance(15_000);
    expect(s.notices).toEqual(["shape"]);
  });

  it("a champion select answering 500 while the phase says champion select: one shape notice (B-I4)", async () => {
    const s = setup();
    s.fake.phase = "ChampSelect";
    s.fake.answer = (read) => (read === "champSelect" ? { kind: "ok", status: 500, body: "" } : null);
    s.w.start();
    await advance(15_000);
    expect(s.notices).toEqual(["shape"]);
  });

  it("the game session answering 500 at each champion select phase: one shape notice, though the phase reads well (B-I4, B-M2)", async () => {
    const s = setup();
    s.fake.phase = "ChampSelect";
    s.fake.answer = (read) => (read === "gameflow" ? { kind: "ok", status: 500, body: "" } : null);
    s.w.start();
    await advance(20_000);
    expect(s.reads("gameflow").length).toBeGreaterThanOrEqual(LCU_FAILURES_MAX);
    expect(s.notices).toEqual(["shape"]);
    expect(s.inputs).toEqual([]);
  });

  it("« not found » at a dodge: the phase read again says lobby, no failure counted (R33, B-I4)", async () => {
    const s = setup();
    // Each select is dodged before its session is ever read well: the session is gone and the phase says lobby.
    s.fake.answer = (read) => {
      if (read === "champSelect") { s.fake.phase = "Lobby"; return { kind: "ok", status: 404, body: "" }; }
      return null;
    };
    s.w.start();
    for (let k = 0; k < 2 * LCU_FAILURES_MAX; k++) {
      s.fake.phase = "ChampSelect";
      await advance(5_000);
      expect(s.fake.phase).toBe("Lobby");
      expect(s.kinds().at(-1)).toBe("gone");
    }
    expect(s.reads("champSelect").length).toBeGreaterThanOrEqual(2 * LCU_FAILURES_MAX);
    expect(s.notices).toEqual([]);
  });

  it("three TLS failures: one tls notice, no more requests", async () => {
    const s = setup();
    s.fake.answer = () => ({ kind: "tls", code: "UNABLE_TO_VERIFY_LEAF_SIGNATURE", peer: null });
    s.w.start();
    await advance(20_000);
    expect(s.notices).toEqual(["tls"]);
    expect(s.calls).toHaveLength(LCU_FAILURES_MAX);
    await advance(30_000);
    expect(s.calls).toHaveLength(LCU_FAILURES_MAX);
    s.w.stop();
    s.w.start();
    await advance(10_000);
    expect(s.calls).toHaveLength(LCU_FAILURES_MAX);   // halted for the launch
  });

  it("two TLS failures then an answer: no notice", async () => {
    const s = setup();
    let n = 0;
    s.fake.answer = () => (++n <= 2 ? { kind: "tls", code: "CERT_HAS_EXPIRED", peer: null } : null);
    s.w.start();
    await advance(20_000);
    expect(s.notices).toEqual([]);
    expect(s.calls.length).toBeGreaterThan(LCU_FAILURES_MAX);
  });

  it("401 twice: one auth notice", async () => {
    const s = setup();
    s.fake.answer = () => ({ kind: "ok", status: 401, body: "" });
    s.w.start();
    await advance(20_000);
    expect(s.notices).toEqual(["auth"]);
    expect(s.lockReads.n).toBe(2);   // the lockfile read again once
    expect(s.calls).toHaveLength(2);
    await advance(20_000);
    expect(s.calls).toHaveLength(2);
  });

  it("one 401 then a fresh lockfile that works: no notice", async () => {
    const s = setup();
    let n = 0;
    s.fake.answer = () => (++n === 1 ? { kind: "ok", status: 403, body: "" } : null);
    s.w.start();
    await advance(10_000);
    expect(s.notices).toEqual([]);
    expect(s.lockReads.n).toBe(2);
    expect(s.calls.length).toBeGreaterThan(2);
  });

  it("a changed shape three times: one shape notice, polling goes on", async () => {
    const s = setup();
    s.fake.phase = "ChampSelect";
    s.fake.select = { myTeam: "changed" };
    s.w.start();
    await advance(15_000);
    expect(s.notices).toEqual(["shape"]);
    expect(s.kinds().filter((k) => k === "select")).toEqual([]);
    const n = s.reads("champSelect").length;
    expect(n).toBeGreaterThan(LCU_FAILURES_MAX);
    s.fake.select = rawChampSelect();
    await advance(3_000);
    expect(s.reads("champSelect").length).toBeGreaterThan(n);
    expect(s.kinds().at(-1)).toBe("select");
    s.fake.select = "{oops";
    await advance(10_000);
    expect(s.notices).toEqual(["shape"]);   // once per launch
  });

  it("two changed shapes then a good one: no notice", async () => {
    const s = setup();
    s.fake.phase = "ChampSelect";
    let n = 0;
    s.fake.answer = (read) => (read === "champSelect" && ++n % 3 !== 0 ? { kind: "ok", status: 200, body: "[]" } : null);
    s.w.start();
    await advance(20_000);
    expect(s.notices).toEqual([]);
  });

  it("a champion select too big to read counts as a changed shape", async () => {
    const s = setup();
    s.fake.phase = "ChampSelect";
    s.fake.answer = (read) => (read === "champSelect" ? { kind: "tooBig" } : null);
    s.w.start();
    await advance(10_000);
    expect(s.notices).toEqual(["shape"]);
  });

  it("an items list too big to read: no lists, no throw, the select still followed", async () => {
    const s = setup();
    s.fake.phase = "ChampSelect";
    s.fake.answer = (read) => (read === "items" ? { kind: "tooBig" } : null);
    s.w.start();
    await advance(6_000);
    expect(s.w.lists()).toBeNull();
    expect(s.kinds().at(-1)).toBe("select");
  });

  it("the coach turned off mid-select: gone, then no request", async () => {
    let on = true;
    const s = setup({ wanted: () => on });
    s.fake.phase = "ChampSelect";
    s.w.start();
    await advance(4_000);
    on = false;
    await advance(4_000);
    expect(s.kinds().at(-1)).toBe("gone");
    const n = s.calls.length;
    await advance(20_000);
    expect(s.calls).toHaveLength(n);
    expect(s.w.client()).toBeNull();
  });

  it("a followed select goes on with the front on another app", async () => {
    const s = setup();
    s.fake.phase = "ChampSelect";
    s.w.start();
    await advance(4_000);
    s.w.setFront("code");
    const n = s.reads("champSelect").length;
    await advance(5_000);
    expect(s.reads("champSelect").length).toBeGreaterThan(n);
  });

  it("stopped during a request: its answer is dropped and nothing more is asked", async () => {
    const s = setup();
    s.fake.phase = "ChampSelect";
    s.w.start();
    await advance(4_000);
    let n = -1, calls = -1;
    // stopped while the phase is on its way inside a select: that answer still comes, and must be dropped
    s.fake.answer = (read) => {
      if (read === "phase" && n < 0) { n = s.inputs.length; calls = s.calls.length; s.w.stop(); }
      return null;
    };
    await advance(20_000);
    expect(n).toBeGreaterThan(0);
    expect(s.inputs).toHaveLength(n);
    expect(s.calls).toHaveLength(calls);   // the round in flight asks nothing more
    s.w.start();
    await advance(5_000);
    expect(s.calls.length).toBeGreaterThan(calls);
  });

  it("a listener that throws never stops the watcher", async () => {
    const s = setup();
    s.w.subscribe(() => { throw new Error("x"); });
    s.fake.phase = "ChampSelect";
    s.w.start();
    await advance(5_000);
    expect(s.kinds().filter((k) => k === "select").length).toBeGreaterThanOrEqual(3);
  });

  it("nothing logged holds the password, the port or a body", async () => {
    const s = setup();
    s.fake.phase = "ChampSelect";
    s.w.start();
    await advance(4_000);
    s.fake.select = { myTeam: "changed" };
    await advance(5_000);
    s.fake.answer = () => ({ kind: "down", code: "ECONNRESET" });
    await advance(4_000);
    s.fake.answer = () => ({ kind: "ok", status: 500, body: J({ message: PASSWORD, port: PORT }) });
    await advance(10_000);
    s.fake.answer = () => ({ kind: "ok", status: 401, body: J({ message: PASSWORD }) });
    await advance(10_000);
    s.fake.answer = () => ({ kind: "tls", code: "UNABLE_TO_VERIFY_LEAF_SIGNATURE", peer: null });
    await advance(10_000);
    expect(s.logs.length).toBeGreaterThan(3);
    for (const l of s.logs) {
      expect(l).not.toContain(PASSWORD);
      expect(l).not.toContain(String(PORT));
      expect(l).not.toContain("SECRET");
      expect(l).not.toContain("{");
      expect(l).not.toContain("Garen");
      expect(l).toMatch(/^lcu [a-z]+( [A-Za-z0-9_-]+)*$/);
    }
  });
});
