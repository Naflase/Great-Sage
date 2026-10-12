import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Beat } from "../../core/beats.js";
import { safeProject } from "../../core/beatRules.js";
import { validateBeat } from "../../core/beats.js";
import { HookRecency } from "../../core/fallbackBeats.js";
import { gitProbe, runAgentBeat } from "../agentBeatCli.js";
import { FallbackWatcher } from "../fileWatcher.js";

// One table of git repositories on the real disk: the hook command and the file watcher give the same verdict for each.
describe("protected roots: hook and watcher agree", () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "sage-roots-")));
  const home = join(base, "home");
  const table: Array<[string, boolean]> = [
    [join(home, "Library", "repo"), false], [join(home, ".config", "repo"), false], [join(home, ".codex", "repo"), false],
    [join(home, ".claude", "repo"), false], [join(home, ".aws", "repo"), false], [join(home, "code", "app"), true], [join(base, "ailleurs", "app"), true],
    [join(home, "code", "secret-santa"), true], [join(home, "code", "credentials-ui"), true], // a project's NAME is judged by the protected folders only
    [join(home, "code", ".ssh-tools", "app"), true], [join(home, "code", ".ssh", "app"), false],
  ];
  for (const [root] of table) { mkdirSync(join(root, ".git"), { recursive: true }); mkdirSync(join(root, "src")); writeFileSync(join(root, "src", "a.ts"), ""); }

  const hook = async (root: string): Promise<boolean> => {
    const posts: Beat[] = [];
    const payload = JSON.stringify({ session_id: "s", cwd: root, hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: { file_path: join(root, "src", "a.ts") } });
    await runAgentBeat(["--agent", "claude-code"], { readStdin: async () => payload, readToken: async () => ({ port: 4321, jeton: "a".repeat(64) }),
      post: async (_u, _t, body) => { posts.push(...(JSON.parse(body) as { battements: Beat[] }).battements); return 200; },
      probe: gitProbe, home, now: () => 1_790_000_000_000, recents: { get: () => undefined, set: () => {} },
      ignored: () => false, connected: () => true, paused: () => false, deadlineAt: Number.MAX_SAFE_INTEGER });
    return posts.length === 1;
  };
  const watcher = (root: string): boolean => {
    const dirs: string[] = [];
    const w = new FallbackWatcher({ watch: (dir) => { dirs.push(dir); return { close() {} }; }, now: () => 1, sink: () => {}, recency: new HookRecency(),
      paused: () => false, home, ignored: () => false });
    w.set([root]);
    w.close();
    return dirs.length === 1;
  };
  // VS Code: the extension's beats are judged by validateBeat (safeProject) on the server.
  const vscode = (root: string): boolean => safeProject(root)
    && validateBeat({ time: 1_790_000_000_000, project: root, file: "src/a.ts", language: "typescript", branch: null, isWrite: true, editor: "vscode" }, 1_790_000_000_000) !== null;
  it.each(table)("%s -> %s", async (root, ok) => {
    expect(await hook(root)).toBe(ok);
    expect(watcher(root)).toBe(ok);
    if (!root.includes(`${home}/`) || root.includes("/code/")) expect(vscode(root)).toBe(ok); // home's own protected folders are an app rule only
  });
});
