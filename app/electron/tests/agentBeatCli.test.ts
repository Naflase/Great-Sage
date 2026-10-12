import { mkdirSync, mkdtempSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Beat } from "../../core/beats.js";
import type { Recent } from "../../core/agentBeat.js";
import { postLocal, readTokenFile } from "../../core/beatTransport.js";
import { startBeatServer } from "../beatServer.js";
import { fileRecents, gitProbe, readStdin, recentKey, runAgentBeat, type CliDeps } from "../agentBeatCli.js";

const PROJ = "/Users/u/proj";
const NOW = Date.parse("2026-10-12T10:00:00Z");
const J = "a".repeat(64);
const edit = (session = "s1") => JSON.stringify({ session_id: session, cwd: PROJ, hook_event_name: "PostToolUse", tool_name: "Edit",
  tool_input: { file_path: `${PROJ}/src/a.ts`, new_string: "SECRET" }, prompt: "SECRET" });
function fake(stdin: string | null, over: Partial<CliDeps> = {}) {
  const posts: Array<{ url: string; token: string; body: string }> = [];
  const store = new Map<string, Recent>();
  const d: CliDeps = { readStdin: async () => stdin, readToken: async () => ({ port: 4321, jeton: J }),
    post: async (url, token, body) => { posts.push({ url, token, body }); return 200; }, probe: { hasGit: (dir) => dir === PROJ },
    home: "/Users/u", now: () => NOW, recents: { get: (k) => store.get(k), set: (k, r) => { store.set(k, r); } }, ...over };
  return { d, posts, store };
}
afterEach(() => { vi.restoreAllMocks(); });

describe("grand-sage-beat", () => {
  it("sends one agent beat and prints nothing", async () => {
    const out = vi.spyOn(process.stdout, "write");
    const err = vi.spyOn(process.stderr, "write");
    const f = fake(edit());
    await runAgentBeat(["--agent", "claude-code", "--marque", "grand-sage"], f.d);
    expect(f.posts).toHaveLength(1);
    expect(f.posts[0].url).toBe("http://127.0.0.1:4321/battement");
    expect(JSON.parse(f.posts[0].body)).toEqual({ battements: [{ time: NOW, project: PROJ, file: "src/a.ts", language: "typescript", branch: null, isWrite: true, editor: "claude-code", acteur: "agent" }] });
    expect(f.posts[0].body).not.toContain("SECRET");
    expect(out).not.toHaveBeenCalled();
    expect(err).not.toHaveBeenCalled();
  });
  it("stays silent and sends nothing when the Sage is off, unreachable or the input is missing", async () => {
    const ref = fake(edit());
    await runAgentBeat(["--agent", "claude-code"], ref.d);
    expect(ref.posts).toHaveLength(1); // the same input does reach a running Sage: the cases below are not empty by construction
    for (const over of [{ readToken: async () => null }, { readToken: async () => ({ port: 0, jeton: J }) }, { readStdin: async () => null }]) {
      const f = fake(edit(), over);
      await expect(runAgentBeat(["--agent", "claude-code"], f.d)).resolves.toBeUndefined();
      expect(f.posts).toEqual([]);
    }
    let tried = 0;
    const g = fake(edit(), { post: async () => { tried++; throw new Error("injoignable"); } });
    await expect(runAgentBeat(["--agent", "claude-code"], g.d)).resolves.toBeUndefined();
    expect(tried).toBe(1);
  });
  it("readStdin reads a whole input and gives up on an oversized or silent one", async () => {
    const ok = new PassThrough();
    const got = readStdin(1_024, 1_000, ok);
    ok.end('{"cwd":"/p"}');
    expect(await got).toBe('{"cwd":"/p"}');
    const big = new PassThrough();
    const tooBig = readStdin(1_024, 1_000, big);
    big.write(Buffer.alloc(2_048, 120));
    expect(await tooBig).toBeNull();
    const t0 = Date.now();
    expect(await readStdin(1_024, 50, new PassThrough())).toBeNull();
    expect(Date.now() - t0).toBeLessThan(1_000);
  });
  it("refuses a missing, reserved or malformed agent name and a non-JSON input", async () => {
    for (const argv of [[], ["--agent"], ["--agent", "vscode"], ["--agent", "Claude Code"]]) {
      const f = fake(edit());
      await runAgentBeat(argv, f.d);
      expect(f.posts).toEqual([]);
    }
    const f = fake("{pas du json");
    await runAgentBeat(["--agent", "claude-code"], f.d);
    expect(f.posts).toEqual([]);
  });
  it("Stop repeats the session's last file; a Stop with no edit sends nothing", async () => {
    const f = fake(edit("s9"));
    await runAgentBeat(["--agent", "claude-code"], f.d);
    const stop = JSON.stringify({ session_id: "s9", cwd: PROJ, hook_event_name: "Stop", stop_hook_active: false });
    await runAgentBeat(["--agent", "claude-code"], { ...f.d, readStdin: async () => stop, now: () => NOW + 180_000 });
    expect(JSON.parse(f.posts[1].body).battements[0]).toMatchObject({ file: "src/a.ts", isWrite: false, time: NOW + 180_000 });
    const g = fake(JSON.stringify({ session_id: "autre", cwd: PROJ, hook_event_name: "Stop" }));
    await runAgentBeat(["--agent", "claude-code"], g.d);
    expect(g.posts).toEqual([]);
  });
  it("reaches the real beat server with the real transport", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sage-cli-"));
    const tokenFile = join(dir, "battements.json");
    const got: Beat[] = [];
    const server = await startBeatServer({ tokenFile, now: () => NOW, onBeats: (b) => { got.push(...b); }, onDependencies: () => {}, log: () => {} });
    try {
      const f = fake(edit(), { readToken: () => readTokenFile(tokenFile), post: (u, t, b) => postLocal(u, t, b, 1_500) });
      await runAgentBeat(["--agent", "claude-code"], f.d);
      expect(got).toEqual([{ time: NOW, project: PROJ, file: "src/a.ts", language: "typescript", branch: null, isWrite: true, editor: "claude-code", acteur: "agent" }]);
    } finally { await server.close(); }
  });
});

describe("grand-sage-beat local state", () => {
  it("never keys the recents by the raw session id", async () => {
    const f = fake(edit("../../etc/passwd"));
    await runAgentBeat(["--agent", "claude-code"], f.d);
    expect([...f.store.keys()]).toEqual([recentKey("claude-code", "../../etc/passwd")]);
    expect(recentKey("claude-code", "../../etc/passwd")).toMatch(/^[0-9a-f]{32}$/);
    expect(recentKey("codex", "s1")).not.toBe(recentKey("claude-code", "s1"));
  });
  it("gitProbe reads <dir>/.git with lstat: a folder or a file, never a link", () => {
    const root = mkdtempSync(join(tmpdir(), "sage-git-"));
    const real = join(root, "real"), wt = join(root, "wt"), link = join(root, "link"), none = join(root, "none");
    for (const d of [real, wt, link, none]) mkdirSync(d);
    mkdirSync(join(real, ".git"));
    writeFileSync(join(wt, ".git"), "gitdir: ../real/.git\n");
    symlinkSync(join(real, ".git"), join(link, ".git"));
    expect([real, wt, link, none].map((d) => gitProbe.hasGit(d))).toEqual([true, true, false, false]);
  });
  it("fileRecents keeps the last file in a private file and ignores a linked or open one", () => {
    const dir = mkdtempSync(join(tmpdir(), "sage-rec-"));
    const file = join(dir, "agents-recents.json");
    const store = fileRecents(file, () => NOW);
    const r: Recent = { project: PROJ, file: "src/a.ts", language: "typescript", at: NOW };
    const k = recentKey("claude-code", "s1");
    store.set(k, r);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(store.get(k)).toEqual(r);
    expect(store.get("__proto__")).toBeUndefined();
    const linked = join(dir, "lien.json");
    symlinkSync(file, linked);
    expect(fileRecents(linked, () => NOW).get(k)).toBeUndefined();
    const open = join(dir, "ouvert.json");
    writeFileSync(open, JSON.stringify({ version: 1, recents: { [k]: r } }), { mode: 0o644 });
    expect(fileRecents(open, () => NOW).get(k)).toBeUndefined();
  });
});
