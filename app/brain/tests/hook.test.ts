import { mkdirSync, mkdtempSync, existsSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { query, type HookInput, type Options } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import { bundledClaude } from "../../core/claudeBinary.js";
import type { QueryFn } from "../classify.js";
import type { Confirmer } from "../confirm.js";
import type { BrainEvent } from "../events.js";
import { DEFAULTS, type Confirmation } from "../settings.js";
import { type RunTaskOptions, runTask } from "../task.js";
import { type Call, type ToolResult, fakeApi } from "./fake-api.js";
import { fakeQuery, resultSuccess } from "./fake-sdk.js";

const SUMMARY = { status: "success", jp: "告。", fr: "ok", chips: [], apprentissages: { faits: [], projet: null, lecon: null } };

function project(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "sage-hook-")));
  for (const d of ["data", "app", ".git"]) mkdirSync(join(dir, d));
  for (const [f, text] of [["data/onboarding.json", "PRIVATE"], [".env", "SECRET"], ["a.txt", "hello"], ["app/b.txt", "inside"]]) writeFileSync(join(dir, f), text);
  return dir;
}

/** Runs a task whose « Claude » asks for these calls, with the real Claude Code binary and no real request. */
async function real(dir: string, confirmation: Confirmation, calls: Call[], over: Partial<RunTaskOptions> = {}, answer: Confirmer = async () => false,
  shell: { path: string; profile: string } | null = null) {
  const api = await fakeApi(calls, SUMMARY);
  if (shell) {
    api.env!.SHELL = shell.path;
    writeFileSync(join(api.env!.HOME!, shell.path.endsWith("zsh") ? ".zshrc" : ".bashrc"), shell.profile);
  }
  const events: BrainEvent[] = [];
  const asked: string[] = [];
  let results: ToolResult[] = [];
  try {
    const run: QueryFn = (p) => query({ ...p, options: { ...p.options, env: { ...api.env, CLAUDE_ENV_FILE: p.options!.env!.CLAUDE_ENV_FILE } } });
    const outcome = await runTask({ command: "x", settings: { ...DEFAULTS, projectDir: dir, confirmation }, mode: "execution", query: run,
      confirmer: (req, signal) => { asked.push(req.detail); return answer(req, signal); }, onEvent: (e) => events.push(e), ...over }).done;
    expect(outcome).toMatchObject({ type: "done" });
    results = [...api.results];
  } finally {
    await api.close();
  }
  expect(results).toHaveLength(calls.length);
  return { events, asked, results, errors: results.map((r) => r.error) };
}
const bash = (command: string): Call => ["Bash", { command }];

describe.skipIf(!bundledClaude())("every call of the real Claude Code meets the Sage's policy", () => {
  it.each(["toujours", "risque", "auto"] as const)("the app's private file is refused without a question (%s)", async (level) => {
    const dir = project();
    const { asked, results, errors, events } = await real(dir, level, [["Read", { file_path: join(dir, "data/onboarding.json") }], bash("cat data/onboarding.json"),
      bash("head -1 data/onboarding.json"), ["Grep", { pattern: "PRIV", path: join(dir, "data"), output_mode: "content" }]]);
    expect(errors).toEqual([true, true, true, true]);
    expect(results.map((r) => r.text).join()).not.toContain("PRIVATE");
    expect(asked).toEqual([]);
    expect(events.filter((e) => e.type === "denied")).toHaveLength(4);
  }, 60_000);

  it.each(["toujours", "risque", "auto"] as const)("a sensitive file read by a command is asked once, and refused on no (%s)", async (level) => {
    const { asked, results } = await real(project(), level, [bash("cat .env"), bash("cd app"), bash("cat ../.env"), bash("cat b.txt"), bash("cat ../a.txt")]);
    expect(asked).toEqual(["Bash cat .env", "Bash cat ../.env"]);
    expect(results.map((r) => r.text).join()).not.toContain("SECRET");
    expect(results.slice(3).map((r) => r.text)).toEqual(["inside", "hello"]); // the working folder is kept between two commands
  }, 60_000);

  it("one question per call, and « oui pour tout » counts for the next ones", async () => {
    const dir = project();
    const { asked, errors } = await real(dir, "toujours", [bash("echo x > one.txt"), bash("echo x > two.txt"), ["Write", { file_path: join(dir, "three.txt"), content: "x" }], bash("rm one.txt")],
      {}, async (req) => (req.detail.startsWith("Bash rm") ? false : "all"));
    expect(asked).toEqual(["Bash echo x > one.txt", "Bash rm one.txt"]);
    expect(errors).toEqual([false, false, false, true]);
    expect(["one.txt", "two.txt", "three.txt"].map((f) => existsSync(join(dir, f)))).toEqual([true, true, true]);
  }, 60_000);

  it("looking around asks nothing, at any level, as before", async () => {
    for (const level of ["toujours", "risque", "auto"] as const) {
      const { asked, errors } = await real(project(), level, [bash("ls && pwd"), bash("cat a.txt | head -1"), bash("cd app")]);
      expect([asked, errors], level).toEqual([[], [false, false, false]]);
    }
  }, 60_000);

  it.each(["/bin/zsh", "/bin/bash"].filter(existsSync))("the user's aliases and functions are not known to the commands, PATH is (%s)", async (path) => {
    const profile = "alias gp='echo ALIAS'\nalias ls='echo ALIAS'\ngrhh() { echo FUNCTION; }\nnvm() { nvm_run; }\nnvm_run() { echo NVM; }\n";
    const { results } = await real(project(), "auto", [bash("gp"), bash("grhh"), bash("ls"), bash("nvm"), bash("echo \"$PATH\""), bash("rg --version"), bash("grep -c hello a.txt")], {}, undefined, { path, profile });
    const text = results.map((r) => r.text);
    expect(text.join()).not.toMatch(/ALIAS|FUNCTION/);
    expect(results.slice(0, 2).map((r) => r.error)).toEqual([true, true]);
    expect(text[2]).toContain("a.txt");
    expect(text[3]).toBe("NVM");
    expect(text[4]).toContain(process.env.PATH);
    expect(results[5].error).toBe(false);
    expect(text[6]).toBe("1");
  }, 60_000);

  it("no answer in time is a refusal", async () => {
    const dir = project();
    const { errors } = await real(dir, "auto", [bash("rm a.txt")], { settings: { ...DEFAULTS, projectDir: dir, confirmation: "auto", confirmTimeoutMs: 50 } }, () => new Promise(() => {}));
    expect(errors).toEqual([true]);
    expect(existsSync(join(dir, "a.txt"))).toBe(true);
  }, 60_000);
});

describe("the hook of a task", () => {
  type Output = { hookSpecificOutput?: { permissionDecision?: string; updatedInput?: unknown } };
  const call = async (o: Options, tool: string, input: unknown, id = "tu_1", cwd = o.cwd!) =>
    (await o.hooks!.PreToolUse![0].hooks[0]({ hook_event_name: "PreToolUse", tool_name: tool, tool_input: input, tool_use_id: id, cwd } as HookInput, id,
      { signal: new AbortController().signal })) as Output;
  const task = async (over: Partial<RunTaskOptions>, script: (o: Options) => Promise<void>, confirmation: Confirmation = "auto") => {
    const events: BrainEvent[] = [];
    await runTask({ command: "x", mode: "execution", settings: { ...DEFAULTS, projectDir: "/Users/me/projet", confirmation }, confirmer: async () => true, onEvent: (e) => events.push(e),
      query: fakeQuery(async function* (o) { await script(o); yield resultSuccess(SUMMARY); }), ...over }).done;
    expect(events.at(-1)).toMatchObject({ type: "done" }); // the script ran to its end
    return events;
  };

  it("refuses when the decision fails", async () => {
    let out: Output = {};
    await task({}, async (o) => { out = await call(o, "Bash", null); });
    expect(out.hookSpecificOutput?.permissionDecision).toBe("deny");
  });

  it("lets the SDK's own plumbing through", async () => {
    await task({}, async (o) => { expect(await call(o, "StructuredOutput", SUMMARY)).toEqual({}); });
  });

  it("keeps an allowed subagent in the foreground", async () => {
    await task({ grants: { webSearch: false, webFetch: false, subagents: true } }, async (o) => {
      expect((await call(o, "Agent", { description: "d", prompt: "p" })).hookSpecificOutput).toMatchObject({ permissionDecision: "allow",
        updatedInput: { description: "d", prompt: "p", run_in_background: false } });
    });
  });

  it("an improvement of the Sage's code is refused its forbidden commands here too", async () => {
    const events = await task({ restricted: true }, async (o) => {
      expect((await call(o, "Bash", { command: "git push" })).hookSpecificOutput?.permissionDecision).toBe("deny");
    });
    expect(events).toContainEqual(expect.objectContaining({ type: "denied", tool: "Bash" }));
  });
});
