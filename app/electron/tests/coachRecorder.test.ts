import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { createRecorder, readRecording, writeRecording, type RecordedLine } from "../coach/recorder.js";

const dirs: string[] = [];
function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), "coach-rec-"));
  dirs.push(d);
  return d;
}
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
const ok = (body: string) => ({ kind: "ok", status: 200, body }) as const;

describe("recorder", () => {
  it("nothing offered: stop() is null and the folder is empty", () => {
    const dir = tmp();
    const r = createRecorder({ dir, peer: () => null });
    r.offer({ kind: "down", code: "ECONNREFUSED" }, 0);
    expect(r.stop()).toBeNull();
    expect(readdirSync(dir)).toEqual([]);
  });

  it("three ok answers at 0, 1000 and 5000 ms give two samples", () => {
    const r = createRecorder({ dir: tmp(), peer: () => null });
    r.offer(ok("{}"), 10_000);
    r.offer(ok("{}"), 11_000);
    r.offer(ok("{}"), 15_000);
    const lines = readRecording(r.stop()!);
    expect(lines.map((l) => l.kind)).toEqual(["header", "sample", "sample"]);
    expect(lines.filter((l) => l.kind === "sample").map((l) => (l as { t: number }).t)).toEqual([0, 5000]);
  });

  it("a body that is not JSON is stored byte for byte", () => {
    const r = createRecorder({ dir: tmp(), peer: () => null });
    r.offer(ok("{oops"), 0);
    expect((readRecording(r.stop()!)[1] as { body: string }).body).toBe("{oops");
  });

  it("ten refusals in a row give one gap", () => {
    const r = createRecorder({ dir: tmp(), peer: () => null });
    r.offer(ok("{}"), 0);
    for (let i = 1; i <= 10; i++) r.offer({ kind: "down", code: "ECONNREFUSED" }, i * 100);
    const lines = readRecording(r.stop()!);
    expect(lines.filter((l) => l.kind === "gap")).toEqual([{ kind: "gap", t: 100, code: "ECONNREFUSED" }]);
  });

  it("stops at maxBytes and the file still reads", () => {
    const r = createRecorder({ dir: tmp(), peer: () => null, maxBytes: 400 });
    for (let i = 0; i < 50; i++) r.offer(ok(`{"n":${i},"pad":"${"x".repeat(200)}${Math.random()}"}`), i * 5000);
    const path = r.stop()!;
    expect(statSync(path).size).toBeLessThanOrEqual(400);
    expect(readRecording(path)[0]!.kind).toBe("header");
  });

  it("the file is 0600", () => {
    const r = createRecorder({ dir: tmp(), peer: () => null });
    r.offer(ok("{}"), 0);
    expect(statSync(r.stop()!).mode & 0o777).toBe(0o600);
  });

  it("readRecording(writeRecording(x)) round-trips", () => {
    const path = join(tmp(), "x.jsonl.gz");
    const lines: RecordedLine[] = [
      { kind: "header", v: 1, startedAt: "2026-01-01T00:00:00.000Z", anonymised: false, synthetic: true, peer: null },
      { kind: "sample", t: 0, status: 200, body: "{\"a\":1}" },
      { kind: "gap", t: 5, code: "EPIPE" },
    ];
    writeRecording(path, lines);
    expect(readRecording(path)).toEqual(lines);
  });

  it("a v2 header throws", () => {
    const path = join(tmp(), "v2.jsonl.gz");
    writeFileSync(path, gzipSync(`${JSON.stringify({ kind: "header", v: 2 })}\n`));
    expect(() => readRecording(path)).toThrow();
  });
});
