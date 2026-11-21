// The hand-run anonymiser of a League client recording, run as a script on a synthetic recording (no client, no network).
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readLcuRecording, writeLcuRecording, type LcuRecordedLine } from "../../electron/coach/lcuRecorder.js";

const appDir = join(import.meta.dirname, "../..");
const tsx = join(appDir, "node_modules/.bin/tsx");
const script = join(appDir, "scripts/coach-anonymise-lcu.ts");

describe("coach-anonymise-lcu.ts", () => {
  const made: string[] = [];
  afterEach(() => { for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true }); });

  it("creates the output's folder: core/tests/fixtures/coach/ is not in a clean checkout (B-H2)", () => {
    const dir = mkdtempSync(join(tmpdir(), "coach-anonymise-lcu-"));
    made.push(dir);
    const input = join(dir, "raw.jsonl.gz");
    const lines: LcuRecordedLine[] = [
      { kind: "header", v: 1, source: "lcu", startedAt: "2026-11-21T10:00:00.000Z", anonymised: false, synthetic: true, peer: null },
      { kind: "sample", t: 0, read: "phase", status: 200, body: JSON.stringify("Lobby") },
    ];
    writeLcuRecording(input, lines);
    const output = join(dir, "core", "tests", "fixtures", "coach", "lcu-lobby.jsonl.gz");
    expect(existsSync(join(dir, "core"))).toBe(false);
    const r = spawnSync(tsx, [script, input, output], { cwd: dir, encoding: "utf8", timeout: 60_000, env: { PATH: process.env.PATH, HOME: dir } });
    expect(r.status, r.stderr).toBe(0);
    expect(existsSync(output)).toBe(true);
    expect(readLcuRecording(output)[0]).toMatchObject({ kind: "header", anonymised: true });
  }, 60_000);
});
