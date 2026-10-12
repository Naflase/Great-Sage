import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { commandLine } from "../../core/agentHooks.js";
import { BACKUP_SUFFIX, agentStatus, applyPlan, defaultAgentFiles, planConnect, planDisconnect, type Plan } from "../agentInstaller.js";

const CMD = commandLine("/Applications/Grand Sage.app/Contents/MacOS/Grand Sage", "/Applications/Grand Sage.app/Contents/Resources/app/dist/bin/grand-sage-beat.cjs", "claude-code")!;
const ORIGINAL = '{\n    "hooks": { "PreToolUse": [ { "matcher": "Bash", "hooks": [ { "type": "command", "command": "graphify hook-guard search" } ] } ] }\n}\n';
function home() {
  const h = mkdtempSync(join(tmpdir(), "sage-hooks-"));
  mkdirSync(join(h, ".claude")); mkdirSync(join(h, ".codex")); mkdirSync(join(h, "support"));
  const files = defaultAgentFiles(h, join(h, "support"));
  writeFileSync(files.claude, ORIGINAL, { mode: 0o644 });
  return { h, files };
}
const plan = (p: ReturnType<typeof planConnect>): Plan => { if (!p || "error" in p) throw new Error(String(p && "error" in p ? p.error : p)); return p; };

describe("agent installer", () => {
  it("connects with a backup and an exact diff, keeping the file mode", () => {
    const { files } = home();
    const p = plan(planConnect("claude", files, CMD));
    expect(p.diff).toContain("+ ");
    expect(p.diff).toContain("grand-sage-beat");
    applyPlan(p, files);
    expect(readFileSync(files.claude + BACKUP_SUFFIX, "utf8")).toBe(ORIGINAL);
    expect(statSync(files.claude).mode & 0o777).toBe(0o644);
    expect(agentStatus(files)).toEqual({ claude: true, codex: false });
    expect(planConnect("claude", files, CMD)).toBeNull(); // already connected
  });
  it("disconnecting an untouched file restores the original bytes", () => {
    const { files } = home();
    applyPlan(plan(planConnect("claude", files, CMD)), files);
    const d = plan(planDisconnect("claude", files));
    expect(d.restore).toBe(true);
    applyPlan(d, files);
    expect(readFileSync(files.claude, "utf8")).toBe(ORIGINAL);
    expect(existsSync(files.claude + BACKUP_SUFFIX)).toBe(false);
  });
  it("after a user edit, removes only our entries", () => {
    const { files } = home();
    applyPlan(plan(planConnect("claude", files, CMD)), files);
    const edited = JSON.parse(readFileSync(files.claude, "utf8"));
    edited.theme = "dark";
    writeFileSync(files.claude, JSON.stringify(edited, null, 2));
    const d = plan(planDisconnect("claude", files));
    expect(d.restore).toBe(false);
    applyPlan(d, files);
    const j = JSON.parse(readFileSync(files.claude, "utf8"));
    expect(j.theme).toBe("dark");
    expect(j.hooks.PreToolUse[0].hooks[0].command).toBe("graphify hook-guard search");
    expect(JSON.stringify(j)).not.toContain("grand-sage-beat");
  });
  it("backup removed by the user: removes only our entries, never deletes the file", () => {
    const { files } = home();
    applyPlan(plan(planConnect("claude", files, CMD)), files);
    rmSync(files.claude + BACKUP_SUFFIX);
    const d = plan(planDisconnect("claude", files));
    expect(d.restore).toBe(false);
    applyPlan(d, files);
    expect(existsSync(files.claude)).toBe(true);
    const j = JSON.parse(readFileSync(files.claude, "utf8"));
    expect(j.hooks.PreToolUse[0].hooks[0].command).toBe("graphify hook-guard search");
    expect(JSON.stringify(j)).not.toContain("grand-sage-beat");
  });
  it("aborts when the file changed after the diff was shown", () => {
    const { files } = home();
    const p = plan(planConnect("claude", files, CMD));
    writeFileSync(files.claude, '{"model":"x"}');
    expect(() => applyPlan(p, files)).toThrow("change");
    expect(readFileSync(files.claude, "utf8")).toBe('{"model":"x"}');
  });
  it("refuses a symlinked file and writes nothing", () => {
    const { h, files } = home();
    const real = join(h, "dotfiles-settings.json");
    writeFileSync(real, ORIGINAL);
    const files2 = { ...files, claude: join(h, ".claude", "lien.json") };
    symlinkSync(real, files2.claude);
    expect(planConnect("claude", files2, CMD)).toEqual({ error: "lien" });
    expect(readFileSync(real, "utf8")).toBe(ORIGINAL);
  });
  it("refuses invalid JSON and a missing agent folder", () => {
    const { h, files } = home();
    writeFileSync(files.claude, "{ // commentaire\n}");
    expect(planConnect("claude", files, CMD)).toEqual({ error: "json" });
    expect(planConnect("codex", { ...files, codex: join(h, ".absent", "hooks.json") }, CMD)).toEqual({ error: "absent" });
  });
  it("creates a missing Codex hooks file with mode 0600 and deletes it on disconnect", () => {
    const { files } = home();
    applyPlan(plan(planConnect("codex", files, CMD)), files);
    expect(statSync(files.codex).mode & 0o777).toBe(0o600);
    applyPlan(plan(planDisconnect("codex", files)), files);
    expect(existsSync(files.codex)).toBe(false);
  });

  // Beyond the plan: carry-overs from the T10 review (size cap, first backup kept, tampered backup, state file).
  it("refuses a file over 1 MiB without reading it", () => {
    const { files } = home();
    writeFileSync(files.claude, `{"x":"${"a".repeat(1_048_576)}"}`);
    expect(planConnect("claude", files, CMD)).toEqual({ error: "taille" });
  });
  it("refreshing our entries keeps the first backup, so disconnect still restores the original", () => {
    const { files } = home();
    applyPlan(plan(planConnect("claude", files, CMD)), files);
    const other = commandLine("/Applications/Grand Sage 2.app/Contents/MacOS/Grand Sage", "/Applications/Grand Sage 2.app/Contents/Resources/app/dist/bin/grand-sage-beat.cjs", "claude-code")!;
    applyPlan(plan(planConnect("claude", files, other)), files);
    expect(readFileSync(files.claude + BACKUP_SUFFIX, "utf8")).toBe(ORIGINAL);
    const d = plan(planDisconnect("claude", files));
    expect(d.restore).toBe(true);
    applyPlan(d, files);
    expect(readFileSync(files.claude, "utf8")).toBe(ORIGINAL);
  });
  it("a backup edited since the connection is never restored: only our entries go", () => {
    const { files } = home();
    applyPlan(plan(planConnect("claude", files, CMD)), files);
    writeFileSync(files.claude + BACKUP_SUFFIX, '{"stale":true}\n');
    const d = plan(planDisconnect("claude", files));
    expect(d.restore).toBe(false);
    applyPlan(d, files);
    expect(JSON.parse(readFileSync(files.claude, "utf8")).hooks.PreToolUse[0].hooks[0].command).toBe("graphify hook-guard search");
  });
  it("keeps its state file private and refuses a symlinked backup", () => {
    const { h, files } = home();
    applyPlan(plan(planConnect("claude", files, CMD)), files);
    expect(statSync(files.state).mode & 0o777).toBe(0o600);
    rmSync(files.claude + BACKUP_SUFFIX);
    const decoy = join(h, "decoy.json");
    writeFileSync(decoy, '{"decoy":true}\n');
    symlinkSync(decoy, files.claude + BACKUP_SUFFIX);
    const d = plan(planDisconnect("claude", files));
    expect(d.restore).toBe(false);
    applyPlan(d, files);
    expect(readFileSync(files.claude, "utf8")).not.toContain("decoy");
  });
  it("reports a missing agent folder as not installed", () => {
    const { h } = home();
    const files = defaultAgentFiles(join(h, "nobody"), join(h, "support"));
    expect(agentStatus(files)).toEqual({ claude: null, codex: null });
  });
});
