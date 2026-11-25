// Hand-activated recorder of a real League client (npm run coach:record-lcu); the app never runs it.
// It parses nothing but the phase: bodies are stored raw so the facts marked « to confirm (T19) » can
// be settled from a real client. Only `get` is ever called. The lockfile password and the
// Authorization header are known to the client alone: a line holds a read name, a status and a body,
// and the header the certificate seen. Each line is appended as its own gzip member, so a crash loses
// nothing and gunzipSync reads the file back whole. Raw files hold the champion-select and end-of-game
// identities until they are anonymised; they live in a git-ignored folder and are never committed raw.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { parsePhase, STATIC_READS, type ClientPhase, type LcuRead } from "../../core/coach/lcuData.js";
import type { LcuClient } from "./lcuClient.js";
import type { LiveResponse, PeerInfo } from "./pinnedHttps.js";

export const LCU_RECORD_EVERY_MS = 2000;
export const LCU_MAX_RECORD_BYTES = 200 * 1024 * 1024;
/** Read each round while the client is in champion select or loading. */
export const LIVE_READS: readonly LcuRead[] = ["gameflow", "champSelect", "pages", "inventory"];
const RECORDED_PHASES: ReadonlySet<ClientPhase> = new Set(["champSelect", "gameStart", "inProgress"]);
/** End-of-game stats answered 200 kept per stay in the end-of-game phases; a 404 (not ready) does not count. */
export const EOG_RECORD_SAMPLES = 3;

export type LcuRecordedLine =
  | { kind: "header"; v: 1; source: "lcu"; startedAt: string; anonymised: boolean; synthetic: boolean; peer: PeerInfo | null }
  | { kind: "sample"; t: number; read: LcuRead; status: number; body: string }
  | { kind: "gap"; t: number; code: string };

export interface LcuRecorder { offer(read: LcuRead, r: LiveResponse, now: number): void; stop(): string | null; readonly path: string | null }

const member = (line: LcuRecordedLine): Buffer => gzipSync(`${JSON.stringify(line)}\n`);

function stamp(d: Date): string {
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export function createLcuRecorder(opts: { dir: string; peer(): PeerInfo | null; maxBytes?: number }): LcuRecorder {
  const maxBytes = opts.maxBytes ?? LCU_MAX_RECORD_BYTES;
  let path: string | null = null;
  let startMs = 0;
  const lastSampleT = new Map<LcuRead, number>();
  const lastGap = new Map<LcuRead, string>();
  let bytes = 0;
  let closed = false;

  const append = (line: LcuRecordedLine): void => {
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
    path = join(opts.dir, `lcu-${stamp(at)}.jsonl.gz`);
    writeFileSync(path, Buffer.alloc(0), { mode: 0o600, flag: "wx" });
    append({ kind: "header", v: 1, source: "lcu", startedAt: at.toISOString(), anonymised: false, synthetic: false, peer: opts.peer() });
  }

  return {
    offer(read, r, now) {
      if (closed) return;
      const good = r.kind === "ok" && r.status === 200;
      if (!path) {
        if (!good) return;
        open(now);
      }
      const t = now - startMs;
      if (good) {
        lastGap.delete(read);
        if (t - (lastSampleT.get(read) ?? -Infinity) < LCU_RECORD_EVERY_MS) return;
        lastSampleT.set(read, t);
        append({ kind: "sample", t, read, status: 200, body: r.body });
        return;
      }
      const code = r.kind === "ok" ? `status${r.status}` : r.kind === "tooBig" ? "tooBig" : r.code;
      const key = `${r.kind}:${code}`;
      if (key === lastGap.get(read)) return;
      lastGap.set(read, key);
      append({ kind: "gap", t, code });
    },
    stop() {
      closed = true;
      return path;
    },
    get path() { return path; },
  };
}

/**
 * One round: the phase, then, in champion select or loading, the live reads, and the static reads
 * once per run; at the end of a game, the end-of-game stats until `statics.eog` (absent: 0) answers of
 * 200 were recorded, counted again from 0 once the client leaves the end of game. A phase that could
 * not be read changes no count. Returns the phase read, or null when it could not be read.
 */
export async function recordRound(
  client: Pick<LcuClient, "get">, rec: LcuRecorder, now: number, statics: { done: boolean; eog?: number },
): Promise<ClientPhase | null> {
  const first = await client.get("phase");
  rec.offer("phase", first, now);
  const phase = first.kind === "ok" && first.status === 200 ? parsePhase(first.body) : null;
  if (phase === null) return null;
  if (phase === "endOfGame") {
    const count = statics.eog ?? 0;
    if (count < EOG_RECORD_SAMPLES) {
      const r = await client.get("eog");
      rec.offer("eog", r, now);
      if (r.kind === "ok" && r.status === 200) statics.eog = count + 1;
    }
    return phase;
  }
  statics.eog = 0;
  if (!RECORDED_PHASES.has(phase)) return phase;
  for (const read of LIVE_READS) rec.offer(read, await client.get(read), now);
  if (!statics.done) {
    statics.done = true;
    for (const read of STATIC_READS) rec.offer(read, await client.get(read), now);
  }
  return phase;
}

export function readLcuRecording(path: string): LcuRecordedLine[] {
  const text = gunzipSync(readFileSync(path)).toString("utf8");
  const lines = text.split("\n").filter((l) => l !== "").map((l) => JSON.parse(l) as LcuRecordedLine);
  const head = lines[0] as { kind?: unknown; v?: unknown; source?: unknown } | undefined;
  if (!head || head.kind !== "header" || head.v !== 1 || head.source !== "lcu") throw new Error("not a version 1 League client recording");
  return lines;
}

/** The exact bytes writeLcuRecording puts on disk: one gzip member per line. */
export function encodeLcuRecording(lines: readonly LcuRecordedLine[]): Buffer {
  return Buffer.concat(lines.map(member));
}

export function writeLcuRecording(path: string, lines: readonly LcuRecordedLine[]): void {
  writeFileSync(path, encodeLcuRecording(lines), { mode: 0o600 });
}
