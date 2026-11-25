// Follows champion select through the League client (LCU) and turns its answers into the pre-game session's inputs.
// Polling is gated like plan 21's watcher: the coach must want it, and either the front app is a game or a select (or
// its loading screen) is already being followed. One request at a time; the next round is scheduled only once the last
// answer is in, so latency never shortens the interval. The client is found from its lockfile only, read again after
// the client went away or refused the password once; its own lists are kept while the lockfile names the same port and
// password (one failed read never costs them), and forgotten with that password once the lockfile is gone. A certificate that keeps failing or a password refused twice in a row stops
// the watcher for the launch; answers whose shape changed, or a champion-select read refused while the phase says champion
// select, are said once. The player's puuid and region are read and held only while `wantsIdentity()` (profils) says so.
// The end-of-game stats are read only on the end-of-game screen and only while `wantsEog()` says so, given once per end
// of game; the end of a game is closed (`gone`) by the next lobby, select or game start, followed or not (plan 24 R6), or
// by the client closing (its lockfile gone, A-M1).
// Logs carry codes and counts only: never the lockfile, the port, the password, a body or a name.
import type { Category } from "../../core/activity.js";
import {
  parseChampions, parseChampSelect, parseEog, parseGameflow, parseItems, parsePerks, parsePhase, parseRegion, parseStyles, parseSummoner,
  RIFT_MAP, RIFT_QUEUES, STATIC_READS, type ChampionInfo, type ClientPhase, type EogStats, type GameItem, type LcuAuth, type LcuRead,
  type RiotPlatform,
} from "../../core/coach/lcuData.js";
import type { ClientLists } from "../../core/coach/matchPlan.js";
import type { PregameInput } from "../../core/coach/pregame.js";
import type { LcuClient } from "./lcuClient.js";
import type { LiveResponse } from "./pinnedHttps.js";

export const LCU_POLL_IDLE_MS = 3000; export const LCU_POLL_SELECT_MS = 1000; export const LCU_FAILURES_MAX = 3;
/** Failed end-of-game reads allowed per end of game; a 404 (« not ready ») costs none (R17). */
// to confirm (plan 24 T14): that the client answers 404 until its end-of-game stats are ready.
export const EOG_TRIES = 5;
export type LcuNotice = "tls" | "auth" | "shape";
export interface LcuWatcher {
  start(): void; stop(): void; setFront(c: Category): void;
  subscribe(l: (i: PregameInput) => void): () => void;
  subscribeEog(l: (s: EogStats) => void): () => void;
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

/** The client's own lists, read once per client (one lockfile's port and password); undefined: not read yet. */
interface Statics {
  champions?: Map<number, ChampionInfo>; items?: Map<number, GameItem>; perks?: Map<number, string | null>; styles?: Set<number>;
  summoner?: string | null; region?: RiotPlatform | null;
}
/** The two reads that name the player: only while identity is wanted (profils). */
const IDENTITY: ReadonlySet<LcuRead> = new Set(["summoner", "region"]);
/** The reads whose answer, refused while the phase says champion select, counts as a changed shape (B-I4). */
type ShapeRead = "phase" | "gameflow" | "champSelect";

type Stage = "idle" | "ignored" | "select" | "loading";
type Got = { kind: "body"; body: string } | { kind: "big" } | { kind: "missing" } | { kind: "bad" } | { kind: "none" };
/** Thrown inside a round when the watcher was stopped meanwhile: the answer is dropped. */
const STALE = Symbol("stale");

export function createLcuWatcher(o: {
  lockfile(): LcuAuth | null; connect(auth: LcuAuth): LcuClient; wanted(): boolean; wantsIdentity(): boolean; now(): number;
  onNotice(n: LcuNotice): void; log(line: string): void;
  /** The end-of-game stats are wanted (apresPartie); absent: never read. Asked again right before each read. */
  wantsEog?(): boolean;
}): LcuWatcher {
  let client: LcuClient | null = null;
  let statics: Statics = {};
  let staticsFor: LcuAuth | null = null;   // the lockfile the lists were read from: held in memory only, never logged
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
  const shapeRuns = new Map<ShapeRead, number>();   // one count per read (B-M2)
  let shapeTold = false;
  let lostLoading = false;   // a followed loading screen lost to a failed read: the next lobby phase still ends it (A-M6)
  let ended = false;   // an end-of-game phase read: the next lobby, select or game start ends it, followed or not (R6)
  let eogTries = 0;   // end-of-game reads left for this end of game; 0: none armed, or the stats already given
  let phaseReads = 0;   // phases read and parsed: tells a round whether it read the phase itself
  let downRun = 0;   // reads that found no client, in a row
  let lastCode: string | null = null;
  const listeners = new Set<(i: PregameInput) => void>();
  const eogListeners = new Set<(s: EogStats) => void>();

  const log = (line: string): void => { try { o.log(line); } catch { /* a log never stops the watcher */ } };
  const notice = (n: LcuNotice): void => { try { o.onNotice(n); } catch { /* the notice never stops the watcher */ } };
  const emit = (i: PregameInput): void => {
    for (const l of [...listeners]) {
      try { l(i); } catch { log("lcu listener-error"); }
    }
  };
  const following = (): boolean => stage === "select" || stage === "loading";
  const wantsEog = (): boolean => { try { return o.wantsEog?.() === true; } catch { return false; } };
  /** The end-of-game read stops; said once when it gave nothing. */
  const disarm = (): void => {
    if (eogTries > 0) log("lcu eog none");
    eogTries = 0;
  };
  const wanted = (): boolean => { try { return o.wanted() === true; } catch { return false; } };
  const identity = (): boolean => { try { return o.wantsIdentity() === true; } catch { return false; } };
  /** Identity not wanted: the puuid and the region leave memory at once. */
  const dropIdentity = (): void => {
    if (identity()) return;
    delete statics.summoner;
    delete statics.region;
  };

  /** The connection goes: the lockfile is read again next time; its lists stay while it names the same client. */
  const drop = (): void => {
    if (client) { try { client.close(); } catch { /* already gone */ } }
    client = null;
    phaseAt = -Infinity;
  };
  /** Nothing kept of the client: its lists and the lockfile they came from. */
  const forget = (): void => {
    statics = {};
    staticsFor = null;
  };
  /** Nothing followed any more: a followed select or loading (or one lost to a failed read) ends without a game. */
  const leave = (): void => {
    if (following() || lostLoading || ended) emit({ type: "gone" });
    lostLoading = false;
    ended = false;
    stage = "idle";
  };
  const halt = (n: LcuNotice): void => {
    halted = true;
    disarm();
    leave();
    drop();
    forget();
    if (timer) clearTimeout(timer);
    timer = null;
    log(`lcu halted ${n}`);
    notice(n);
  };
  const shape = (read: ShapeRead): void => {
    const n = (shapeRuns.get(read) ?? 0) + 1;
    shapeRuns.set(read, n);
    if (n >= LCU_FAILURES_MAX && !shapeTold) {
      shapeTold = true;
      log(`lcu shape ${read} ${n}`);
      notice("shape");
    }
  };
  const shapeOk = (read: ShapeRead): void => { shapeRuns.set(read, 0); };
  const logCode = (code: string): void => {
    if (code !== lastCode) log(`lcu ${code}`);
    lastCode = code;
  };

  const connect = (): LcuClient | null => {
    let auth: LcuAuth | null = null;
    try { auth = o.lockfile(); } catch { auth = null; }
    if (!auth) {
      // League not running (closed), or installed elsewhere: silence, and nothing of the previous client is kept
      // (its password, its lists, the player's puuid and region).
      forget();
      return null;
    }
    // Another port or password is another client (restarted): its lists are read again.
    if (staticsFor === null || staticsFor.port !== auth.port || staticsFor.password !== auth.password) statics = {};
    staticsFor = auth;
    try { client = o.connect(auth); } catch { client = null; }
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
      // The game may go on without the client: nothing more to follow, nothing to say; the next lobby phase still ends it.
      if (stage === "loading") { stage = "idle"; lostLoading = true; }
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
    if (r.status !== 200) { logCode(`status ${r.status}`); return { kind: r.status === 404 ? "missing" : "bad" }; }
    lastCode = null;
    return { kind: "body", body: r.body };
  }

  /** The lists not read yet on this connection, in order; stops at a connection lost. */
  async function loadStatics(c: LcuClient, mine: number): Promise<void> {
    for (const read of STATIC_READS) {
      if (client !== c) return;
      if (statics[read] !== undefined || (IDENTITY.has(read) && !identity())) continue;
      const g = await get(c, read, mine);
      if (g.kind !== "body" || client !== c) continue;
      if (read === "champions") statics.champions = parseChampions(g.body);
      else if (read === "items") statics.items = parseItems(g.body);
      else if (read === "perks") statics.perks = parsePerks(g.body);
      else if (read === "styles") statics.styles = parseStyles(g.body);
      else if (read === "summoner") statics.summoner = parseSummoner(g.body);
      else statics.region = parseRegion(g.body);
    }
    dropIdentity();   // turned off while they were read
  }

  /** Acts on a phase; true when the select is followed and its session is to be read now. */
  async function onPhase(c: LcuClient, p: ClientPhase, mine: number): Promise<boolean> {
    if (p === "champSelect") {
      if (stage === "select") return true;
      if (stage === "ignored") return false;
      const left = following() || lostLoading || ended;
      leave();   // a loading never followed by a game ends here
      const g = await get(c, "gameflow", mine);
      // The phase just said champion select: a session refused or unreadable is a changed endpoint (B-I4).
      if (g.kind === "big" || g.kind === "missing" || g.kind === "bad") { shape("gameflow"); return false; }
      if (g.kind !== "body") return false;
      const flow = parseGameflow(g.body);
      if (flow === null) { shape("gameflow"); return false; }
      shapeOk("gameflow");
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
      else if (ended) leave();   // a game starting right after an end, without a select: that end is over (R6)
      else if (stage === "ignored") stage = "idle";
      return false;
    }
    if (GONE.has(p)) { leave(); return false; }
    if (stage === "ignored") stage = "idle";
    return stage === "select";   // a phase read as other inside a select (to confirm (T19)): the select goes on
  }

  /**
   * One try at the end-of-game stats, in a round whose phase read said end of game. `wantsEog()` is asked again right
   * before the request. A 404 is « not ready » (to confirm (plan 24 T14)) and costs no try (R17); any other failure
   * costs one; never a shape count, never a notice of its own (401 / 403 and TLS follow the rules of every read, in
   * `get`). Stats given once, tagged with the champion and the game length they concern; the body itself never leaves
   * `parseEog`.
   */
  async function readEog(c: LcuClient, mine: number): Promise<void> {
    if (eogTries <= 0) return;
    if (!wantsEog()) { disarm(); return; }
    const g = await get(c, "eog", mine);
    if (g.kind === "missing") return;
    const stats = g.kind === "body" ? parseEog(g.body) : null;
    if (stats === null) {
      eogTries--;
      if (eogTries === 0) log("lcu eog none");
      return;
    }
    eogTries = 0;
    log("lcu eog ok");
    for (const l of [...eogListeners]) {
      try { l(stats); } catch { log("lcu listener-error"); }
    }
  }

  /** Reads the phase and acts on it; true when the select is followed and its session is to be read now. */
  async function readPhase(c: LcuClient, mine: number): Promise<boolean> {
    const g = await get(c, "phase", mine);
    if (g.kind === "big") { shape("phase"); return false; }
    if (g.kind !== "body") return false;
    phaseAt = o.now();
    const p = parsePhase(g.body);
    if (p === null) { shape("phase"); return false; }
    shapeOk("phase");
    if (p !== phase) log(`lcu phase ${p}`);
    // Entering the end-of-game screen arms its read (when wanted); leaving it stops the read (R17).
    if (p === "endOfGame" && phase !== "endOfGame") eogTries = wantsEog() ? EOG_TRIES : 0;
    else if (p !== "endOfGame") disarm();
    if (p === "endOfGame") ended = true;
    phase = p;
    phaseReads++;
    return onPhase(c, p, mine);
  }

  async function round(mine: number): Promise<void> {
    const c = client ?? connect();
    if (!c) {
      // The lockfile is gone: so is the client, and the select or the end-of-game screen with it (A-M1). A game being
      // loaded or played goes on without the client: the next lobby phase ends it.
      if (stage === "select" || ended) leave();
      return;
    }
    if (stage !== "select" || o.now() - phaseAt >= LCU_POLL_IDLE_MS) {
      const before = phaseReads;
      if (!(await readPhase(c, mine))) {
        // Only in the round that read the end-of-game phase itself: never during a game, never in a select.
        if (phaseReads !== before && phase === "endOfGame" && client === c) await readEog(c, mine);
        return;
      }
    }
    if (stage !== "select" || client !== c) return;
    await loadStatics(c, mine);   // a new connection inside a select reads them again
    if (client !== c) return;
    const g = await get(c, "champSelect", mine);
    if (g.kind === "big") { shape("champSelect"); return; }
    // No session any more (a dodge, the select over): the phase at once, not at its next 3 s check (R33). Only when the
    // phase read again still says champion select is the « not found » a changed endpoint (B-I4); a dodge is not.
    if (g.kind === "missing" && stage === "select" && client === c) {
      if ((await readPhase(c, mine)) && phase === "champSelect" && client === c) shape("champSelect");
      return;
    }
    if (g.kind === "bad" && stage === "select") { shape("champSelect"); return; }   // the phase says champion select
    if (g.kind !== "body" || stage !== "select") return;
    const view = parseChampSelect(g.body);
    if (view === null) { shape("champSelect"); return; }
    shapeOk("champSelect");
    emit({ type: "select", view });
  }

  const schedule = (): void => {
    if (!running || halted || timer !== null) return;
    timer = setTimeout(() => { timer = null; void poll(); }, stage === "select" ? LCU_POLL_SELECT_MS : LCU_POLL_IDLE_MS);
  };

  async function poll(): Promise<void> {
    if (!running || halted || inFlight) return;
    if (!wanted()) {
      disarm();
      leave();
      drop();
      forget();
      schedule();
      return;
    }
    dropIdentity();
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
      lostLoading = false;
      ended = false;
      disarm();
      drop();
      forget();
    },
    setFront(c) { front = c; },
    subscribeEog(l) {
      eogListeners.add(l);
      return () => { eogListeners.delete(l); };
    },
    subscribe(l) {
      listeners.add(l);
      return () => { listeners.delete(l); };
    },
    lists() {
      const { champions, items, perks, styles } = statics;
      return champions && items && perks && styles ? { champions, items, perks, styles } : null;
    },
    client: () => client,
    platform: () => { dropIdentity(); return statics.region ?? null; },
    me: () => { dropIdentity(); return statics.summoner ?? null; },
    phase: () => phase,
  };
}
