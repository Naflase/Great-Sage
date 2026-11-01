import * as vscode from "vscode";
import { TESTS_TIMEOUT_MS, VERIFY_DEBOUNCE_MS, type Extract as CodeExtract, type LearnEvent, type Order } from "../../../../app/core/learnTypes.js";

export type TestsResult = "ok" | "echec" | "refuse" | "absent" | "delai";

/** The project's test task (D14): VS Code's own task system, visible in the terminal; only the exit code is read. */
export interface TestRunner {
  find(): Promise<vscode.Task | null>;
  run(t: vscode.Task, timeoutMs: number): Promise<"ok" | "echec" | "delai">;
}

/** The task of the Test group, else the detected `npm: test`; nothing else is ever run. */
export const vscodeTests: TestRunner = {
  async find() {
    const all = await vscode.tasks.fetchTasks();
    return all.find((t) => t.group?.id === vscode.TaskGroup.Test.id) ?? all.find((t) => t.source === "npm" && t.name === "test") ?? null;
  },
  run(task, timeoutMs) {
    return new Promise((resolve) => {
      let execution: vscode.TaskExecution | undefined;
      let done = false;
      const finish = (r: "ok" | "echec" | "delai"): void => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        sub.dispose();
        resolve(r);
      };
      const sub = vscode.tasks.onDidEndTaskProcess((e) => {
        if (execution && e.execution === execution) finish(e.exitCode === 0 ? "ok" : "echec");
      });
      const timer = setTimeout(() => {
        try { execution?.terminate(); } catch { /* already over */ }
        finish("delai");
      }, timeoutMs);
      vscode.tasks.executeTask(task).then((x) => { execution = x; }, () => finish("echec"));
    });
  },
};

/**
 * Runs the project's tests only with the user's yes, asked every time (`confirmer`), or without a question for a project
 * the user listed in `apprentissage.testsAuto` (`auto`, decided by the Sage). No test task: nothing runs ("absent").
 */
export async function runAuthorizedTests(o: { tests: "confirmer" | "auto"; ask: (q: string) => Promise<boolean>; runner: TestRunner; question?: string }): Promise<TestsResult> {
  if (o.tests !== "confirmer" && o.tests !== "auto") return "refuse";
  let task: vscode.Task | null = null;
  try { task = await o.runner.find(); } catch { task = null; }
  if (!task) return "absent";
  if (o.tests === "confirmer") {
    let yes = false;
    try { yes = (await o.ask(o.question ?? "")) === true; } catch { yes = false; }
    if (!yes) return "refuse";
  }
  try { return await o.runner.run(task, TESTS_TIMEOUT_MS); } catch { return "echec"; }
}

export interface CheckDeps {
  paused(): boolean;
  /** The bounded extract of the step's symbol (or null: nothing is checked). */
  extract(fichier: string, symbole: string | null): Promise<CodeExtract | null>;
  verify(etape: string, extrait: CodeExtract): Promise<{ tient: boolean; raison: string } | null>;
  event(e: LearnEvent): Promise<unknown>;
  ask(q: string): Promise<boolean>;
  question: string;
  runner: TestRunner;
  /** « Pas encore » with « Explique-moi · Plus tard ». */
  notYet?(raison: string): void;
}

/** The Sage's `verifier` order: always the read-only check first, then the tests only when the step asks and the user allows. */
export async function checkStep(projet: string, o: Order & { type: "verifier" }, d: CheckDeps): Promise<void> {
  if (d.paused()) return;
  const extrait = await d.extract(o.fichier, o.symbole);
  if (!extrait || d.paused()) return;
  const res = await d.verify(o.etape, extrait);
  if (!res) return;
  if (!res.tient) d.notYet?.(res.raison);
  if (o.tests === "non" || d.paused()) return;
  const resultat = await runAuthorizedTests({ tests: o.tests, ask: d.ask, runner: d.runner, question: d.question });
  await d.event({ type: "tests", projet, etape: o.etape, resultat });
}

/** One call to `onDue` per file, VERIFY_DEBOUNCE_MS after its last save; only the files of the roadmap's steps count. */
export class SaveWatcher implements vscode.Disposable {
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(private readonly files: () => string[], private readonly onDue: (file: string) => void, private readonly delayMs = VERIFY_DEBOUNCE_MS) {}

  saved(file: string): void {
    let listed = false;
    try { listed = this.files().includes(file); } catch { listed = false; }
    if (!listed) return;
    clearTimeout(this.timers.get(file));
    this.timers.set(file, setTimeout(() => {
      this.timers.delete(file);
      try { this.onDue(file); } catch { /* one lost check */ }
    }, this.delayMs));
  }

  cancel(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
  }

  dispose(): void { this.cancel(); }
}
