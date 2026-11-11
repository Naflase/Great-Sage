// Client of the game's local Live Client Data API. The server's certificate must chain to
// the CA passed in (Riot's published root in production) and name LIVE_HOST; there is no
// unverified path. get() never rejects: every outcome is a LiveResponse.
import { Agent, request } from "node:https";
import type { Socket } from "node:net";
import { checkServerIdentity, type PeerCertificate, type TLSSocket } from "node:tls";

export const LIVE_HOST = "127.0.0.1";
export const LIVE_PORT = 2999;
export const LIVE_PATH = "/liveclientdata/allgamedata";
export const FETCH_TIMEOUT_MS = 800;
export const MAX_BODY_BYTES = 2 * 1024 * 1024;

export interface PeerInfo { subject: string; issuer: string; validTo: string; san: string; fingerprint256: string }

export type LiveResponse =
  | { kind: "ok"; status: number; body: string }
  | { kind: "down"; code: string }
  | { kind: "tls"; code: string; peer: PeerInfo | null }
  | { kind: "tooBig" };

export interface LiveClient { get(): Promise<LiveResponse>; peer(): PeerInfo | null; close(): void }

function dn(name: PeerCertificate["subject"] | undefined): string {
  if (!name) return "";
  return Object.entries(name).map(([k, v]) => `${k}=${Array.isArray(v) ? v.join("+") : v}`).join(", ");
}

function peerInfo(cert: PeerCertificate): PeerInfo {
  return {
    subject: dn(cert.subject),
    issuer: dn(cert.issuer),
    validTo: cert.valid_to ?? "",
    san: cert.subjectaltname ?? "",
    fingerprint256: cert.fingerprint256 ?? "",
  };
}

export function createLiveClient(opts: { ca: string; port?: number; timeoutMs?: number }): LiveClient {
  const port = opts.port ?? LIVE_PORT;
  const timeoutMs = opts.timeoutMs ?? FETCH_TIMEOUT_MS;
  let lastPeer: PeerInfo | null = null;
  // Node calls this only once the chain has verified against `ca`. It records who answered
  // and returns the standard check's verdict unchanged.
  const verifyIdentity = (host: string, cert: PeerCertificate): Error | undefined => {
    lastPeer = peerInfo(cert);
    return checkServerIdentity(host, cert);
  };
  const agent = new Agent({ keepAlive: true, maxSockets: 1, ca: [opts.ca], checkServerIdentity: verifyIdentity });

  function get(): Promise<LiveResponse> {
    return new Promise((resolve) => {
      let done = false;
      let socket: Socket | null = null;
      const startPeer = lastPeer;
      const finish = (r: LiveResponse): void => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(r);
      };
      const req = request({ host: LIVE_HOST, port, path: LIVE_PATH, method: "GET", agent, headers: { accept: "application/json" } }, (res) => {
        const declared = Number(res.headers["content-length"]);
        if (declared > MAX_BODY_BYTES) {
          finish({ kind: "tooBig" });
          req.destroy();
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_BODY_BYTES) {
            finish({ kind: "tooBig" });
            req.destroy();
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => finish({ kind: "ok", status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }));
        res.on("error", (err: NodeJS.ErrnoException) => finish({ kind: "down", code: err.code ?? "ECONNRESET" }));
      });
      req.on("socket", (s) => { socket = s; });
      req.on("error", (err: NodeJS.ErrnoException) => {
        // Node sets authorizationError when the certificate check (chain or name) failed.
        const tlsCode = (socket as TLSSocket | null)?.authorizationError;
        if (tlsCode) {
          // The peer is known only if the chain verified and the name check then ran.
          finish({ kind: "tls", code: String(err.code ?? tlsCode), peer: lastPeer !== startPeer ? lastPeer : null });
        } else {
          finish({ kind: "down", code: err.code ?? "unknown" });
        }
      });
      const timer = setTimeout(() => {
        finish({ kind: "down", code: "timeout" });
        req.destroy();
      }, timeoutMs);
      req.end();
    });
  }

  return { get, peer: () => lastPeer, close: () => agent.destroy() };
}
