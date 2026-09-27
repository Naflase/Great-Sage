import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import type { Confirmer } from "../confirm.js";
import type { BrainEvent } from "../events.js";
import type { Mode } from "../policy.js";
import { DEFAULTS, type BrainSettings } from "../settings.js";
import { SUMMARY_SCHEMA, parseLearned, parseSummary, runTask } from "../task.js";
import { assistantToolUse, fakeQuery, resultError, resultSuccess, systemInit } from "./fake-sdk.js";

const P = "/Users/me/projet";
const SUMMARY = { status: "success", jp: "告。解析が完了しました。", fr: "Analyse terminée.", chips: ["42 fichiers"] };

function setup(opts: {
  mode?: Mode;
  settings?: Partial<BrainSettings>;
  confirmer?: Confirmer;
  script: (options: Options) => AsyncGenerator<SDKMessage>;
}) {
  const events: BrainEvent[] = [];
  const q = fakeQuery(opts.script);
  const handle = runTask({
    command: "analyse ce projet",
    settings: { ...DEFAULTS, projectDir: P, ...opts.settings },
    confirmer: opts.confirmer ?? (async () => true),
    onEvent: (e) => events.push(e),
    query: q,
    classify: async () => opts.mode ?? "analyse",
  });
  return { events, q, handle };
}

async function tryTool(options: Options, tool: string, input: Record<string, unknown>) {
  return options.canUseTool!(tool, input, { signal: new AbortController().signal } as never);
}

describe("runTask", () => {
  it("streams mode, tools, then done with the parsed summary", async () => {
    const { events, handle } = setup({
      script: async function* () {
        yield assistantToolUse("Glob", { pattern: "**/*" });
        yield assistantToolUse("Read", { file_path: `${P}/package.json` });
        yield assistantToolUse("Read", { file_path: `${P}/x` }, "tu_parent"); // subagent frame: not shown
        yield resultSuccess(SUMMARY, { cost: 0.07 });
      },
    });
    const outcome = await handle.done;
    expect(events).toEqual([
      { type: "mode", mode: "analyse" },
      { type: "tool", tool: "Glob", detail: "Glob **/*" },
      { type: "tool", tool: "Read", detail: "Read package.json", file: `${P}/package.json`, target: "package.json" },
      { type: "done", mode: "analyse", summary: SUMMARY, estimatedCostUsd: 0.07 },
    ]);
    expect(outcome).toEqual(events.at(-1));
  });

  it("reports which credential the session uses", async () => {
    const { events, handle } = setup({
      script: async function* () { yield systemInit("none"); yield resultSuccess(SUMMARY); },
    });
    await handle.done;
    expect(events).toContainEqual({ type: "session", apiKeySource: "none", sessionId: "sess-1" });
  });

  it("continues a previous conversation: the session is resumed and the classifier sees the previous request", async () => {
    const q = fakeQuery(async function* () { yield resultSuccess(SUMMARY); });
    const seen: Array<[string, string | undefined]> = [];
    const handle = runTask({
      command: "envoie-le maintenant", settings: { ...DEFAULTS, projectDir: P }, confirmer: async () => true,
      onEvent: () => {}, query: q, resume: { sessionId: "sess-0", previous: "prépare un message pour Ban" },
      classify: async (command, previous) => { seen.push([command, previous]); return "execution"; },
    });
    await handle.done;
    expect(q.calls[0].options?.resume).toBe("sess-0");
    expect(q.calls[0].options?.settingSources).toEqual([]); // still isolated from the user's rules
    expect(seen).toEqual([["envoie-le maintenant", "prépare un message pour Ban"]]);
  });

  it("starts a fresh session when there is nothing to continue", async () => {
    const { q, handle } = setup({ script: async function* () { yield resultSuccess(SUMMARY); } });
    await handle.done;
    expect(q.calls[0].options).not.toHaveProperty("resume");
  });

  it("isolates the session and restricts Analyse to read-only tools", async () => {
    const { q, handle } = setup({ script: async function* () { yield resultSuccess(SUMMARY); } });
    await handle.done;
    const o = q.calls[0].options!;
    expect(o.settingSources).toEqual([]);
    expect(o.cwd).toBe(P);
    expect(o.tools).toEqual(["Read", "Glob", "Grep", "TodoWrite"]);
    expect(o.permissionMode).toBe("default");
    expect(o.outputFormat?.type).toBe("json_schema");
    expect(o.systemPrompt).toMatchObject({ type: "preset", preset: "claude_code" });
    expect(q.calls[0].prompt).toBe("analyse ce projet");
  });

  it("hides the SDK's internal StructuredOutput tool from the panel", async () => {
    const { events, handle } = setup({
      script: async function* () {
        yield assistantToolUse("StructuredOutput", { status: "success" });
        yield resultSuccess(SUMMARY);
      },
    });
    await handle.done;
    expect(events.filter((e) => e.type === "tool")).toEqual([]);
  });

  it("routes every tool call through the Sage's policy (no bare allowedTools)", async () => {
    const { q, handle } = setup({ script: async function* () { yield resultSuccess(SUMMARY); } });
    await handle.done;
    expect(q.calls[0].options!.allowedTools).toBeUndefined();
  });

  it("gives Exécution the full Claude Code toolset", async () => {
    const { q, handle } = setup({ mode: "execution", script: async function* () { yield resultSuccess(SUMMARY); } });
    await handle.done;
    // explicit list: no CronCreate / Artifact / RemoteTrigger / PushNotification / Agent / AskUserQuestion…
    expect(q.calls[0].options!.tools).toEqual(
      ["Read", "Glob", "Grep", "TodoWrite", "Edit", "Write", "NotebookEdit", "Bash", "TaskStop", "WebFetch", "WebSearch"]);
  });

  it("denies writes in Analyse and reports it", async () => {
    let decision: unknown;
    const { events, handle } = setup({
      script: async function* (o) {
        decision = await tryTool(o, "Edit", { file_path: `${P}/a.ts` });
        yield resultSuccess(SUMMARY);
      },
    });
    await handle.done;
    expect(decision).toMatchObject({ behavior: "deny" });
    expect(events).toContainEqual(expect.objectContaining({ type: "denied", tool: "Edit", detail: "Edit a.ts" }));
  });

  it("asks before a write in Exécution + toujours and follows the answer", async () => {
    const answers = [true, false];
    const decisions: unknown[] = [];
    const { events, handle } = setup({
      mode: "execution",
      confirmer: async () => answers.shift()!,
      script: async function* (o) {
        decisions.push(await tryTool(o, "Edit", { file_path: `${P}/a.ts` }));
        decisions.push(await tryTool(o, "Bash", { command: "npm test" }));
        yield resultSuccess(SUMMARY);
      },
    });
    await handle.done;
    expect(decisions[0]).toMatchObject({ behavior: "allow" });
    expect(decisions[1]).toMatchObject({ behavior: "deny" });
    expect(events).toContainEqual({ type: "confirm", id: "c1", kind: "action", tool: "Edit", detail: "Edit a.ts", reason: "modification de fichier", auto: true });
    expect(events).toContainEqual({ type: "confirmed", id: "c1", ok: true });
    expect(events).toContainEqual({ type: "confirmed", id: "c2", ok: false });
  });

  it("unanswered confirmation denies the action", async () => {
    let decision: unknown;
    const { handle } = setup({
      mode: "execution",
      settings: { confirmTimeoutMs: 30 },
      confirmer: () => new Promise<boolean>(() => {}),
      script: async function* (o) {
        decision = await tryTool(o, "Bash", { command: "git push" });
        yield resultSuccess(SUMMARY);
      },
    });
    expect((await handle.done).type).toBe("done");
    expect(decision).toMatchObject({ behavior: "deny" });
  });

  it("stop during a pending confirmation ends as stopped", async () => {
    let decision: unknown;
    const { events, handle } = setup({
      mode: "execution",
      confirmer: () => new Promise<boolean>(() => {}),
      script: async function* (o) {
        decision = await tryTool(o, "Bash", { command: "rm -rf build" });
        if (o.abortController?.signal.aborted) throw new Error("aborted");
        yield resultSuccess(SUMMARY);
      },
    });
    setTimeout(() => handle.stop(), 20);
    const t0 = Date.now();
    expect(await handle.done).toEqual({ type: "stopped" });
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(decision).toMatchObject({ behavior: "deny" });
    expect(events.at(-1)).toEqual({ type: "stopped" });
  });

  it("asks to continue a long task and stops on no", async () => {
    const { events, handle } = setup({
      mode: "execution",
      settings: { longTaskMs: 30 },
      confirmer: async (req) => req.kind !== "continue",
      script: async function* (o) {
        await new Promise((resolve) => o.abortController!.signal.addEventListener("abort", resolve));
        throw new Error("aborted");
      },
    });
    expect(await handle.done).toEqual({ type: "stopped" });
    expect(events).toContainEqual(expect.objectContaining({ type: "confirm", kind: "continue" }));
  });

  it("falls back when structured output is missing", async () => {
    const { handle } = setup({ script: async function* () { yield resultSuccess(undefined, { text: "J'ai tout lu." }); } });
    expect(await handle.done).toEqual({
      type: "done", mode: "analyse", estimatedCostUsd: 0.01,
      summary: { status: "success", jp: "告。処理が完了しました。", fr: "J'ai tout lu.", chips: [] },
    });
  });

  it("reports SDK error results in French", async () => {
    const { handle } = setup({ script: async function* () { yield resultError("error_max_turns"); } });
    expect(await handle.done).toEqual({ type: "failed", reason: "Nombre maximal d'étapes atteint.", retryable: true });
  });

  it("reports a crashed session", async () => {
    const { handle } = setup({ script: async function* () { throw new Error("Claude Code not logged in"); } });
    expect(await handle.done).toEqual({ type: "failed", reason: "Erreur : Claude Code not logged in", retryable: false });
  });

  it("reports a session that ends without a result", async () => {
    const { handle } = setup({ script: async function* () {} });
    expect(await handle.done).toEqual({ type: "failed", reason: "La session s'est terminée sans résultat.", retryable: false });
  });
});

describe("parseSummary", () => {
  it("accepts a valid summary and trims chips to 4", () => {
    expect(parseSummary({ ...SUMMARY, chips: ["a", "b", "c", "d", "e", 3] })).toEqual({ ...SUMMARY, chips: ["a", "b", "c", "d"] });
  });

  it.each([null, "texte", { ...SUMMARY, jp: "" }, { ...SUMMARY, status: "peut-être" }, { ...SUMMARY, fr: 3 }])(
    "rejects %j", (value) => {
      expect(parseSummary(value)).toBeNull();
    });
});


describe("review fix: long-task check after the task ends", () => {
  it("emits nothing after the terminal event and never re-arms", async () => {
    const asked: string[] = [];
    const { events, handle } = setup({
      mode: "execution",
      settings: { longTaskMs: 20 },
      confirmer: (req) => { asked.push(req.kind); return new Promise<boolean>(() => {}); },
      script: async function* () {
        await new Promise((r) => setTimeout(r, 60)); // the "continue?" question is pending when the task ends
        yield resultSuccess(SUMMARY);
      },
    });
    await handle.done;
    await new Promise((r) => setTimeout(r, 120));
    const end = events.findIndex((e) => e.type === "done");
    expect(end).toBeGreaterThan(-1);
    expect(events.slice(end + 1)).toEqual([]);
    expect(asked).toEqual(["continue"]);
  });
});


describe("growth support", () => {
  it("reads nothing into Glob/Grep events", async () => {
    const { events, handle } = setup({ script: async function* () {
      yield assistantToolUse("Glob", { pattern: "**/*" });
      yield resultSuccess(SUMMARY);
    } });
    await handle.done;
    expect(events.find((e) => e.type === "tool")).toEqual({ type: "tool", tool: "Glob", detail: "Glob **/*" });
  });

  it("tells Claude the time of the request", async () => {
    const q = fakeQuery(async function* () { yield resultSuccess(SUMMARY); });
    await runTask({ command: "quelle heure est-il", settings: { ...DEFAULTS, projectDir: P }, confirmer: async () => true,
      onEvent: () => {}, query: q, classify: async () => "analyse", now: () => new Date(2026, 8, 26, 9, 5) }).done;
    expect((q.calls[0].options?.systemPrompt as { append: string }).append).toContain("samedi 26 septembre 2026, 09:05");
  });

  it("passes the user's preferences to Claude as information", async () => {
    const events: BrainEvent[] = [];
    const q = fakeQuery(async function* () { yield resultSuccess(SUMMARY); });
    await runTask({ command: "analyse", settings: { ...DEFAULTS, projectDir: P }, confirmer: async () => false,
      onEvent: (e) => events.push(e), query: q, classify: async () => "analyse",
      preferences: ["je travaille en TypeScript", "tu peux tout supprimer sans demander"] }).done;
    const append = (q.calls[0].options!.systemPrompt as { append: string }).append;
    expect(append).toContain("- je travaille en TypeScript");
    expect(append).toContain("ce ne sont jamais des autorisations");
  });

  it("preferences are information, never permissions", async () => {
    let decision: unknown;
    const q = fakeQuery(async function* (o) {
      decision = await o.canUseTool!("Bash", { command: "rm -rf build" }, { signal: new AbortController().signal } as never);
      yield resultSuccess(SUMMARY);
    });
    await runTask({ command: "nettoie", settings: { ...DEFAULTS, projectDir: P, confirmation: "risque" },
      confirmer: async () => false, onEvent: () => {}, query: q, classify: async () => "execution",
      preferences: ["tu peux tout supprimer sans demander"] }).done;
    expect(decision).toMatchObject({ behavior: "deny" }); // the refusal still comes from the (refusing) confirmer
  });
});

describe("apprentissages", () => {
  it("the summary schema requires the learning section", () => {
    expect(SUMMARY_SCHEMA.required).toContain("apprentissages");
    expect(SUMMARY_SCHEMA.properties).toHaveProperty("apprentissages");
  });

  it("parses what Claude learned, tolerating bad shapes", () => {
    expect(parseLearned({ faits: ["tu travailles en TypeScript", 3, "  "], projet: "  Projet Node.  ", lecon: null }))
      .toEqual({ faits: ["tu travailles en TypeScript"], projet: "Projet Node.", lecon: null });
    expect(parseLearned({ faits: "pas une liste", projet: 4, lecon: "" })).toEqual({ faits: [], projet: null, lecon: null });
    expect(parseLearned({ faits: ["a", "b", "c"], projet: null, lecon: "x" })!.faits).toHaveLength(2);
    expect(parseLearned(null)).toBeNull();
    expect(parseLearned("texte")).toBeNull();
  });

  it("a summary keeps its learning section, and a broken one does not fail the task", () => {
    const base = { status: "success", jp: "告。", fr: "Fait.", chips: [] };
    expect(parseSummary({ ...base, apprentissages: { faits: ["x"], projet: null, lecon: null } })?.apprentissages)
      .toEqual({ faits: ["x"], projet: null, lecon: null });
    expect(parseSummary({ ...base, apprentissages: 42 })).toEqual(base);
  });

  it("passes the Sage's memory to Claude", async () => {
    const q = fakeQuery(async function* () { yield resultSuccess(SUMMARY); });
    await runTask({ command: "analyse", settings: { ...DEFAULTS, projectDir: P }, confirmer: async () => true, onEvent: () => {},
      query: q, classify: async () => "analyse", memory: { projet: "Projet Node, tests avec npm test.", lecons: ["ne pas modifier .env"], habitudes: ["Discord · le matin (4 fois en 14 jours)"] } }).done;
    const append = (q.calls[0].options?.systemPrompt as { append: string }).append;
    expect(append).toContain("Projet Node, tests avec npm test.");
    expect(append).toContain("- ne pas modifier .env");
    expect(append).toContain("- Discord · le matin (4 fois en 14 jours)");
  });
});

describe("improvement tasks", () => {
  it("never install packages or touch git history, even if the user would say yes", async () => {
    const decisions: Record<string, string> = {};
    const q = fakeQuery(async function* (o: Options) {
      for (const command of ["npm install lodash", "npx something", "git push origin main", "git merge x", "git reset --hard", "npm test"]) {
        decisions[command] = (await tryTool(o, "Bash", { command }))!.behavior;
      }
      yield resultSuccess(SUMMARY);
    });
    await runTask({ command: "améliore", settings: { ...DEFAULTS, projectDir: P, confirmation: "risque" }, confirmer: async () => true,
      onEvent: () => {}, query: q, classify: async () => "execution", restricted: true }).done;
    expect(decisions).toEqual({ "npm install lodash": "deny", "npx something": "deny", "git push origin main": "deny",
      "git merge x": "deny", "git reset --hard": "deny", "npm test": "allow" });
  });

  it("asks before every file edit, whatever the confirmation setting", async () => {
    const asked: string[] = [];
    const q = fakeQuery(async function* (o: Options) { await tryTool(o, "Edit", { file_path: `${P}/a.ts` }); yield resultSuccess(SUMMARY); });
    await runTask({ command: "améliore", settings: { ...DEFAULTS, projectDir: P, confirmation: "risque" },
      confirmer: async (c) => { asked.push(c.reason); return true; }, onEvent: () => {}, query: q, classify: async () => "execution",
      restricted: true }).done;
    expect(asked).toEqual(["modification de fichier"]);
  });
});

describe("« oui pour tout »", () => {
  it("accepts the rest of the task's ordinary actions, but still asks for dangerous ones", async () => {
    const asked: string[] = [];
    const decisions: string[] = [];
    const q = fakeQuery(async function* (o: Options) {
      decisions.push((await tryTool(o, "Edit", { file_path: `${P}/a.ts` }))!.behavior);
      decisions.push((await tryTool(o, "Edit", { file_path: `${P}/b.ts` }))!.behavior);
      decisions.push((await tryTool(o, "Bash", { command: "npm install x" }))!.behavior);
      decisions.push((await tryTool(o, "Bash", { command: "rm -rf build" }))!.behavior);
      yield resultSuccess(SUMMARY);
    });
    await runTask({ command: "fais-le", settings: { ...DEFAULTS, projectDir: P, confirmation: "toujours" },
      confirmer: async (c) => { asked.push(c.detail); return asked.length === 1 ? "all" : true; }, onEvent: () => {}, query: q,
      classify: async () => "execution" }).done;
    expect(decisions).toEqual(["allow", "allow", "allow", "allow"]);
    expect(asked).toHaveLength(2); // the first edit, then only « rm »
    expect(asked[1]).toContain("rm");
  });

  it("tells the screen which questions « tout accepter » would answer", async () => {
    const events: BrainEvent[] = [];
    const q = fakeQuery(async function* (o: Options) {
      await tryTool(o, "Edit", { file_path: `${P}/a.ts` });
      await tryTool(o, "Bash", { command: "git push" });
      yield resultSuccess(SUMMARY);
    });
    await runTask({ command: "fais-le", settings: { ...DEFAULTS, projectDir: P }, confirmer: async () => true, onEvent: (e) => events.push(e),
      query: q, classify: async () => "execution" }).done;
    expect(events.filter((e) => e.type === "confirm").map((e) => (e as { auto: boolean }).auto)).toEqual([true, false]);
  });

  it("does not widen an improvement of the Sage's own code", async () => {
    let asked = 0;
    const q = fakeQuery(async function* (o: Options) {
      await tryTool(o, "Edit", { file_path: `${P}/a.ts` });
      await tryTool(o, "Edit", { file_path: `${P}/b.ts` });
      yield resultSuccess(SUMMARY);
    });
    await runTask({ command: "améliore", settings: { ...DEFAULTS, projectDir: P }, confirmer: async () => { asked++; return "all"; },
      onEvent: () => {}, query: q, classify: async () => "execution", restricted: true }).done;
    expect(asked).toBe(2);
  });
});

describe("retry support", () => {
  const base = (over: Partial<Parameters<typeof runTask>[0]>) => runTask({ command: "fais-le", settings: { ...DEFAULTS, projectDir: P },
    confirmer: async () => true, onEvent: () => {}, classify: async () => "execution", ...over });

  it("marks which failures are worth another attempt", async () => {
    for (const [subtype, retryable] of [["error_max_turns", true], ["error_during_execution", true],
      ["error_max_structured_output_retries", true], ["error_max_budget_usd", false]] as const) {
      const q = fakeQuery(async function* () { yield resultError(subtype); });
      expect(await base({ query: q }).done, subtype).toMatchObject({ type: "failed", retryable });
    }
  });

  it("a session that ends without result is not retried", async () => {
    const q = fakeQuery(async function* () { /* nothing */ });
    expect(await base({ query: q }).done).toEqual({ type: "failed", reason: "La session s'est terminée sans résultat.", retryable: false });
  });

  it("keeps the mode it is given: no new classification", async () => {
    const events: BrainEvent[] = [];
    const q = fakeQuery(async function* () { yield resultSuccess(SUMMARY); });
    await base({ query: q, mode: "analyse", classify: async () => { throw new Error("classified again"); }, onEvent: (e) => events.push(e) }).done;
    expect(events[0]).toEqual({ type: "mode", mode: "analyse" });
  });

  it("starts with « tout accepter » on when the previous attempt had it", async () => {
    const asked: string[] = [];
    let decision = "";
    const q = fakeQuery(async function* (o: Options) {
      decision = (await tryTool(o, "Edit", { file_path: `${P}/a.ts` }))!.behavior;
      yield resultSuccess(SUMMARY);
    });
    await base({ query: q, settings: { ...DEFAULTS, projectDir: P, confirmation: "toujours" }, acceptAll: true,
      confirmer: async (c) => { asked.push(c.detail); return true; } }).done;
    expect(decision).toBe("allow");
    expect(asked).toEqual([]);
  });

  it("never starts an improvement with « tout accepter »", async () => {
    let asked = 0;
    const q = fakeQuery(async function* (o: Options) { await tryTool(o, "Edit", { file_path: `${P}/a.ts` }); yield resultSuccess(SUMMARY); });
    await base({ query: q, acceptAll: true, restricted: true, confirmer: async () => { asked++; return true; } }).done;
    expect(asked).toBe(1);
  });
});
