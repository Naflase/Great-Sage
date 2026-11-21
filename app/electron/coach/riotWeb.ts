// The ONE runtime module that names Riot's web API host and its key header (core/tests/coachNoWebApi.test.ts).
// It sends the user's own development key, and only in the X-Riot-Token header, only to
// https://<platform>.api.riotgames.com, for the players' profiles. The key never goes into a URL, a log line, an error
// or an answer; `log` receives « riot <status> » or « riot error » only, never a URL or a puuid.
// Riot's answers are documented by Riot but have never been observed by this app.   // to confirm (T19)
import { PLATFORMS, type RiotPlatform } from "../../core/coach/lcuData.js";
import type { Limiter } from "../../core/coach/limiter.js";
import { RIOT_KEY_SHAPE } from "../../core/coach/riotWebData.js";

export const RIOT_WEB_TIMEOUT_MS = 5000;
export const RIOT_WEB_MAX_BYTES = 512 * 1024;

const HOST_SUFFIX = ".api.riotgames.com";
const KEY_HEADER = "X-Riot-Token";
/** A league-v4, spectator-v5 or champion-mastery-v4 style path: « /lol/<api>/v<n>/… », a bounded plain character set. */
const PATH_SHAPE = /^\/lol\/[a-z0-9-]+\/v\d\/[A-Za-z0-9/_%?=&.-]{1,200}$/;
/** Refused whatever the class allows: an empty segment, a dot segment, and its percent-encoded form the URL parser decodes. */
const PATH_TRICKS = /\/\/|\.\.|%2e/i;
/** A key, or a query parameter meant for one: a caller's mistake can never put the key in a URL. */
const PATH_KEYS = /rgapi-|api_key/i;
const RIOT_ORIGIN = /^[a-z0-9]+\.api\.riotgames\.com$/;

export type WebAnswer = { kind: "ok"; body: unknown } | { kind: "refused" } | { kind: "none" } | { kind: "busy" } | { kind: "down" };
export interface RiotWebHttp { get(url: string, headers: Readonly<Record<string, string>>): Promise<{ status: number; body: string }> }
export interface RiotWeb {
  /** `go`, when given, is asked again after the limiter's wait: false (or a throw) and the call is not sent (down). */
  get(platform: RiotPlatform, path: string, go?: () => boolean): Promise<WebAnswer>;
}

const isPlatform = (p: unknown): p is RiotPlatform => typeof p === "string" && (PLATFORMS as readonly string[]).includes(p);
const pathOk = (p: unknown): p is string => typeof p === "string" && PATH_SHAPE.test(p) && !PATH_TRICKS.test(p) && !PATH_KEYS.test(p);

const DOWN: WebAnswer = { kind: "down" };
const REFUSED: WebAnswer = { kind: "refused" };

export function createRiotWeb(o: { key(): Promise<string | null>; http: RiotWebHttp; limiter: Limiter; log(line: string): void }): RiotWeb {
  const log = (line: string): void => {
    try { o.log(line); } catch { /* a log that throws never breaks a profile */ }
  };
  return {
    async get(platform, path, go): Promise<WebAnswer> {
      if (!isPlatform(platform) || !pathOk(path)) return { ...DOWN };
      let key: string | null;
      try {
        key = await o.key();
      } catch {
        return { ...DOWN };
      }
      // No key (deleted meanwhile) or not a key's shape: nothing sent, and nothing Riot said (A-M1): only 401 / 403 are « refused ».
      if (typeof key !== "string" || !RIOT_KEY_SHAPE.test(key)) return { ...DOWN };
      const url = "https://" + platform + HOST_SUFFIX + path;
      let answer: { status: number; body: string };
      try {
        await o.limiter.wait();
        if (go !== undefined && go() !== true) return { ...DOWN };   // switched off during the wait: never sent
      } catch {
        return { ...DOWN };
      }
      try {
        answer = await o.http.get(url, { [KEY_HEADER]: key, accept: "application/json" });
      } catch {
        log("riot error");   // the thrown value may name the address: it is dropped, never logged
        return { ...DOWN };
      }
      const status = answer?.status;
      if (typeof status !== "number" || !Number.isInteger(status) || status < 100 || status > 599) {
        log("riot error");
        return { ...DOWN };
      }
      log(`riot ${status}`);
      if (status === 401 || status === 403) return { ...REFUSED };
      if (status === 404) return { kind: "none" };
      if (status === 429) return { kind: "busy" };   // no retry: a profile that arrives late in the game is useless
      if (status !== 200 || typeof answer.body !== "string") return { ...DOWN };
      try {
        return { kind: "ok", body: JSON.parse(answer.body) as unknown };
      } catch {
        return { ...DOWN };
      }
    },
  };
}

/** At most `max` bytes of the body; the rest is never read (the stream is cancelled). */
async function cappedText(r: Response, max: number): Promise<string> {
  if (!r.body) return "";
  const reader = r.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const room = max - size;
      if (value.byteLength >= room) {
        chunks.push(value.subarray(0, room));
        size = max;
        break;
      }
      chunks.push(value);
      size += value.byteLength;
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  return new TextDecoder().decode(Buffer.concat(chunks, size));
}

/**
 * The real transport over fetch. A redirect is an error (a custom header must never follow one to another host), each
 * request is bounded by RIOT_WEB_TIMEOUT_MS and its body cut at RIOT_WEB_MAX_BYTES. It refuses any address but
 * https://<platform>.api.riotgames.com (no user, no port), without naming the address in the error.
 */
export function fetchRiotWebHttp(fetchImpl: typeof fetch = fetch): RiotWebHttp {
  return {
    async get(url, headers) {
      let u: URL;
      try {
        u = new URL(url);
      } catch {
        throw new Error("riot web: refused address");
      }
      if (u.protocol !== "https:" || !RIOT_ORIGIN.test(u.hostname) || u.port !== "" || u.username !== "" || u.password !== "") {
        throw new Error("riot web: refused address");
      }
      const r = await fetchImpl(u.href, {
        method: "GET", headers: { ...headers }, redirect: "error", signal: AbortSignal.timeout(RIOT_WEB_TIMEOUT_MS),
      });
      return { status: r.status, body: await cappedText(r, RIOT_WEB_MAX_BYTES) };
    },
  };
}
