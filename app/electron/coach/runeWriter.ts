// The rune import: the only place the Sage writes to the League client. After a spoken « oui » while the card offers
// a page, it writes exactly the page the session offered at that moment into the one page the Sage owns: the page
// whose id is saved in userData/coach-runes.json, named SAGE_PAGE_NAME, and editable. Any other page is the user's,
// whatever its name, and is never written. With no owned page it creates one only when a slot is free; it never
// deletes a page (the client has no delete). One write at a time; a « oui » during a write writes nothing more.
import { chmodSync, closeSync, constants, fstatSync, lstatSync, openSync, readSync, renameSync, writeFileSync } from "node:fs";
import { parseInventory, parsePages, type OwnedPage } from "../../core/coach/lcuData.js";
import type { RunePick } from "../../core/coach/matchPlan.js";
import { offeredPick, type ImportResult as SessionResult, type PregameState } from "../../core/coach/pregame.js";
import { pageBodyOk, SAGE_PAGE_NAME, type LcuClient, type PageBody } from "./lcuClient.js";
import type { LiveResponse } from "./pinnedHttps.js";

export type ImportResult = "imported" | "already" | "noSlot" | "failed";
export interface OwnedPageFile { read(): number | null; write(id: number): void }
/** What the session is told: the outcome for the page written (R21); never "open". */
export interface OfferReport { type: "offer"; result: SessionResult; pick: RunePick }
type WriterClient = Pick<LcuClient, "get" | "createPage" | "updatePage">;
export interface RuneWriter {
  /** Writes `pick` into the Sage's page; null when the runes switch was off when the write was due (nothing written). */
  write(pick: RunePick): Promise<ImportResult | null>;
  /** At the « oui » moment: the page the session offers, written; null when no offer is open (nothing read or written). */
  accept(s: PregameState): Promise<OfferReport | null>;
}

export const offerOf = (r: ImportResult): SessionResult => (r === "already" ? "imported" : r);

const FILE_MAX_BYTES = 64;
const isId = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;

/** At most FILE_MAX_BYTES + 1 bytes of a regular file (never through a symlink), or null. */
function readSmall(path: string): string | null {
  if (!lstatSync(path).isFile()) return null;
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (!fstatSync(fd).isFile()) return null;
    const buf = Buffer.alloc(FILE_MAX_BYTES + 1);
    let n = 0;
    while (n < buf.length) {
      const got = readSync(fd, buf, n, buf.length - n, n);
      if (got === 0) break;
      n += got;
    }
    return n > FILE_MAX_BYTES ? null : buf.subarray(0, n).toString("utf8");
  } finally {
    closeSync(fd);
  }
}

/** The id of the page the Sage created, and nothing else (no player name, no puuid): {"v":1,"page":<id>}, 0600, atomic. */
export function ownedPageFile(path: string): OwnedPageFile {
  return {
    read() {
      try {
        const text = readSmall(path);
        if (text === null) return null;
        const o: unknown = JSON.parse(text);
        if (typeof o !== "object" || o === null || Array.isArray(o)) return null;
        const v = Object.hasOwn(o, "v") ? (o as Record<string, unknown>).v : undefined;
        const page = Object.hasOwn(o, "page") ? (o as Record<string, unknown>).page : undefined;
        return v === 1 && isId(page) ? page : null;
      } catch {
        return null;   // missing or unreadable
      }
    },
    write(id) {
      if (!isId(id)) throw new Error("not a page id");
      const tmp = `${path}.tmp`;
      writeFileSync(tmp, JSON.stringify({ v: 1, page: id }), { mode: 0o600 });
      chmodSync(tmp, 0o600);   // a stale tmp file keeps its old mode
      renameSync(tmp, path);
    },
  };
}

const ok2xx = (r: LiveResponse): r is Extract<LiveResponse, { kind: "ok" }> => r.kind === "ok" && r.status >= 200 && r.status < 300;
/** The status for the log: a number or the kind of failure, never a body. */
const statusOf = (r: LiveResponse): string => (r.kind === "ok" ? String(r.status) : r.kind);

/** to confirm (T19): POST /lol-perks/v1/pages answers the created page with its id. */
function createdId(body: string): number | null {
  try {
    const o: unknown = JSON.parse(body);
    if (typeof o !== "object" || o === null || Array.isArray(o) || !Object.hasOwn(o, "id")) return null;
    const id = (o as Record<string, unknown>).id;
    return isId(id) ? id : null;
  } catch {
    return null;
  }
}

const samePage = (p: OwnedPage, b: PageBody): boolean =>
  p.current && p.primary === b.primaryStyleId && p.sub === b.subStyleId
  && p.perks.length === b.selectedPerkIds.length && p.perks.every((id, i) => id === b.selectedPerkIds[i]);

export function createRuneWriter(o: {
  client(): WriterClient | null;
  owned: OwnedPageFile;
  log(line: string): void;
  /** The runes switch, read before the reads and again after each (a switch turned off meanwhile stops the write). */
  runesOn(): boolean;
}): RuneWriter {
  let running: { result: Promise<ImportResult | null>; report: Promise<OfferReport | null> } | null = null;

  const on = (): boolean => { try { return o.runesOn() === true; } catch { return false; } };
  const done = (result: ImportResult, status: string): ImportResult => {
    try { o.log(`runes ${result} ${status}`); } catch { /* the log never stops the import */ }
    return result;
  };

  async function attempt(pick: RunePick): Promise<ImportResult | null> {
    if (!on()) return null;
    const client = o.client();
    if (client === null) return done("failed", "none");
    const listed = await client.get("pages");
    if (!on()) return null;   // the switch turned off during the read: nothing written, nothing said
    const pages = listed.kind === "ok" && listed.status === 200 ? parsePages(listed.body) : null;
    if (pages === null) return done("failed", statusOf(listed));
    const savedId = o.owned.read();
    // The Sage's page only when all three hold: a page named « Grand Sage » with another id is the user's.
    const mine = pages.find((p) => savedId !== null && p.id === savedId && p.name === SAGE_PAGE_NAME && p.editable) ?? null;
    const body: PageBody = { name: SAGE_PAGE_NAME, primaryStyleId: pick.primary, subStyleId: pick.sub, selectedPerkIds: [...pick.perks], current: true };
    if (!pageBodyOk(body)) return done("failed", "body");
    if (mine !== null) {
      if (samePage(mine, body)) return done("already", statusOf(listed));
      const put = await client.updatePage(mine.id, body);
      return done(ok2xx(put) ? "imported" : "failed", statusOf(put));
    }
    const inv = await client.get("inventory");
    if (!on()) return null;
    const count = inv.kind === "ok" && inv.status === 200 ? parseInventory(inv.body) : null;
    // A full book, or a count the client does not give: nothing written, nothing deleted.
    if (count === null || pages.filter((p) => p.editable).length >= count) return done("noSlot", statusOf(inv));
    const post = await client.createPage(body);
    const id = ok2xx(post) ? createdId(post.body) : null;
    if (id === null) return done("failed", statusOf(post));
    // The page is written even if its id cannot be saved: the next import then sees it as the user's, never as ours.
    try { o.owned.write(id); } catch { /* reported below as imported: the runes are set */ }
    return done("imported", statusOf(post));
  }

  function write(pick: RunePick): Promise<ImportResult | null> {
    if (running) return running.result;   // one at a time: a call during a write gets the running one
    const current: { result: Promise<ImportResult | null>; report: Promise<OfferReport | null> } = { result: Promise.resolve(null), report: Promise.resolve(null) };
    // Cleared before anyone awaiting the write sees its result: the next « oui » then reads the client again.
    current.result = attempt(pick).catch(() => done("failed", "error")).finally(() => { if (running === current) running = null; });
    current.report = current.result.then((r): OfferReport | null => (r === null ? null : { type: "offer", result: offerOf(r), pick }));
    running = current;
    return current.result;
  }

  function accept(s: PregameState): Promise<OfferReport | null> {
    const pick = offeredPick(s);
    if (pick === null || !on()) return Promise.resolve(null);
    write(pick);   // a second « oui » during the write joins it: the same outcome, nothing more written (R4)
    return running!.report;
  }

  return { write, accept };
}
