// The one verified HTTPS request of both local APIs (the game's Live Client Data API and the League
// client). The server's certificate must chain to the CA passed in (Riot's published root in
// production) and name the host; there is no unverified path. Only GET, POST and PUT are ever sent;
// any other method is refused before a socket opens. A redirect is returned as is, never followed.
// request() never rejects: every outcome is a LiveResponse.
import { Agent, request as httpsRequest } from "node:https";
import type { Socket } from "node:net";
import { checkServerIdentity, type PeerCertificate, type TLSSocket } from "node:tls";

export interface PeerInfo { subject: string; issuer: string; validTo: string; san: string; fingerprint256: string }

export type LiveResponse =
  | { kind: "ok"; status: number; body: string }
  | { kind: "down"; code: string }
  | { kind: "tls"; code: string; peer: PeerInfo | null }
  | { kind: "tooBig" };

export interface PinnedRequest { method: "GET" | "POST" | "PUT"; path: string; headers?: Readonly<Record<string, string>>; body?: string }
export interface PinnedHttps { request(r: PinnedRequest): Promise<LiveResponse>; peer(): PeerInfo | null; close(): void }

/** The only methods this module sends. */
const METHODS: ReadonlySet<string> = new Set(["GET", "POST", "PUT"]);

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

export function createPinnedHttps(o: { ca: string; host: string; port: number; timeoutMs: number; maxBytes: number }): PinnedHttps {
  const { host, port, timeoutMs, maxBytes } = o;
  let lastPeer: PeerInfo | null = null;
  // Node calls this only once the chain has verified against `ca`. It records who answered
  // and returns the standard check's verdict unchanged.
  const verifyIdentity = (name: string, cert: PeerCertificate): Error | undefined => {
    lastPeer = peerInfo(cert);
    return checkServerIdentity(name, cert);
  };
  const agent = new Agent({ keepAlive: true, maxSockets: 1, ca: [o.ca], checkServerIdentity: verifyIdentity });

  function request(r: PinnedRequest): Promise<LiveResponse> {
    const refused = (code: string): Promise<LiveResponse> => Promise.resolve({ kind: "down", code });
    // Each field is read once, here: an accessor cannot answer one value to the checks and another
    // to the send. Only these locals are used afterwards.
    let method: unknown, path: unknown, body: unknown;
    let headers: Record<string, string>;
    try {
      ({ method, path, body } = r);
      headers = { ...r.headers };
    } catch {
      return refused("refused-request");
    }
    if (typeof method !== "string" || !METHODS.has(method)) return refused("refused-method");
    if (typeof path !== "string") return refused("refused-path");
    if (body !== undefined && typeof body !== "string") return refused("refused-body");
    if (body !== undefined) headers["content-length"] = String(Buffer.byteLength(body));
    return new Promise((resolve) => {
      let done = false;
      let socket: Socket | null = null;
      const startPeer = lastPeer;
      const finish = (res: LiveResponse): void => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(res);
      };
      const timer = setTimeout(() => {
        finish({ kind: "down", code: "timeout" });
        req?.destroy();
      }, timeoutMs);
      let req: ReturnType<typeof httpsRequest> | undefined;
      try {
        req = httpsRequest({ host, port, path, method, agent, headers }, (res) => {
          const declared = Number(res.headers["content-length"]);
          if (declared > maxBytes) {
            finish({ kind: "tooBig" });
            req!.destroy();
            return;
          }
          const chunks: Buffer[] = [];
          let size = 0;
          res.on("data", (chunk: Buffer) => {
            size += chunk.length;
            if (size > maxBytes) {
              finish({ kind: "tooBig" });
              req!.destroy();
              return;
            }
            chunks.push(chunk);
          });
          res.on("end", () => finish({ kind: "ok", status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }));
          res.on("error", (err: NodeJS.ErrnoException) => finish({ kind: "down", code: err.code ?? "ECONNRESET" }));
        });
      } catch (err) {
        // Node refuses some paths or headers synchronously (an unescaped character): nothing was sent.
        finish({ kind: "down", code: (err as NodeJS.ErrnoException).code ?? "refused-request" });
        return;
      }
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
      req.end(body);
    });
  }

  return { request, peer: () => lastPeer, close: () => agent.destroy() };
}
