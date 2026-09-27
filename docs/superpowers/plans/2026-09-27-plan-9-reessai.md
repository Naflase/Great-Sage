# Réessai automatique (4a) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When a task fails, the Sage announces the failure with the « Failed » panel (E4 → E1), resumes the same Claude session asking Claude to find the cause of the failure and fix it, up to 3 attempts in total, then reports normally.

**Architecture:** `runTask` marks each `failed` with `retryable` and can start in a given mode with « tout accepter » already on. A pure `core/retry.ts` decides whether to retry and writes the instruction. The reducer gets a `retry` sub-state (`failed` → `retrying`) and a `retryTask` effect; the orchestrator keeps the attempt context (session, mode, refusals) and relaunches through one shared `launch()` method. The two panels live in a reusable DOM/CSS module `app/ui/panels.ts`, driven by `data-stage` on `#retry` (4b reuses it).

**Tech Stack:** TypeScript, Electron 44, vitest + happy-dom, Playwright `_electron` e2e (fake mode), Claude Agent SDK (`resume`).

**Spec:** `docs/superpowers/specs/2026-09-27-reessai-design.md`

## Global Constraints

- 3 tentatives au total (la première + 2 reprises) : `MAX_ATTEMPTS = 3`.
- Réessai seulement pour : `done` avec `summary.status = "failure"`, `failed` `error_max_turns`, `error_during_execution`, `error_max_structured_output_retries`.
- Jamais de réessai : `stopped`, confirmation refusée (non, clic Non, sans réponse), `failed` non réessayable (budget, session sans résultat, exception), tâche d'amélioration (`workdir`), session sans identifiant.
- La reprise continue la même session (`resume`), même mode, même dossier ; pas de nouvelle classification.
- Consigne : « La tentative précédente a échoué : <raison>. Trouve la cause de cet échec et corrige-la pour réussir la tâche ; si cette approche ne peut pas aboutir, essaie-en une autre. Tentative <n>/3. »
- Voix de l'échec d'une tentative : 「失敗。再度実行します。」 (phrase préparée) ; sous-titre « Échec — nouvelle tentative (<n>/3) ».
- Réussite après reprise : « Réussi à la <n>ᵉ tentative. » avant le résumé ; échec final : « (après <n> tentatives) ».
- Journal : une seule entrée `tache` avec `tentatives` ; croissance comptée une fois ; apprentissages seulement de la tentative finale réussie.
- Échec **E4 → E1**, sans fissure ; « Repeating attempt » qui frappe ; volet sombre entre les deux.
- Confort des yeux : aucun flash blanc, aucune alternance rapide de couleurs, rouge sombre et désaturé, impact par le mouvement ; « Réduire les animations » (`settings.json` `app.animations = "reduit"` ou `prefers-reduced-motion`) : aucun mouvement.
- Ne jamais indexer (git add) le `.gitignore` racine ni `settings.json` (changements locaux de l'utilisateur).
- Textes d'interface en français ; le code et les commentaires suivent le style existant (anglais).

## Review Focus

1. Échap pendant que la phrase d'échec est dite (aucune tâche Claude en cours entre deux tentatives) → « Arrêté », retour au repos, aucune reprise ne démarre ensuite. (Task 4)
2. Confirmation laissée sans réponse (délai écoulé → `confirmed` ok false) → compte comme un refus : échec final, pas de reprise. (Task 4)
3. Voix hors ligne : la fin de la phrase vient du minuteur des sous-titres (`speechDone`) → la reprise démarre quand même. (Task 4)
4. Une reprise qui finit sur un `failed` non réessayable (réseau) → échec final « après 2 tentatives », pas de 3ᵉ. (Task 4)
5. « Tout accepter » répondu à la 1ʳᵉ tentative → la reprise démarre avec « tout accepter » (pas de nouvelle question pour une modification ordinaire). (Tasks 1 et 4)

---

### Task 1: Brain — `retryable`, mode imposé, « tout accepter » initial

**Files:**
- Modify: `app/brain/events.ts` (event `failed`)
- Modify: `app/brain/task.ts` (`RunTaskOptions`, `runTask`)
- Modify: `app/core/orchestrator.ts:52-55` (`BrainPort.run` signature)
- Modify: `app/electron/main.ts` (brain wiring, ~line 279)
- Test: `app/brain/tests/task.test.ts`

**Interfaces:**
- Produces: `BrainEvent` `{ type: "failed"; reason: string; retryable?: boolean }` (runTask always sets it).
- Produces: `RunTaskOptions.mode?: Mode` (skips classification) and `RunTaskOptions.acceptAll?: boolean` (starts as after « oui pour tout », ignored when `restricted`).
- Produces: `BrainPort.run(command, confirmer, onEvent, preferences?, context?, memory?, workdir?, extra?: { mode?: Mode; acceptAll?: boolean })`.

- [ ] **Step 1: Write the failing tests** — update the two exact-equality tests and add a describe block in `app/brain/tests/task.test.ts`.

Replace the expectations of « reports SDK error results in French » and « reports a crashed session »:

```ts
    expect(await handle.done).toEqual({ type: "failed", reason: "Nombre maximal d'étapes atteint.", retryable: true });
```
```ts
    expect(await handle.done).toEqual({ type: "failed", reason: "Erreur : Claude Code not logged in", retryable: false });
```

Append:

```ts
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
```

- [ ] **Step 2: Run to verify they fail**

Run: `cd app && npx vitest run brain/tests/task.test.ts`
Expected: FAIL — `retryable` missing from `failed`; `mode`/`acceptAll` unknown options (type errors are reported by `tsc`, the runtime assertions fail on `retryable`, the classification and the asked question).

- [ ] **Step 3: Implement**

`app/brain/events.ts`:
```ts
  | { type: "failed"; reason: string; /** another attempt could succeed (spec réessai §2) */ retryable?: boolean }
```

`app/brain/task.ts` — next to `FAILURES`:
```ts
/** SDK results where another attempt can succeed; the others (budget, crash, no result) would fail the same way. */
const RETRYABLE = new Set(["error_max_turns", "error_during_execution", "error_max_structured_output_retries"]);
```
`RunTaskOptions` gains:
```ts
  /** Mode of an earlier attempt of the same task: no new classification. */
  mode?: Mode;
  /** « oui pour tout » was answered in an earlier attempt of the same task. */
  acceptAll?: boolean;
```
In `runTask`: `let acceptAll = o.acceptAll === true && !o.restricted;` (replaces `let acceptAll = false;`), and
```ts
      const mode = o.mode ?? await classify(o.command, o.resume?.previous);
```
The three `failed` returns become:
```ts
      if (!result) return finish({ type: "failed", reason: "La session s'est terminée sans résultat.", retryable: false });
      if (result.subtype !== "success" || result.is_error) {
        return finish({ type: "failed", reason: FAILURES[result.subtype] ?? "Échec de la tâche.", retryable: RETRYABLE.has(result.subtype) });
      }
```
```ts
      return finish({ type: "failed", reason: `Erreur : ${err instanceof Error ? err.message : String(err)}`, retryable: false });
```

`app/core/orchestrator.ts` — `BrainPort`:
```ts
export interface BrainPort {
  run(command: string, confirmer: Confirmer, onEvent: (e: BrainEvent) => void, preferences?: string[],
    context?: ConversationContext, memory?: MemoryContext, workdir?: string,
    /** A retry keeps the first attempt's mode and « tout accepter » (spec réessai §3). */
    extra?: { mode?: Mode; acceptAll?: boolean }): { stop(): void };
}
```
(import `Mode` from `../brain/policy.js` if not already imported.)

`app/electron/main.ts` brain wiring:
```ts
    run: (command, confirmer, onEvent, preferences, context, memory, workdir, extra) =>
      runTask({ command, settings: { ...loadBrainSettings(), ...(workdir ? { projectDir: workdir } : {}) }, confirmer, onEvent,
        preferences, resume: context, memory, restricted: workdir !== undefined, mode: extra?.mode, acceptAll: extra?.acceptAll }),
```

- [ ] **Step 4: Run to verify they pass**

Run: `cd app && npx vitest run brain && npx tsc --noEmit`
Expected: PASS, no type errors.

- [ ] **Step 5: Commit**

```bash
git add app/brain app/core/orchestrator.ts app/electron/main.ts
git commit -m "feat(brain): retryable failures, imposed mode and initial « tout accepter » for retries"
```

---

### Task 2: `core/retry.ts` — decision, instruction, lines

**Files:**
- Create: `app/core/retry.ts`
- Modify: `app/core/lines.ts:42-46` (`outcomeLine`)
- Modify: `app/core/phrases.ts` (prepared phrase)
- Test: `app/core/tests/retry.test.ts`, `app/core/tests/lines-settings.test.ts` (or the file that already tests `outcomeLine`; find it with `grep -rln outcomeLine app/core/tests`)

**Interfaces:**
- Consumes: `TaskOutcome` (`failed.retryable` from Task 1).
- Produces:
  - `export const MAX_ATTEMPTS = 3;`
  - `export interface AttemptInfo { attempt: number; refused: boolean; improvement: boolean; sessionId: string | null }`
  - `export function retryReason(outcome: TaskOutcome, info: AttemptInfo): string | null` — the reason to retry, or `null`.
  - `export function retryPrompt(reason: string, attempt: number): string` — `attempt` = number of the new attempt.
  - `export function retryLine(attempt: number): Line` — `{ jp: "失敗。再度実行します。", fr: "Échec — nouvelle tentative (<attempt>/3)" }`.
  - `outcomeLine(o, actions, attempts = 1)`.

- [ ] **Step 1: Write the failing tests** — `app/core/tests/retry.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { outcomeLine } from "../lines.js";
import { PREPARED_PHRASES } from "../phrases.js";
import { MAX_ATTEMPTS, retryLine, retryPrompt, retryReason } from "../retry.js";

const SUMMARY = { status: "failure" as const, jp: "告。失敗しました。", fr: "Le build casse encore.", chips: [] };
const info = { attempt: 1, refused: false, improvement: false, sessionId: "s1" };

describe("retryReason", () => {
  it("retries a failure Claude reports, and retryable SDK failures", () => {
    expect(retryReason({ type: "done", mode: "execution", summary: SUMMARY, estimatedCostUsd: 0 }, info)).toBe("Le build casse encore.");
    expect(retryReason({ type: "failed", reason: "Nombre maximal d'étapes atteint.", retryable: true }, info)).toBe("Nombre maximal d'étapes atteint.");
  });

  it("never retries a success, a stop, a non-retryable failure, a refusal, an improvement or a session without id", () => {
    const failed = { type: "failed" as const, reason: "x", retryable: true };
    expect(retryReason({ type: "done", mode: "analyse", summary: { ...SUMMARY, status: "success" }, estimatedCostUsd: 0 }, info)).toBeNull();
    expect(retryReason({ type: "stopped" }, info)).toBeNull();
    expect(retryReason({ type: "failed", reason: "Erreur : réseau", retryable: false }, info)).toBeNull();
    expect(retryReason({ type: "failed", reason: "Erreur : réseau" }, info)).toBeNull();
    expect(retryReason(failed, { ...info, refused: true })).toBeNull();
    expect(retryReason(failed, { ...info, improvement: true })).toBeNull();
    expect(retryReason(failed, { ...info, sessionId: null })).toBeNull();
  });

  it("stops after 3 attempts in total", () => {
    const failed = { type: "failed" as const, reason: "x", retryable: true };
    expect(MAX_ATTEMPTS).toBe(3);
    expect(retryReason(failed, { ...info, attempt: 2 })).toBe("x");
    expect(retryReason(failed, { ...info, attempt: 3 })).toBeNull();
  });
});

describe("retry texts", () => {
  it("asks Claude for a different approach, with the attempt number", () => {
    expect(retryPrompt("Le build casse encore.", 2)).toBe(
      "La tentative précédente a échoué : Le build casse encore. Trouve la cause de cet échec et corrige-la pour réussir la tâche ; si cette approche ne peut pas aboutir, essaie-en une autre. Tentative 2/3.");
  });

  it("says the failure and the new attempt; the Japanese phrase is prepared", () => {
    expect(retryLine(2)).toEqual({ jp: "失敗。再度実行します。", fr: "Échec — nouvelle tentative (2/3)" });
    expect(PREPARED_PHRASES).toContain("失敗。再度実行します。");
  });

  it("the report tells on which attempt it succeeded, or after how many it failed", () => {
    const ok = { type: "done" as const, mode: "execution" as const, summary: { ...SUMMARY, status: "success" as const, fr: "Build réparé." }, estimatedCostUsd: 0 };
    expect(outcomeLine(ok, 3, 1).fr).toBe("Build réparé.");
    expect(outcomeLine(ok, 3, 2).fr).toBe("Réussi à la 2ᵉ tentative. Build réparé.");
    expect(outcomeLine({ type: "done", mode: "execution", summary: SUMMARY, estimatedCostUsd: 0 }, 0, 3).fr)
      .toBe("Le build casse encore. (après 3 tentatives)");
    expect(outcomeLine({ type: "failed", reason: "Erreur : réseau", retryable: false }, 0, 2).fr).toBe("Erreur : réseau (après 2 tentatives)");
  });
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `cd app && npx vitest run core/tests/retry.test.ts`
Expected: FAIL — cannot resolve `../retry.js`.

- [ ] **Step 3: Implement** — `app/core/retry.ts`:

```ts
import type { TaskOutcome } from "../brain/events.js";
import type { Line } from "./lines.js";

/** Spec réessai §1: the first attempt plus two more. */
export const MAX_ATTEMPTS = 3;

/** What the orchestrator knows about the attempt that just ended. */
export interface AttemptInfo {
  attempt: number;
  /** a confirmation of this attempt was refused (no, click Non, or no answer) */
  refused: boolean;
  /** an improvement of the Sage's own code (projet 3c) has its own checks */
  improvement: boolean;
  sessionId: string | null;
}

/** Why another attempt is worth it (spec réessai §2), or null. */
export function retryReason(o: TaskOutcome, a: AttemptInfo): string | null {
  if (a.attempt >= MAX_ATTEMPTS || a.refused || a.improvement || !a.sessionId) return null;
  if (o.type === "done") return o.summary.status === "failure" ? o.summary.fr : null;
  if (o.type === "failed") return o.retryable === true ? o.reason : null;
  return null;
}

/** Sent in the resumed session: Claude remembers what it tried. */
export function retryPrompt(reason: string, attempt: number): string {
  return `La tentative précédente a échoué : ${reason} Trouve la cause de cet échec et corrige-la pour réussir la tâche ; si cette approche ne peut pas aboutir, essaie-en une autre. Tentative ${attempt}/${MAX_ATTEMPTS}.`;
}

export function retryLine(attempt: number): Line {
  return { jp: "失敗。再度実行します。", fr: `Échec — nouvelle tentative (${attempt}/${MAX_ATTEMPTS})` };
}
```

Note: `retryPrompt("Le build casse encore.", 2)` must produce « …échoué : Le build casse encore. Trouve… » — the reason keeps its own final period; if a reason has none, that is acceptable.

`app/core/lines.ts`:
```ts
/** `actions` = tool calls actually performed (not denied), announced after a stop (spec §5); `attempts` > 1 after retries. */
export function outcomeLine(o: TaskOutcome, actions: number, attempts = 1): Line {
  const after = attempts > 1 ? ` (après ${attempts} tentatives)` : "";
  if (o.type === "done") {
    if (o.summary.status === "failure") return { jp: o.summary.jp, fr: `${o.summary.fr}${after}` };
    return { jp: o.summary.jp, fr: attempts > 1 ? `Réussi à la ${attempts}ᵉ tentative. ${o.summary.fr}` : o.summary.fr };
  }
  if (o.type === "failed") return { jp: "告。失敗しました。", fr: `${o.reason}${after}` };
  return { jp: "了。停止しました。", fr: actions ? `Arrêté. ${actions} action(s) déjà effectuée(s).` : "Arrêté. Aucune action effectuée." };
}
```

`app/core/phrases.ts`: import `retryLine` from `./retry.js` and add `retryLine(2).jp,` to `PREPARED_PHRASES`.

- [ ] **Step 4: Run to verify they pass**

Run: `cd app && npx vitest run core && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/core/retry.ts app/core/lines.ts app/core/phrases.ts app/core/tests/retry.test.ts
git commit -m "feat(core): retry decision, instruction and lines"
```

---

### Task 3: Reducer — `retry` sub-state, `attemptFailed`, `retryTask`

**Files:**
- Modify: `app/core/types.ts` (`SageState`, `Input`, `Effect`, `View`)
- Modify: `app/core/state.ts` (`INITIAL`, `reduce`, `onBrain`, `toView`)
- Test: `app/core/tests/state.test.ts`

**Interfaces:**
- Consumes: `retryLine(attempt)` (Task 2), `outcomeLine(o, actions, attempts)` (Task 2).
- Produces:
  - `SageState.retry: { attempt: number; max: number; stage: "failed" | "retrying"; sayId: string | null } | null` (`INITIAL.retry = null`).
  - `Input` `{ type: "attemptFailed"; attempt: number; max: number }` — `attempt` = number of the attempt about to start.
  - `Effect` `{ type: "retryTask"; attempt: number }`.
  - `View.retry?: { attempt: number; max: number; stage: "failed" | "retrying" } | null`.

- [ ] **Step 1: Write the failing tests** — append to `app/core/tests/state.test.ts` (inside the top-level `describe("reduce", …)` before its closing `});`, or as a new describe at the end):

```ts
describe("retry", () => {
  const working2 = () => run([brain({ type: "tool", tool: "Read", detail: "Read a.ts" })], working()).state;

  it("an attempt that failed shows the failure, clears the tools and says the retry line", () => {
    const r = reduce(working2(), { type: "attemptFailed", attempt: 2, max: 3 });
    expect(r.state.phase).toBe("travail");
    expect(r.state.tools).toEqual([]);
    expect(r.state.retry).toMatchObject({ attempt: 2, max: 3, stage: "failed" });
    expect(r.effects).toEqual([{ type: "say", id: r.state.retry!.sayId, jp: "失敗。再度実行します。", fr: "Échec — nouvelle tentative (2/3)" }]);
    expect(toView(r.state, null, true, true).retry).toEqual({ attempt: 2, max: 3, stage: "failed" });
  });

  it("when the line ends, the new attempt starts", () => {
    const failed = reduce(working2(), { type: "attemptFailed", attempt: 2, max: 3 }).state;
    const r = reduce(failed, { type: "speechEnded", id: failed.retry!.sayId! });
    expect(r.state.retry).toMatchObject({ stage: "retrying", attempt: 2 });
    expect(r.effects).toEqual([{ type: "retryTask", attempt: 2 }]);
  });

  it("is ignored at rest", () => {
    expect(reduce(INITIAL, { type: "attemptFailed", attempt: 2, max: 3 }).state).toBe(INITIAL);
  });

  it("the final report counts the attempts and the retry state ends", () => {
    const s = { ...working(), retry: { attempt: 2, max: 3, stage: "retrying" as const, sayId: null } };
    const r = reduce(s, brain({ type: "done", mode: "execution", estimatedCostUsd: 0,
      summary: { status: "success", jp: "告。成功しました。", fr: "Réparé.", chips: [] } }));
    expect(r.state.retry).toBeNull();
    expect(r.effects[0]).toMatchObject({ type: "say", fr: "Réussi à la 2ᵉ tentative. Réparé." });
  });

  it("a retry does not greet the mode a second time", () => {
    const s = { ...working(), retry: { attempt: 2, max: 3, stage: "retrying" as const, sayId: null } };
    expect(reduce(s, brain({ type: "mode", mode: "execution" })).effects).toEqual([]);
  });
});
```

(`INITIAL` and `toView` are already imported by this file; `reduce` too.)

- [ ] **Step 2: Run to verify they fail**

Run: `cd app && npx vitest run core/tests/state.test.ts`
Expected: FAIL — `attemptFailed` unhandled (state unchanged), `retry` undefined.

- [ ] **Step 3: Implement**

`app/core/types.ts`:
```ts
/** Between two attempts of the same task (spec réessai §3). */
export interface RetryState { attempt: number; max: number; stage: "failed" | "retrying"; sayId: string | null }
```
`SageState` gains `retry: RetryState | null;`. `Input` gains `| { type: "attemptFailed"; attempt: number; max: number }`. `Effect` gains `| { type: "retryTask"; attempt: number }`. `View` gains:
```ts
  /** Failure of an attempt, then the new attempt (panels in app/ui/panels.ts). */
  retry?: { attempt: number; max: number; stage: "failed" | "retrying" } | null;
```

`app/core/state.ts`:
- `INITIAL` gains `retry: null`.
- import `retryLine` from `./retry.js`.
- In `onBrain`, the terminal case:
```ts
    case "done":
    case "failed":
    case "stopped": {
      const actions = s.tools.filter((t) => !t.denied).length;
      const [state, eff] = say({ ...s, phase: "annonce", confirms: [], outcome: e, retry: null }, outcomeLine(e, actions, s.retry?.attempt ?? 1));
      return { state: { ...state, announceId: eff.id }, effects: [eff] };
    }
```
- In `reduce`, `speechEnded` becomes:
```ts
    case "speechEnded":
      if (s.retry?.stage === "failed" && input.id === s.retry.sayId) {
        return { state: { ...s, retry: { ...s.retry, stage: "retrying", sayId: null } }, effects: [{ type: "retryTask", attempt: s.retry.attempt }] };
      }
      if (input.id === s.askedId) return { state: { ...s, asked: true }, effects: [] };
      return s.phase === "annonce" && input.id === s.announceId ? { state: rest(s), effects: [] } : same;
```
- New case in `reduce`:
```ts
    case "attemptFailed": {
      if (!ACTIVE.has(s.phase)) return same;
      const [state, eff] = say({ ...s, phase: "travail", tools: [], scene: EMPTY_SCENE, confirms: [], askedId: null, asked: false, outcome: null },
        retryLine(input.attempt));
      return { state: { ...state, retry: { attempt: input.attempt, max: input.max, stage: "failed", sayId: eff.id } }, effects: [eff] };
    }
```
- `toView` adds `retry: s.retry ? { attempt: s.retry.attempt, max: s.retry.max, stage: s.retry.stage } : null,`.

The `mode` case already returns `same` unless the phase is `reflexion`; a retry is in `travail`, so nothing else changes there.

- [ ] **Step 4: Run to verify they pass**

Run: `cd app && npx vitest run core && npx tsc --noEmit`
Expected: PASS (fix any test object literal of `SageState` that now misses `retry` by spreading `INITIAL`).

- [ ] **Step 5: Commit**

```bash
git add app/core/types.ts app/core/state.ts app/core/tests/state.test.ts
git commit -m "feat(state): retry sub-state between attempts"
```

---

### Task 4: Orchestrator — attempts, relaunch, journal

**Files:**
- Modify: `app/core/orchestrator.ts` (`run()` cases `startTask`, `stopTask`, `answer`; new `launch()`, `live()`)
- Modify: `app/core/journal.ts:8-14` (`JournalEntry.tentatives`), `app/core/journalStore.ts` (`coerce`)
- Test: `app/core/tests/orchestrator.test.ts`, `app/core/tests/journal*.test.ts` (the store test file; find with `ls app/core/tests | grep -i journal`)

**Interfaces:**
- Consumes: `retryReason`, `retryPrompt`, `MAX_ATTEMPTS` (Task 2); `attemptFailed` input / `retryTask` effect (Task 3); `BrainPort.run(..., extra)` (Task 1).
- Produces: `JournalEntry.tentatives?: number` (set only when > 1).

- [ ] **Step 1: Write the failing tests** — in `app/core/tests/orchestrator.test.ts`, make the fake brain record `extra` (setup's `task` object and `run`):

```ts
  const task = { command: "", confirmer: null as Confirmer | null, emit: (_e: BrainEvent) => {}, stopped: false,
    preferences: undefined as string[] | undefined, context: undefined as ConversationContext | undefined,
    memory: undefined as MemoryContext | undefined, workdir: undefined as string | undefined,
    extra: undefined as { mode?: Mode; acceptAll?: boolean } | undefined, runs: 0 };
  const brain: BrainPort = {
    run: (command, confirmer, onEvent, preferences, context, memory, workdir, extra) => {
      Object.assign(task, { command, confirmer, emit: onEvent, preferences, context, memory, workdir, extra, stopped: false, runs: task.runs + 1 });
      return { stop: () => { task.stopped = true; } };
    },
  };
```
(import `type Mode` from `../../brain/policy.js`; setup also accepts `journal` already.)

Append:

```ts
describe("retry", () => {
  const FAIL = { status: "failure" as const, jp: "告。失敗しました。", fr: "Le build casse encore.", chips: [] };
  const OK = { status: "success" as const, jp: "告。成功しました。", fr: "Build réparé.", chips: [] };
  const begin = (t: ReturnType<typeof setup>) => {
    t.hear({ wake: true, command: "répare le build" });
    t.task.emit({ type: "session", apiKeySource: "none", sessionId: "sess-9" });
    t.task.emit({ type: "mode", mode: "execution" });
  };
  const failAttempt = async (t: ReturnType<typeof setup>) => {
    t.task.emit({ type: "done", mode: "execution", summary: FAIL, estimatedCostUsd: 0 });
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id); // « 失敗。再度実行します。» ends
    await tick();
  };

  it("a failure resumes the same session with a different approach, in the same mode", async () => {
    const t = setup();
    begin(t);
    await failAttempt(t);
    expect(t.task.runs).toBe(2);
    expect(t.task.command).toBe("La tentative précédente a échoué : Le build casse encore. Trouve la cause de cet échec et corrige-la pour réussir la tâche ; si cette approche ne peut pas aboutir, essaie-en une autre. Tentative 2/3.");
    expect(t.task.context).toEqual({ sessionId: "sess-9", previous: "répare le build" });
    expect(t.task.extra).toEqual({ mode: "execution", acceptAll: false });
    expect(t.spoken).toContain("失敗。再度実行します。");
  });

  it("success on the second attempt is reported as such, and counted once", async () => {
    const entries: JournalEntry[] = [];
    const t = setup({ journal: { load: () => EMPTY_JOURNAL, save: (j) => { entries.splice(0, entries.length, ...j.entries); }, warning: null } });
    begin(t);
    await failAttempt(t);
    t.task.emit({ type: "session", apiKeySource: "none", sessionId: "sess-9" });
    t.task.emit({ type: "done", mode: "execution", summary: OK, estimatedCostUsd: 0 });
    await tick();
    expect(t.views.at(-1)?.subtitle?.fr).toContain("Réussi à la 2ᵉ tentative. Build réparé.");
    const taches = entries.filter((e) => e.type === "tache");
    expect(taches).toHaveLength(1);
    expect(taches[0]).toMatchObject({ issue: "reussie", tentatives: 2 });
  });

  it("stops after 3 attempts with the final failure", async () => {
    const t = setup();
    begin(t);
    await failAttempt(t);
    await failAttempt(t);
    t.task.emit({ type: "done", mode: "execution", summary: FAIL, estimatedCostUsd: 0 });
    await tick();
    expect(t.task.runs).toBe(3);
    expect(t.orch.phase).toBe("annonce");
    expect(t.views.at(-1)?.subtitle?.fr).toContain("(après 3 tentatives)");
  });

  it("no retry after a refused or unanswered confirmation", async () => {
    const t = setup();
    begin(t);
    t.task.emit({ type: "confirm", id: "c1", kind: "action", tool: "Edit", detail: "Edit a.ts", reason: "modification de fichier" });
    t.task.emit({ type: "confirmed", id: "c1", ok: false }); // timed out
    t.task.emit({ type: "done", mode: "execution", summary: FAIL, estimatedCostUsd: 0 });
    await tick();
    expect(t.task.runs).toBe(1);
    expect(t.orch.phase).toBe("annonce");
  });

  it("Escape while the failure is announced stops everything: no new attempt", async () => {
    const t = setup();
    begin(t);
    t.task.emit({ type: "done", mode: "execution", summary: FAIL, estimatedCostUsd: 0 });
    await tick();
    t.orch.dispatch({ type: "escape" });
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id);
    await tick();
    expect(t.task.runs).toBe(1);
    expect(t.views.at(-1)?.subtitle?.fr).toBe("Arrêté. Aucune action effectuée.");
  });

  it("with the voice offline, the subtitle timer still starts the new attempt", async () => {
    const t = setup({ online: false });
    begin(t);
    await failAttempt(t);
    expect(t.task.runs).toBe(2);
  });

  it("a retry ending on a non-retryable failure is final", async () => {
    const t = setup();
    begin(t);
    await failAttempt(t);
    t.task.emit({ type: "failed", reason: "Erreur : réseau", retryable: false });
    await tick();
    expect(t.task.runs).toBe(2);
    expect(t.views.at(-1)?.subtitle?.fr).toBe("Erreur : réseau (après 2 tentatives)");
  });

  it("« tout accepter » carries over to the new attempt", async () => {
    const t = setup();
    begin(t);
    const answer = t.task.confirmer!({ id: "c1", kind: "action", tool: "Edit", detail: "Edit a.ts", reason: "modification de fichier" }, new AbortController().signal);
    t.task.emit({ type: "confirm", id: "c1", kind: "action", tool: "Edit", detail: "Edit a.ts", reason: "modification de fichier", auto: true });
    t.orch.dispatch({ type: "click", id: "c1", ok: true, all: true });
    await answer;
    t.task.emit({ type: "confirmed", id: "c1", ok: true });
    await failAttempt(t);
    expect(t.task.extra).toEqual({ mode: "execution", acceptAll: true });
  });

  it("an improvement of the Sage's own code is never retried", async () => {
    const t = setup();
    t.orch.dispatch({ type: "run", command: "Amélioration : x", prompt: "p", workdir: "/copies/k1" });
    t.task.emit({ type: "session", apiKeySource: "none", sessionId: "sess-1" });
    t.task.emit({ type: "mode", mode: "execution" });
    t.task.emit({ type: "done", mode: "execution", summary: FAIL, estimatedCostUsd: 0 });
    await tick();
    expect(t.task.runs).toBe(1);
  });
});
```
(import `EMPTY_JOURNAL`, `type JournalEntry` from `../journal.js` if not already imported.)

Journal store test (in the existing journal store test file):
```ts
  it("keeps the number of attempts of a task", () => {
    const f = join(mkdtempSync(join(tmpdir(), "j-")), "journal.json");
    writeFileSync(f, JSON.stringify({ version: 1, entries: [{ date: new Date().toISOString(), type: "tache", texte: "x", issue: "reussie", tentatives: 2 },
      { date: new Date().toISOString(), type: "tache", texte: "y", tentatives: "trois" }], remarques: {} }));
    const d = loadJournal(f).data;
    expect(d.entries[0].tentatives).toBe(2);
    expect(d.entries[1]).not.toHaveProperty("tentatives");
  });
```
(match the file's existing imports: `loadJournal`, `mkdtempSync`, `writeFileSync`, `tmpdir`, `join`.)

- [ ] **Step 2: Run to verify they fail**

Run: `cd app && npx vitest run core -t "retry|attempts"`
Expected: FAIL — `runs` stays 1, no retry line spoken, `tentatives` dropped.

- [ ] **Step 3: Implement**

`app/core/journal.ts` `JournalEntry` gains `tentatives?: number;`. `app/core/journalStore.ts` `coerce` map gains:
```ts
      ...(Number.isInteger(e.tentatives) && (e.tentatives as number) > 1 ? { tentatives: e.tentatives as number } : {}),
```

`app/core/orchestrator.ts`:

1. Imports: `MAX_ATTEMPTS, retryPrompt, retryReason` from `./retry.js`; `type Mode` from `../brain/policy.js`; `type Effect` from `./types.js` if not already.

2. Field:
```ts
  /** The task being attempted (spec réessai §3): what a new attempt needs. */
  private attempt: { e: Extract<Effect, { type: "startTask" }>; n: number; mode: Mode | null; sessionId: string | null;
    refused: boolean; acceptAll: boolean; reason: string; context?: ConversationContext } | null = null;
```

3. `live()` gains the attempts:
```ts
  private live(command: string, issue: "reussie" | "echouee" | "arretee", attempts = 1): void {
    …
    this.note({ type: "tache", texte: commandText(command), issue, ...(projet ? { projet } : {}), ...(attempts > 1 ? { tentatives: attempts } : {}) });
```

4. Replace the body of `case "startTask":` by:
```ts
      case "startTask": {
        const c = e.workdir ? null : this.conversation; // an improvement never resumes a conversation
        const context = c && this.now() - c.at <= CONVERSATION_MS ? { sessionId: c.sessionId, previous: c.previous } : undefined;
        this.continued = context !== undefined;
        if (!e.workdir) this.observe(habitOfCommand(e.command));
        this.taskFiles = [];
        this.taskStartedAt = this.now();
        this.attempt = { e, n: 1, mode: null, sessionId: context?.sessionId ?? null, refused: false, acceptAll: false, reason: "", context };
        this.launch(e.prompt ?? e.command, context);
        return;
      }
      case "retryTask": {
        const a = this.attempt;
        if (!a || !a.sessionId) return;
        a.n = e.attempt;
        a.refused = false;
        this.launch(retryPrompt(a.reason, a.n), { sessionId: a.sessionId, previous: a.e.command },
          { mode: a.mode ?? undefined, acceptAll: a.acceptAll });
        return;
      }
```

5. New method (the former `startTask` body, with the retry decision before the end-of-task bookkeeping):
```ts
  /** Runs one attempt of the current task; the end of the last attempt closes the task. */
  private launch(prompt: string, context: ConversationContext | undefined, extra?: { mode?: Mode; acceptAll?: boolean }): void {
    const a = this.attempt!;
    const e = a.e;
    const confirmer: Confirmer = (req) => {
      if (!this.ui.canConfirm && !this.voice.online) return Promise.resolve(false);
      return new Promise<Answer>((resolve) => this.pending.set(req.id, resolve));
    };
    this.task = this.brain.run(prompt, confirmer, (event) => {
      if (this.attempt !== a) return; // a stopped task's late events
      if (event.type === "session" && event.sessionId) a.sessionId = event.sessionId;
      if (event.type === "mode") a.mode = event.mode;
      if (event.type === "confirm") this.confirmReasons.set(event.id, event.reason);
      if (event.type === "confirmed" && !event.ok) a.refused = true;
      if (event.type === "tool" && event.file) this.taskFiles.push(event.file);
      if (event.type === "done" || event.type === "failed") {
        const reason = retryReason(event, { attempt: a.n, refused: a.refused, improvement: e.workdir !== undefined, sessionId: a.sessionId });
        if (reason !== null) {
          a.reason = reason;
          this.task = null;
          for (const resolve of this.pending.values()) resolve(false);
          this.pending.clear();
          this.dispatch({ type: "attemptFailed", attempt: a.n + 1, max: MAX_ATTEMPTS });
          return;
        }
      }
      if (event.type === "done" || event.type === "stopped") {
        this.conversation = a.sessionId ? { sessionId: a.sessionId, previous: e.command, at: this.now() } : null;
      } else if (event.type === "failed") {
        this.conversation = null; // a broken session is not resumed
      }
      const g = this.opts.growth;
      if ((event.type === "done" || event.type === "failed" || event.type === "stopped") && this.growthData && g) {
        const mode = event.type === "done" ? event.mode : this.state.mode;
        const success = event.type === "done" && event.summary.status === "success";
        const data = this.growthData;
        if (mode) {
          this.safely(() => this.apply(record(data, { type: "task", mode, success, files: this.taskFiles },
            g.objectif, new Date().toISOString())));
        }
        if (event.type === "done") this.safely(() => this.learn(event.summary));
      }
      if (event.type === "done" || event.type === "failed" || event.type === "stopped") {
        const issue = event.type === "done" && event.summary.status === "success" ? "reussie" : event.type === "stopped" ? "arretee" : "echouee";
        this.safely(() => this.live(e.command, issue, a.n));
        const cause = this.causeRuns.get(e.command);
        if (cause && this.suggestionsData) {
          this.causeRuns.delete(e.command);
          this.saveSuggestions(setEtat(this.suggestionsData, cause, "faite", new Date(this.now())));
        }
        if (e.workdir && this.improving?.dir === e.workdir) {
          const ok = event.type === "done" && event.summary.status === "success";
          void this.finishImprovement(ok, event.type === "done" ? event.summary.fr : "");
        } else {
          this.safely(() => this.detectAll());
        }
        this.task = null;
        this.attempt = null;
        for (const resolve of this.pending.values()) resolve(false);
        this.pending.clear();
      }
      this.dispatch({ type: "brain", event });
    }, this.growthData?.preferences.map((p) => p.texte) ?? [], context,
    this.memoryData && this.opts.memory
      ? { ...memoryContext(this.memoryData, this.opts.memory.projectDir, new Date(this.now())), ton: toneLine(this.stage) }
      : { ton: toneLine(this.stage) }, e.workdir, extra);
  }
```
Note: the first attempt calls `launch` without `extra`, so `brain.run` receives `undefined` as 8th argument (existing tests that inspect `run` arguments are unaffected). Check first whether `ConversationContext` is imported in `orchestrator.ts` (it is used by `this.conversation`).

6. `stopTask`: before `if (this.task)`, handle the gap between attempts:
```ts
      case "stopTask":
        if (!this.task && this.attempt && this.state.retry) { // Escape / « stop » between two attempts
          const a = this.attempt;
          this.attempt = null;
          this.safely(() => this.live(a.e.command, "arretee", a.n)); // a.n = the attempt that failed; the next one never ran
          this.dispatch({ type: "brain", event: { type: "stopped" } });
          return;
        }
        if (this.task) {
```

7. `answer` for a task confirmation: after `const resolve = this.pending.get(e.id);`, record « tout accepter »:
```ts
        if (resolve && e.all && this.attempt) this.attempt.acceptAll = true;
```

- [ ] **Step 4: Run to verify they pass**

Run: `cd app && npx vitest run core && npx tsc --noEmit`
Expected: PASS (all existing orchestrator tests still green: they emit no `session` event with a failing `done`, or use non-retryable `failed`, so they are not retried).

- [ ] **Step 5: Commit**

```bash
git add app/core
git commit -m "feat(orchestrator): up to 3 attempts, resumed session, journal counts attempts"
```

---

### Task 5: Panels « Failed » (E4 → E1) and « Repeating attempt »

**Files:**
- Create: `app/ui/panels.ts`
- Modify: `app/ui/index.html` (mount point inside `#sage`), `app/ui/render.ts` (call), `app/ui/sage.css` (section `/* ---- retry panels ---- */ … /* ---- end retry panels ---- */`)
- Test: `app/ui/tests/panels.test.ts`

**Interfaces:**
- Consumes: `View.retry` (Task 3), `View.animations`.
- Produces (4b reuses them):
  - `export function panelsMarkup(): string` — static markup of `#retry` children (attempt + failed layers), no user text.
  - `export function showRetry(doc: Document, r: { stage: "failed" | "retrying"; attempt: number; max: number } | null, still: boolean): void` — sets `#retry` `data-stage` (`""` | `failed` | `retrying`), `data-still` (`on`/`off`), the counter text `#retry-count` (`2/3`), and restarts the CSS animations when the stage changes.

- [ ] **Step 1: Write the failing tests** — `app/ui/tests/panels.test.ts`:

```ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { render } from "../render.js";
import type { View } from "../../core/types.js";

const body = readFileSync(join(import.meta.dirname, "../index.html"), "utf8").replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
const css = readFileSync(join(import.meta.dirname, "../sage.css"), "utf8");
const base: View = { phase: "travail", mode: "execution", command: "répare", tools: [], confirm: null, outcome: null, subtitle: null, warning: null,
  voiceOnline: true, micOnline: true, celebration: null, growth: null };
const retry = () => document.getElementById("retry")!;

describe("retry panels", () => {
  beforeEach(() => { document.body.innerHTML = body; });

  it("shows the failure, then the new attempt with its number", () => {
    render(document, { ...base, retry: { stage: "failed", attempt: 2, max: 3 } });
    expect(retry().dataset.stage).toBe("failed");
    expect(retry().querySelector(".failed .kl")!.textContent).toBe("失");
    expect(retry().querySelector(".failed .kr")!.textContent).toBe("敗");
    expect([...retry().querySelectorAll(".failed .big")].map((e) => e.textContent)).toEqual(["FAILURE", "FAILURE"]);
    render(document, { ...base, retry: { stage: "retrying", attempt: 2, max: 3 } });
    expect(retry().dataset.stage).toBe("retrying");
    expect(retry().querySelector(".attempt .kl")!.textContent).toBe("再度");
    expect(document.getElementById("retry-count")!.textContent).toBe("2/3");
  });

  it("is hidden without a retry, and still when animations are reduced", () => {
    render(document, base);
    expect(retry().dataset.stage).toBe("");
    render(document, { ...base, animations: "reduit", retry: { stage: "failed", attempt: 2, max: 3 } });
    expect(retry().dataset.still).toBe("on");
  });

  it("has no cracks on the failure", () => {
    render(document, { ...base, retry: { stage: "failed", attempt: 2, max: 3 } });
    expect(retry().querySelector(".failed")).not.toBeNull();
    expect(retry().querySelector(".failed svg")).toBeNull();
  });

  it("is comfortable for the eyes: no bright flash, no endless fast animation", () => {
    const section = css.slice(css.indexOf("/* ---- retry panels ---- */"), css.indexOf("/* ---- end retry panels ---- */"));
    expect(section.length).toBeGreaterThan(100);
    expect(section).not.toMatch(/brightness\((?:[2-9]|1\.[1-9])/);   // nothing brighter than normal
    expect(section).not.toMatch(/background:\s*#fff\b/);
    for (const m of section.matchAll(/animation:[^;]*?([\d.]+)s[^;]*infinite/g)) expect(Number(m[1]), m[0]).toBeGreaterThanOrEqual(10);
    expect(section).toMatch(/prefers-reduced-motion/);
  });
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `cd app && npx vitest run ui/tests/panels.test.ts`
Expected: FAIL — `#retry` is null.

- [ ] **Step 3: Implement**

`app/ui/index.html`: inside `#sage`, after the `#panel` block and before `#report`, add `<div id="retry" data-stage="" data-still="off"></div>`.

`app/ui/panels.ts`:
```ts
/** The « Repeating attempt » and « Failed » panels (spec réessai §4), reused by the evolution (projet 4b). Static markup, never user text. */
export function panelsMarkup(): string {
  return `
    <div class="attempt"><div class="shake"><div class="rays c"></div><div class="speed c"></div><div class="ring r2 c"></div><div class="ring r1 c"></div>
      <div class="core c"></div><div class="wave c"></div>
      <div class="kj kl">再度</div><div class="kj kr">実行</div><div class="mid">Repeating<br>attempt</div></div>
      <div class="cap">Repeating attempt. <span id="retry-count"></span></div></div>
    <div class="failed"><div class="shake"><div class="speed c"></div><div class="big top">FAILURE</div><div class="big bot">FAILURE</div>
      <div class="waveR c"></div><div class="kj kl">失</div><div class="kj kr">敗</div><div class="mid">Failed</div></div>
      <div class="cap">Failed.</div></div>
    <div class="shut t"></div><div class="shut b"></div>`;
}

export function showRetry(doc: Document, r: { stage: "failed" | "retrying"; attempt: number; max: number } | null, still: boolean): void {
  const root = doc.getElementById("retry");
  if (!root) return;
  if (!root.firstElementChild) root.innerHTML = panelsMarkup();
  const stage = r?.stage ?? "";
  root.dataset.still = still ? "on" : "off";
  const count = doc.getElementById("retry-count");
  if (count) count.textContent = r ? `${r.attempt}/${r.max}` : "";
  if (root.dataset.stage === stage) return;
  root.dataset.stage = "";
  void (root as HTMLElement).offsetWidth; // restart the CSS animations of the new stage
  root.dataset.stage = stage;
}
```

`app/ui/render.ts`: `import { showRetry } from "./panels.js";` and, near the other dataset updates in `render`:
```ts
  showRetry(doc, v.retry ?? null, v.animations === "reduit");
```

`app/ui/sage.css` — append (ported from the validated mockups `echec-final.html` E4 → E1 and `evolution-v4.html`; `--s` drives the shake amplitude):
```css
/* ---- retry panels ---- */
#retry { position: absolute; inset: 0; z-index: 30; pointer-events: none; display: none; overflow: hidden;
  font-family: "Hiragino Mincho ProN", Georgia, serif; color: #fff; }
#retry[data-stage="failed"], #retry[data-stage="retrying"] { display: block; }
#retry > div, #retry .shake { position: absolute; inset: 0; }
#retry .c { position: absolute; left: 50%; top: 50%; translate: -50% -50%; }
#retry .cap { position: absolute; left: 50%; top: 5%; translate: -50% 0; font: italic 15px Georgia, serif; white-space: nowrap; text-shadow: 0 0 6px #000; }
#retry .kj { position: absolute; top: 50%; translate: 0 -50%; font-size: 72px; font-weight: 800; }
#retry .kl { left: 7%; } #retry .kr { right: 7%; }
#retry .mid { position: absolute; left: 50%; top: 50%; translate: -50% -50%; font: 700 18px Georgia, serif; text-align: center; line-height: 1.15; }
#retry .attempt { background: radial-gradient(circle at 50% 50%, #17425a 0%, #07142a 62%); opacity: 0; }
#retry .attempt .rays { width: 140%; aspect-ratio: 1; border-radius: 50%; background: repeating-conic-gradient(rgba(234,255,251,.4) 0 .5deg, transparent .5deg 9deg);
  -webkit-mask: radial-gradient(circle, transparent 8%, #000 10%, transparent 55%); mask: radial-gradient(circle, transparent 8%, #000 10%, transparent 55%);
  animation: retry-spin 60s linear infinite; }
#retry .attempt .core { width: 15%; aspect-ratio: 1; border-radius: 50%; background: radial-gradient(circle, #f4fffd 0 28%, #7ff0e4 55%, transparent 72%);
  filter: drop-shadow(0 0 22px #5ff5e6); }
#retry .attempt .ring { border-radius: 50%; border: 2px solid rgba(234,255,251,.7); }
#retry .attempt .r1 { width: 30%; aspect-ratio: 1; border-style: dashed; animation: retry-spin 14s linear infinite; }
#retry .attempt .r2 { width: 42%; aspect-ratio: 1; border-width: 1px; border-color: #6aa8ff; animation: retry-spin 20s linear infinite reverse; }
#retry .attempt .kj { color: #e8fbff; text-shadow: 0 0 14px rgba(95,245,230,.7); }
#retry .attempt .mid { color: #0b1b2b; background: rgba(234,255,251,.85); padding: 8px 14px; border-radius: 4px; }
#retry .failed { background: radial-gradient(circle, #5a1d2a 0%, #2d0b14 45%, #12040a 85%); opacity: 0; }
#retry .failed .big { position: absolute; left: 50%; translate: -50% 0; font: 900 110px Impact, "Arial Black", sans-serif; letter-spacing: 6px;
  color: rgba(200,90,110,.32); -webkit-text-stroke: 2px rgba(255,200,210,.6); white-space: nowrap; }
#retry .failed .top { top: -16px; } #retry .failed .bot { bottom: -16px; transform: scaleY(-1); }
#retry .failed .kj { font-size: 88px; color: #f1c9d0; text-shadow: 0 0 12px rgba(200,80,100,.6); }
#retry .failed .mid { font-size: 22px; color: #f6dde2; }
#retry .wave, #retry .waveR { aspect-ratio: 1; border-radius: 50%; opacity: 0; }
#retry .wave { width: 8%; border: 6px solid rgba(234,255,251,.8); }
#retry .waveR { width: 2%; border: 14px solid rgba(240,160,180,.75); }
#retry .speed { width: 160%; aspect-ratio: 1; border-radius: 50%; opacity: 0;
  background: repeating-conic-gradient(rgba(234,255,251,.55) 0 .35deg, transparent .35deg 4deg);
  -webkit-mask: radial-gradient(circle, transparent 22%, #000 30%, transparent 62%); mask: radial-gradient(circle, transparent 22%, #000 30%, transparent 62%); }
#retry .failed .speed { background: repeating-conic-gradient(rgba(240,170,185,.45) 0 .35deg, transparent .35deg 4deg); }
#retry .shut { position: absolute; left: 0; right: 0; height: 50%; background: #03060c; scale: 1 0; z-index: 5; }
#retry .shut.t { top: 0; transform-origin: 50% 0; } #retry .shut.b { bottom: 0; transform-origin: 50% 100%; }

@keyframes retry-spin { to { rotate: 360deg; } }
@keyframes retry-shake { 0% { translate: 0 0; } 12% { translate: calc(var(--s) * -1px) calc(var(--s) * .6px); } 26% { translate: calc(var(--s) * .9px) calc(var(--s) * -.7px); }
  42% { translate: calc(var(--s) * -.6px) calc(var(--s) * .5px); } 60% { translate: calc(var(--s) * .35px) calc(var(--s) * -.3px); } 100% { translate: 0 0; } }
@keyframes retry-slamL { 0% { translate: -160px -50%; scale: 1.8; opacity: 0; } 55% { translate: 8px -50%; scale: .96; opacity: 1; } 100% { translate: 0 -50%; scale: 1; opacity: 1; } }
@keyframes retry-slamR { 0% { translate: 160px -50%; scale: 1.8; opacity: 0; } 55% { translate: -8px -50%; scale: .96; opacity: 1; } 100% { translate: 0 -50%; scale: 1; opacity: 1; } }
@keyframes retry-heavy { 0% { scale: 3.2; opacity: 0; filter: blur(4px); } 40% { scale: .9; opacity: 1; filter: none; } 55% { scale: 1.05; } 100% { scale: 1; opacity: 1; } }
@keyframes retry-split { 0%, 100% { text-shadow: 0 0 12px rgba(200,80,100,.6); } 20% { text-shadow: -6px 0 0 rgba(255,120,150,.8), 6px 0 0 rgba(120,200,255,.5); }
  50% { text-shadow: -2px 0 0 rgba(255,120,150,.6), 2px 0 0 rgba(120,200,255,.3); } }
@keyframes retry-pushL { 0% { translate: -260px -50%; } 60% { translate: 14px -50%; } 100% { translate: 0 -50%; } }
@keyframes retry-pushR { 0% { translate: 260px -50%; } 60% { translate: -14px -50%; } 100% { translate: 0 -50%; } }
@keyframes retry-dropT { 0% { translate: -50% -140px; } 60% { translate: -50% 6px; } 100% { translate: -50% 0; } }
@keyframes retry-dropB { 0% { translate: -50% 140px; } 60% { translate: -50% -6px; } 100% { translate: -50% 0; } }
@keyframes retry-wave { 0% { width: 8%; opacity: .9; } 100% { width: 120%; opacity: 0; } }
@keyframes retry-waveR { 0% { width: 2%; opacity: 1; border-width: 14px; } 100% { width: 160%; opacity: 0; border-width: 2px; } }
@keyframes retry-lines { 0% { opacity: 0; scale: .6; } 20% { opacity: .9; } 100% { opacity: 0; scale: 1.5; } }
@keyframes retry-implode { to { scale: .05; opacity: 0; } }
@keyframes retry-coreDie { to { filter: drop-shadow(0 0 4px #6a2231) grayscale(1); scale: .3; opacity: .4; } }
@keyframes retry-show { from { opacity: 1; } to { opacity: 1; } }
@keyframes retry-hideAt { to { opacity: 0; } }
@keyframes retry-shutter { 0% { scale: 1 0; } 45%, 55% { scale: 1 1; } 100% { scale: 1 0; } }
@keyframes retry-out { to { opacity: 0; } }

/* Failed (E4 → E1): the attempt collapses and goes out, a beat of stillness, then the heavy slam — no crack */
#retry[data-stage="failed"] .attempt { opacity: 1; animation: retry-hideAt .01s linear .43s forwards; }
#retry[data-stage="failed"] .attempt .ring, #retry[data-stage="failed"] .attempt .rays { animation: retry-implode .36s cubic-bezier(.6,0,.9,.5) forwards; }
#retry[data-stage="failed"] .attempt .core { animation: retry-coreDie .36s cubic-bezier(.6,0,.9,.5) forwards; }
#retry[data-stage="failed"] .attempt .kj, #retry[data-stage="failed"] .attempt .mid { transition: scale .3s, opacity .3s; scale: .2; opacity: 0; }
#retry[data-stage="failed"] .failed { animation: retry-show .01s linear .43s forwards; }
#retry[data-stage="failed"] .failed .shake { --s: 24; animation: retry-shake .5s ease-out .52s, retry-shake .5s ease-out .84s; }
#retry[data-stage="failed"] .failed .kl { animation: retry-pushL .34s cubic-bezier(.2,.9,.3,1.2) .43s both, retry-heavy .42s cubic-bezier(.2,.9,.3,1.2) .43s both, retry-split .5s ease-out .6s; }
#retry[data-stage="failed"] .failed .kr { animation: retry-pushR .34s cubic-bezier(.2,.9,.3,1.2) .49s both, retry-heavy .42s cubic-bezier(.2,.9,.3,1.2) .49s both, retry-split .5s ease-out .66s; }
#retry[data-stage="failed"] .failed .mid { animation: retry-heavy .4s cubic-bezier(.2,.9,.3,1.2) .55s both; }
#retry[data-stage="failed"] .failed .top { animation: retry-dropT .4s cubic-bezier(.2,.9,.3,1.5) .51s both; }
#retry[data-stage="failed"] .failed .bot { animation: retry-dropB .4s cubic-bezier(.2,.9,.3,1.5) .51s both; }
#retry[data-stage="failed"] .failed .waveR { animation: retry-waveR .7s cubic-bezier(.1,.7,.3,1) .43s; }
#retry[data-stage="failed"] .failed .speed { animation: retry-lines .55s ease-out .43s; }

/* Repeating attempt: a dark shutter, then the kanji slam, the ring whirls, then the panel leaves the work scene */
#retry[data-stage="retrying"] { animation: retry-out .4s ease-in 1.5s forwards; }
#retry[data-stage="retrying"] .shut { animation: retry-shutter .24s ease-in-out; }
#retry[data-stage="retrying"] .attempt { opacity: 1; }
#retry[data-stage="retrying"] .attempt .shake { --s: 20; animation: retry-shake .42s ease-out .16s; }
#retry[data-stage="retrying"] .attempt .kl { animation: retry-slamL .32s cubic-bezier(.2,.9,.3,1.2) .1s both; }
#retry[data-stage="retrying"] .attempt .kr { animation: retry-slamR .32s cubic-bezier(.2,.9,.3,1.2) .17s both; }
#retry[data-stage="retrying"] .attempt .mid { animation: retry-heavy .3s cubic-bezier(.2,.9,.3,1.2) .24s both; }
#retry[data-stage="retrying"] .attempt .wave { animation: retry-wave .7s cubic-bezier(.1,.7,.3,1) .2s; }
#retry[data-stage="retrying"] .attempt .speed { animation: retry-lines .55s ease-out .1s; }

/* Reduced motion: the panels appear still, in a fade */
#retry[data-still="on"] *, #retry[data-still="on"] { animation: none !important; transition: none !important; }
#retry[data-still="on"][data-stage="failed"] .attempt { display: none; }
#retry[data-still="on"][data-stage="failed"] .failed { opacity: 1; }
#retry[data-still="on"][data-stage="retrying"] { display: none; } /* still: the subtitle says the new attempt, the work scene stays visible */
@media (prefers-reduced-motion: reduce) {
  #retry *, #retry { animation: none !important; transition: none !important; }
  #retry[data-stage="failed"] .attempt { display: none; }
  #retry[data-stage="failed"] .failed { opacity: 1; }
  #retry[data-stage="retrying"] { display: none; }
}
/* ---- end retry panels ---- */
```

- [ ] **Step 4: Run to verify they pass**

Run: `cd app && npx vitest run ui && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/ui
git commit -m "feat(ui): Failed (E4 → E1) and Repeating attempt panels"
```

---

### Task 6: Fake mode, end-to-end and spec note

**Files:**
- Modify: `app/electron/fake.ts` (`fakeBrain`)
- Modify: `app/e2e/scene.test.ts:43-49` (timeout for three attempts)
- Create: `app/e2e/retry.test.ts`
- Modify: `docs/superpowers/specs/2026-09-27-reessai-design.md` §5 (command during a retry)

**Interfaces:**
- Consumes: everything above; `SAGE_DEMO` launches a command in fake mode (see `e2e/smoke.test.ts`).

- [ ] **Step 1: Write the failing e2e test** — `app/e2e/retry.test.ts`:

```ts
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron } from "playwright";
import { describe, expect, it } from "vitest";

const APP = join(import.meta.dirname, "..");
const OUT = join(import.meta.dirname, "out");

// Fake mode: « réessaie … » fails once, then succeeds on the second attempt. `npm run build` first.
describe.skipIf(!process.env.RUN_E2E)("automatic retry (fake mode)", () => {
  it("shows Failed, then Repeating attempt 2/3, then reports the success of the second attempt", async () => {
    mkdirSync(OUT, { recursive: true });
    const dir = mkdtempSync(join(tmpdir(), "sage-retry-e2e-"));
    const app = await electron.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`], env: { ...process.env, SAGE_FAKE: "1",
      SAGE_DEMO: "réessaie d'analyser le build", SAGE_GROWTH_FILE: join(dir, "c.json"), SAGE_MEMORY_FILE: join(dir, "m.json"),
      SAGE_JOURNAL_FILE: join(dir, "j.json"), SAGE_SUGGESTIONS_FILE: join(dir, "s.json") } });
    const page = await app.firstWindow();
    await page.waitForSelector('#retry[data-stage="failed"]', { timeout: 15_000 });
    await page.waitForTimeout(700);
    await page.screenshot({ path: join(OUT, "retry-1-failed.png") });
    await page.waitForSelector('#retry[data-stage="retrying"]', { timeout: 15_000 });
    expect(await page.textContent("#retry-count")).toBe("2/3");
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(OUT, "retry-2-repeating.png") });
    await page.waitForSelector('#sage[data-phase="annonce"]', { timeout: 20_000 });
    expect(await page.textContent("#sub-fr")).toContain("Réussi à la 2ᵉ tentative.");
    await page.screenshot({ path: join(OUT, "retry-3-reussi.png") });
    await app.close();
  }, 90_000);
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd app && npm run build && RUN_E2E=1 npx vitest run e2e/retry.test.ts`
Expected: FAIL — timeout waiting for `#retry[data-stage="failed"]` (the fake brain succeeds at once).

- [ ] **Step 3: Implement** — replace `fakeBrain` in `app/electron/fake.ts` by:

```ts
/** The current fake task keeps failing on its retries (« échoue » demo). */
let failing = false;

/**
 * Scripted brain for demos and the end-to-end tests: "corrige…" runs an Exécution with one confirmation,
 * "…échoue…" fails on every attempt, "réessaie…" fails once and succeeds on the second attempt.
 */
export const fakeBrain: BrainPort = {
  run(command, confirmer, onEvent) {
    let stopped = false;
    const emit = (e: BrainEvent) => {
      if (!stopped) onEvent(e);
    };
    void (async () => {
      const retry = /Tentative \d\/\d/.test(command); // a new attempt (spec réessai §3)
      if (!retry) failing = /échoue/i.test(command);
      const fail = retry ? failing : failing || /réessai/i.test(command);
      const execution = /corrige|crée|supprime/i.test(command);
      await wait(300);
      emit({ type: "session", apiKeySource: "none", sessionId: "fake-session" });
      emit({ type: "mode", mode: execution ? "execution" : "analyse" });
      const steps: Array<[string, string, string?]> = [
        ["Glob", "Glob **/*"],
        ["Read", "Read package.json", "package.json"],
        ["Read", "Read README.md", "README.md"],
        ["Read", "Read src/app.ts", "src/app.ts"],
        ["Grep", 'Grep "formatDate"'],
        ["Read", "Read src/utils/date.ts", "src/utils/date.ts"],
        ["Read", "Read src/utils/log.ts", "src/utils/log.ts"],
        ["WebFetch", "WebFetch developer.mozilla.org", "developer.mozilla.org"],
        ["Read", "Read tests/date.test.ts", "tests/date.test.ts"],
      ];
      for (const [tool, detail, target] of retry ? steps.slice(0, 2) : steps) {
        await wait(retry ? 250 : 350);
        emit({ type: "tool", tool, detail, ...(target ? { target } : {}), ...(tool === "Read" ? { file: `/fake/${target}` } : {}) });
      }
      if (execution && !retry) {
        await wait(300);
        emit({ type: "tool", tool: "Bash", detail: "Bash npm test" });
        emit({ type: "tool", tool: "Edit", detail: "Edit src/utils/date.ts", target: "src/utils/date.ts" });
        const req = { id: "c1", kind: "action" as const, tool: "Edit", detail: "Edit src/utils/date.ts", reason: "modification de fichier" };
        emit({ type: "confirm", ...req, auto: true });
        const ok = (await confirmer(req, new AbortController().signal)) !== false;
        emit({ type: "confirmed", id: "c1", ok });
        if (!ok) emit({ type: "denied", tool: "Edit", detail: "Edit src/utils/date.ts", reason: "refusé" });
      }
      await wait(retry ? 500 : 1200);
      emit({
        type: "done", mode: execution ? "execution" : "analyse", estimatedCostUsd: 0,
        summary: fail
          ? { status: "failure", jp: "告。失敗しました。", fr: "Le projet ne compile pas : 2 erreurs de type.", chips: ["2 erreurs"] }
          : retry
          ? { status: "success", jp: "告。成功しました。ビルドを修復しました。", fr: "Build réparé.", chips: ["build ✓"] }
          : execution
          ? { status: "success", jp: "告。成功しました。テストを三件修正しました。", fr: "3 tests corrigés, 14/14 réussis.", chips: ["3 tests", "14/14 ✓"] }
          : { status: "success", jp: "解。ファイルは四十二件です。", fr: "Le projet contient 42 fichiers.", chips: ["42 fichiers", "0 modification"],
            apprentissages: { faits: ["tu travailles sur un projet TypeScript"], projet: "Projet Node/TypeScript : sources dans src/, tests avec npm test.", lecon: null } },
      });
    })();
    return { stop: () => { stopped = true; onEvent({ type: "stopped" }); } };
  },
};
```

The e2e demo « réessaie d'analyser le build » is an Analyse (no confirmation): it fails once, then the second attempt succeeds.

`app/e2e/scene.test.ts` « a failed task is announced over a red scene »: the « échoue » demo now makes 3 attempts — raise the wait to `{ timeout: 40_000 }` and the test timeout to `90_000`.

Spec §5, replace the row « L'utilisateur relance une commande pendant l'annonce d'échec » by:
```
| L'utilisateur parle pendant une reprise | comme pendant toute tâche : ignoré ; « stop » ou Échap arrêtent tout |
```

- [ ] **Step 4: Run to verify it passes**

Run: `cd app && npm run build && RUN_E2E=1 npx vitest run e2e/retry.test.ts e2e/scene.test.ts`
Expected: PASS; read the three screenshots in `app/e2e/out/` (failed panel with 失 敗 and FAILURE, Repeating attempt with 2/3, report).

- [ ] **Step 5: Full suites and commit**

Run: `cd app && npx vitest run && npx tsc --noEmit && npm run build && RUN_E2E=1 npx vitest run e2e` and `cd .. && runtime/rvc-venv/bin/python -m pytest -q voice/tests`
Expected: all green.

```bash
git add app/electron/fake.ts app/e2e/retry.test.ts app/e2e/scene.test.ts docs/superpowers/specs/2026-09-27-reessai-design.md
git commit -m "test(e2e): automatic retry in fake mode"
```
