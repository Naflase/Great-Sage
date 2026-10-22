import { createServer, type AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { LEARN_ROUTES, postLocal, requestLocal } from "../beatTransport.js";
import { PLAN_TIMEOUT_MS, TEXT_TIMEOUT_MS, WAIT_MS } from "../learnTypes.js";

// Token file, link, mode and address cases stay in editors/vscode/test/client.test.ts (same code, through the re-export).
const J = "a".repeat(64);
describe("beat transport", () => {
  it("postLocal gives up at the deadline it is given (silent server), without the token", async () => {
    const server = createServer(() => {}); // accepts, never answers
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const { port } = server.address() as AddressInfo;
    const t0 = Date.now();
    try {
      const err = await postLocal(`http://127.0.0.1:${port}/battement`, J, "{}", 300).catch((e: Error) => e);
      expect(err).toBeInstanceOf(Error);
      expect(String((err as Error).message)).not.toContain(J);
      expect(Date.now() - t0).toBeGreaterThanOrEqual(250);
      expect(Date.now() - t0).toBeLessThan(2_000);
    } finally { server.close(); }
  });
});

/** A raw TCP server that answers every request with `reply` (and records what it received). */
async function rawServer(reply: (received: string) => string | null) {
  const got: string[] = [];
  const server = createServer((socket) => {
    let received = "";
    socket.on("data", (c: Buffer) => {
      received += c.toString("latin1");
      if (!received.includes("\r\n\r\n")) return;
      got.push(received);
      const r = reply(received);
      if (r !== null) socket.end(r);
    });
    socket.on("error", () => undefined);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  return { port, got, close: () => new Promise<void>((r) => server.close(() => r())) };
}
const ok = (body: string, extra = "") => `HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\n${extra}\r\n${body}`;

describe("requestLocal", () => {
  it("route budgets follow the plan's timeouts (C1)", () => {
    expect(LEARN_ROUTES.attente.budgetMs).toBe(WAIT_MS + 5_000);
    expect(LEARN_ROUTES.expliquer.budgetMs).toBe(PLAN_TIMEOUT_MS + TEXT_TIMEOUT_MS + 5_000);
    expect(LEARN_ROUTES.feuille.budgetMs).toBe(PLAN_TIMEOUT_MS + 5_000);
    expect(LEARN_ROUTES.verifier.budgetMs).toBe(PLAN_TIMEOUT_MS + 5_000);
    expect(LEARN_ROUTES.expliquer).toMatchObject({ limit: 16_384, cost: 5 });
  });

  it("posts to a learn route with the token and reads the status and body", async () => {
    const s = await rawServer(() => ok('{"ordres":[],"langue":"fr","mode":null}'));
    try {
      const a = await requestLocal(`http://127.0.0.1:${s.port}/apprendre/attente`, J, '{"x":"été"}', 2_000, 1_024);
      expect(a).toEqual({ status: 200, body: '{"ordres":[],"langue":"fr","mode":null}' });
      expect(s.got[0]).toMatch(/^POST \/apprendre\/attente HTTP\/1\.1\r\n/);
      expect(s.got[0]).toContain(`Authorization: Bearer ${J}`);
      expect(s.got[0]).toContain(`Host: 127.0.0.1:${s.port}`);
      expect(s.got[0]).toContain(`Content-Length: ${Buffer.byteLength('{"x":"été"}')}`);
      expect(s.got[0]).not.toMatch(/origin:/i);
    } finally { await s.close(); }
  });

  it("refuses any address but 127.0.0.1 and a known path shape, before connecting", async () => {
    for (const url of [
      "http://localhost:4000/apprendre/attente", "http://10.0.0.1:4000/apprendre/attente", "https://127.0.0.1:4000/apprendre/attente",
      "http://127.0.0.1:4000/apprendre/../projet", "http://127.0.0.1:4000/apprendre/a/b", "http://127.0.0.1:4000/apprendre/",
      "http://127.0.0.1:4000/apprendre/attente?x=1", "http://127.0.0.1:4000/Apprendre/attente", "http://127.0.0.1/apprendre/attente", "pas une url",
    ]) {
      const err = await requestLocal(url, J, "{}", 500, 1_024).catch((e: Error) => e);
      expect(err).toBeInstanceOf(Error);
      expect(String((err as Error).message)).not.toContain(J);
    }
    expect(await requestLocal("http://127.0.0.1:4000/apprendre/attente", "court", "{}", 500, 1_024).catch(() => "refuse")).toBe("refuse");
  });

  it("does not follow a redirect: the 302 status comes back as is", async () => {
    const s = await rawServer(() => "HTTP/1.1 302 Found\r\nLocation: http://evil.test/\r\nContent-Length: 0\r\n\r\n");
    try {
      expect(await requestLocal(`http://127.0.0.1:${s.port}/apprendre/attente`, J, "{}", 2_000, 1_024)).toEqual({ status: 302, body: "" });
      expect(s.got).toHaveLength(1);
    } finally { await s.close(); }
  });

  it("rejects an answer bigger than maxBytes, chunked, without Content-Length or cut short", async () => {
    const big = "x".repeat(2_000);
    for (const reply of [
      ok(big),
      "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhello\r\n0\r\n\r\n",
      "HTTP/1.1 200 OK\r\n\r\n{}",
      "HTTP/1.1 200 OK\r\nContent-Length: 10\r\n\r\n{}",
      "HTTP/1.1 200 OK\r\nContent-Length: 2\r\nContent-Length: 3\r\n\r\n{}",
      "garbage\r\n\r\n",
      `HTTP/1.1 200 OK\r\nX: ${"y".repeat(10_000)}\r\n\r\n`,
    ]) {
      const s = await rawServer(() => reply);
      try {
        const err = await requestLocal(`http://127.0.0.1:${s.port}/apprendre/attente`, J, "{}", 2_000, 1_024).catch((e: Error) => e);
        expect(err).toBeInstanceOf(Error);
        expect(String((err as Error).message)).not.toContain(J);
      } finally { await s.close(); }
    }
  });

  it("gives up at its deadline, and at once when the signal aborts", async () => {
    const s = await rawServer(() => null);
    try {
      let t0 = Date.now();
      expect(await requestLocal(`http://127.0.0.1:${s.port}/apprendre/attente`, J, "{}", 300, 1_024).catch(() => "late")).toBe("late");
      expect(Date.now() - t0).toBeGreaterThanOrEqual(250);
      const ac = new AbortController();
      t0 = Date.now();
      const p = requestLocal(`http://127.0.0.1:${s.port}/apprendre/attente`, J, "{}", 10_000, 1_024, ac.signal).catch(() => "stopped");
      setTimeout(() => ac.abort(), 50);
      expect(await p).toBe("stopped");
      expect(Date.now() - t0).toBeLessThan(2_000);
      expect(await requestLocal(`http://127.0.0.1:${s.port}/apprendre/attente`, J, "{}", 10_000, 1_024, ac.signal).catch(() => "stopped")).toBe("stopped");
    } finally { await s.close(); }
  });

  it("postLocal accepts the learn paths too", async () => {
    const s = await rawServer(() => ok("{}"));
    try {
      expect(await postLocal(`http://127.0.0.1:${s.port}/apprendre/evenement`, J, "{}", 2_000)).toBe(200);
    } finally { await s.close(); }
  });
});
