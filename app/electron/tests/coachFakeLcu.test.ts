import { request } from "node:https";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { LCU_HOST, LCU_PATHS, parseLockfile, pagePath } from "../../core/coach/lcuData.js";
import { rawEog } from "../../core/tests/coachLcuFixture.js";
import { startFakeLcu, type FakeLcu } from "../../e2e/fakeLcuServer.js";
import { createLcuClient, SAGE_PAGE_NAME, type LcuClient, type PageBody } from "../coach/lcuClient.js";

const open: Array<{ fake: FakeLcu; client?: LcuClient }> = [];
afterEach(async () => {
  while (open.length) { const o = open.pop()!; o.client?.close(); await o.fake.close(); }
});
const tmp = (): string => mkdtempSync(join(tmpdir(), "sage-fake-lcu-"));

async function boot(password?: string): Promise<{ fake: FakeLcu; client: LcuClient }> {
  const fake = await startFakeLcu({ dir: tmp() });
  const client = createLcuClient({ ca: fake.ca, auth: { port: fake.port, password: password ?? fake.password } });
  open.push({ fake, client });
  return { fake, client };
}
const page = (perks = [8010, 9111, 9104, 8014, 8444, 8242, 5005, 5008, 5001]): PageBody =>
  ({ name: SAGE_PAGE_NAME, primaryStyleId: 8000, subStyleId: 8400, selectedPerkIds: perks, current: true });
const ok = (r: { kind: string }): { kind: "ok"; status: number; body: string } => {
  expect(r.kind).toBe("ok");
  return r as { kind: "ok"; status: number; body: string };
};

describe("fake LCU", () => {
  it("with a latency seed, answers come 0 to 300 ms late, not all alike", async () => {
    const fake = await startFakeLcu({ dir: tmp(), latency: { seed: 3 } });
    const client = createLcuClient({ ca: fake.ca, auth: { port: fake.port, password: fake.password } });
    open.push({ fake, client });
    await client.get("phase");   // the connection made once
    const took: number[] = [];
    for (let i = 0; i < 8; i++) {
      const t0 = performance.now();
      expect(ok(await client.get("phase")).status).toBe(200);
      took.push(performance.now() - t0);
    }
    expect(Math.max(...took)).toBeLessThan(300 + 150);
    expect(Math.max(...took) - Math.min(...took)).toBeGreaterThan(40);
  });

  it("GET phase answers \"None\", then \"ChampSelect\" after set", async () => {
    const { fake, client } = await boot();
    expect(ok(await client.get("phase")).body).toBe('"None"');
    fake.set({ phase: "ChampSelect" });
    expect(ok(await client.get("phase")).body).toBe('"ChampSelect"');
  });

  it("a wrong password gets 401 and refusedAuth counts", async () => {
    const { fake, client } = await boot("WrongPassword_1");
    expect(ok(await client.get("phase")).status).toBe(401);
    expect(ok(await client.createPage(page())).status).toBe(401);
    expect(fake.refusedAuth).toBe(2);
    expect(fake.writes).toHaveLength(1);
  });

  it("POST adds a page with a new id", async () => {
    const { fake, client } = await boot();
    const r = ok(await client.createPage(page()));
    expect(r.status).toBe(200);
    const made = JSON.parse(r.body);
    expect(made).toMatchObject({ id: 6, isEditable: true, name: SAGE_PAGE_NAME });
    const list = JSON.parse(ok(await client.get("pages")).body) as Array<{ id: number }>;
    expect(list.map((p) => p.id)).toContain(6);
    expect(fake.writes).toEqual([{ method: "POST", path: LCU_PATHS.pages, body: page(), status: 200 }]);
  });

  it("POST past ownedPageCount answers 400", async () => {
    const { fake, client } = await boot();
    fake.set({ ownedPageCount: 1 });
    expect(ok(await client.createPage(page())).status).toBe(400);
    expect(JSON.parse(ok(await client.get("pages")).body)).toHaveLength(3);
    expect(fake.writes).toHaveLength(1);
  });

  it("PUT of a non-editable page answers 400, of an editable one replaces it", async () => {
    const { fake, client } = await boot();
    expect(ok(await client.updatePage(1, page())).status).toBe(400);
    expect(ok(await client.updatePage(99, page())).status).toBe(400);
    const r = ok(await client.updatePage(5, page()));
    expect(r.status).toBe(200);
    const list = JSON.parse(ok(await client.get("pages")).body) as Array<{ id: number; name: string }>;
    expect(list.find((p) => p.id === 5)?.name).toBe(SAGE_PAGE_NAME);
    expect(list.find((p) => p.id === 1)?.name).toBe("Précision");
    expect(fake.writes.map((w) => w.path)).toEqual([pagePath(1), pagePath(99), pagePath(5)]);
    expect(fake.writes.map((w) => w.status)).toEqual([400, 400, 200]);
  });

  it("a DELETE sent by a raw https.request is recorded and answered 405", async () => {
    const { fake } = await boot();
    const status = await new Promise<number>((resolve, reject) => {
      const req = request({
        host: LCU_HOST, port: fake.port, path: pagePath(5), method: "DELETE", ca: fake.ca,
        headers: { authorization: `Basic ${Buffer.from(`riot:${fake.password}`).toString("base64")}` },
      }, (res) => { res.resume(); res.on("end", () => resolve(res.statusCode ?? 0)); });
      req.on("error", reject);
      req.end();
    });
    expect(status).toBe(405);
    expect(fake.writes).toEqual([{ method: "DELETE", path: pagePath(5), body: undefined, status: 405 }]);
  });

  it("the lockfile line parses with parseLockfile", async () => {
    const { fake } = await boot();
    const path = fake.lockfile(tmp());
    expect(readFileSync(path, "utf8")).toBe(`LeagueClient:1:${fake.port}:${fake.password}:https`);
    expect(parseLockfile(readFileSync(path, "utf8"))).toEqual({ port: fake.port, password: fake.password });
  });

  it("writes record the status answered: 401 leaves the pages unchanged, 400 on a full book, 2xx accepted", async () => {
    const { fake, client } = await boot("WrongPassword_1");
    const good = createLcuClient({ ca: fake.ca, auth: { port: fake.port, password: fake.password } });
    open.push({ fake, client: good });
    expect(ok(await client.createPage(page())).status).toBe(401);
    expect(JSON.parse(ok(await good.get("pages")).body)).toHaveLength(3);
    fake.set({ ownedPageCount: 1 });
    expect(ok(await good.createPage(page())).status).toBe(400);
    fake.set({ ownedPageCount: 3 });
    expect(ok(await good.createPage(page())).status).toBe(200);
    expect(ok(await good.updatePage(5, page())).status).toBe(200);
    expect(fake.writes.map((w) => [w.method, w.status])).toEqual([["POST", 401], ["POST", 400], ["POST", 200], ["PUT", 200]]);
  });

  it("eog answers rawEog() by default and 404 when null", async () => {
    const { fake, client } = await boot();
    const r = ok(await client.get("eog"));
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body)).toEqual(rawEog());
    fake.set({ eog: rawEog({ gameLength: 900 }) });
    expect(JSON.parse(ok(await client.get("eog")).body).gameLength).toBe(900);
    fake.set({ eog: null });
    expect(ok(await client.get("eog")).status).toBe(404);
  });

  it("paths records the reads", async () => {
    const { fake, client } = await boot();
    expect(fake.paths).toEqual([]);
    await client.get("phase");
    await client.get("eog");
    await client.createPage(page());   // a write is not a read
    await client.get("phase");
    expect(fake.paths).toEqual([LCU_PATHS.phase, LCU_PATHS.eog, LCU_PATHS.phase]);
    const refused = createLcuClient({ ca: fake.ca, auth: { port: fake.port, password: "WrongPassword_1" } });
    open.push({ fake, client: refused });
    expect(ok(await refused.get("eog")).status).toBe(401);   // a read refused is still a read asked for
    expect(fake.paths).toEqual([LCU_PATHS.phase, LCU_PATHS.eog, LCU_PATHS.phase, LCU_PATHS.eog]);
  });

  it("an unknown GET path and an unknown POST path answer 404", async () => {
    const { fake, client } = await boot();
    const raw = (method: string, path: string): Promise<number> => new Promise((resolve, reject) => {
      const req = request({ host: LCU_HOST, port: fake.port, path, method, ca: fake.ca,
        headers: { authorization: `Basic ${Buffer.from(`riot:${fake.password}`).toString("base64")}` } },
      (res) => { res.resume(); res.on("end", () => resolve(res.statusCode ?? 0)); });
      req.on("error", reject);
      req.end();
    });
    expect(await raw("GET", "/lol-nothing/v1/here")).toBe(404);
    expect(await raw("POST", "/lol-nothing/v1/here")).toBe(404);
    expect(fake.writes).toEqual([{ method: "POST", path: "/lol-nothing/v1/here", body: undefined, status: 404 }]);
    void client;
  });
});
