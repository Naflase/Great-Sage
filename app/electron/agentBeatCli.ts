import { createHash } from "node:crypto";
import { lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { agentName, beatsFor, readHook, stopBeat, type PathProbe, type Recent } from "../core/agentBeat.js";
import { GAP_MS, LANGUAGE_ID, safeProject, safeRelPath } from "../core/beatRules.js";
import type { Beat } from "../core/beats.js";
import { TOKEN_FILE } from "../core/beatTransport.js";

export const RECENTS_FILE = join(dirname(TOKEN_FILE), "agents-recents.json");
export const MAX_STDIN = 1_048_576;
export const DEADLINE_MS = 2_000;
const MAX_RECENTS = 20;
const MAX_RECENTS_BYTES = 16_384;

export interface RecentStore { get(key: string): Recent | undefined; set(key: string, r: Recent): void }
export interface CliDeps {
  readStdin(max: number, ms: number): Promise<string | null>;
  readToken(): Promise<{ port: number; jeton: string } | null>;
  post(url: string, token: string, body: string): Promise<number>;
  probe: PathProbe; home: string; now(): number; recents: RecentStore;
}

/** The session id is never stored as it is. */
export const recentKey = (agent: string, session: string): string => createHash("sha256").update(`${agent}\n${session}`).digest("hex").slice(0, 32);

/** One hook call: at most one POST /battement; nothing on stdout or stderr; never rejects (a hook must never fail its agent). */
export async function runAgentBeat(argv: string[], d: CliDeps): Promise<void> {
  try {
    const i = argv.indexOf("--agent");
    const agent = i >= 0 ? agentName(argv[i + 1]) : null;
    if (!agent) return;
    const text = await d.readStdin(MAX_STDIN, DEADLINE_MS);
    if (text === null) return;
    let payload: unknown;
    try { payload = JSON.parse(text); } catch { return; }
    const ev = readHook(agent, payload);
    if (!ev) return;
    const now = d.now();
    let beats: Beat[];
    if (ev.kind === "stop") {
      const beat = ev.session ? stopBeat(agent, d.recents.get(recentKey(agent, ev.session)), now) : null;
      beats = beat ? [beat] : [];
    } else {
      beats = beatsFor(agent, ev, d.probe, d.home, now);
      const last = beats.at(-1);
      if (last && ev.session) d.recents.set(recentKey(agent, ev.session), { project: last.project, file: last.file, language: last.language, at: now });
    }
    if (!beats.length) return;
    const t = await d.readToken();
    if (!t || !Number.isInteger(t.port) || t.port < 1 || t.port > 65_535) return; // port 0: the Sage is off, the token goes nowhere
    await d.post(`http://127.0.0.1:${t.port}/battement`, t.jeton, JSON.stringify({ battements: beats }));
  } catch {
    // silent by design
  }
}

/** At most `max` bytes within `ms`, else null (slow or oversized input). `stream` is injectable for the tests. */
export function readStdin(max: number, ms: number, stream: NodeJS.ReadableStream = process.stdin): Promise<string | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    const finish = (v: string | null): void => { if (done) return; done = true; clearTimeout(timer); stream.pause(); resolve(v); };
    const timer = setTimeout(() => finish(null), ms);
    stream.on("data", (c: Buffer) => { size += c.length; if (size > max) finish(null); else chunks.push(c); });
    stream.on("end", () => finish(Buffer.concat(chunks).toString("utf8")));
    stream.on("error", () => finish(null));
  });
}

export const gitProbe: PathProbe = {
  hasGit: (dir) => { try { const st = lstatSync(join(dir, ".git")); return st.isDirectory() || st.isFile(); } catch { return false; } },
};

const validRecent = (r: unknown): r is Recent => {
  const o = r as Partial<Recent> | null;
  return !!o && typeof o.project === "string" && safeProject(o.project) && typeof o.file === "string" && safeRelPath(o.file)
    && typeof o.language === "string" && LANGUAGE_ID.test(o.language) && typeof o.at === "number" && Number.isFinite(o.at);
};

/** agents-recents.json: last file per (agent, hashed session), mode 0600, read only from a private regular file, never created with its folder. */
export function fileRecents(file: string, now: () => number = Date.now): RecentStore {
  const read = (): Record<string, Recent> => {
    try {
      const st = lstatSync(file);
      const uid = process.getuid?.();
      if (!st.isFile() || (uid !== undefined && st.uid !== uid) || (st.mode & 0o077) !== 0 || st.size > MAX_RECENTS_BYTES) return {};
      const raw = JSON.parse(readFileSync(file, "utf8")) as { version?: unknown; recents?: unknown };
      if (raw.version !== 1 || typeof raw.recents !== "object" || raw.recents === null) return {};
      return Object.fromEntries(Object.entries(raw.recents).filter((e): e is [string, Recent] => /^[0-9a-f]{32}$/.test(e[0]) && validRecent(e[1])));
    } catch { return {}; }
  };
  return {
    get: (key) => { const all = read(); return Object.hasOwn(all, key) ? all[key] : undefined; },
    set: (key, r) => {
      const t = now();
      const kept = Object.entries({ ...read(), [key]: r }).filter(([, v]) => t - v.at < GAP_MS).sort((a, b) => b[1].at - a[1].at).slice(0, MAX_RECENTS);
      const tmp = `${file}.${process.pid}.tmp`;
      try {
        rmSync(tmp, { force: true });
        writeFileSync(tmp, JSON.stringify({ version: 1, recents: Object.fromEntries(kept) }) + "\n", { mode: 0o600, flag: "wx" });
        renameSync(tmp, file);
      } catch {
        rmSync(tmp, { force: true });
      }
    },
  };
}
