import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setLanguage } from "../../core/i18n.js";
import { LCU_PATHS, pagePath, parseChampSelect, parseChampions, parseItems, parsePages, parsePerks, parseStyles, type LcuRead } from "../../core/coach/lcuData.js";
import type { ClientLists, RunePick } from "../../core/coach/matchPlan.js";
import { PREGAME_START, offerOpen, stepPregame, type PregameCtx, type PregameState } from "../../core/coach/pregame.js";
import { rawChampSelect, rawPages, rawStatics } from "../../core/tests/coachLcuFixture.js";
import { testBuilds } from "../../core/tests/coachBuildFixture.js";
import { startFakeLcu, type FakeLcu, type FakeLcuState } from "../../e2e/fakeLcuServer.js";
import { createLcuClient, SAGE_PAGE_NAME, type LcuClient, type PageBody } from "../coach/lcuClient.js";
import type { LiveResponse } from "../coach/pinnedHttps.js";
import { createRuneWriter, createRuneWriterForTests, offerOf, ownedPageFile, type OwnedPageFile } from "../coach/runeWriter.js";

// Claim under test: the Sage writes to the League client only into the one page it owns (its id saved, its name
// « Grand Sage », editable), creates that page only when a slot is free, never deletes, never touches a user's page,
// and writes exactly the page the session offered at the « oui » moment, once however many « oui » are said.

/** The T8 fixture's first page for Garen (Conquérant), and its second (Poigne de l'immortel). */
const CONQUERANT: RunePick = { keystone: "Conquérant", primary: 8000, sub: 8400, perks: [8010, 9111, 9104, 8014, 8444, 8242, 5005, 5008, 5001] };
const POIGNE: RunePick = { keystone: "Poigne de l'immortel", primary: 8400, sub: 8000, perks: [8437, 8446, 8429, 8451, 9111, 9104, 5008, 5008, 5001] };
const bodyOf = (p: RunePick): PageBody =>
  ({ name: "Grand Sage", primaryStyleId: p.primary, subStyleId: p.sub, selectedPerkIds: p.perks, current: true });

const fakes: FakeLcu[] = [];
const clients: LcuClient[] = [];
afterEach(async () => {
  // never a DELETE, in any test
  for (const f of fakes) expect(f.writes.some((w) => w.method === "DELETE")).toBe(false);
  while (clients.length) clients.pop()!.close();
  while (fakes.length) await fakes.pop()!.close();
});
beforeEach(() => setLanguage("fr"));

const tmp = (): string => mkdtempSync(join(tmpdir(), "sage-coach-runes-"));

/** A fake client with `pages` (laid over full pages) and `ownedPageCount`, a writer on it and its owned-page file. */
async function boot(o: { pages?: Array<Record<string, unknown>>; ownedPageCount?: number; saved?: number; state?: Partial<FakeLcuState> } = {}) {
  const dir = tmp();
  const fake = await startFakeLcu({
    dir, state: { ...(o.pages ? { pages: rawPages(o.pages) } : {}), ...(o.ownedPageCount !== undefined ? { ownedPageCount: o.ownedPageCount } : {}), ...o.state },
  });
  fakes.push(fake);
  const client = createLcuClient({ ca: fake.ca, auth: { port: fake.port, password: fake.password } });
  clients.push(client);
  const path = join(dir, "coach-runes.json");
  const owned = ownedPageFile(path);
  if (o.saved !== undefined) owned.write(o.saved);
  const logs: string[] = [];
  let runes = true;
  const writer = createRuneWriterForTests({ client: () => client, owned, log: (l) => logs.push(l), runesOn: () => runes });
  return { fake, client, owned, path, logs, writer, runesOff: () => { runes = false; } };
}

const pagesNow = async (client: LcuClient) => {
  const r = await client.get("pages");
  return parsePages(r.kind === "ok" ? r.body : "")!;
};

describe("the rune writer against the fake client", () => {
  it("first import creates one page", async () => {
    const b = await boot();
    expect(await b.writer.writeUnofferedForTests(CONQUERANT)).toBe("imported");
    expect(b.fake.writes).toEqual([{ method: "POST", path: LCU_PATHS.pages, body: bodyOf(CONQUERANT), status: 200 }]);
    expect(b.fake.writes[0]!.body).toMatchObject({ name: "Grand Sage", current: true });
    expect((b.fake.writes[0]!.body as PageBody).selectedPerkIds).toHaveLength(9);
    const created = (await pagesNow(b.client)).find((p) => p.name === SAGE_PAGE_NAME)!;
    expect(b.owned.read()).toBe(created.id);
    expect(JSON.parse(readFileSync(b.path, "utf8"))).toEqual({ v: 1, page: created.id });
    expect(b.logs).toEqual(["runes imported 200"]);
  });

  it("second import replaces that page only", async () => {
    const b = await boot();
    await b.writer.writeUnofferedForTests(CONQUERANT);
    const id = b.owned.read()!;
    const before = (await pagesNow(b.client)).filter((p) => p.id !== id);
    expect(await b.writer.writeUnofferedForTests(POIGNE)).toBe("imported");
    expect(b.fake.writes.map((w) => `${w.method} ${w.path} ${w.status}`)).toEqual([`POST ${LCU_PATHS.pages} 200`, `PUT ${pagePath(id)} 200`]);
    expect(b.fake.writes[1]!.body).toEqual(bodyOf(POIGNE));
    const after = await pagesNow(b.client);
    expect(after.filter((p) => p.id !== id)).toEqual(before);   // every other page as it was
    expect(after.find((p) => p.id === id)).toMatchObject({ primary: 8400, sub: 8000, perks: POIGNE.perks });
    expect(b.owned.read()).toBe(id);
  });

  it("the same pick again: already, no write", async () => {
    const b = await boot();
    await b.writer.writeUnofferedForTests(CONQUERANT);
    expect(await b.writer.writeUnofferedForTests(CONQUERANT)).toBe("already");
    expect(b.fake.writes).toHaveLength(1);
    expect(b.logs).toEqual(["runes imported 200", "runes already 200"]);
  });

  it("the same perks on a page that is no longer current: replaced, to select it", async () => {
    const b = await boot({ pages: [{ id: 5, name: "Ma page", current: true }, { id: 9, name: "Grand Sage", current: false }], ownedPageCount: 3, saved: 9 });
    expect(await b.writer.writeUnofferedForTests(CONQUERANT)).toBe("imported");
    expect(b.fake.writes.map((w) => `${w.method} ${w.path}`)).toEqual([`PUT ${pagePath(9)}`]);
  });

  it("a user page named « Grand Sage » the Sage did not create is never written", async () => {
    const b = await boot({ pages: [{ id: 5, name: "Ma page", current: true }, { id: 7, name: "Grand Sage", isEditable: true }], ownedPageCount: 3 });
    expect(await b.writer.writeUnofferedForTests(POIGNE)).toBe("imported");
    expect(b.fake.writes.map((w) => w.method)).toEqual(["POST"]);
    expect(b.fake.writes.some((w) => w.path === pagePath(7))).toBe(false);
    expect(b.owned.read()).not.toBe(7);
  });

  it("a user page named « Grand Sage » with another id than the saved one is never written", async () => {
    const b = await boot({ pages: [{ id: 7, name: "Grand Sage", isEditable: true }], ownedPageCount: 3, saved: 9 });
    expect(await b.writer.writeUnofferedForTests(POIGNE)).toBe("imported");
    expect(b.fake.writes.map((w) => `${w.method} ${w.path}`)).toEqual([`POST ${LCU_PATHS.pages}`]);
  });

  it("the Sage's page renamed by the user is theirs", async () => {
    const b = await boot({ pages: [{ id: 5, name: "Ma page", current: true }, { id: 12, name: "Rush top" }], ownedPageCount: 3, saved: 12 });
    expect(await b.writer.writeUnofferedForTests(POIGNE)).toBe("imported");
    expect(b.fake.writes.map((w) => `${w.method} ${w.path}`)).toEqual([`POST ${LCU_PATHS.pages}`]);
    expect(b.fake.writes.some((w) => w.path === pagePath(12))).toBe(false);
    expect((await pagesNow(b.client)).find((p) => p.id === 12)!.name).toBe("Rush top");
    expect(b.owned.read()).not.toBe(12);   // the file now names the new page
  });

  it("the Sage's page the client no longer lets anyone edit is not written", async () => {
    const b = await boot({ pages: [{ id: 12, name: "Grand Sage", isEditable: false }], ownedPageCount: 3, saved: 12 });
    expect(await b.writer.writeUnofferedForTests(POIGNE)).toBe("imported");
    expect(b.fake.writes.map((w) => `${w.method} ${w.path}`)).toEqual([`POST ${LCU_PATHS.pages}`]);
  });

  it("a full book: noSlot and no write at all", async () => {
    const b = await boot({ pages: [{ id: 5, name: "Ma page", current: true }, { id: 6, name: "Autre" }], ownedPageCount: 2 });
    expect(await b.writer.writeUnofferedForTests(CONQUERANT)).toBe("noSlot");
    expect(b.fake.writes).toEqual([]);
    expect(b.owned.read()).toBeNull();
    expect(b.logs).toEqual(["runes noSlot 200"]);
  });

  it("a full book with the Sage's page renamed: noSlot, the user's page untouched", async () => {
    const b = await boot({ pages: [{ id: 12, name: "Rush top" }], ownedPageCount: 1, saved: 12 });
    expect(await b.writer.writeUnofferedForTests(CONQUERANT)).toBe("noSlot");
    expect(b.fake.writes).toEqual([]);
    expect(b.owned.read()).toBe(12);
  });

  it("an unknown page count: noSlot, no write", async () => {
    const b = await boot({ ownedPageCount: -1 });
    expect(await b.writer.writeUnofferedForTests(CONQUERANT)).toBe("noSlot");
    expect(b.fake.writes).toEqual([]);
  });

  it("a malformed page in the list: failed, no write", async () => {
    const b = await boot({ state: { pages: [...rawPages(), { id: "x", name: "Grand Sage" }] } });
    expect(await b.writer.writeUnofferedForTests(CONQUERANT)).toBe("failed");
    expect(b.fake.writes).toEqual([]);
  });

  it("a page the client would refuse (eight perks): failed, nothing sent", async () => {
    const b = await boot();
    expect(await b.writer.writeUnofferedForTests({ ...CONQUERANT, perks: CONQUERANT.perks.slice(0, 8) })).toBe("failed");
    expect(b.fake.writes).toEqual([]);
  });

  it("a refused password: failed, no write", async () => {
    const b = await boot();
    const wrong = createLcuClient({ ca: b.fake.ca, auth: { port: b.fake.port, password: "WrongPassword_1" } });
    clients.push(wrong);
    const logs: string[] = [];
    const w = createRuneWriterForTests({ client: () => wrong, owned: b.owned, log: (l) => logs.push(l), runesOn: () => true });
    expect(await w.writeUnofferedForTests(CONQUERANT)).toBe("failed");
    expect(b.fake.writes).toEqual([]);
    expect(logs).toEqual(["runes failed 401"]);
  });

  it("the same trees with other perks: replaced", async () => {
    for (const perks of [[8008, 9111, 9104, 8014, 8444, 8242, 5005, 5008, 5001], [8010, 9111, 9104, 8014, 8444, 8242, 5005, 5008]]) {
      const b = await boot({ pages: [{ id: 9, name: "Grand Sage", current: true, primaryStyleId: 8000, subStyleId: 8400, selectedPerkIds: perks }], ownedPageCount: 3, saved: 9 });
      expect(await b.writer.writeUnofferedForTests(CONQUERANT)).toBe("imported");
      expect(b.fake.writes.map((w) => `${w.method} ${w.path}`)).toEqual([`PUT ${pagePath(9)}`]);
      expect(b.fake.writes[0]!.body).toEqual(bodyOf(CONQUERANT));
    }
  });

  it("an id file that cannot be written: failed and no page created, over three games in a row", async () => {
    const dir = tmp();
    const fake = await startFakeLcu({ dir });
    fakes.push(fake);
    const client = createLcuClient({ ca: fake.ca, auth: { port: fake.port, password: fake.password } });
    clients.push(client);
    const logs: string[] = [];
    const owned = ownedPageFile(join(dir, "missing-folder", "coach-runes.json"));
    expect(owned.writable()).toBe(false);
    for (let game = 0; game < 3; game++) {
      const w = createRuneWriterForTests({ client: () => client, owned, log: (l) => logs.push(l), runesOn: () => true });
      expect(await w.writeUnofferedForTests(CONQUERANT)).toBe("failed");
    }
    expect(fake.writes).toEqual([]);
    expect(logs).toEqual(["runes failed file", "runes failed file", "runes failed file"]);
  });

  it("a save failing after the probe: imported, kept for the launch, the next import replaces that page", async () => {
    const dir = tmp();
    const fake = await startFakeLcu({ dir });
    fakes.push(fake);
    const client = createLcuClient({ ca: fake.ca, auth: { port: fake.port, password: fake.password } });
    clients.push(client);
    const path = join(dir, "coach-runes.json");
    mkdirSync(path);   // the probe on <path>.tmp works, the rename onto a folder does not
    const owned = ownedPageFile(path);
    expect(owned.writable()).toBe(true);
    const logs: string[] = [];
    const w = createRuneWriterForTests({ client: () => client, owned, log: (l) => logs.push(l), runesOn: () => true });
    expect(await w.writeUnofferedForTests(CONQUERANT)).toBe("imported");
    expect(owned.read()).toBeNull();
    const id = (await pagesNow(client)).find((p) => p.name === SAGE_PAGE_NAME)!.id;
    expect(logs).toEqual(["runes imported 200 unsaved"]);
    expect(await w.writeUnofferedForTests(POIGNE)).toBe("imported");
    expect(fake.writes.map((x) => `${x.method} ${x.path}`)).toEqual([`POST ${LCU_PATHS.pages}`, `PUT ${pagePath(id)}`]);
    expect(await w.writeUnofferedForTests(POIGNE)).toBe("already");
    expect(fake.writes).toHaveLength(2);
  });

  it("an unsaved id is the Sage's only while its page still holds the name and is editable", async () => {
    const pagesBody = (pages: Array<Record<string, unknown>>): LiveResponse => ({ kind: "ok", status: 200, body: JSON.stringify(rawPages(pages)) });
    // the control: page 77 as created, the next import replaces it
    // then the user renamed page 77, or the client no longer lets it be edited: theirs, never written
    for (const [later, expected] of [
      [{ id: 77, name: "Grand Sage" }, ["POST ", "PUT 77"]],
      [{ id: 77, name: "Rush top" }, ["POST ", "POST "]],
      [{ id: 77, name: "Grand Sage", isEditable: false }, ["POST ", "POST "]],
    ] as Array<[Record<string, unknown>, string[]]>) {
      const s = stub({ reads: { pages: pagesBody([{ id: 5, name: "Ma page" }]) } });
      const owned = memoryFile(null, { saves: false });
      const w = createRuneWriterForTests({ client: () => s.client, owned, log: () => {}, runesOn: () => true });
      expect(await w.writeUnofferedForTests(CONQUERANT)).toBe("imported");   // created as 77, not saved
      const after = stub({ reads: { pages: pagesBody([{ id: 5, name: "Ma page" }, later]) } });
      s.client.get = after.client.get;
      expect(await w.writeUnofferedForTests(POIGNE)).toBe("imported");
      expect(s.writes.map((x) => `${x.method} ${x.id ?? ""}`)).toEqual(expected);
    }
  });

  it("two writes at once send one request", async () => {
    const b = await boot();
    const first = b.writer.writeUnofferedForTests(CONQUERANT);
    const second = b.writer.writeUnofferedForTests(CONQUERANT);
    expect(second).toBe(first);
    expect(await Promise.all([first, second])).toEqual(["imported", "imported"]);
    expect(b.fake.writes).toHaveLength(1);
    expect(await b.writer.writeUnofferedForTests(CONQUERANT)).toBe("already");   // the next one, once the first ended, reads the page
    expect(b.fake.writes).toHaveLength(1);
  });

  it("the runes switch turned off during the reads: nothing written, nothing reported", async () => {
    const b = await boot();
    const p = b.writer.writeUnofferedForTests(CONQUERANT);
    b.runesOff();
    expect(await p).toBeNull();
    expect(b.fake.writes).toEqual([]);
    expect(b.owned.read()).toBeNull();
  });
});

/** A client stub: answers per read, and records each write. */
function stub(o: { reads?: Partial<Record<LcuRead, LiveResponse>>; create?: LiveResponse; update?: LiveResponse }) {
  const writes: Array<{ method: string; id?: number; body: PageBody }> = [];
  const gets: LcuRead[] = [];
  const ok = (body: unknown): LiveResponse => ({ kind: "ok", status: 200, body: JSON.stringify(body) });
  const reads: Partial<Record<LcuRead, LiveResponse>> = { pages: ok(rawPages()), inventory: ok({ ownedPageCount: 3 }), ...o.reads };
  return {
    writes, gets,
    client: {
      get: async (r: LcuRead) => { gets.push(r); return reads[r] ?? { kind: "down", code: "x" } as LiveResponse; },
      createPage: async (body: PageBody) => { writes.push({ method: "POST", body }); return o.create ?? ok({ ...body, id: 77 }); },
      updatePage: async (id: number, body: PageBody) => { writes.push({ method: "PUT", id, body }); return o.update ?? ok({ ...body, id }); },
    },
  };
}
function memoryFile(start: number | null = null, o: { writable?: boolean; saves?: boolean } = {}): OwnedPageFile & { writes: number[]; probes: number } {
  let id = start;
  const writes: number[] = [];
  const f = {
    writes, probes: 0,
    read: () => id,
    writable: () => { f.probes++; return o.writable ?? true; },
    write: (n: number) => { if (o.saves === false) throw new Error("disk"); writes.push(n); id = n; },
  };
  return f;
}

describe("the rune writer against a stubbed client", () => {
  it("a 500 on POST: failed, the file unchanged", async () => {
    const s = stub({ create: { kind: "ok", status: 500, body: "" } });
    const owned = memoryFile(3);
    const logs: string[] = [];
    const w = createRuneWriterForTests({ client: () => s.client, owned, log: (l) => logs.push(l), runesOn: () => true });
    expect(await w.writeUnofferedForTests(CONQUERANT)).toBe("failed");
    expect(s.writes.map((x) => x.method)).toEqual(["POST"]);
    expect(owned.writes).toEqual([]);
    expect(owned.read()).toBe(3);
    expect(logs).toEqual(["runes failed 500"]);
  });

  it("a 500 on PUT: failed, the file unchanged", async () => {
    const s = stub({ reads: { pages: { kind: "ok", status: 200, body: JSON.stringify(rawPages([{ id: 9, name: "Grand Sage" }])) } }, update: { kind: "ok", status: 500, body: "" } });
    const owned = memoryFile(9);
    const w = createRuneWriterForTests({ client: () => s.client, owned, log: () => {}, runesOn: () => true });
    expect(await w.writeUnofferedForTests(POIGNE)).toBe("failed");
    expect(s.writes.map((x) => `${x.method} ${x.id}`)).toEqual(["PUT 9"]);
    expect(owned.writes).toEqual([]);
  });

  it("a created page answered without an id: failed, the file unchanged", async () => {
    for (const body of ["{}", '{"id":"7"}', '{"id":0}', '{"id":1.5}', "[]", "not json", ""]) {
      const s = stub({ create: { kind: "ok", status: 200, body } });
      const owned = memoryFile();
      const w = createRuneWriterForTests({ client: () => s.client, owned, log: () => {}, runesOn: () => true });
      expect(await w.writeUnofferedForTests(CONQUERANT)).toBe("failed");
      expect(owned.writes).toEqual([]);
    }
  });

  it("the client down or the list refused: failed, no write", async () => {
    for (const pages of [{ kind: "down", code: "timeout" }, { kind: "tooBig" }, { kind: "ok", status: 404, body: "" }, { kind: "ok", status: 200, body: "null" }] as LiveResponse[]) {
      const s = stub({ reads: { pages } });
      const logs: string[] = [];
      const w = createRuneWriterForTests({ client: () => s.client, owned: memoryFile(), log: (l) => logs.push(l), runesOn: () => true });
      expect(await w.writeUnofferedForTests(CONQUERANT)).toBe("failed");
      expect(s.writes).toEqual([]);
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatch(/^runes failed (\d{3}|down|tooBig|tls)$/);
    }
  });

  it("a page the client would refuse: refused before the client is asked to write it", async () => {
    for (const pick of [{ ...CONQUERANT, perks: CONQUERANT.perks.slice(0, 8) }, { ...CONQUERANT, sub: CONQUERANT.primary }, { ...CONQUERANT, perks: [...CONQUERANT.perks.slice(0, 8), -1] }]) {
      const s = stub({});
      const logs: string[] = [];
      const w = createRuneWriterForTests({ client: () => s.client, owned: memoryFile(), log: (l) => logs.push(l), runesOn: () => true });
      expect(await w.writeUnofferedForTests(pick)).toBe("failed");
      expect(s.writes).toEqual([]);
      expect(logs).toEqual(["runes failed body"]);
    }
  });

  it("an inventory that cannot be read: failed, no write; a full or countless book: noSlot", async () => {
    const cases: Array<[LiveResponse, string]> = [
      [{ kind: "down", code: "timeout" }, "runes failed down"], [{ kind: "ok", status: 401, body: "" }, "runes failed 401"],
      [{ kind: "ok", status: 500, body: "" }, "runes failed 500"], [{ kind: "ok", status: 204, body: "" }, "runes failed 204"],
      [{ kind: "tooBig" }, "runes failed tooBig"],
      [{ kind: "ok", status: 200, body: JSON.stringify({ ownedPageCount: 1 }) }, "runes noSlot 200"],
      [{ kind: "ok", status: 200, body: JSON.stringify({}) }, "runes noSlot 200"],
      [{ kind: "ok", status: 200, body: "not json" }, "runes noSlot 200"],
    ];
    for (const [inventory, line] of cases) {
      const s = stub({ reads: { inventory } });
      const logs: string[] = [];
      const w = createRuneWriterForTests({ client: () => s.client, owned: memoryFile(), log: (l) => logs.push(l), runesOn: () => true });
      expect(await w.writeUnofferedForTests(CONQUERANT)).toBe(line.split(" ")[1]);
      expect(s.writes).toEqual([]);
      expect(logs).toEqual([line]);
    }
  });

  it("the probe comes just before the POST, never for a PUT", async () => {
    const s = stub({});
    const owned = memoryFile(null, { writable: false });
    const w = createRuneWriterForTests({ client: () => s.client, owned, log: () => {}, runesOn: () => true });
    expect(await w.writeUnofferedForTests(CONQUERANT)).toBe("failed");
    expect(s.gets).toEqual(["pages", "inventory"]);
    expect(s.writes).toEqual([]);
    const put = stub({ reads: { pages: { kind: "ok", status: 200, body: JSON.stringify(rawPages([{ id: 9, name: "Grand Sage" }])) } } });
    const mine = memoryFile(9, { writable: false });
    const w2 = createRuneWriterForTests({ client: () => put.client, owned: mine, log: () => {}, runesOn: () => true });
    expect(await w2.writeUnofferedForTests(POIGNE)).toBe("imported");
    expect(put.writes.map((x) => `${x.method} ${x.id}`)).toEqual(["PUT 9"]);
    expect(mine.probes).toBe(0);
  });

  it("the public writer has no bare write: only accept", () => {
    const w = createRuneWriter({ client: () => null, owned: memoryFile(), log: () => {}, runesOn: () => true });
    expect(Object.keys(w)).toEqual(["accept"]);
  });

  it("no client: failed", async () => {
    const logs: string[] = [];
    const w = createRuneWriterForTests({ client: () => null, owned: memoryFile(), log: (l) => logs.push(l), runesOn: () => true });
    expect(await w.writeUnofferedForTests(CONQUERANT)).toBe("failed");
    expect(logs).toEqual(["runes failed none"]);
  });

  it("the runes switch off: nothing read, nothing written", async () => {
    const s = stub({});
    const w = createRuneWriterForTests({ client: () => s.client, owned: memoryFile(), log: () => {}, runesOn: () => false });
    expect(await w.writeUnofferedForTests(CONQUERANT)).toBeNull();
    expect(s.gets).toEqual([]);
    expect(s.writes).toEqual([]);
  });

  it("the runes switch turned off during a read: no PUT, no POST, nothing reported", async () => {
    for (const during of ["pages", "inventory"] as LcuRead[]) {
      let runes = true;
      const s = stub({ reads: during === "pages" ? { pages: { kind: "ok", status: 200, body: JSON.stringify(rawPages([{ id: 9, name: "Grand Sage" }])) } } : {} });
      const get = s.client.get;
      s.client.get = async (r: LcuRead) => { const a = await get(r); if (r === during) runes = false; return a; };
      const w = createRuneWriterForTests({ client: () => s.client, owned: memoryFile(during === "pages" ? 9 : null), log: () => {}, runesOn: () => runes });
      expect(await w.writeUnofferedForTests(POIGNE)).toBeNull();
      expect(s.gets.at(-1)).toBe(during);
      expect(s.writes).toEqual([]);
    }
  });

  it("a throwing file or client: failed, never a throw", async () => {
    const throwing: OwnedPageFile = { read: () => { throw new Error("disk"); }, writable: () => { throw new Error("disk"); }, write: () => { throw new Error("disk"); } };
    const s = stub({});
    const w = createRuneWriterForTests({ client: () => s.client, owned: throwing, log: () => {}, runesOn: () => true });
    expect(await w.writeUnofferedForTests(CONQUERANT)).toBe("failed");
    expect(s.writes).toEqual([]);
    const w2 = createRuneWriterForTests({ client: () => { throw new Error("x"); }, owned: memoryFile(), log: () => {}, runesOn: () => true });
    expect(await w2.writeUnofferedForTests(CONQUERANT)).toBe("failed");
  });

  it("offerOf: already reads as imported, never open", () => {
    expect(offerOf("already")).toBe("imported");
    expect(offerOf("imported")).toBe("imported");
    expect(offerOf("noSlot")).toBe("noSlot");
    expect(offerOf("failed")).toBe("failed");
  });
});

describe("accept: the page the session offers at the « oui » moment", () => {
  const J = JSON.stringify;
  const statics = rawStatics();
  const lists = (): ClientLists => ({
    champions: parseChampions(J(statics.champions)), items: parseItems(J(statics.items)),
    perks: parsePerks(J(statics.perks)), styles: parseStyles(J(statics.styles)),
  });
  const ctx: PregameCtx = { lists: lists(), builds: testBuilds(), model: null, on: () => true, lessons: () => [] };
  /** The first champion-select poll: Garen's plan card with the offer row, the offer open on Conquérant. */
  const openState = (): PregameState => stepPregame(PREGAME_START, { type: "select", view: parseChampSelect(J(rawChampSelect()))! }, ctx).state;

  it("writes exactly the offered page and reports it with that page", async () => {
    const s = openState();
    expect(offerOpen(s)).toBe(true);
    const st = stub({});
    const w = createRuneWriter({ client: () => st.client, owned: memoryFile(), log: () => {}, runesOn: () => true });
    expect(await w.accept(s)).toEqual({ type: "offer", result: "imported", pick: CONQUERANT });
    expect(st.writes).toEqual([{ method: "POST", body: bodyOf(CONQUERANT) }]);
  });

  it("no open offer: nothing read, nothing written", async () => {
    const st = stub({});
    const w = createRuneWriter({ client: () => st.client, owned: memoryFile(), log: () => {}, runesOn: () => true });
    const open = openState();
    for (const s of [PREGAME_START, { ...open, offer: "imported" as const }, { ...open, offerShown: false }, { ...open, stage: "loading" as const }]) {
      expect(await w.accept(s)).toBeNull();
    }
    expect(st.gets).toEqual([]);
    expect(st.writes).toEqual([]);
  });

  it("the page already written: reported as imported", async () => {
    const st = stub({ reads: { pages: { kind: "ok", status: 200, body: J(rawPages([{ id: 9, name: "Grand Sage", current: true }])) } } });
    const w = createRuneWriter({ client: () => st.client, owned: memoryFile(9), log: () => {}, runesOn: () => true });
    expect(await w.accept(openState())).toEqual({ type: "offer", result: "imported", pick: CONQUERANT });
    expect(st.writes).toEqual([]);
  });

  it("two « oui » in a row: one write, the same outcome, one phrase", async () => {
    const s = openState();
    const st = stub({});
    const w = createRuneWriter({ client: () => st.client, owned: memoryFile(), log: () => {}, runesOn: () => true });
    const a = w.accept(s);
    const b = w.accept(s);
    expect(b).toBe(a);
    const [ra, rb] = await Promise.all([a, b]);
    expect(st.writes).toHaveLength(1);
    // the session steps both outcomes: the phrase is said once
    const one = stepPregame(s, ra!, ctx);
    const two = stepPregame(one.state, rb!, ctx);
    expect([one.say, two.say]).toEqual(["runesImported", undefined]);
  });

  it("a « oui » after a champion swap: the new page is written, never the old one", async () => {
    const s = openState();
    const swapped: PregameState = { ...s, offered: POIGNE };   // the offer now on another first page
    const st = stub({});
    const w = createRuneWriter({ client: () => st.client, owned: memoryFile(), log: () => {}, runesOn: () => true });
    expect(await w.accept(swapped)).toEqual({ type: "offer", result: "imported", pick: POIGNE });
    expect(st.writes).toEqual([{ method: "POST", body: bodyOf(POIGNE) }]);
  });

  it("a swap during the write: the outcome names the page written and the session drops it", async () => {
    const s = openState();
    const st = stub({});
    const w = createRuneWriter({ client: () => st.client, owned: memoryFile(), log: () => {}, runesOn: () => true });
    const r = await w.accept(s);
    const later: PregameState = { ...s, offered: POIGNE };
    expect(r!.pick).toEqual(CONQUERANT);
    const step = stepPregame(later, r!, ctx);
    expect(step.say).toBeUndefined();
    expect(offerOpen(step.state)).toBe(true);
  });

  it("the runes switch off at the « oui »: nothing read, nothing reported", async () => {
    const st = stub({});
    const w = createRuneWriter({ client: () => st.client, owned: memoryFile(), log: () => {}, runesOn: () => false });
    expect(await w.accept(openState())).toBeNull();
    expect(st.gets).toEqual([]);
  });
});

describe("ownedPageFile", () => {
  it("round-trip, 0600, only the page id", () => {
    const path = join(tmp(), "coach-runes.json");
    const f = ownedPageFile(path);
    expect(f.read()).toBeNull();   // missing
    f.write(42);
    expect(f.read()).toBe(42);
    expect(readFileSync(path, "utf8")).toBe('{"v":1,"page":42}');
    expect(statSync(path).mode & 0o777).toBe(0o600);
    f.write(43);
    expect(ownedPageFile(path).read()).toBe(43);
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });

  it("a stale tmp file left by an interrupted write: the file is still 0600", () => {
    const path = join(tmp(), "coach-runes.json");
    writeFileSync(`${path}.tmp`, "junk", { mode: 0o644 });
    ownedPageFile(path).write(5);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(ownedPageFile(path).read()).toBe(5);
  });

  it("a .tmp that is a symlink to another file leaves that file untouched", () => {
    const dir = tmp();
    const other = join(dir, "other.txt");
    writeFileSync(other, "keep me");
    const path = join(dir, "coach-runes.json");
    symlinkSync(other, `${path}.tmp`);
    const f = ownedPageFile(path);
    expect(f.writable()).toBe(true);
    expect(readFileSync(other, "utf8")).toBe("keep me");
    symlinkSync(other, `${path}.tmp`);
    f.write(8);
    expect(readFileSync(other, "utf8")).toBe("keep me");
    expect(f.read()).toBe(8);
    expect(lstatSync(path).isFile()).toBe(true);
  });

  it("writable: true in a folder the Sage can write, false otherwise, leaving no file behind", () => {
    const dir = tmp();
    const path = join(dir, "coach-runes.json");
    expect(ownedPageFile(path).writable()).toBe(true);
    expect(readdirSync(dir)).toEqual([]);
    expect(ownedPageFile(join(dir, "nope", "coach-runes.json")).writable()).toBe(false);
  });

  it("a symlink or an oversized file reads null", () => {
    const dir = tmp();
    writeFileSync(join(dir, "real.json"), '{"v":1,"page":4}');
    symlinkSync(join(dir, "real.json"), join(dir, "coach-runes.json"));
    expect(ownedPageFile(join(dir, "coach-runes.json")).read()).toBeNull();
    writeFileSync(join(dir, "big.json"), '{"v":1,"page":4}' + " ".repeat(60));
    expect(ownedPageFile(join(dir, "big.json")).read()).toBeNull();
  });

  it.each(['{"page":"x"}', '{"v":1,"page":"x"}', '{"v":2,"page":4}', '{"v":1,"page":0}', '{"v":1,"page":-3}', '{"v":1,"page":1.5}', "[]", "null", "", "{",
    `{"v":1,"page":4,"pad":"${"x".repeat(300)}"}`])("a file holding %j reads null", (text) => {
    const path = join(tmp(), "coach-runes.json");
    writeFileSync(path, text);
    expect(ownedPageFile(path).read()).toBeNull();
  });

  it("an id that is not a page id is never written", () => {
    const path = join(tmp(), "coach-runes.json");
    const f = ownedPageFile(path);
    for (const bad of [0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 2]) expect(() => f.write(bad)).toThrow();
    expect(f.read()).toBeNull();
  });
});
