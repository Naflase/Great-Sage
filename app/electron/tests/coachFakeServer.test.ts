import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseLive } from "../../core/coach/liveData.js";
import { rawGame } from "../../core/tests/coachFixture.js";
import { makeTestCerts } from "../../e2e/testCerts.js";
import { scripted, startFakeLive, type FakeLive } from "../../e2e/fakeLiveServer.js";
import { createLiveClient, type LiveClient } from "../coach/liveClient.js";
import { readRecording } from "../coach/recorder.js";

const fakes: FakeLive[] = [];
const clients: LiveClient[] = [];
afterEach(async () => {
  while (clients.length) clients.pop()!.close();
  while (fakes.length) await fakes.pop()!.close();
});

const dir = (): string => mkdtempSync(join(tmpdir(), "sage-coach-fake-"));
const gameAt = (time: number): unknown => rawGame({ time });

async function start(samples = [{ t: 0, raw: gameAt(10) }, { t: 5000, raw: gameAt(15) }]): Promise<{ fake: FakeLive; client: LiveClient }> {
  const fake = await startFakeLive({ lines: scripted(samples), dir: dir() });
  fakes.push(fake);
  const client = createLiveClient({ ca: fake.ca, port: fake.port });
  clients.push(client);
  return { fake, client };
}

const timeOf = (body: string): number => (JSON.parse(body) as { gameData: { gameTime: number } }).gameData.gameTime;

describe("fake Live Client server", () => {
  it("replays the sample of the replay clock", async () => {
    const { fake, client } = await start();
    fake.setTime(4999);
    const a = await client.get();
    expect(a.kind === "ok" && timeOf(a.body)).toBe(10);
    fake.setTime(5000);
    const b = await client.get();
    expect(b.kind === "ok" && timeOf(b.body)).toBe(15);
  });

  it("each mode gives its LiveResponse", async () => {
    const { fake, client } = await start();
    fake.mode("down");
    expect(await client.get()).toMatchObject({ kind: "down" });
    fake.mode("loading");
    const loading = await client.get();
    expect(loading).toMatchObject({ kind: "ok", status: 404 });
    fake.mode("garbage");
    expect(await client.get()).toEqual({ kind: "ok", status: 200, body: "{oops" });
    fake.mode("huge");
    expect(await client.get()).toEqual({ kind: "tooBig" });
    fake.mode("slow");
    expect(await client.get()).toEqual({ kind: "down", code: "timeout" });
    fake.mode("ok");
    expect((await client.get()).kind).toBe("ok");
  });

  it("hits counts requests", async () => {
    const { fake, client } = await start();
    await client.get();
    await client.get();
    expect(fake.hits).toBe(2);
  });

  it("a client with another CA is refused", async () => {
    const { fake } = await start();
    const other = createLiveClient({ ca: makeTestCerts(dir()).ca, port: fake.port });
    clients.push(other);
    expect((await other.get()).kind).toBe("tls");
  });

  it("a committed recording replays through parseLive without invalid samples", () => {
    const folder = join(import.meta.dirname, "../../core/tests/fixtures/coach");
    let files: string[] = [];
    try { files = readdirSync(folder).filter((f) => f.endsWith(".jsonl.gz")); } catch { /* no fixtures yet */ }
    for (const f of files) {
      for (const line of readRecording(join(folder, f))) {
        if (line.kind === "sample") expect(parseLive(line.status, line.body).kind).not.toBe("invalid");
      }
    }
  });
});
