import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { commandLine } from "../../core/agentHooks.js";
import type { Beat } from "../../core/beats.js";
import { agentStatus, applyPlan, backupPath, defaultAgentFiles, makeIngestGate, planConnect, planDisconnect, type Plan } from "../agentInstaller.js";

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
  it("refuses a plan whose file is not the one of its kind and writes nothing", () => {
    const { files } = home();
    const p = plan(planConnect("claude", files, CMD));
    const before = readFileSync(files.claude, "utf8");
    const other = join(dirname(files.claude), "elsewhere.json");
    expect(() => applyPlan({ ...p, file: other }, files)).toThrow("change");
    expect(existsSync(other)).toBe(false);
    expect(readFileSync(files.claude, "utf8")).toBe(before);
  });
  it("connects with a backup and an exact diff, keeping the file mode", () => {
    const { files } = home();
    const p = plan(planConnect("claude", files, CMD));
    expect(p.diff).toContain("+ ");
    expect(p.diff).toContain("grand-sage-beat");
    applyPlan(p, files);
    expect(readFileSync(backupPath(files, "claude"), "utf8")).toBe(ORIGINAL);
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
    expect(existsSync(backupPath(files, "claude"))).toBe(false);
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
    rmSync(backupPath(files, "claude"));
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
    expect(readFileSync(backupPath(files, "claude"), "utf8")).toBe(ORIGINAL);
    const d = plan(planDisconnect("claude", files));
    expect(d.restore).toBe(true);
    applyPlan(d, files);
    expect(readFileSync(files.claude, "utf8")).toBe(ORIGINAL);
  });
  it("a backup edited since the connection is never restored: only our entries go", () => {
    const { files } = home();
    applyPlan(plan(planConnect("claude", files, CMD)), files);
    writeFileSync(backupPath(files, "claude"), '{"stale":true}\n');
    const d = plan(planDisconnect("claude", files));
    expect(d.restore).toBe(false);
    applyPlan(d, files);
    expect(JSON.parse(readFileSync(files.claude, "utf8")).hooks.PreToolUse[0].hooks[0].command).toBe("graphify hook-guard search");
  });
  it("keeps its state file private and refuses a symlinked backup", () => {
    const { h, files } = home();
    applyPlan(plan(planConnect("claude", files, CMD)), files);
    expect(statSync(files.state).mode & 0o777).toBe(0o600);
    rmSync(backupPath(files, "claude"));
    const decoy = join(h, "decoy.json");
    writeFileSync(decoy, '{"decoy":true}\n');
    symlinkSync(decoy, backupPath(files, "claude"));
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

  // Fix round 1 (reviews of 91b9de4)
  const CMD2 = commandLine("/Applications/Grand Sage 2.app/Contents/MacOS/Grand Sage", "/Applications/Grand Sage 2.app/Contents/Resources/app/dist/bin/grand-sage-beat.cjs", "claude-code")!;
  const leftovers = (dir: string) => readdirSync(dir).filter((n) => n.includes(".grand-sage-") && n.endsWith(".tmp"));

  it("follows a linked agent folder (stow) and writes into the real folder", () => {
    const { h, files } = home();
    const real = join(h, "dotfiles", "codex");
    mkdirSync(real, { recursive: true });
    rmSync(join(h, ".codex"), { recursive: true });
    symlinkSync(real, join(h, ".codex"));
    applyPlan(plan(planConnect("codex", files, CMD)), files);
    expect(readFileSync(join(real, "hooks.json"), "utf8")).toContain("grand-sage-beat");
  });
  it("refuses an agent folder writable by group or others and writes nothing", () => {
    const { h, files } = home();
    chmodSync(join(h, ".claude"), 0o777);
    expect(planConnect("claude", files, CMD)).toEqual({ error: "lecture" });
    expect(agentStatus(files).claude).toEqual({ error: "lecture" });
    expect(readFileSync(files.claude, "utf8")).toBe(ORIGINAL);
    expect(existsSync(backupPath(files, "claude"))).toBe(false);
  });
  it("keeps backups in the app support folder, private, never next to the dotfile", () => {
    const { h, files } = home();
    applyPlan(plan(planConnect("claude", files, CMD)), files);
    expect(backupPath(files, "claude").startsWith(join(h, "support"))).toBe(true);
    expect(statSync(backupPath(files, "claude")).mode & 0o777).toBe(0o600);
    expect(readdirSync(join(h, ".claude"))).toEqual(["settings.json"]);
  });
  it("connect, user edit, reconnect with a new path, disconnect: the edit stays, the first backup is never overwritten", () => {
    const { files } = home();
    applyPlan(plan(planConnect("claude", files, CMD)), files);
    const edited = JSON.parse(readFileSync(files.claude, "utf8"));
    edited.theme = "dark";
    writeFileSync(files.claude, JSON.stringify(edited, null, 2));
    applyPlan(plan(planConnect("claude", files, CMD2)), files);
    expect(readFileSync(backupPath(files, "claude"), "utf8")).toBe(ORIGINAL);
    const d = plan(planDisconnect("claude", files));
    expect(d.restore).toBe(false);
    applyPlan(d, files);
    const j = JSON.parse(readFileSync(files.claude, "utf8"));
    expect(j.theme).toBe("dark");
    expect(JSON.stringify(j)).not.toContain("grand-sage-beat");
    expect(readFileSync(backupPath(files, "claude"), "utf8")).toBe(ORIGINAL); // kept: not restored
  });
  it("never restores a backup that holds our hooks", () => {
    const { files } = home();
    applyPlan(plan(planConnect("claude", files, CMD)), files);
    const ours = readFileSync(files.claude, "utf8");
    rmSync(backupPath(files, "claude"));
    // a backup that already contains our entries, with a state claiming it is the original
    writeFileSync(backupPath(files, "claude"), ours, { mode: 0o600 });
    const state = JSON.parse(readFileSync(files.state, "utf8"));
    state.ecrit.claude.sauvegarde = createHash("sha256").update(ours).digest("hex");
    writeFileSync(files.state, JSON.stringify(state), { mode: 0o600 });
    const d = plan(planDisconnect("claude", files));
    expect(d.restore).toBe(false);
    applyPlan(d, files);
    expect(readFileSync(files.claude, "utf8")).not.toContain("grand-sage-beat");
  });
  it("aborts when the file changes right before the rename, connect and disconnect alike", () => {
    const { files } = home();
    const p = plan(planConnect("claude", files, CMD));
    expect(() => applyPlan(p, files, { beforeRename: () => writeFileSync(files.claude, '{"model":"x"}') })).toThrow("change");
    expect(readFileSync(files.claude, "utf8")).toBe('{"model":"x"}');
    expect(existsSync(backupPath(files, "claude"))).toBe(false); // the backup made for this aborted write is withdrawn
    expect(leftovers(join(files.claude, ".."))).toEqual([]);
    writeFileSync(files.claude, ORIGINAL);
    applyPlan(plan(planConnect("claude", files, CMD)), files);
    const d = plan(planDisconnect("claude", files));
    expect(() => applyPlan(d, files, { beforeRename: () => writeFileSync(files.claude, '{"model":"y"}') })).toThrow("change");
    expect(readFileSync(files.claude, "utf8")).toBe('{"model":"y"}');
    expect(existsSync(backupPath(files, "claude"))).toBe(true);
  });
  it("two apps at once: unique temp files, the late one refuses, a planted fixed-name temp is never touched", () => {
    const { files } = home();
    const planted = `${files.claude}.grand-sage-tmp`;
    writeFileSync(planted, "someone else's");
    const a = plan(planConnect("claude", files, CMD));
    const b = plan(planConnect("claude", files, CMD2));
    expect(() => applyPlan(a, files, { beforeRename: () => { applyPlan(b, files); } })).toThrow("change");
    expect(readFileSync(files.claude, "utf8")).toContain("Grand Sage 2.app");
    expect(readFileSync(planted, "utf8")).toBe("someone else's");
    expect(leftovers(join(files.claude, ".."))).toEqual([]);
  });
  it("a state that cannot be written: a structured answer and a truthful status", () => {
    const { files } = home();
    mkdirSync(files.state);
    const r = applyPlan(plan(planConnect("claude", files, CMD)), files);
    expect(r).toEqual({ hooks: true, etat: "a-reecrire" });
    expect(agentStatus(files).claude).toBe(true);
    // a missing state never destroys the existing backup nor restores it
    const d = plan(planDisconnect("claude", files));
    expect(d.restore).toBe(false);
    expect(applyPlan(d, files)).toEqual({ hooks: false, etat: "a-reecrire" });
    expect(readFileSync(backupPath(files, "claude"), "utf8")).toBe(ORIGINAL);
    expect(agentStatus(files).claude).toBe(false);
  });
  it("a directory in place of the file is a read refusal, not a link", () => {
    const { h, files } = home();
    const files2 = { ...files, claude: join(h, ".claude", "dossier.json") };
    mkdirSync(files2.claude);
    expect(planConnect("claude", files2, CMD)).toEqual({ error: "lecture" });
    expect(agentStatus(files2).claude).toEqual({ error: "lecture" });
  });
  it("fix batch: a stale backup from an earlier connection is replaced by a new one for the new content", () => {
    const { files } = home();
    applyPlan(plan(planConnect("claude", files, CMD)), files);
    writeFileSync(files.claude, readFileSync(files.claude, "utf8").replace(/^\{/, '{"theme":"dark",'));
    applyPlan(plan(planDisconnect("claude", files)), files); // not restored: the stale backup of ORIGINAL stays
    expect(readFileSync(backupPath(files, "claude"), "utf8")).toBe(ORIGINAL);
    const NEW = '{\n  "model": "opus"\n}\n';
    writeFileSync(files.claude, NEW);
    applyPlan(plan(planConnect("claude", files, CMD)), files);
    expect(readFileSync(backupPath(files, "claude"), "utf8")).toBe(NEW);
    expect(statSync(backupPath(files, "claude")).mode & 0o777).toBe(0o600);
    const d = plan(planDisconnect("claude", files));
    expect(d.restore).toBe(true);
    applyPlan(d, files);
    expect(readFileSync(files.claude, "utf8")).toBe(NEW);
  });
  it("fix batch: never replaces a backup it did not record, nor from a text that holds our hooks", () => {
    const { files } = home();
    mkdirSync(dirname(backupPath(files, "claude")), { mode: 0o700 });
    writeFileSync(backupPath(files, "claude"), '{"foreign":true}\n', { mode: 0o600 });
    applyPlan(plan(planConnect("claude", files, CMD)), files);
    expect(readFileSync(backupPath(files, "claude"), "utf8")).toBe('{"foreign":true}\n');
    const second = home();
    applyPlan(plan(planConnect("claude", second.files, CMD)), second.files);
    const ours = readFileSync(second.files.claude, "utf8");
    const state = JSON.parse(readFileSync(second.files.state, "utf8"));
    delete state.ecrit.claude; // our entries in the file, but not recorded as our write
    writeFileSync(second.files.state, JSON.stringify(state), { mode: 0o600 });
    writeFileSync(second.files.claude, ours.replace(/^\{/, '{"theme":"dark",'));
    applyPlan(plan(planConnect("claude", second.files, CMD2)), second.files);
    expect(readFileSync(backupPath(second.files, "claude"), "utf8")).toBe(ORIGINAL);
  });
  it("fix batch: a support folder writable by others gets no backup and no state", () => {
    const { h, files } = home();
    chmodSync(join(h, "support"), 0o777);
    try {
      const r = applyPlan(plan(planConnect("claude", files, CMD)), files);
      expect(r).toEqual({ hooks: true, etat: "a-reecrire" });
      expect(existsSync(backupPath(files, "claude"))).toBe(false);
      expect(existsSync(files.state)).toBe(false);
    } finally { chmodSync(join(h, "support"), 0o700); }
  });
  it("final fix batch: an aborted reconnect never deletes the older backup", () => {
    const { files } = home();
    applyPlan(plan(planConnect("claude", files, CMD)), files); // backup A = ORIGINAL
    writeFileSync(files.claude, readFileSync(files.claude, "utf8").replace(/^\{/, '{"theme":"dark",'));
    applyPlan(plan(planDisconnect("claude", files)), files); // edited: not restored, backup A stays
    expect(readFileSync(backupPath(files, "claude"), "utf8")).toBe(ORIGINAL);
    const B = '{\n  "model": "opus"\n}\n';
    writeFileSync(files.claude, B);
    const p = plan(planConnect("claude", files, CMD));
    expect(() => applyPlan(p, files, { beforeRename: () => writeFileSync(files.claude, '{"model":"x"}') })).toThrow("change");
    expect(readFileSync(backupPath(files, "claude"), "utf8")).toBe(ORIGINAL); // A is still there, intact
    expect(readdirSync(dirname(backupPath(files, "claude")))).toEqual(["claude.grand-sage-backup"]); // no temp left behind
    // and the state still records A: a later, complete reconnect replaces it for the new content
    writeFileSync(files.claude, B);
    applyPlan(plan(planConnect("claude", files, CMD)), files);
    expect(readFileSync(backupPath(files, "claude"), "utf8")).toBe(B);
  });
  it("final fix batch: a first backup is only put in place once the last check passed", () => {
    const { files } = home();
    let seen: boolean | null = null;
    const p = plan(planConnect("claude", files, CMD));
    expect(() => applyPlan(p, files, { beforeRename: () => { seen = existsSync(backupPath(files, "claude")); writeFileSync(files.claude, "{}"); } })).toThrow("change");
    expect(seen).toBe(false);
    expect(existsSync(backupPath(files, "claude"))).toBe(false);
  });
  it("final fix batch: after Disconnect, the app drops that agent's beats within seconds (ingestion revoked)", () => {
    const { h, files } = home();
    let now = 1_000;
    const gate = makeIngestGate(files, () => now, 3_000);
    const beat = (editor: string, acteur?: "agent"): Beat => ({ time: 1, project: "/p", file: "a.ts", language: "typescript", branch: null, isWrite: true, editor, ...(acteur ? { acteur } : {}) });
    const all = [beat("claude-code", "agent"), beat("codex", "agent"), beat("aider", "agent"), beat("vscode"), beat("fichiers")];
    expect(gate(all).map((b) => b.editor)).toEqual(["aider", "vscode", "fichiers"]); // neither connected (Codex: no file)
    applyPlan(plan(planConnect("claude", files, CMD)), files);
    now += 3_000;
    expect(gate(all).map((b) => b.editor)).toEqual(["claude-code", "aider", "vscode", "fichiers"]);
    applyPlan(plan(planDisconnect("claude", files)), files);
    now += 1_000;
    expect(gate(all).map((b) => b.editor)).toContain("claude-code"); // cached a few seconds
    now += 2_000;
    expect(gate(all).map((b) => b.editor)).toEqual(["aider", "vscode", "fichiers"]);
    // a configuration the app cannot read (a link: wired by hand) is not a disconnection
    const files2 = { ...files, claude: join(h, ".claude", "lien.json") };
    symlinkSync(files.claude, files2.claude);
    applyPlan(plan(planConnect("claude", files, CMD)), files);
    expect(makeIngestGate(files2, () => 0)(all).map((b) => b.editor)).toContain("claude-code");
  });
  it("a symlinked file is reported as a link by the status too", () => {
    const { h, files } = home();
    const files2 = { ...files, claude: join(h, ".claude", "lien.json") };
    symlinkSync(files.claude, files2.claude);
    expect(agentStatus(files2).claude).toEqual({ error: "lien" });
  });
});
