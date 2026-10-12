import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, expect } from "vitest";
import { addOurHooks, commandLine } from "../core/agentHooks.js";
import { fakeEnv, it, readDataFile } from "./resources.js";

const APP = join(import.meta.dirname, "..");
const CLI = join(APP, "dist", "bin", "grand-sage-beat.cjs");
// The Electron binary of node_modules, run as Node exactly like the hook line from commandLine (never vitest's own Node).
const ELECTRON = createRequire(import.meta.url)("electron") as string;

// Build first; close the real app before running (single instance). Windows stay hidden (SAGE_E2E_QUIET from fakeEnv).
describe.skipIf(!process.env.RUN_E2E)("agent beats (fake mode)", () => {
  it("counts a Claude Code hook as agent time, ignores home, keeps no content, prints nothing", async ({ resources }) => {
    const dir = resources.tempDir("sage-agents-");
    const home = join(dir, "home");
    const support = join(home, "Library", "Application Support", "Grand Sage");
    mkdirSync(support, { recursive: true, mode: 0o700 });
    const tokenFile = join(support, "battements.json");
    const projet = `/tmp/sage-e2e-agents-${process.pid}`; // neutral path: a random temp name could look like a secret
    mkdirSync(join(projet, "src"), { recursive: true });
    spawnSync("git", ["init", "-q", projet]); // a real repository: the command asks git whether the file is ignored (fail-closed)
    // Claude Code connected in this home: a Disconnect (no hooks of ours in its settings) revokes the beats
    mkdirSync(join(home, ".claude"), { recursive: true });
    const hooks = addOurHooks("claude", null, commandLine(ELECTRON, CLI, "claude-code")!);
    if (!hooks.ok) throw new Error(hooks.reason);
    writeFileSync(join(home, ".claude", "settings.json"), hooks.text);
    try {
      const app = await resources.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`],
        env: fakeEnv(dir, { SAGE_BEATS: "1", SAGE_BEAT_TOKEN_FILE: tokenFile, SAGE_AGENTS_HOME: home, SAGE_DEMO: "" }) });
      await expect.poll(() => existsSync(tokenFile) && JSON.parse(readFileSync(tokenFile, "utf8")).port > 0, { timeout: 20_000, interval: 50 }).toBe(true);
      const run = (payload: object) => spawnSync(ELECTRON, [CLI, "--agent", "claude-code", "--marque", "grand-sage"],
        { input: JSON.stringify(payload), env: { ...process.env, HOME: home, ELECTRON_RUN_AS_NODE: "1", NODE_NO_WARNINGS: "1" }, encoding: "utf8", timeout: 10_000 });
      const edit = run({ session_id: "s1", cwd: projet, hook_event_name: "PostToolUse", tool_name: "Edit",
        tool_input: { file_path: join(projet, "src", "a.ts"), old_string: "SECRET-PROMPT", new_string: "x" }, prompt: "SECRET-PROMPT" });
      expect([edit.status, edit.stdout, edit.stderr]).toEqual([0, "", ""]);
      const outside = run({ session_id: "s1", cwd: home, hook_event_name: "PostToolUse", tool_name: "Write", tool_input: { file_path: join(home, "notes.ts") } });
      expect([outside.status, outside.stdout, outside.stderr]).toEqual([0, "", ""]);
      const stop = run({ session_id: "s1", cwd: projet, hook_event_name: "Stop", stop_hook_active: false });
      expect([stop.status, stop.stdout, stop.stderr]).toEqual([0, "", ""]);
      await resources.close(app);
      const saved = JSON.parse(readDataFile(join(dir, "travail.json"))) as { battements: Array<Record<string, unknown>> };
      // the Stop beat comes seconds after the edit on the same file: throttled (2 min), as a VS Code look would be
      expect(saved.battements.filter((b) => b.acteur === "agent").map((b) => [b.editor, b.project, b.file, b.isWrite]))
        .toEqual([["claude-code", realpathSync(projet), "src/a.ts", true]]); // the command names the project by its real folder (/tmp is a link on macOS)
      expect(JSON.stringify(saved)).not.toContain("SECRET-PROMPT");
      expect(saved.battements.some((b) => b.project === home)).toBe(false);
    } finally {
      rmSync(projet, { recursive: true, force: true });
    }
  });

  it("shows « dont agents » in the Code tab of Croissance", async ({ resources }) => {
    const dir = resources.tempDir("sage-agents-ui-");
    const end = Date.now() - 3_600_000;
    const battements = Array.from({ length: 13 }, (_, i) => ({ time: end - (12 - i) * 300_000, project: "/tmp/sage-e2e-projet", file: "src/App.tsx",
      language: "typescript", branch: "main", isWrite: true, editor: "claude-code", acteur: "agent" }));
    writeFileSync(join(dir, "travail.json"), JSON.stringify({ version: 1, battements, anciens: {}, dependances: {} }));
    const app = await resources.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`],
      env: fakeEnv(dir, { SAGE_DEMO: "montre ta croissance", SAGE_PROJECT_DIR: "/tmp/sage-e2e-projet", SAGE_OBJECTIF: "100000000", SAGE_AGENTS_HOME: join(dir, "home") }) });
    const page = await app.firstWindow();
    await page.waitForSelector('#sage[data-celebration="croissance"] #code-time-list li[data-lang="typescript"]', { state: "attached", timeout: 15_000 });
    await page.click("#growth-tab-code", { timeout: 15_000 });
    await page.waitForSelector('#code-time-list li[data-lang="typescript"] .g-ca', { state: "visible", timeout: 15_000 });
    const line = await page.textContent('#code-time-list li[data-lang="typescript"] .g-ca');
    expect(line).toContain("dont agents");
    expect(line).toContain("Claude Code");
    await resources.close(app);
  });
});
