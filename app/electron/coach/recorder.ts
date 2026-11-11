// Hand-activated recorder of the local League API (npm run coach:record). It never parses a
// body: samples are stored raw so the fields still to confirm can be checked on real games.
// Each line is appended as its own gzip member, so a crash loses nothing and gunzipSync
// reads the file back whole.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import type { LiveResponse, PeerInfo } from "./liveClient.js";

export const RECORD_EVERY_MS = 5000;
export const MAX_RECORD_MS = 90 * 60_000;
export const MAX_RECORD_BYTES = 200 * 1024 * 1024;

export type RecordedLine =
  | { kind: "header"; v: 1; startedAt: string; anonymised: boolean; synthetic: boolean; peer: PeerInfo | null }
  | { kind: "sample"; t: number; status: number; body: string }
  | { kind: "gap"; t: number; code: string };

export interface Recorder { offer(r: LiveResponse, now: number): void; stop(): string | null; readonly path: string | null }

const member = (line: RecordedLine): Buffer => gzipSync(`${JSON.stringify(line)}\n`);

function stamp(d: Date): string {
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export function createRecorder(opts: { dir: string; peer(): PeerInfo | null; maxBytes?: number }): Recorder {
  const maxBytes = opts.maxBytes ?? MAX_RECORD_BYTES;
  let path: string | null = null;
  let startMs = 0;
  let lastSampleT = -Infinity;
  let lastGap: string | null = null;
  let bytes = 0;
  let closed = false;

  const append = (line: RecordedLine): void => {
    if (!path) return;
    const chunk = member(line);
    if (bytes + chunk.length > maxBytes) { closed = true; return; }
    appendFileSync(path, chunk, { mode: 0o600 });
    bytes += chunk.length;
  };

  function open(now: number): void {
    mkdirSync(opts.dir, { recursive: true, mode: 0o700 });
    startMs = now;
    const at = new Date();
    path = join(opts.dir, `partie-${stamp(at)}.jsonl.gz`);
    writeFileSync(path, Buffer.alloc(0), { mode: 0o600, flag: "wx" });
    append({ kind: "header", v: 1, startedAt: at.toISOString(), anonymised: false, synthetic: false, peer: opts.peer() });
  }

  return {
    offer(r, now) {
      if (closed) return;
      const good = r.kind === "ok" && r.status === 200;
      if (!path) {
        if (!good) return;
        open(now);
      }
      const t = now - startMs;
      if (t >= MAX_RECORD_MS) { closed = true; return; }
      if (good) {
        lastGap = null;
        if (t - lastSampleT < RECORD_EVERY_MS) return;
        lastSampleT = t;
        append({ kind: "sample", t, status: 200, body: r.body });
        return;
      }
      const code = r.kind === "ok" ? `status${r.status}` : r.kind === "tooBig" ? "tooBig" : r.code;
      const key = `${r.kind}:${code}`;
      if (key === lastGap) return;
      lastGap = key;
      append({ kind: "gap", t, code });
    },
    stop() {
      closed = true;
      return path;
    },
    get path() { return path; },
  };
}

export function readRecording(path: string): RecordedLine[] {
  const text = gunzipSync(readFileSync(path)).toString("utf8");
  const lines = text.split("\n").filter((l) => l !== "").map((l) => JSON.parse(l) as RecordedLine);
  const head = lines[0];
  if (!head || head.kind !== "header" || (head as { v: unknown }).v !== 1) throw new Error("not a version 1 recording");
  return lines;
}

/** The exact bytes writeRecording puts on disk: one gzip member per line. */
export function encodeRecording(lines: readonly RecordedLine[]): Buffer {
  return Buffer.concat(lines.map(member));
}

export function writeRecording(path: string, lines: readonly RecordedLine[]): void {
  writeFileSync(path, encodeRecording(lines), { mode: 0o600 });
}
