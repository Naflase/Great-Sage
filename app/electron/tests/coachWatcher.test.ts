import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Category } from "../../core/activity.js";
import { rawGame } from "../../core/tests/coachFixture.js";
import { makeTestCerts } from "../../e2e/testCerts.js";
import { scripted, startFakeLive, type FakeLive } from "../../e2e/fakeLiveServer.js";
import { createLiveClient, type LiveClient, type LiveResponse } from "../coach/liveClient.js";
import { createWatcher, type Watcher } from "../coach/watcher.js";
import type { CoachEvent } from "../../core/coach/session.js";

let fake: FakeLive;
let client: LiveClient;
let watcher: Watcher | null = null;

beforeEach(async () => {
  fake = await startFakeLive({ lines: scripted([{ t: 0, raw: rawGame({ time: 100 }) }]), dir: mkdtempSync(join(tmpdir(), "sage-coach-watch-")) });
  client = createLiveClient({ ca: fake.ca, port: fake.port });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
});
afterEach(async () => {
  watcher?.stop();
  watcher = null;
  client.close();
  vi.useRealTimers();
  await fake.close();
});

// Real sockets need real event-loop turns; the fake clock only drives timers.
async function settle(): Promise<void> {
  for (let i = 0; i < 60; i++) await new Promise((r) => setImmediate(r));
}
async function advance(ms: number): Promise<void> {
  for (let left = ms; left > 0; left -= 100) {
    await vi.advanceTimersByTimeAsync(Math.min(100, left));
    await settle();
  }
}

function make(over: { wanted?: () => boolean; front?: Category; client?: LiveClient; onTlsFailure?: (c: string) => void } = {}): Watcher {
  watcher = createWatcher({
    client: over.client ?? client, wanted: over.wanted ?? (() => true), now: () => Date.now(),
    onTlsFailure: over.onTlsFailure ?? (() => {}),
  });
  watcher.setFront(over.front ?? "jeu");
  return watcher;
}

describe("createWatcher", () => {
  it("not wanted: no request in 30 s", async () => {
    make({ wanted: () => false }).start();
    await advance(30_000);
    expect(fake.hits).toBe(0);
  });

  it('wanted but front "autre" and idle: no request', async () => {
    make({ front: "autre" }).start();
    await advance(30_000);
    expect(fake.hits).toBe(0);
  });

  it('front "jeu": one request every 5 s, then every second once live', async () => {
    fake.mode("down");
    const w = make();
    w.start();
    await advance(1000);
    expect(fake.hits).toBe(0); // down: the listener is closed, nothing counted
    fake.mode("loading");
    await advance(5000);
    const idleHits = fake.hits;
    expect(idleHits).toBeGreaterThanOrEqual(1);
    expect(idleHits).toBeLessThanOrEqual(2);
    fake.mode("ok");
    await advance(6000);
    expect(w.phase()).toBe("live");
    const before = fake.hits;
    await advance(10_000);
    expect(fake.hits - before).toBeGreaterThanOrEqual(9);
    expect(fake.hits - before).toBeLessThanOrEqual(10);
  });

  it("a slow answer never leaves two requests in flight", async () => {
    fake.mode("slow");
    make().start();
    await advance(10_000);
    expect(fake.hits).toBeGreaterThan(0);
    expect(fake.hits).toBeLessThanOrEqual(10);
  });

  it('the game goes on being polled after alt-tab to "autre"', async () => {
    const w = make();
    w.start();
    await advance(1000);
    expect(w.phase()).toBe("live");
    w.setFront("autre");
    const before = fake.hits;
    await advance(5000);
    expect(fake.hits - before).toBeGreaterThanOrEqual(4);
  });

  it("three tls answers stop the polling and call onTlsFailure once", async () => {
    const wrong = createLiveClient({ ca: makeTestCerts(mkdtempSync(join(tmpdir(), "sage-coach-ca-"))).ca, port: fake.port });
    const codes: string[] = [];
    make({ client: wrong, onTlsFailure: (c) => codes.push(c) }).start();
    await advance(20_000);
    wrong.close();
    expect(codes).toHaveLength(1);
    const hits = fake.hits;
    await advance(20_000);
    expect(fake.hits).toBe(hits);
    expect(codes).toHaveLength(1);
  });

  it("a throwing subscriber does not stop the others", async () => {
    const w = make();
    const seen: CoachEvent[] = [];
    w.subscribe(() => { throw new Error("boom"); });
    w.subscribe((e) => seen.push(e));
    w.start();
    await advance(2000);
    expect(seen.map((e) => e.type)).toContain("start");
  });

  it("unsubscribe stops delivery", async () => {
    const w = make();
    const seen: CoachEvent[] = [];
    const off = w.subscribe((e) => seen.push(e));
    off();
    w.start();
    await advance(2000);
    expect(seen).toEqual([]);
  });

  it("stop() clears the timer", async () => {
    const w = make();
    w.start();
    await advance(1000);
    w.stop();
    expect(vi.getTimerCount()).toBe(0);
    const hits = fake.hits;
    await advance(10_000);
    expect(fake.hits).toBe(hits);
  });
});

describe("createWatcher logs", () => {
  // A scripted client: each poll takes the next answer (the last one repeats).
  function stub(answers: LiveResponse[]): LiveClient {
    let i = 0;
    return { get: async () => answers[Math.min(i++, answers.length - 1)], peer: () => null, close: () => {} };
  }
  const ok = (raw: unknown): LiveResponse => ({ kind: "ok", status: 200, body: JSON.stringify(raw) });
  const down: LiveResponse = { kind: "down", code: "ECONNREFUSED" };
  function logged(answers: LiveResponse[]): string[] {
    const lines: string[] = [];
    watcher = createWatcher({ client: stub(answers), wanted: () => true, now: () => Date.now(), onTlsFailure: () => {}, log: (l) => lines.push(l) });
    watcher.setFront("jeu");
    watcher.start();
    return lines;
  }

  it("a live game logs its start, not each poll", async () => {
    const lines = logged([ok(rawGame({ time: 100 }))]);
    await advance(60_000);
    expect(lines).toEqual(["events start"]);
  });

  it("loss and recovery are logged once each", async () => {
    const lines = logged([ok(rawGame({ time: 100 })), down, down, down, down, down, down, ok(rawGame({ time: 108 }))]);
    await advance(30_000);
    expect(lines).toEqual(["events start", "phase lost", "phase live"]);
  });

  it("a refused poll logs its reason code once each time it changes, never a body", async () => {
    const aram = ok(rawGame({ mode: "ARAM" }));
    const lines = logged([aram, aram, aram, { kind: "ok", status: 200, body: "{" }, ok(rawGame({ players: [] })), ok(rawGame({ time: 100 })), aram]);
    await advance(30_000);
    expect(lines).toEqual(["refused other/mode", "refused invalid", "refused other/players", "events start", "refused other/mode", "events end"]);
  });
});
