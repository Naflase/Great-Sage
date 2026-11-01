import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as vscode from "vscode";
import { __fire, __reset } from "./vscodeFake.js";
import { checkStep, runAuthorizedTests, SaveWatcher, vscodeTests, type TestRunner } from "../src/learn/verify.js";
import { TESTS_TIMEOUT_MS, VERIFY_DEBOUNCE_MS, type Extract, type LearnEvent } from "../../../app/core/learnTypes.js";

const fake = vscode as unknown as {
  tasks: { fetchTasks: ReturnType<typeof vi.fn>; executeTask: ReturnType<typeof vi.fn> };
};
const TASK = { name: "test", source: "npm", group: { id: "test" } } as unknown as vscode.Task;
const extrait = { projet: "/p", fichier: "src/app.ts", empreinte: "abcdef0123456789" } as Extract;

function runner(task: vscode.Task | null = TASK, result: "ok" | "echec" | "delai" = "ok") {
  const r = { find: vi.fn(async () => task), run: vi.fn(async () => result) };
  return r as typeof r & TestRunner;
}

function deps(o: { tient?: boolean | null; runner?: TestRunner; ask?: boolean } = {}) {
  const events: LearnEvent[] = [];
  const d = {
    paused: () => false,
    extract: vi.fn(async () => extrait),
    verify: vi.fn(async () => (o.tient === null ? null : { tient: o.tient ?? true, raison: "r" })),
    event: vi.fn(async (e: LearnEvent) => { events.push(e); return true; }),
    ask: vi.fn(async () => o.ask ?? false),
    notYet: vi.fn(),
    runner: o.runner ?? runner(),
    question: "Lancer les tests ?",
  };
  return { d, events };
}
const order = (tests: "non" | "confirmer" | "auto") => ({ type: "verifier" as const, etape: "etape-1", fichier: "src/app.ts", symbole: "total", tests });

beforeEach(() => __reset());
afterEach(() => vi.useRealTimers());

describe("step check (D14)", () => {
  it("read-only by default", async () => {
    const r = runner();
    const { d, events } = deps({ runner: r });
    await checkStep("/p", order("non"), d);
    expect(d.verify).toHaveBeenCalledWith("etape-1", extrait);
    expect(r.find).not.toHaveBeenCalled();
    expect(r.run).not.toHaveBeenCalled();
    expect(events).toEqual([]);
  });

  it("the read-only check always comes first, then the tests result is reported", async () => {
    const r = runner();
    const { d, events } = deps({ runner: r, ask: true });
    await checkStep("/p", order("confirmer"), d);
    expect(d.verify.mock.invocationCallOrder[0]).toBeLessThan(r.run.mock.invocationCallOrder[0]);
    expect(events).toEqual([{ type: "tests", projet: "/p", etape: "etape-1", resultat: "ok" }]);
  });

  it("a step that does not hold offers an explanation", async () => {
    const { d } = deps({ tient: false });
    await checkStep("/p", order("non"), d);
    expect(d.notYet).toHaveBeenCalledWith("r");
  });

  it("no extract or no answer from the Sage runs nothing", async () => {
    const r = runner();
    const { d } = deps({ tient: null, runner: r, ask: true });
    await checkStep("/p", order("auto"), d);
    expect(r.run).not.toHaveBeenCalled();
    d.extract.mockResolvedValueOnce(null as never);
    await checkStep("/p", order("auto"), d);
    expect(d.verify).toHaveBeenCalledTimes(1);
  });

  it("nothing at all while paused", async () => {
    const { d } = deps();
    d.paused = () => true;
    await checkStep("/p", order("auto"), d);
    expect(d.extract).not.toHaveBeenCalled();
    expect(d.verify).not.toHaveBeenCalled();
  });
});

describe("authorized tests", () => {
  it("tests never run without a yes", async () => {
    const r = runner();
    const ask = vi.fn(async () => false);
    expect(await runAuthorizedTests({ tests: "confirmer", ask, runner: r })).toBe("refuse");
    expect(r.run).not.toHaveBeenCalled();
    ask.mockResolvedValue(true);
    expect(await runAuthorizedTests({ tests: "confirmer", ask, runner: r })).toBe("ok");
    expect(r.run).toHaveBeenCalledTimes(1);
    expect(r.run).toHaveBeenCalledWith(TASK, TESTS_TIMEOUT_MS);
  });

  it("the question is asked every time", async () => {
    const ask = vi.fn(async () => true);
    const r = runner();
    await runAuthorizedTests({ tests: "confirmer", ask, runner: r });
    await runAuthorizedTests({ tests: "confirmer", ask, runner: r });
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("a failing question counts as a no", async () => {
    const r = runner();
    expect(await runAuthorizedTests({ tests: "confirmer", ask: async () => { throw new Error("x"); }, runner: r })).toBe("refuse");
    expect(r.run).not.toHaveBeenCalled();
  });

  it("automatic tests only for listed projects: no question", async () => {
    const ask = vi.fn(async () => false);
    const r = runner();
    expect(await runAuthorizedTests({ tests: "auto", ask, runner: r })).toBe("ok");
    expect(ask).not.toHaveBeenCalled();
    expect(r.run).toHaveBeenCalledTimes(1);
  });

  it("no test task means read-only", async () => {
    const ask = vi.fn(async () => true);
    const r = runner(null);
    expect(await runAuthorizedTests({ tests: "confirmer", ask, runner: r })).toBe("absent");
    expect(ask).not.toHaveBeenCalled();
    expect(r.run).not.toHaveBeenCalled();
  });
});

describe("VS Code test task", () => {
  it("finds the Test group task first, else npm: test", async () => {
    const other = { name: "build", source: "npm", group: { id: "build" } };
    const npm = { name: "test", source: "npm", group: undefined };
    fake.tasks.fetchTasks.mockResolvedValue([other, npm, TASK]);
    expect(await vscodeTests.find()).toBe(TASK);
    fake.tasks.fetchTasks.mockResolvedValue([other, npm]);
    expect(await vscodeTests.find()).toBe(npm);
    fake.tasks.fetchTasks.mockResolvedValue([other]);
    expect(await vscodeTests.find()).toBeNull();
  });

  it("reads the exit code only", async () => {
    const execution = { task: TASK, terminate: vi.fn() };
    fake.tasks.executeTask.mockResolvedValue(execution);
    const run = vscodeTests.run(TASK, TESTS_TIMEOUT_MS);
    await Promise.resolve();
    await __fire("taskEnd", { execution, exitCode: 1 });
    expect(await run).toBe("echec");
    const ok = vscodeTests.run(TASK, TESTS_TIMEOUT_MS);
    await Promise.resolve();
    await __fire("taskEnd", { execution, exitCode: 0 });
    expect(await ok).toBe("ok");
  });

  it("a task longer than TESTS_TIMEOUT_MS is stopped", async () => {
    vi.useFakeTimers();
    const execution = { task: TASK, terminate: vi.fn() };
    fake.tasks.executeTask.mockResolvedValue(execution);
    const run = vscodeTests.run(TASK, TESTS_TIMEOUT_MS);
    await vi.advanceTimersByTimeAsync(TESTS_TIMEOUT_MS);
    expect(await run).toBe("delai");
    expect(execution.terminate).toHaveBeenCalledTimes(1);
  });
});

describe("saves", () => {
  it("saving five times in 10 s verifies once", () => {
    vi.useFakeTimers();
    const due = vi.fn();
    const w = new SaveWatcher(() => ["src/app.ts"], due);
    for (let i = 0; i < 5; i++) { w.saved("src/app.ts"); vi.advanceTimersByTime(2_000); }
    expect(due).not.toHaveBeenCalled();
    vi.advanceTimersByTime(VERIFY_DEBOUNCE_MS);
    expect(due).toHaveBeenCalledTimes(1);
    expect(due).toHaveBeenCalledWith("src/app.ts");
  });

  it("a file of no step and a cancelled wait verify nothing", () => {
    vi.useFakeTimers();
    const due = vi.fn();
    const w = new SaveWatcher(() => ["src/app.ts"], due);
    w.saved("src/other.ts");
    w.saved("src/app.ts");
    w.cancel();
    vi.advanceTimersByTime(VERIFY_DEBOUNCE_MS * 2);
    expect(due).not.toHaveBeenCalled();
  });
});
