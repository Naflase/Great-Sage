import { spawn as nodeSpawn, spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { type Spawn, CODEX_ENV_ALLOW, CODEX_SUMMARY_SCHEMA, MAX_LINE_BYTES, codexArgs, codexEnv, runCodexTask, scrubPaths } from "../codex.js";
import type { BrainEvent } from "../events.js";
import { type Preflight, SHUTDOWN, codexProfileArgs } from "../codexProfile.js";
import { DEFAULTS, ROOT } from "../settings.js";
import type { RunTaskOptions } from "../task.js";
import { t } from "../../core/i18n.js";

const P = "/Users/me/projet";
const FIXTURES = join(__dirname, "fixtures");
const fixture = (name: string) => readFileSync(join(FIXTURES, name), "utf8");

function options(over: Partial<RunTaskOptions> = {}, events: BrainEvent[] = []): RunTaskOptions {
  return {
    command: "analyse ce projet",
    settings: { ...DEFAULTS, projectDir: P },
    confirmer: async () => true,
    onEvent: (e) => events.push(e),
    ...over,
  };
}

class FakeChild extends EventEmitter {
  stdout = new PassThrough();
  stdin = null;
  stderr = null;
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;
  kills: string[] = [];
  pid?: number;
  /** When false, SIGINT/SIGTERM are ignored (the process only dies on SIGKILL). */
  obeysTerm = true;
  kill(signal: NodeJS.Signals = "SIGTERM") {
    this.kills.push(signal);
    if (signal === "SIGKILL" || this.obeysTerm) this.exit(null, signal);
    return true;
  }
  exit(code: number | null, signal: NodeJS.Signals | null = null) {
    if (this.exitCode !== null || this.signalCode !== null) return;
    this.exitCode = code;
    this.signalCode = signal;
    this.stdout.end();
    setImmediate(() => { this.emit("exit", code, signal); this.emit("close", code, signal); });
  }
  /** Writes the JSONL then exits with `code`. */
  play(text: string, code = 0) {
    this.stdout.write(text);
    setImmediate(() => this.exit(code));
  }
}

function fakeSpawn() {
  const calls: { cmd: string; args: string[]; opts: Record<string, unknown>; schemaExisted: boolean }[] = [];
  const child = new FakeChild();
  const spawn = ((cmd: string, args: string[], opts: Record<string, unknown>) => {
    const i = args.indexOf("--output-schema");
    calls.push({ cmd, args, opts, schemaExisted: i >= 0 && existsSync(args[i + 1]) });
    return child;
  }) as unknown as Spawn;
  return { spawn, calls, child };
}

const PROFILE = { name: "sage_00112233445566ff", mcpServers: ["node_repl"], hidden: [`${P}/data`] };
const CODEX_BIN = "/opt/homebrew/bin/codex";
const REAL_P = "/Volumes/real/projet";
const okPreflight: Preflight = async () => ({ ok: true, codex: CODEX_BIN, profile: PROFILE, projectDir: REAL_P });
const tick = () => new Promise((r) => setImmediate(r));

const terminals = (events: BrainEvent[]) => events.filter((e) => e.type === "done" || e.type === "failed" || e.type === "stopped");

async function run(play: (child: FakeChild) => void, over: Partial<RunTaskOptions> = {}) {
  const events: BrainEvent[] = [];
  const f = fakeSpawn();
  const handle = runCodexTask(options(over, events), f.spawn, okPreflight);
  play(f.child);
  const outcome = await handle.done;
  return { events, outcome, ...f, handle };
}

describe("codexArgs", () => {
  it("always the sage permission profile, never -s (it would replace the profile)", () => {
    const args = codexArgs(options(), "/tmp/x/schema.json", PROFILE);
    const profile = codexProfileArgs(PROFILE);
    expect(args[3]).toBe("--ignore-rules"); // no `.rules` file may approve a command
    expect(args.slice(4, 4 + profile.length)).toEqual(profile);
    expect(args).toContain(`default_permissions="${PROFILE.name}"`);
    expect(args).toContain(`permissions.${PROFILE.name}.filesystem={":minimal"="read",":workspace_roots"="read","/private/tmp"="none","/private/var/tmp"="none","${P}/data"="none"}`);
    expect(args).toContain(`permissions.${PROFILE.name}.network={enabled=false}`);
    expect(args).toContain('approval_policy="never"');
    expect(args).toContain("mcp_servers.node_repl.enabled=false");
    expect(args.some((a) => a === "-s" || a.startsWith("--sandbox") || a.includes("sandbox_mode"))).toBe(false);
    for (const bad of ["--dangerously-bypass-approvals-and-sandbox", "--approve-for-me", "danger-full-access", "workspace-write", "--full-auto", "read-only"]) {
      expect(args.slice(0, -1).some((a) => a.includes(bad))).toBe(false);
    }
  });

  it("the profile even with a demand naming the dangerous flags", () => {
    const args = codexArgs(options({ command: "--dangerously-bypass-approvals-and-sandbox -s danger-full-access" }), "/s.json", { name: PROFILE.name, mcpServers: [], hidden: [] });
    expect(args.slice(0, -1).some((a) => a.includes("danger") || a === "-s")).toBe(false);
    expect(args).toContain(`default_permissions="${PROFILE.name}"`);
    expect(args.at(-1)!.endsWith("--dangerously-bypass-approvals-and-sandbox -s danger-full-access")).toBe(true);
  });

  it("uses the exact argument list of the plan", () => {
    const args = codexArgs(options(), "/tmp/x/schema.json", PROFILE);
    expect(args.slice(0, -1)).toEqual(["exec", "--json", "--skip-git-repo-check", "--ignore-rules", ...codexProfileArgs(PROFILE), "--ephemeral",
      "--output-schema", "/tmp/x/schema.json", "-C", P]);
  });

  it("arguments are an array: a hostile demand stays one intact argument", () => {
    const demand = "; rm -rf ~ $(x)";
    const args = codexArgs(options({ command: demand }), "/s.json", { name: PROFILE.name, mcpServers: [], hidden: [] });
    expect(args).toHaveLength(10 + codexProfileArgs({ name: PROFILE.name, mcpServers: [], hidden: [] }).length);
    const prompt = args.at(-1)!;
    expect(prompt.endsWith(demand)).toBe(true);
    expect(args.filter((a) => a.includes("rm -rf"))).toHaveLength(1);
  });

  it("prompt = the Sage instructions for analyse, then the demand", () => {
    const prompt = codexArgs(options(), "/s.json", { name: PROFILE.name, mcpServers: [], hidden: [] }).at(-1)!;
    expect(prompt.startsWith(t("brain.prompt.role"))).toBe(true);
    expect(prompt).toContain(t("brain.prompt.analyseCodex"));
    // Claude's tool names would make Codex refuse its shell: never in the Codex prompt
    expect(prompt).not.toContain(t("brain.prompt.analyse"));
    expect(prompt).not.toMatch(/Read, Glob, Grep/);
    expect(prompt).not.toContain(t("brain.prompt.execution"));
    expect(prompt.endsWith("analyse ce projet")).toBe(true);
  });
});

describe("Codex analyse instructions", () => {
  it("allow read-only shell commands in the project and say writing is impossible, in French and English", async () => {
    const { setLanguage } = await import("../../core/i18n.js");
    for (const [lang, allowed, noWrite] of [["fr", "autorisées", "Écrire est impossible"], ["en", "allowed", "Writing is impossible"]] as const) {
      setLanguage(lang);
      try {
        const line = t("brain.prompt.analyseCodex");
        for (const cmd of ["cat", "ls", "grep", "find", "sed -n", "head"]) expect(line).toContain(cmd);
        expect(line).toContain(allowed);
        expect(line).toContain(noWrite);
        expect(line).not.toMatch(/Read|Glob|Grep/);
        expect(codexArgs(options(), "/s.json", PROFILE).at(-1)).toContain(line);
      } finally { setLanguage("fr"); }
    }
  });

  it("Claude keeps its own analyse line", async () => {
    const { sageInstructions } = await import("../prompt.js");
    expect(sageInstructions("analyse")).toContain(t("brain.prompt.analyse"));
    expect(sageInstructions("analyse")).not.toContain(t("brain.prompt.analyseCodex"));
  });
});

describe("CODEX_SUMMARY_SCHEMA", () => {
  it("is strict: every property is required, no notions", () => {
    const check = (s: Record<string, unknown>) => {
      if (s.type === "object") {
        const props = Object.keys(s.properties as object);
        expect([...(s.required as string[])].sort()).toEqual([...props].sort());
        expect(s.additionalProperties).toBe(false);
        for (const p of Object.values(s.properties as Record<string, Record<string, unknown>>)) check(p);
      }
    };
    check(CODEX_SUMMARY_SCHEMA as Record<string, unknown>);
    expect(Object.keys(CODEX_SUMMARY_SCHEMA.properties)).not.toContain("notions");
  });
});

describe("runCodexTask", () => {
  it("spawns codex without a shell, stdin closed", async () => {
    const r = await run((c) => c.play(fixture("codex-exec-summary.jsonl")));
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0].cmd).toBe(CODEX_BIN); // the absolute path the preflight resolved
    expect(r.calls[0].opts.detached).toBe(true);
    expect(r.calls[0].opts.shell).toBeFalsy();
    expect((r.calls[0].opts.stdio as unknown[])[0]).toBe("ignore");
  });

  it("spawns codex with the allow-listed environment only", async () => {
    const saved = { ...process.env };
    process.env.ANTHROPIC_API_KEY = "sk-ant-secret";
    process.env.GH_TOKEN = "ghp_secret";
    try {
      const r = await run((c) => c.play(fixture("codex-exec-summary.jsonl")));
      const env = r.calls[0].opts.env as Record<string, string>;
      expect(env).toEqual(codexEnv(process.env));
      expect(env.ANTHROPIC_API_KEY).toBeUndefined();
      expect(env.GH_TOKEN).toBeUndefined();
      expect(env.HOME).toBe(process.env.HOME);
    } finally {
      process.env = saved;
    }
  });

  it("writes the schema in a unique temp dir and removes it at the end", async () => {
    const r = await run((c) => c.play(fixture("codex-exec-summary.jsonl")));
    const file = r.calls[0].args[r.calls[0].args.indexOf("--output-schema") + 1];
    expect(r.calls[0].schemaExisted).toBe(true);
    expect(resolve(file).startsWith(resolve(tmpdir()))).toBe(true);
    expect(existsSync(file)).toBe(false);
    const r2 = await run((c) => c.play(fixture("codex-exec-summary.jsonl")));
    expect(r2.calls[0].args[r2.calls[0].args.indexOf("--output-schema") + 1]).not.toBe(file);
  });

  it("emits mode analyse first", async () => {
    const r = await run((c) => c.play(fixture("codex-exec-summary.jsonl")));
    expect(r.events[0]).toEqual({ type: "mode", mode: "analyse" });
  });

  it("summary fixture → done with the parsed summary (warning item is not a failure)", async () => {
    const r = await run((c) => c.play(fixture("codex-exec-summary.jsonl")));
    expect(r.outcome).toEqual({ type: "done", mode: "analyse",
      summary: { status: "success", jp: "成功", fr: "Succès", chips: [], apprentissages: { faits: [], projet: null, lecon: null } },
      estimatedCostUsd: 0 });
    expect(terminals(r.events)).toEqual([r.outcome]);
    expect(r.events.at(-1)).toBe(r.outcome);
  });

  it("tools and done: commands become tool events, a failed command does not end the turn", async () => {
    const r = await run((c) => c.play(fixture("codex-exec.jsonl")));
    const tools = r.events.filter((e) => e.type === "tool");
    expect(tools).toEqual([
      { type: "tool", tool: "Bash", detail: "Bash rg --files" },
      { type: "tool", tool: "Bash", detail: "Bash ls -la" },
    ]);
    expect(r.outcome.type).toBe("done");
    if (r.outcome.type === "done") expect(["success", "failure"]).toContain(r.outcome.summary.status);
    // no command output in any event
    expect(JSON.stringify(r.events)).not.toContain("drwx");
    expect(r.events.findIndex((e) => e.type === "tool")).toBeGreaterThan(0);
    expect(r.events.at(-1)).toBe(r.outcome);
  });

  it("turn.failed → one failed, non-retryable, without the raw message", async () => {
    const jsonl = '{"type":"thread.started","thread_id":"x"}\n{"type":"turn.started"}\n'
      + '{"type":"error","message":"secret /Users/me/projet/.env"}\n{"type":"turn.failed","error":{"message":"secret /Users/me/projet/.env"}}\n';
    const r = await run((c) => c.play(jsonl, 1));
    expect(r.outcome).toEqual({ type: "failed", reason: t("brain.provider.codexFailed"), retryable: false });
    expect(terminals(r.events)).toHaveLength(1);
    expect(JSON.stringify(r.events)).not.toContain("secret");
  });

  it("only one terminal event: truncated JSONL", async () => {
    const lines = fixture("codex-exec.jsonl").split("\n");
    const r = await run((c) => c.play(lines.slice(0, 6).join("\n") + '\n{"type":"item.comp', 0));
    expect(r.outcome).toMatchObject({ type: "failed", retryable: false });
    expect(terminals(r.events)).toHaveLength(1);
  });

  it("only one terminal event: unreadable line", async () => {
    const r = await run((c) => c.play("not json at all\n" + fixture("codex-exec-summary.jsonl"), 0));
    expect(r.outcome).toMatchObject({ type: "failed", retryable: false });
    expect(terminals(r.events)).toHaveLength(1);
  });

  it("only one terminal event: exit code ≠ 0 after turn.completed", async () => {
    const r = await run((c) => c.play(fixture("codex-exec-summary.jsonl"), 2));
    expect(r.outcome).toMatchObject({ type: "failed", retryable: false });
    expect(terminals(r.events)).toHaveLength(1);
  });

  it("exit 0 without turn.completed → failed", async () => {
    const r = await run((c) => c.play('{"type":"thread.started","thread_id":"x"}\n{"type":"turn.started"}\n', 0));
    expect(r.outcome).toMatchObject({ type: "failed", retryable: false });
  });

  it("only one terminal event: process killed from outside → stopped", async () => {
    const r = await run((c) => {
      c.stdout.write('{"type":"thread.started","thread_id":"x"}\n');
      setImmediate(() => c.exit(null, "SIGKILL"));
    });
    expect(r.outcome).toEqual({ type: "stopped" });
    expect(terminals(r.events)).toHaveLength(1);
  });

  it("not installed: ENOENT → failed codexMissing, non-retryable", async () => {
    const r = await run((c) => {
      setImmediate(() => {
        c.emit("error", Object.assign(new Error("spawn codex ENOENT"), { code: "ENOENT", path: "codex" }));
        c.emit("close", -2, null);
      });
    });
    expect(r.outcome).toEqual({ type: "failed", reason: t("brain.provider.codexMissing"), retryable: false });
    expect(terminals(r.events)).toHaveLength(1);
  });

  it("exit ≠ 0 with nothing on stdout (not logged in, cannot start) → codexMissing", async () => {
    const r = await run((c) => c.play("", 1));
    expect(r.outcome).toEqual({ type: "failed", reason: t("brain.provider.codexMissing"), retryable: false });
  });

  it("other spawn error → codexFailed without the message", async () => {
    const r = await run((c) => {
      setImmediate(() => c.emit("error", Object.assign(new Error("EACCES /Users/me/bin/codex"), { code: "EACCES" })));
    });
    expect(r.outcome).toEqual({ type: "failed", reason: t("brain.provider.codexFailed"), retryable: false });
  });

  it("nothing after the terminal event, even if more lines arrive", async () => {
    const r = await run((c) => c.play(fixture("codex-exec-summary.jsonl")));
    const n = r.events.length;
    r.child.emit("close", 0, null);
    r.child.emit("error", new Error("late"));
    await new Promise((res) => setImmediate(res));
    expect(r.events).toHaveLength(n);
    expect(terminals(r.events)).toHaveLength(1);
  });

  it("stop(): SIGINT to the group (Codex ends its command sessions) → stopped", async () => {
    const events: BrainEvent[] = [];
    const f = fakeSpawn();
    const handle = runCodexTask(options({}, events), f.spawn, okPreflight);
    await tick();
    f.child.stdout.write('{"type":"thread.started","thread_id":"x"}\n');
    handle.stop();
    expect(await handle.done).toEqual({ type: "stopped" });
    expect(f.child.kills).toEqual(["SIGINT"]);
    expect(terminals(events)).toHaveLength(1);
  });

  it("stop(): SIGKILL after 2 s when SIGINT is ignored", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const events: BrainEvent[] = [];
      const f = fakeSpawn();
      f.child.obeysTerm = false;
      const handle = runCodexTask(options({}, events), f.spawn, okPreflight);
      await tick();
      handle.stop();
      expect(f.child.kills).toEqual(["SIGINT"]);
      vi.advanceTimersByTime(1999);
      expect(f.child.kills).toEqual(["SIGINT"]);
      vi.advanceTimersByTime(1);
      expect(f.child.kills).toEqual(["SIGINT", "SIGKILL"]);
      expect(await handle.done).toEqual({ type: "stopped" });
      expect(terminals(events)).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stop() lists Codex's descendants with an asynchronous ps first (the Electron loop is never blocked), then SIGINT", async () => {
    const spy = vi.spyOn(process, "kill").mockImplementation(() => true);
    try {
      const f = fakeSpawn();
      f.child.pid = 4_000_101; // never exists (macOS pids stay below 100 000); process.kill is mocked anyway
      const handle = runCodexTask(options(), f.spawn, okPreflight);
      await tick();
      handle.stop();
      expect(spy).not.toHaveBeenCalled();
      while (!spy.mock.calls.length) await tick();
      expect(spy.mock.calls[0]).toEqual([-4_000_101, "SIGINT"]);
      f.child.exit(null, "SIGINT");
      expect(await handle.done).toEqual({ type: "stopped" });
    } finally { spy.mockRestore(); }
  });

  it("after Codex's exit event its pid (and group) are never signalled again: stop, then the 2 s backstop", async () => {
    const spy = vi.spyOn(process, "kill").mockImplementation(() => true);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      // exit without close: a command still holds stdout; Codex's pid may be reused from now on
      const f = fakeSpawn();
      f.child.pid = 4_000_102;
      const handle = runCodexTask(options(), f.spawn, okPreflight);
      await tick();
      f.child.emit("exit", 0, null);
      handle.stop();
      for (let i = 0; i < 20; i++) await tick();
      expect(spy).not.toHaveBeenCalled();
      f.child.emit("close", 0, null);
      expect(await handle.done).toEqual({ type: "stopped" });

      // stopped while alive, exited before the backstop: no SIGKILL to its group
      const g = fakeSpawn();
      g.child.pid = 4_000_103;
      g.child.obeysTerm = false;
      const h2 = runCodexTask(options(), g.spawn, okPreflight);
      await tick();
      h2.stop();
      while (!spy.mock.calls.length) await tick();
      expect(spy.mock.calls).toEqual([[-4_000_103, "SIGINT"]]);
      g.child.emit("exit", 0, null);
      vi.advanceTimersByTime(2000);
      for (let i = 0; i < 20; i++) await tick();
      expect(spy.mock.calls).toEqual([[-4_000_103, "SIGINT"]]);
    } finally {
      vi.useRealTimers();
      spy.mockRestore();
    }
  });

  it("shutdown() (app quitting): Codex, its group and a command in its own session are killed before it returns", async () => {
    const tag = String(50000 + Math.floor(Math.random() * 9999));
    const alive = () => spawnSync("/usr/bin/pgrep", ["-f", `sleep ${tag}`], { encoding: "utf8" }).stdout.trim().split("\n").filter(Boolean);
    const events: BrainEvent[] = [];
    // a stand-in for codex: one command in its group, one in its own session (as unified_exec starts them)
    const spawn = ((_cmd: string, _args: string[], opts: Record<string, unknown>) =>
      nodeSpawn("/bin/sh", ["-c", `sleep ${tag}1 & /usr/bin/perl -e 'use POSIX; setsid(); exec "sleep", "${tag}2"' & wait`],
        { ...opts, cwd: realpathSync(tmpdir()) })) as unknown as Spawn;
    try {
      const handle = runCodexTask(options({}, events), spawn, okPreflight);
      while (alive().length < 2) await new Promise((r) => setTimeout(r, 20));
      handle.shutdown!();
      await new Promise((r) => setTimeout(r, 100)); // signal delivery only: no timer of the Sage is involved
      expect(alive()).toEqual([]);
      expect(await handle.done).toEqual({ type: "stopped" });
      expect(terminals(events)).toEqual([{ type: "stopped" }]);
    } finally {
      for (const pid of alive()) try { process.kill(Number(pid), "SIGKILL"); } catch { /* gone */ }
    }
  }, 10_000);

  it("shutdown() removes the schema folder and ends the task synchronously", async () => {
    const events: BrainEvent[] = [];
    const f = fakeSpawn();
    const handle = runCodexTask(options({}, events), f.spawn, okPreflight);
    await tick();
    const i = f.calls[0].args.indexOf("--output-schema");
    const schema = f.calls[0].args[i + 1];
    expect(existsSync(schema)).toBe(true);
    handle.shutdown!();
    expect(existsSync(schema)).toBe(false);
    expect(terminals(events)).toEqual([{ type: "stopped" }]);
    expect(f.child.kills).toEqual(["SIGKILL"]);
    handle.shutdown!(); // twice: nothing more
    handle.stop();
    expect(f.child.kills).toEqual(["SIGKILL"]);
  });

  it("shutdown() after a stop runs the 2 s backstop at once and cancels it", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const f = fakeSpawn();
      f.child.obeysTerm = false;
      const handle = runCodexTask(options(), f.spawn, okPreflight);
      await tick();
      handle.stop();
      expect(f.child.kills).toEqual(["SIGINT"]);
      handle.shutdown!();
      expect(f.child.kills).toEqual(["SIGINT", "SIGKILL"]);
      expect(vi.getTimerCount()).toBe(0);
      expect(await handle.done).toEqual({ type: "stopped" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("stop() after a finished run does nothing", async () => {
    const r = await run((c) => c.play(fixture("codex-exec-summary.jsonl")));
    const n = r.events.length;
    r.handle.stop();
    expect(r.child.kills).toEqual([]);
    expect(r.events).toHaveLength(n);
  });

  it("final message that is not JSON → done with the generic summary, never the Codex text", async () => {
    const jsonl = '{"type":"thread.started","thread_id":"x"}\n'
      + '{"type":"item.completed","item":{"id":"item_1","type":"agent_message","text":"Contenu de /Users/me/.ssh/config : Host x"}}\n'
      + '{"type":"turn.completed","usage":{}}\n';
    const r = await run((c) => c.play(jsonl));
    expect(r.outcome).toEqual({ type: "done", mode: "analyse",
      summary: { status: "success", jp: "告。処理が完了しました。", fr: t("brain.task.done"), chips: [] }, estimatedCostUsd: 0 });
    expect(JSON.stringify(r.events)).not.toContain(".ssh");
  });

  it("turn.completed without any agent_message → failed", async () => {
    const jsonl = '{"type":"thread.started","thread_id":"x"}\n{"type":"turn.started"}\n{"type":"turn.completed","usage":{}}\n';
    const r = await run((c) => c.play(jsonl));
    expect(r.outcome).toEqual({ type: "failed", reason: t("brain.provider.codexFailed"), retryable: false });
    expect(terminals(r.events)).toHaveLength(1);
  });

  it("a line longer than the cap without newline → process killed, one failed, temp dir removed", async () => {
    const events: BrainEvent[] = [];
    const f = fakeSpawn();
    const handle = runCodexTask(options({}, events), f.spawn, okPreflight);
    await tick();
    f.child.stdout.write('{"type":"thread.started","thread_id":"x"}\n');
    f.child.stdout.write("x".repeat(MAX_LINE_BYTES + 1));
    const outcome = await handle.done;
    expect(outcome).toEqual({ type: "failed", reason: t("brain.provider.codexFailed"), retryable: false });
    expect(f.child.kills).toEqual(["SIGINT"]);
    expect(terminals(events)).toHaveLength(1);
    expect(events.at(-1)).toBe(outcome);
    const file = f.calls[0].args[f.calls[0].args.indexOf("--output-schema") + 1];
    expect(existsSync(file)).toBe(false);
    await new Promise((res) => setImmediate(res));
    expect(events.at(-1)).toBe(outcome);
  });

  it("the cap counts across chunks", async () => {
    const events: BrainEvent[] = [];
    const f = fakeSpawn();
    const handle = runCodexTask(options({}, events), f.spawn, okPreflight);
    await tick();
    const half = "y".repeat(MAX_LINE_BYTES / 2 + 1);
    f.child.stdout.write(half);
    f.child.stdout.write(half);
    expect(await handle.done).toMatchObject({ type: "failed", retryable: false });
    expect(f.child.kills[0]).toBe("SIGINT");
  });

  it("tool details carry no absolute path", async () => {
    const jsonl = '{"type":"thread.started","thread_id":"x"}\n'
      + '{"type":"item.started","item":{"id":"item_1","type":"command_execution","command":"/bin/zsh -lc \'cat /Users/alice/.ssh/config\'","status":"in_progress"}}\n'
      + '{"type":"item.started","item":{"id":"item_2","type":"command_execution","command":"/bin/zsh -lc \'sed -n 1,5p /Users/me/projet/src/app.ts\'","status":"in_progress"}}\n'
      + '{"type":"item.completed","item":{"id":"item_3","type":"agent_message","text":"{}"}}\n'
      + '{"type":"turn.completed","usage":{}}\n';
    const r = await run((c) => c.play(jsonl));
    expect(r.events.filter((e) => e.type === "tool")).toEqual([
      { type: "tool", tool: "Bash", detail: "Bash cat …/config" },
      { type: "tool", tool: "Bash", detail: "Bash sed -n 1,5p src/app.ts" },
    ]);
  });
});

describe("runCodexTask preflight (fail closed)", () => {
  async function withPreflight(preflight: Preflight, stopEarly = false) {
    const events: BrainEvent[] = [];
    const f = fakeSpawn();
    const seen: Parameters<Preflight>[1][] = [];
    const handle = runCodexTask(options({}, events), f.spawn, (spawnFn, ctx) => { seen.push(ctx); return preflight(spawnFn, ctx); });
    if (stopEarly) handle.stop();
    const outcome = await handle.done;
    await tick();
    return { events, outcome, calls: f.calls, seen };
  }

  it("profile not verified (old Codex, home readable…) → codexUnsafe, codex exec never started", async () => {
    const r = await withPreflight(async () => ({ ok: false, reason: "unsafe" }));
    expect(r.outcome).toEqual({ type: "failed", reason: t("brain.provider.codexUnsafe"), retryable: false });
    expect(r.calls).toHaveLength(0);
    expect(terminals(r.events)).toHaveLength(1);
  });

  it("codex not found during the check → codexMissing", async () => {
    const r = await withPreflight(async () => ({ ok: false, reason: "missing" }));
    expect(r.outcome).toEqual({ type: "failed", reason: t("brain.provider.codexMissing"), retryable: false });
    expect(r.calls).toHaveLength(0);
  });

  it("other failure or a check that throws → codexFailed, never started", async () => {
    for (const p of [async () => ({ ok: false, reason: "failed" }) as const, async () => { throw new Error("boom"); }]) {
      const r = await withPreflight(p as Preflight);
      expect(r.outcome).toEqual({ type: "failed", reason: t("brain.provider.codexFailed"), retryable: false });
      expect(r.calls).toHaveLength(0);
    }
  });

  it("stop() during the check → stopped, codex exec never started", async () => {
    const events: BrainEvent[] = [];
    const f = fakeSpawn();
    let seen: Parameters<Preflight>[1] | undefined;
    let release!: () => void;
    const handle = runCodexTask(options({}, events), f.spawn, (_s, ctx) => new Promise((res) => {
      seen = ctx;
      release = () => res({ ok: true, codex: CODEX_BIN, profile: PROFILE, projectDir: REAL_P });
    }));
    await tick();
    handle.stop();
    expect(seen!.signal.aborted).toBe(true);
    expect(seen!.signal.reason).not.toBe(SHUTDOWN);
    release(); // a check that still answers ok after the stop
    expect(await handle.done).toEqual({ type: "stopped" });
    await tick();
    expect(f.calls).toHaveLength(0);
  });

  it("stop() before the check started → stopped, the check never runs", async () => {
    const r = await withPreflight(async () => ({ ok: true, codex: CODEX_BIN, profile: PROFILE, projectDir: REAL_P }), true);
    expect(r.outcome).toEqual({ type: "stopped" });
    expect(r.seen).toHaveLength(0);
    expect(r.calls).toHaveLength(0);
  });

  it("shutdown() during the check aborts it with SHUTDOWN at once (its canaries go synchronously); never started", async () => {
    const events: BrainEvent[] = [];
    const f = fakeSpawn();
    let seen: Parameters<Preflight>[1] | undefined;
    let abortedInside = false;
    const handle = runCodexTask(options({}, events), f.spawn, (_s, ctx) => new Promise((res) => {
      seen = ctx;
      ctx.signal.addEventListener("abort", () => { abortedInside = ctx.signal.reason === SHUTDOWN; res({ ok: false, reason: "failed" }); });
    }));
    await tick();
    handle.shutdown!();
    expect(abortedInside).toBe(true);
    expect(seen!.signal.reason).toBe(SHUTDOWN);
    expect(terminals(events)).toEqual([{ type: "stopped" }]);
    expect(await handle.done).toEqual({ type: "stopped" });
    await tick();
    expect(f.calls).toHaveLength(0);
  });

  it("shutdown() before the check started: the check never runs", async () => {
    let ran = false;
    const handle = runCodexTask(options(), fakeSpawn().spawn, async () => { ran = true; return { ok: false, reason: "failed" }; });
    handle.shutdown!();
    expect(await handle.done).toEqual({ type: "stopped" });
    await tick();
    expect(ran).toBe(false);
  });

  it("the check gets the project, the filtered environment and the home folder", async () => {
    const r = await withPreflight(async () => ({ ok: false, reason: "unsafe" }));
    expect(r.seen[0].projectDir).toBe(P);
    expect(r.seen[0].env).toEqual(codexEnv(process.env));
    expect(r.seen[0].home).toBe(homedir());
    expect(r.seen[0].sageDataDir).toBe(join(ROOT, "data"));
  });

  it("a project path Codex cannot isolate → its own message, never started", async () => {
    const r = await withPreflight(async () => ({ ok: false, reason: "path" }));
    expect(r.outcome).toEqual({ type: "failed", reason: t("brain.provider.codexProjectPath"), retryable: false });
    expect(t("brain.provider.codexProjectPath")).not.toBe(t("brain.provider.codexUnsafe"));
    expect(r.calls).toHaveLength(0);
  });

  it("the project path message names every refused case, cache folder included, in French and English", async () => {
    const { fr } = await import("../../core/locales/fr.js");
    const { en } = await import("../../core/locales/en.js");
    expect(fr["brain.provider.codexProjectPath"]).toMatch(/dossier personnel.*dossier temporaire.*cache/);
    expect(en["brain.provider.codexProjectPath"]).toMatch(/home folder.*temporary folder.*cache folder/);
  });

  it("the profile verified by the check is the one of codex exec, which starts in the project folder", async () => {
    const r = await run((c) => c.play(fixture("codex-exec-summary.jsonl")));
    expect(r.calls[0].args).toContain("mcp_servers.node_repl.enabled=false");
    expect(r.calls[0].args.join(" ")).toContain(`"${P}/data"="none"`);
    expect(r.calls[0].args).toContain(`default_permissions="${PROFILE.name}"`);
    // the real path the preflight checked, never the configured (maybe symlinked) one
    expect(r.calls[0].opts.cwd).toBe(REAL_P);
    expect(r.calls[0].args[r.calls[0].args.indexOf("-C") + 1]).toBe(REAL_P);
  });
});

describe("codexEnv", () => {
  const host = {
    PATH: "/usr/bin:/bin", HOME: "/Users/me", USER: "me", LOGNAME: "me", SHELL: "/bin/zsh", LANG: "fr_FR.UTF-8",
    LC_ALL: "fr_FR.UTF-8", LC_CTYPE: "UTF-8", TERM: "xterm", TMPDIR: "/tmp/me", CODEX_HOME: "/Users/me/.codex",
    ANTHROPIC_API_KEY: "a", ANTHROPIC_BASE_URL: "b", OPENAI_API_KEY: "c", GH_TOKEN: "d", GITHUB_TOKEN: "e",
    AWS_ACCESS_KEY_ID: "f", AWS_SECRET_ACCESS_KEY: "g", NPM_TOKEN: "h", DB_PASSWORD: "i", MY_SECRET: "j",
    SOME_API_KEY: "k", LC_SECRET_TOKEN: "l", ELECTRON_RUN_AS_NODE: "1", NODE_OPTIONS: "--require x",
  };

  it("passes PATH, HOME and the locale", () => {
    const env = codexEnv(host);
    expect(env.PATH!.split(":").slice(0, 2)).toEqual(["/usr/bin", "/bin"]);
    expect(env.HOME).toBe("/Users/me");
    for (const k of ["USER", "LOGNAME", "SHELL", "LANG", "LC_ALL", "LC_CTYPE", "TERM", "TMPDIR", "CODEX_HOME"]) {
      expect(env[k]).toBe(host[k as keyof typeof host]);
    }
  });

  it("drops every sensitive or unknown variable", () => {
    const env = codexEnv(host);
    for (const k of Object.keys(env)) {
      expect(k).not.toMatch(/KEY|TOKEN|SECRET|PASSWORD|^ANTHROPIC_|^OPENAI_|^GH_|^GITHUB_|^AWS_/);
    }
    expect(env.ELECTRON_RUN_AS_NODE).toBeUndefined();
    expect(env.NODE_OPTIONS).toBeUndefined();
  });

  it("the allow-list is the only source", () => {
    const env = codexEnv(host);
    for (const k of Object.keys(env)) {
      expect(CODEX_ENV_ALLOW.includes(k) || (k.startsWith("LC_") && k !== "LC_SECRET_TOKEN")).toBe(true);
    }
    for (const k of CODEX_ENV_ALLOW) expect(k).not.toMatch(/KEY|TOKEN|SECRET|PASSWORD/);
  });

  it("omits absent variables and keeps a PATH that finds codex", () => {
    const env = codexEnv({ HOME: "/Users/me" });
    expect(Object.keys(env).sort()).toEqual(["HOME", "PATH"]);
    expect(env.PATH).toContain("/opt/homebrew/bin");
  });

  it("drops relative PATH entries: the project must not choose codex or node", () => {
    const env = codexEnv({ HOME: "/Users/me", PATH: "node_modules/.bin:./bin:/usr/bin::.:/bin" });
    expect(env.PATH!.split(":").every((d) => d.startsWith("/"))).toBe(true);
    expect(env.PATH!.split(":").slice(0, 2)).toEqual(["/usr/bin", "/bin"]);
  });
});

describe("scrubPaths", () => {
  it("makes paths inside the project relative", () => {
    expect(scrubPaths("cat /Users/me/projet/src/a.ts", P)).toBe("cat src/a.ts");
    expect(scrubPaths("ls /Users/me/projet", P)).toBe("ls .");
    expect(scrubPaths("rg foo '/Users/me/projet/lib/x y'", P)).toBe("rg foo 'lib/x y'");
  });

  it("hides paths outside the project behind …/<basename>", () => {
    expect(scrubPaths("cat /Users/alice/.ssh/config", P)).toBe("cat …/config");
    expect(scrubPaths("cat /Users/me/projet/../secret.txt", P)).toBe("cat …/secret.txt");
    expect(scrubPaths("cat /Users/me/projet-other/a.ts", P)).toBe("cat …/a.ts");
    expect(scrubPaths("diff /etc/hosts --file=/var/db/x.db", P)).toBe("diff …/hosts --file=…/x.db");
  });

  it("hides home-relative paths", () => {
    expect(scrubPaths("cat ~/.ssh/id_rsa", P)).toBe("cat …/id_rsa");
    expect(scrubPaths('cat "~/Documents/notes.md"', P)).toBe('cat "…/notes.md"');
  });

  it("leaves a command without path unchanged", () => {
    expect(scrubPaths("rg --files", P)).toBe("rg --files");
    expect(scrubPaths("ls -la src", P)).toBe("ls -la src");
    expect(scrubPaths("echo a/b", P)).toBe("echo a/b");
    expect(scrubPaths("sed -n 1,5p src/app.ts", P)).toBe("sed -n 1,5p src/app.ts");
    expect(scrubPaths("sed 's/a/b/' x", P)).toBe("sed 's/a/b/' x");
  });

  it("hides a relative path that leaves the project", () => {
    expect(scrubPaths("cat ../../etc/passwd", P)).toBe("cat …/passwd");
  });

  it("hides a path inside a sed expression", () => {
    const out = scrubPaths("sed 's#/etc/passwd#x#' f", P);
    expect(out).not.toContain("/etc");
    expect(out).toContain("…/passwd");
  });

  it("hides a file:// URL", () => {
    const out = scrubPaths("cat file:///etc/passwd", P);
    expect(out).not.toContain("/etc");
    expect(out).toContain("…/passwd");
  });

  it("hides another user's home", () => {
    const out = scrubPaths("cat ~root/x", P);
    expect(out).not.toContain("root");
    expect(out).toContain("…/x");
  });

  it("hides a path made of quoted pieces", () => {
    const out = scrubPaths('cat "/a"/b/secret', P);
    expect(out).not.toContain('"/a"');
    expect(out).not.toContain("/b");
    expect(out).toContain("…/secret");
  });
});

describe("source", () => {
  it("no content in logs: no console.* in codex.ts", () => {
    const src = readFileSync(join(__dirname, "..", "codex.ts"), "utf8");
    expect(src).not.toMatch(/console\./);
    expect(src).not.toMatch(/shell:\s*true/);
    expect(src).not.toMatch(/dangerously|approve-for-me|danger-full-access/);
  });

  it("no content in logs and no shell in codexProfile.ts; no -s anywhere", () => {
    const src = readFileSync(join(__dirname, "..", "codexProfile.ts"), "utf8");
    expect(src).not.toMatch(/console\./);
    expect(src).not.toMatch(/shell:\s*true/);
    for (const file of ["codex.ts", "codexProfile.ts"]) {
      const code = readFileSync(join(__dirname, "..", file), "utf8").replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, "");
      expect(code).not.toMatch(/["']-s["']|["']--sandbox["']|sandbox_mode|read-only/);
    }
  });
});
