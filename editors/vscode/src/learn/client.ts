import { LEARN_ROUTES, type LearnRoute } from "../../../../app/core/beatTransport.js";
import {
  cleanAnimation, cleanRoadmap, validateEvent, validateExplain, validateRoadmapRequest, validateVerify, validateWait, validateWaitResponse,
} from "../../../../app/core/learnProtocol.js";
import {
  EXPLAIN_MAX, type Animation, type ExplainRequest, type Language, type LearnEvent, type Order, type ProjectMode, type Roadmap,
  type VerifyRequest,
} from "../../../../app/core/learnTypes.js";
import { cleanShort } from "../../../../app/core/untrusted.js";
import { sageTarget, type ClientDeps } from "../client.js";

/** First wait after an error, then doubled up to BACKOFF_MAX_MS. */
export const BACKOFF_MIN_MS = 5_000;
export const BACKOFF_MAX_MS = 60_000;
/** An empty answer that came back sooner than this is followed by a pause this long (a runner that never holds is not hammered). */
export const EMPTY_GAP_MS = 1_000;
/** While the extension is paused, the loop only looks again this often (no request is sent). */
export const PAUSE_POLL_MS = 5_000;

const RAISONS = ["cache", "nouveau", "horsLigne", "refuse"] as const;

/** The learn client needs the body of the answers: `request` is required here (the heartbeat client does not use it). */
export type LearnClientDeps = ClientDeps & Required<Pick<ClientDeps, "request">>;

/** Client deadline = the route's server budget + this margin: the server always gives up first. */
export const CLIENT_MARGIN_MS = 1_000;

export interface LearnClientOptions {
  /** The extension's pause (consent.paused()): no request at all while it holds. Required: no silent default. */
  paused(): boolean;
  /** Resolves after `ms`, or at once when `signal` aborts (tests give a fake). */
  sleep?(ms: number, signal: AbortSignal): Promise<void>;
}

const realSleep = (ms: number, signal: AbortSignal): Promise<void> => new Promise((resolve) => {
  if (signal.aborted) return resolve();
  const t = setTimeout(done, ms);
  function done(): void {
    clearTimeout(t);
    signal.removeEventListener("abort", done);
    resolve();
  }
  signal.addEventListener("abort", done, { once: true });
});

const parse = (body: string): unknown => {
  try { return JSON.parse(body) as unknown; } catch { return undefined; }
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * The extension's side of the learn protocol (plan 18, T12): the same local door as the heartbeats (token, loopback,
 * raw socket). Every request is validated with the Sage's own validators before it leaves (a path outside the
 * project, a sensitive file or an oversized body is never sent), and every answer is validated again here.
 */
export class LearnClient {
  private readonly paused: () => boolean;
  private readonly sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  /** Language and project mode of the last valid wait answer (null before the first). */
  context: { langue: Language; mode: ProjectMode | null } | null = null;

  constructor(private readonly d: LearnClientDeps, private readonly fenetre: string, o: LearnClientOptions) {
    if (typeof d?.request !== "function" || typeof o?.paused !== "function") throw new TypeError("LearnClient: request and paused are required");
    this.paused = o.paused;
    this.sleep = o.sleep ?? realSleep;
  }

  /** Long wait in a loop until `stop`; back off 5 s, 10 s… up to 60 s after an error; nothing is sent while paused. */
  async loop(projet: () => string | null, onOrder: (o: Order) => void, stop: AbortSignal): Promise<void> {
    let backoff = 0;
    while (!stop.aborted) {
      if (this.isPaused()) {
        await this.sleep(PAUSE_POLL_MS, stop);
        continue;
      }
      let p: string | null;
      try { p = projet(); } catch { p = null; }
      const began = Date.now();
      const answer = await this.call("attente", validateWait({ fenetre: this.fenetre, projet: p }), stop);
      const valid = answer === undefined ? null : validateWaitResponse(answer);
      if (!valid) {
        if (stop.aborted) return;
        backoff = backoff === 0 ? BACKOFF_MIN_MS : Math.min(BACKOFF_MAX_MS, backoff * 2);
        await this.sleep(backoff, stop);
        continue;
      }
      backoff = 0;
      if (stop.aborted || this.isPaused()) continue;
      this.context = { langue: valid.langue, mode: valid.mode };
      for (const o of valid.ordres) {
        try {
          onOrder(o);
        } catch {
          // one failing order never stops the loop
        }
      }
      if (valid.ordres.length === 0 && Date.now() - began < EMPTY_GAP_MS) await this.sleep(EMPTY_GAP_MS, stop);
    }
  }

  async explain(r: Omit<ExplainRequest, "fenetre">): Promise<{ animation: Animation | null; raison: string } | null> {
    const req = validateExplain({ fenetre: this.fenetre, extrait: r.extrait, niveau: r.niveau, zoom: r.zoom });
    const answer = req && await this.call("expliquer", req);
    if (!req || !isRecord(answer) || !RAISONS.includes(answer.raison as (typeof RAISONS)[number])) return null;
    const bornes = { cle: req.extrait.cle, empreinte: req.extrait.empreinte, lignes: req.extrait.lignes.length };
    return { animation: answer.animation === null ? null : cleanAnimation(answer.animation, bornes), raison: answer.raison as string };
  }

  /** The files are checked as the Sage will check them (safe relative path, size); the Sage alone decides which are allowed. */
  async roadmap(projet: string, fichiers: { chemin: string; texte: string }[]): Promise<Roadmap | null> {
    const list = Array.isArray(fichiers) ? fichiers : [];
    const req = validateRoadmapRequest({ fenetre: this.fenetre, projet, fichiers: list }, list.map((f) => f?.chemin).filter((c) => typeof c === "string" && !c.includes("*")));
    const answer = req && await this.call("feuille", req);
    if (!req || !isRecord(answer) || answer.feuille === null || answer.feuille === undefined) return null;
    return cleanRoadmap(answer.feuille);
  }

  async verify(r: Omit<VerifyRequest, "fenetre">): Promise<{ tient: boolean; raison: string } | null> {
    const req = validateVerify({ fenetre: this.fenetre, projet: r.projet, etape: r.etape, extrait: r.extrait });
    const answer = req && await this.call("verifier", req);
    if (!req || !isRecord(answer) || typeof answer.tient !== "boolean") return null;
    return { tient: answer.tient, raison: cleanShort(answer.raison, EXPLAIN_MAX) ?? "" };
  }

  async event(e: LearnEvent): Promise<boolean> {
    const valid = validateEvent(e);
    return valid !== null && (await this.call("evenement", valid)) !== undefined;
  }

  private isPaused(): boolean {
    try { return this.paused(); } catch { return true; }
  }

  /** The parsed JSON of a 2xx answer, or undefined (paused, invalid request, too big, Sage off or unreachable, other status). */
  private async call(route: LearnRoute, req: unknown, signal?: AbortSignal): Promise<unknown> {
    if (req === null || this.isPaused()) return undefined;
    const r = LEARN_ROUTES[route];
    const body = JSON.stringify(req);
    if (Buffer.byteLength(body, "utf8") > r.limit) return undefined;
    const target = await sageTarget(this.d);
    if (!target || signal?.aborted || this.isPaused()) return undefined;
    try {
      const a = await this.d.request(`${target.base}/apprendre/${route}`, target.jeton, body, r.budgetMs + CLIENT_MARGIN_MS, r.answerMax, signal);
      return a.status >= 200 && a.status < 300 ? parse(a.body) : undefined;
    } catch {
      return undefined;
    }
  }
}
