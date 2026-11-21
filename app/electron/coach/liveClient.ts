// Client of the game's local Live Client Data API, over the shared pinned HTTPS request: the
// server's certificate must chain to the CA passed in (Riot's published root in production) and
// name LIVE_HOST; there is no unverified path. get() never rejects: every outcome is a LiveResponse.
import { createPinnedHttps, type LiveResponse, type PeerInfo } from "./pinnedHttps.js";

export type { LiveResponse, PeerInfo } from "./pinnedHttps.js";

export const LIVE_HOST = "127.0.0.1";
export const LIVE_PORT = 2999;
export const LIVE_PATH = "/liveclientdata/allgamedata";
export const FETCH_TIMEOUT_MS = 800;
export const MAX_BODY_BYTES = 2 * 1024 * 1024;

export interface LiveClient { get(): Promise<LiveResponse>; peer(): PeerInfo | null; close(): void }

export function createLiveClient(opts: { ca: string; port?: number; timeoutMs?: number }): LiveClient {
  const http = createPinnedHttps({
    ca: opts.ca, host: LIVE_HOST, port: opts.port ?? LIVE_PORT, timeoutMs: opts.timeoutMs ?? FETCH_TIMEOUT_MS, maxBytes: MAX_BODY_BYTES,
  });
  const get = (): Promise<LiveResponse> => http.request({ method: "GET", path: LIVE_PATH, headers: { accept: "application/json" } });
  return { get, peer: http.peer, close: http.close };
}
