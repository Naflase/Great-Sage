// Client of the League client (LCU), over the shared pinned HTTPS request with Riot's root: reads of
// the paths named in lcuData.ts, and exactly two writes, creating or replacing a rune page named
// SAGE_PAGE_NAME. It has no other write. The lockfile password is used only to build the
// Authorization header inside createLcuClient's closure, sent only to LCU_HOST, never returned,
// stored or logged. Every method resolves a LiveResponse and never rejects.
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from "node:fs";
import { LCU_HOST, LCU_LOCKFILE, LCU_PATHS, LCU_USER, LOCKFILE_MAX_BYTES, pagePath, parseLockfile, type LcuAuth, type LcuRead } from "../../core/coach/lcuData.js";
import { translate } from "../../core/i18n.js";
import { createPinnedHttps, type LiveResponse, type PeerInfo } from "./pinnedHttps.js";

export const LCU_TIMEOUT_MS = 1500;
export const LCU_MAX_BYTES = 8 * 1024 * 1024;

export interface PageBody { name: string; primaryStyleId: number; subStyleId: number; selectedPerkIds: number[]; current: true }
export interface LcuClient {
  get(read: LcuRead): Promise<LiveResponse>;
  createPage(body: PageBody): Promise<LiveResponse>;
  updatePage(id: number, body: PageBody): Promise<LiveResponse>;
  peer(): PeerInfo | null;
  close(): void;
}

/** The only page name ever written: the app's French name, the same in every language. */
export const SAGE_PAGE_NAME: string = translate("fr", "app.name");

// to confirm (T19): four primary, two secondary and three shard perks.
const PAGE_PERKS = 9;
const PAGE_KEYS = ["current", "name", "primaryStyleId", "selectedPerkIds", "subStyleId"];

const isId = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;

/** The checks on a plain page whose fields are already read. */
function fieldsOk(p: { name: unknown; primaryStyleId: unknown; subStyleId: unknown; selectedPerkIds: unknown[]; current: unknown }): p is PageBody {
  return p.name === SAGE_PAGE_NAME && isId(p.primaryStyleId) && isId(p.subStyleId) && p.primaryStyleId !== p.subStyleId
    && p.selectedPerkIds.length === PAGE_PERKS && p.selectedPerkIds.every(isId) && p.current === true;
}

/**
 * A plain copy of the page, or null when it is not well formed. Each field is read once, from its own
 * data descriptor: an accessor is refused unread, and no getter, prototype or toJSON reaches the wire.
 * Only the copy is checked and sent. A throwing getter or Proxy trap gives null, never a throw.
 */
function checkedPage(b: unknown): PageBody | null {
  try {
    if (typeof b !== "object" || b === null || Array.isArray(b)) return null;
    const keys = Reflect.ownKeys(b);
    if (keys.length !== PAGE_KEYS.length || !PAGE_KEYS.every((k) => keys.includes(k))) return null;
    const field = (k: string): unknown => {
      const d = Reflect.getOwnPropertyDescriptor(b, k);
      return d !== undefined && Object.hasOwn(d, "value") ? d.value : undefined;
    };
    const name = field("name");
    const primaryStyleId = field("primaryStyleId");
    const subStyleId = field("subStyleId");
    const perks = field("selectedPerkIds");
    const current = field("current");
    if (!Array.isArray(perks) || perks.length !== PAGE_PERKS) return null;
    const page = { name, primaryStyleId, subStyleId, selectedPerkIds: Array.from(perks) as unknown[], current };
    return fieldsOk(page) ? page : null;
  } catch {
    return null;
  }
}

export function pageBodyOk(b: PageBody): boolean {
  return checkedPage(b) !== null;
}

/** At most maxBytes + 1 bytes of a regular file (never through a symlink), or null. */
function readRegularFile(path: string, maxBytes: number): string | null {
  if (!lstatSync(path).isFile()) return null;
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (!fstatSync(fd).isFile()) return null;
    const buf = Buffer.alloc(maxBytes + 1);
    let n = 0;
    while (n < buf.length) {
      const got = readSync(fd, buf, n, buf.length - n, n);
      if (got === 0) break;
      n += got;
    }
    return buf.subarray(0, n).toString("utf8");
  } finally {
    closeSync(fd);
  }
}

export function readLockfile(read: (path: string, maxBytes: number) => string | null = readRegularFile, path: string = LCU_LOCKFILE): LcuAuth | null {
  try {
    const text = read(path, LOCKFILE_MAX_BYTES);
    if (typeof text !== "string" || Buffer.byteLength(text) > LOCKFILE_MAX_BYTES) return null;
    return parseLockfile(text);
  } catch {
    return null;
  }
}

export function createLcuClient(o: { ca: string; auth: LcuAuth; timeoutMs?: number }): LcuClient {
  const http = createPinnedHttps({ ca: o.ca, host: LCU_HOST, port: o.auth.port, timeoutMs: o.timeoutMs ?? LCU_TIMEOUT_MS, maxBytes: LCU_MAX_BYTES });
  const readHeaders: Readonly<Record<string, string>> = Object.freeze({
    authorization: `Basic ${Buffer.from(`${LCU_USER}:${o.auth.password}`).toString("base64")}`,
    accept: "application/json",
  });
  const writeHeaders: Readonly<Record<string, string>> = Object.freeze({ ...readHeaders, "content-type": "application/json" });
  const refused = (code: string): Promise<LiveResponse> => Promise.resolve({ kind: "down", code });

  const get = (read: LcuRead): Promise<LiveResponse> =>
    typeof read === "string" && Object.hasOwn(LCU_PATHS, read)
      ? http.request({ method: "GET", path: LCU_PATHS[read], headers: readHeaders })
      : refused("refused-path");

  const createPage = (body: PageBody): Promise<LiveResponse> => {
    const page = checkedPage(body);
    return page ? http.request({ method: "POST", path: LCU_PATHS.pages, headers: writeHeaders, body: JSON.stringify(page) }) : refused("refused-body");
  };

  const updatePage = (id: number, body: PageBody): Promise<LiveResponse> => {
    const page = isId(id) ? checkedPage(body) : null;
    return page ? http.request({ method: "PUT", path: pagePath(id), headers: writeHeaders, body: JSON.stringify(page) }) : refused("refused-body");
  };

  return { get, createPage, updatePage, peer: http.peer, close: http.close };
}
