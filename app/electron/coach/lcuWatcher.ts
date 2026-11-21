// Follows champion select through the League client (LCU) and turns its answers into the pre-game session's inputs.
// Polling is gated like plan 21's watcher: the coach must want it, and either the front app is a game or a select (or
// its loading screen) is already being followed. One request at a time; the next round is scheduled only once the last
// answer is in, so latency never shortens the interval. The client is found from its lockfile only, read again after
// the client went away or refused the password once. A certificate that keeps failing or a password refused twice in a
// row stops the watcher for the launch; answers whose shape changed are said once. Logs carry codes and counts only:
// never the lockfile, the port, the password, a body or a name.
import type { Category } from "../../core/activity.js";
import {
  parseChampions, parseChampSelect, parseGameflow, parseItems, parsePerks, parsePhase, parseRegion, parseStyles, parseSummoner,
  RIFT_MAP, RIFT_QUEUES, type ChampionInfo, type ClientPhase, type GameItem, type LcuAuth, type LcuRead, type RiotPlatform,
} from "../../core/coach/lcuData.js";
import type { ClientLists } from "../../core/coach/matchPlan.js";
import type { PregameInput } from "../../core/coach/pregame.js";
import type { LcuClient } from "./lcuClient.js";
import type { LiveResponse } from "./pinnedHttps.js";

export const LCU_POLL_IDLE_MS = 3000; export const LCU_POLL_SELECT_MS = 1000; export const LCU_FAILURES_MAX = 3;
export type LcuNotice = "tls" | "auth" | "shape";
export interface LcuWatcher {
  start(): void; stop(): void; setFront(c: Category): void;
  subscribe(l: (i: PregameInput) => void): () => void;
  lists(): ClientLists | null; client(): LcuClient | null; platform(): RiotPlatform | null; me(): string | null; phase(): ClientPhase | null;
}

/** A refused password: the lockfile is read again once; the second refusal in a row stops the watcher. */
const AUTH_FAILURES_MAX = 2;
// to confirm (T19): the phases of a game being loaded or played, and those that end a select or a loading without a game.
const LOADING: ReadonlySet<ClientPhase> = new Set(["gameStart", "inProgress"]);
const GONE: ReadonlySet<ClientPhase> = new Set(["none", "lobby", "matchmaking", "readyCheck"]);
/** A failure code as logged: a plain token, anything else « unknown » (a code never carries an address or a body). */
const CODE = /^[A-Za-z0-9_-]{1,48}$/;
const codeOf = (c: unknown): string => (typeof c === "string" && CODE.test(c) ? c : "unknown");

/** The client's own lists, read once per connection; undefined: not read yet. */
interface Statics {
  champions?: Map<number, ChampionInfo>; items?: Map<number, GameItem>; perks?: Map<number, string | null>; styles?: Set<number>;
  summoner?: string | null; region?: RiotPlatform | null;
}
const STATIC_READS = ["champions", "items", "perks", "styles", "summoner", "region"] as const satisfies readonly LcuRead[];

type Stage = "idle" | "ignored" | "select" | "loading";
type Got = { kind: "body"; body: string } | { kind: "big" } | { kind: "missing" } | { kind: "none" };
/** Thrown inside a round when the watcher was stopped meanwhile: the answer is dropped. */
const STALE = Symbol("stale");

export function createLcuWatcher(o: {
  lockfile(): LcuAuth | null; connect(auth: LcuAuth): LcuClient; wanted(): boolean; now(): number;
  onNotice(n: LcuNotice): void; log(line: string): void;
}): LcuWatcher {
  let client: LcuClient | null = null;
  let statics: Statics = {};
  let stage: Stage = "idle";
  let phase: ClientPhase | null = null;
  let phaseAt = -Infinity;
  let front: Category = "autre";
  let running = false;
  let inFlight = false;
  let halted = false;
  let epoch = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let tlsRun = 0;
  let authRun = 0;
  let shapeRun = 0;
  let shapeTold = false;
  let downRun = 0;   // reads that found no client, in a row
  let lastCode: string | null = null;
  const listeners = new Set<(i: PregameInput) => void>();

  const log = (line: string): void => { try { o.log(line); } catch { /* a log never stops the watcher */ } };
  const notice = (n: LcuNotice): void => { try { o.onNotice(n); } catch { /* the notice never stops the watcher */ } };
  const emit = (i: PregameInput): void => {
    for (const l of [...listeners]) {
      try { l(i); } catch { log("lcu listener-error"); }
    }
  };
  const following = (): boolean => stage === "select" || stage === "loading";
  const wanted = (): boolean => { try { return o.wanted() === true; } catch { return false; } };

  /** The connection goes: the lockfile is read again next time, the lists with it. */
  const drop = (): void => {
    if (client) { try { client.close(); } catch { /* already gone */ } }
    client = null;
    statics = {};
    phaseAt = -Infinity;
  };
  /** Nothing followed any more: a followed select or loading ends without a game. */
  const leave = (): void => {
    if (following()) emit({ type: "gone" });
    stage = "idle";
  };
  const halt = (n: LcuNotice): void => {
    halted = true;
    leave();
    drop();
    if (timer) clearTimeout(timer);
    timer = null;
    log(`lcu halted ${n}`);
    notice(n);
  };
  const shape = (): void => {
    shapeRun++;
    if (shapeRun >= LCU_FAILURES_MAX && !shapeTold) {
      shapeTold = true;
      log(`lcu shape ${shapeRun}`);
      notice("shape");
    }
  };
  const logCode = (code: string): void => {
    if (code !== lastCode) log(`lcu ${code}`);
    lastCode = code;
  };

  const connect = (): LcuClient | null => {
    let auth: LcuAuth | null = null;
    try { auth = o.lockfile(); } catch { auth = null; }
    if (!auth) return null;   // League not running, or installed elsewhere: silence
    try { client = o.connect(auth); } catch { client = null; }
    statics = {};
    return client;
  };

  /** One answer, its failures accounted for. Throws STALE when the watcher was stopped while it was asked. */
  async function get(c: LcuClient, read: LcuRead, mine: number): Promise<Got> {
    let r: LiveResponse;
    try { r = await c.get(read); } catch { r = { kind: "down", code: "error" }; }
    if (mine !== epoch || !running || halted) throw STALE;
    if (r.kind === "tls") {
      tlsRun++;
      authRun = 0;
      log(`lcu tls ${codeOf(r.code)} ${tlsRun}`);
      if (tlsRun >= LCU_FAILURES_MAX) halt("tls");
      return { kind: "none" };
    }
    tlsRun = 0;
    if (r.kind === "down") {
      downRun++;
      logCode(`down ${codeOf(r.code)}`);
      drop();
      // One failed read (a timeout, a reset connection) does not end a select (R31): the next round reads the lockfile
      // and the phase again, and ends it if either is gone; LCU_FAILURES_MAX failures in a row end it too.
      if (stage === "select" && downRun >= LCU_FAILURES_MAX) leave();
      if (stage === "loading") stage = "idle";   // the game goes on without the client: nothing more to follow, nothing to say
      if (stage === "ignored") stage = "idle";
      return { kind: "none" };
    }
    downRun = 0;
    if (r.kind === "tooBig") return { kind: "big" };
    if (r.status === 401 || r.status === 403) {
      authRun++;
      log(`lcu auth ${r.status} ${authRun}`);
      if (authRun >= AUTH_FAILURES_MAX) halt("auth"); else drop();
      return { kind: "none" };
    }
    authRun = 0;
    if (r.status !== 200) { logCode(`status ${r.status}`); return { kind: r.status === 404 ? "missing" : "none" }; }
    lastCode = null;
    return { kind: "body", body: r.body };
  }

  /** The lists not read yet on this connection, in order; stops at a connection lost. */
  async function loadStatics(c: LcuClient, mine: number): Promise<void> {
    for (const read of STATIC_READS) {
      if (client !== c) return;
      if (statics[read] !== undefined) continue;
      const g = await get(c, read, mine);
      if (g.kind !== "body" || client !== c) continue;
      if (read === "champions") statics.champions = parseChampions(g.body);
      else if (read === "items") statics.items = parseItems(g.body);
      else if (read === "perks") statics.perks = parsePerks(g.body);
      else if (read === "styles") statics.styles = parseStyles(g.body);
      else if (read === "summoner") statics.summoner = parseSummoner(g.body);
      else statics.region = parseRegion(g.body);
    }
  }

  /** Acts on a phase; true when the select is followed and its session is to be read now. */
  async function onPhase(c: LcuClient, p: ClientPhase, mine: number): Promise<boolean> {
    if (p === "champSelect") {
      if (stage === "select") return true;
      if (stage === "ignored") return false;
      const left = following();
      leave();   // a loading never followed by a game ends here
      const g = await get(c, "gameflow", mine);
      if (g.kind === "big") { shape(); return false; }
      if (g.kind !== "body") return false;
      const flow = parseGameflow(g.body);
      if (flow === null) { shape(); return false; }
      shapeRun = 0;
      if (!RIFT_QUEUES.has(flow.queue) || flow.map !== RIFT_MAP) {
        stage = "ignored";   // ARAM, Arena, a custom map: this select shows nothing
        log("lcu select ignored");
        return false;
      }
      await loadStatics(c, mine);
      if (client !== c) return false;
      stage = "select";
      log("lcu select");
      if (!left) emit({ type: "gone" });   // a new run: whatever the session held from before ends here, said once
      return true;
    }
    if (LOADING.has(p)) {
      if (stage === "select") { stage = "loading"; emit({ type: "loading" }); }
      else if (stage === "ignored") stage = "idle";
      return false;
    }
    if (GONE.has(p)) { leave(); return false; }
    if (stage === "ignored") stage = "idle";
    return stage === "select";   // a phase read as other inside a select (to confirm (T19)): the select goes on
  }

  /** Reads the phase and acts on it; true when the select is followed and its session is to be read now. */
  async function readPhase(c: LcuClient, mine: number): Promise<boolean> {
    const g = await get(c, "phase", mine);
    if (g.kind === "big") { shape(); return false; }
    if (g.kind !== "body") return false;
    phaseAt = o.now();
    const p = parsePhase(g.body);
    if (p === null) { shape(); return false; }
    shapeRun = 0;
    if (p !== phase) log(`lcu phase ${p}`);
    phase = p;
    return onPhase(c, p, mine);
  }

  async function round(mine: number): Promise<void> {
    const c = client ?? connect();
    if (!c) {
      if (stage === "select") leave();   // the lockfile is gone: so is the client, and the select with it
      return;
    }
    if (stage !== "select" || o.now() - phaseAt >= LCU_POLL_IDLE_MS) {
      if (!(await readPhase(c, mine))) return;
    }
    if (stage !== "select" || client !== c) return;
    await loadStatics(c, mine);   // a new connection inside a select reads them again
    if (client !== c) return;
    const g = await get(c, "champSelect", mine);
    if (g.kind === "big") { shape(); return; }
    // No session any more (a dodge, the select over): the phase at once, not at its next 3 s check (R33).
    if (g.kind === "missing" && stage === "select" && client === c) { await readPhase(c, mine); return; }
    if (g.kind !== "body" || stage !== "select") return;
    const view = parseChampSelect(g.body);
    if (view === null) { shape(); return; }
    shapeRun = 0;
    emit({ type: "select", view });
  }

  const schedule = (): void => {
    if (!running || halted || timer !== null) return;
    timer = setTimeout(() => { timer = null; void poll(); }, stage === "select" ? LCU_POLL_SELECT_MS : LCU_POLL_IDLE_MS);
  };

  async function poll(): Promise<void> {
    if (!running || halted || inFlight) return;
    if (!wanted()) {
      leave();
      drop();
      schedule();
      return;
    }
    if (front !== "jeu" && !following()) { schedule(); return; }
    inFlight = true;
    const mine = epoch;
    try {
      await round(mine);
    } catch (e) {
      if (e !== STALE) log("lcu error");
    } finally {
      inFlight = false;
      schedule();
    }
  }

  return {
    start() {
      if (running || halted) return;
      running = true;
      epoch++;
      if (!inFlight) void poll();   // else the round still running schedules the next one when it ends
    },
    stop() {
      running = false;
      epoch++;
      if (timer) clearTimeout(timer);
      timer = null;
      stage = "idle";
      drop();
    },
    setFront(c) { front = c; },
    subscribe(l) {
      listeners.add(l);
      return () => { listeners.delete(l); };
    },
    lists() {
      const { champions, items, perks, styles } = statics;
      return champions && items && perks && styles ? { champions, items, perks, styles } : null;
    },
    client: () => client,
    platform: () => statics.region ?? null,
    me: () => statics.summoner ?? null,
    phase: () => phase,
  };
}
