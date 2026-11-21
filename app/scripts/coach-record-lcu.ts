// Manual recording of a real League client: `cd app && npm run coach:record-lcu`, Ctrl-C to stop.
// Run it during a normal draft and a ranked champion select, through to the loading screen. It reads
// the client's lockfile every 5 s until one exists, then only GETs the paths of lcuData.ts. The
// lockfile password is never printed or written. Prints state changes only. A TLS failure prints its
// code and the certificate seen, then exits 2. The raw file holds champion-select identities: it is
// git-ignored; run `npm run coach:anonymise-lcu` before any commit.
import { join } from "node:path";
import { ROOT } from "../brain/settings.js";
import type { LcuRead } from "../core/coach/lcuData.js";
import { RIOT_ROOT_CA_PEM } from "../core/coach/riotRootCa.js";
import { createLcuClient, readLockfile, type LcuClient } from "../electron/coach/lcuClient.js";
import { createLcuRecorder, LCU_RECORD_EVERY_MS, recordRound } from "../electron/coach/lcuRecorder.js";
import type { LiveResponse } from "../electron/coach/pinnedHttps.js";

const USE = `usage: npm run coach:record-lcu
Records the League client's champion select and loading screen (reads only) into
data/coach/enregistrements/lcu-<date>.jsonl.gz, one answer per ${LCU_RECORD_EVERY_MS} ms. Ctrl-C stops.
Anonymise before committing: npm run coach:anonymise-lcu -- <in> <out>`;
if (process.argv.slice(2).some((a) => a === "--help" || a === "-h")) {
  console.log(USE);
  process.exit(0);
}

const LOCKFILE_EVERY_MS = 5000;
const MISSES_MAX = 3;
const sleep = (ms: number): Promise<void> => new Promise((res) => setTimeout(res, ms));

const recorder = createLcuRecorder({ dir: join(ROOT, "data/coach/enregistrements"), peer: () => client?.peer() ?? null });
let client: LcuClient | null = null;
const seen: { tls: Extract<LiveResponse, { kind: "tls" }> | null } = { tls: null };
let state = "";
const say = (s: string): void => { if (s !== state) { state = s; console.log(s); } };
let shownPath: string | null = null;

function finish(code: number): never {
  const p = recorder.stop();
  client?.close();
  if (p) console.log(`saved ${p}`);
  process.exit(code);
}
process.on("SIGINT", () => finish(0));

const statics = { done: false };
let misses = 0;
for (;;) {
  if (!client) {
    const auth = readLockfile();
    if (!auth) { say("waiting for the client"); await sleep(LOCKFILE_EVERY_MS); continue; }
    client = createLcuClient({ ca: RIOT_ROOT_CA_PEM, auth });
    misses = 0;
  }
  const c = client;
  const spy = { get: async (read: LcuRead): Promise<LiveResponse> => { const r = await c.get(read); if (r.kind === "tls") seen.tls = r; return r; } };
  const phase = await recordRound(spy, recorder, Date.now(), statics);
  if (seen.tls) {
    console.error(`TLS failure ${seen.tls.code}`, seen.tls.peer ?? "(no certificate seen)");
    finish(2);
  }
  if (recorder.path && recorder.path !== shownPath) { shownPath = recorder.path; console.log(`recording to ${shownPath}`); }
  if (phase === null) {
    // The client closed or restarted: its port and password change, so read the lockfile again.
    if (++misses >= MISSES_MAX) { c.close(); client = null; say("waiting for the client"); continue; }
  } else {
    misses = 0;
    say(phase);
  }
  await sleep(LCU_RECORD_EVERY_MS);
}
