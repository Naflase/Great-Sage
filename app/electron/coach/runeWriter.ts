// The rune import: the only place the Sage writes to the League client. After a spoken « oui » while the card offers
// a page, it writes exactly the page the session offered at that moment into the one page the Sage owns: the page
// whose id is saved in userData/coach-runes.json (or was created in this launch and could not be saved), named
// SAGE_PAGE_NAME, and editable. Any other page is the user's,
// whatever its name, and is never written. With no owned page it creates one only when a slot is free; it never
// deletes a page (the client has no delete). One write at a time; a « oui » during a write writes nothing more.
import { closeSync, constants, fstatSync, fsyncSync, lstatSync, openSync, readSync, renameSync, rmSync, writeSync } from "node:fs";
import { parseInventory, parsePages, type OwnedPage } from "../../core/coach/lcuData.js";
import type { RunePick } from "../../core/coach/matchPlan.js";
import { offeredPick, type ImportResult, type PregameState } from "../../core/coach/pregame.js";
import { pageBodyOk, SAGE_PAGE_NAME, type LcuClient, type PageBody } from "./lcuClient.js";
import type { LiveResponse } from "./pinnedHttps.js";

/** What one write ended in, as the writer sees it; the session is told an ImportResult (offerOf). */
export type WriteOutcome = "imported" | "already" | "noSlot" | "failed";
export interface OwnedPageFile {
  read(): number | null;
  /** Whether the id of a page about to be created could be saved: checked before the POST (R28). */
  writable(): boolean;
  write(id: number): void;
}
/** What the session is told: the outcome for the page written (R21); never "open". */
export interface OfferReport { type: "offer"; result: ImportResult; pick: RunePick }
type WriterClient = Pick<LcuClient, "get" | "createPage" | "updatePage">;
export interface RuneWriter {
  /** At the « oui » moment: the page the session offers, written; null when no offer is open (nothing read or written). */
  accept(s: PregameState): Promise<OfferReport | null>;
}
/** Tests only: the same writer with a bare write of a page the session did not offer. Never wired (R21). */
export interface RuneWriterForTests extends RuneWriter {
  /** Writes `pick` into the Sage's page; null when the runes switch was off when the write was due (nothing written). */
  writeUnofferedForTests(pick: RunePick): Promise<WriteOutcome | null>;
}

export const offerOf = (r: WriteOutcome): ImportResult => (r === "already" ? "imported" : r);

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
  const tmp = `${path}.tmp`;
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
    writable() {
      try {
        rmSync(tmp, { force: true });   // a leftover, even a symlink: the link goes, never its target
        closeSync(openSync(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW, 0o600));
        rmSync(tmp, { force: true });
        return true;
      } catch {
        return false;
      }
    },
    write(id) {
      if (!isId(id)) throw new Error("not a page id");
      rmSync(tmp, { force: true });   // a leftover, even a symlink: the link goes, never its target
      const fd = openSync(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
      try {
        writeSync(fd, JSON.stringify({ v: 1, page: id }));
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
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

export interface RuneWriterPorts {
  client(): WriterClient | null;
  owned: OwnedPageFile;
  log(line: string): void;
  /** The runes switch, read before the reads and again after each (a switch turned off meanwhile stops the write). */
  runesOn(): boolean;
}

/** The writer the app wires: only `accept`, so nothing can write a page other than the one the session offers (R21). */
export function createRuneWriter(o: RuneWriterPorts): RuneWriter {
  const w = createRuneWriterForTests(o);
  return { accept: w.accept };
}

export function createRuneWriterForTests(o: RuneWriterPorts): RuneWriterForTests {
  let running: { result: Promise<WriteOutcome | null>; report: Promise<OfferReport | null> } | null = null;
  // A page created whose id could not be saved: the Sage's for the rest of the launch, never adopted from its name (R28).
  let unsaved: number | null = null;

  const on = (): boolean => { try { return o.runesOn() === true; } catch { return false; } };
  const done = (result: WriteOutcome, status: string): WriteOutcome => {
    try { o.log(`runes ${result} ${status}`); } catch { /* the log never stops the import */ }
    return result;
  };

  async function attempt(pick: RunePick): Promise<WriteOutcome | null> {
    if (!on()) return null;
    const client = o.client();
    if (client === null) return done("failed", "none");
    const listed = await client.get("pages");
    if (!on()) return null;   // the switch turned off during the read: nothing written, nothing said
    const pages = listed.kind === "ok" && listed.status === 200 ? parsePages(listed.body) : null;
    if (pages === null) return done("failed", statusOf(listed));
    const savedId = unsaved ?? o.owned.read();
    // The Sage's page only when all three hold: a page named « Grand Sage » with another id is the user's.
    // to confirm (T19): page ids are never reused, so a saved id names the page the Sage created and no other.
    const mine = pages.find((p) => savedId !== null && p.id === savedId && p.name === SAGE_PAGE_NAME && p.editable) ?? null;
    const body: PageBody = { name: SAGE_PAGE_NAME, primaryStyleId: pick.primary, subStyleId: pick.sub, selectedPerkIds: [...pick.perks], current: true };
    if (!pageBodyOk(body)) return done("failed", "body");
    if (mine !== null) {
      if (samePage(mine, body)) return done("already", statusOf(listed));
      // to confirm (T19): a PUT on an id that no longer exists fails and never creates a page.
      const put = await client.updatePage(mine.id, body);
      return done(ok2xx(put) ? "imported" : "failed", statusOf(put));
    }
    const inv = await client.get("inventory");
    if (!on()) return null;
    if (inv.kind !== "ok" || inv.status !== 200) return done("failed", statusOf(inv));   // not read: not a full book (R29)
    const count = parseInventory(inv.body);
    // A full book, or a count the client does not give: nothing written, nothing deleted.
    if (count === null || pages.filter((p) => p.editable).length >= count) return done("noSlot", statusOf(inv));
    // A page whose id could not be saved would later read as the user's, one more each game (R28): not created.
    if (!o.owned.writable()) return done("failed", "file");
    const post = await client.createPage(body);
    const id = ok2xx(post) ? createdId(post.body) : null;
    if (id === null) return done("failed", statusOf(post));
    try {
      o.owned.write(id);
      unsaved = null;
    } catch {
      unsaved = id;   // the runes are set; this launch keeps writing that page, never a new one
      return done("imported", `${statusOf(post)} unsaved`);
    }
    return done("imported", statusOf(post));
  }

  function write(pick: RunePick): Promise<WriteOutcome | null> {
    if (running) return running.result;   // one at a time: a call during a write gets the running one
    const current: { result: Promise<WriteOutcome | null>; report: Promise<OfferReport | null> } = { result: Promise.resolve(null), report: Promise.resolve(null) };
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

  return { accept, writeUnofferedForTests: write };
}
