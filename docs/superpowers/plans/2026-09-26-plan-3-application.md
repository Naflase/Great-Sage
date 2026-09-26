# Plan 3 — Application du Grand Sage — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Une application macOS (Electron) qui relie le service voix (plan 1) et le cerveau (plan 2) : réveil à la voix ou au raccourci, états Veille → Écoute → Réflexion → Travail ⇄ Confirmation → Annonce, les 3 formes à l'écran (mini-noyau, scène du Sage, panneau), confirmations à la voix ou par boutons, icône de barre de menus avec réglages.

**Architecture:** Toute la logique vit dans `app/core` et se teste sans Electron : une machine à états **pure** (`reduce(state, input) → {state, effects}`), un client WebSocket du service voix, et un orchestrateur qui exécute les effets à travers trois ports (voix, interface, cerveau). Electron n'est qu'une coquille : une fenêtre transparente plein écran, toujours au premier plan, qui laisse passer les clics sauf pendant une confirmation ; le rendu (`app/ui`) est une fonction `render(document, view)` testée avec happy-dom. Un mode factice (`SAGE_FAKE=1`) permet un test de bout en bout Playwright sans voix ni Claude.

**Tech Stack:** Electron 44 · TypeScript (tsc 7) · esbuild (rendu) · vitest + happy-dom · Playwright (`_electron`) · service voix `ws://127.0.0.1:8765` · `app/brain` (`runTask`)

**Spec:** `docs/superpowers/specs/2026-09-26-grand-sage-design.md` (§3 Direction visuelle, §4 Architecture, §5 Comportement, §7 Erreurs, §8 Tests)

**Branche :** `feat/application`, créée depuis `main`.

## Global Constraints

- Protocole voix (`voice/README.md`) : envoyer `{type:"speak",id,text}`, `{type:"listen",enabled}` ; recevoir `ready{voicevox,rvc,listening}`, `spoken{id,path,duration,voice,warnings}`, `heard{text,wake,command,stop,confirm}`, `error{id,message}`. L'application joue elle-même le WAV et coupe le micro (`listen:false`) pendant que le Sage parle.
- Cerveau (`app/brain/README.md`) : `runTask({command, settings, confirmer, onEvent})` → `{done, stop()}` ; `BrainEvent` = `session | mode | tool | denied | confirm | confirmed | done | failed | stopped` ; `done/failed/stopped` est toujours le dernier ; `confirmer` : seul `true` vaut oui.
- **Un « oui » / « non » entendu n'est pris en compte que pendant une confirmation** (règle du plan 2, `heard.confirm` est calculé sur chaque phrase).
- Si aucune confirmation n'est possible (panneau indisponible et service voix hors ligne), le confirmer répond `false` immédiatement (spec §5).
- États (spec §5) : `veille | ecoute | reflexion | travail | confirmation | annonce`, un seul actif.
- Phrases du Sage : japonais parlé, français en sous-titre. Réception 「了。解析を開始します。」/「了。実行を開始します。」 ; question 「問。この操作を実行してもよろしいですか？」 ; répétition 「問。もう一度お願いします。」 ; échec 「告。失敗しました。」 ; arrêt 「了。停止しました。」.
- Raccourci par défaut `CommandOrControl+Shift+Space` ; Échap n'est capturé que lorsque le Sage n'est pas en veille ; écoute sans commande abandonnée après 8 s (`listenTimeoutMs`).
- Texte venant du modèle (détails d'outils, résumés) toujours inséré avec `textContent`, jamais `innerHTML`.
- Visuel : noyau **original** du Sage (cristal à facettes, anneaux de glyphes inclinés, nébuleuse turquoise/violet/or) — pas de reproduction du personnage de l'anime (spec §3).
- Commandes depuis `app/` : tests `npx vitest run`, typage `npx tsc --noEmit`, construction `npm run build`.

## Review Focus

- **« Oui » entendu hors d'une confirmation** (pendant le travail, en veille) → ignoré, aucune action approuvée. Test : Task 2 `stray yes outside a confirmation does nothing`.
- **Service voix arrêté ou planté pendant une tâche** → le Sage continue en sous-titres seuls (durée estimée), n'est jamais bloqué en Annonce ; réveil par raccourci toujours possible. Test : Task 4 `voice offline falls back to timed subtitles`.
- **Deux confirmations en attente** (une action + « continuer ? ») → affichées et répondues une par une, chaque réponse va au bon identifiant. Test : Task 2 `queues two confirmations and answers them in order`.
- **« Grand Sage » seul puis silence** → retour en veille après 8 s avec 「問。もう一度お願いします。」. Test : Task 4 `listening times out back to veille with a repeat request`.
- **Nouveau « Grand Sage, … » pendant qu'une tâche tourne** → ignoré (jamais deux tâches en parallèle), mais « Grand Sage, stop » arrête. Test : Task 2 `a second wake during a task starts nothing`.

---

## File Structure

```
app/
├── package.json            + scripts build / app / app:fake, "main"
├── tsconfig.json           + core, ui, electron, e2e ; lib DOM
├── tsconfig.build.json     compilation vers dist/
├── core/
│   ├── types.ts            Heard, Phase, SageState, Input, Effect, View, ToolLine, PendingConfirm
│   ├── lines.ts            phrases du Sage (jp + fr)
│   ├── appSettings.ts      section "app" de settings.json, saveConfirmation, voiceCredit
│   ├── state.ts            INITIAL, reduce(), toView()
│   ├── voiceClient.ts      client WebSocket du service voix
│   ├── orchestrator.ts     exécute les effets via VoicePort / UiPort / BrainPort
│   └── tests/…
├── ui/
│   ├── index.html          structure de l'écran
│   ├── sage.css            visuel (mini-noyau, scène, viseur, panneau, annonce)
│   ├── render.ts           render(document, view)
│   ├── main.ts             pont fenêtre ↔ Electron, lecture audio
│   └── tests/render.test.ts
├── electron/
│   ├── voiceProcess.ts     lance / arrête le service voix Python
│   ├── fake.ts             voix et cerveau factices (SAGE_FAKE=1, démo)
│   ├── preload.cts         contextBridge → window.sage
│   ├── main.ts             fenêtre, raccourcis, barre de menus, câblage
│   └── tests/voiceProcess.test.ts
└── e2e/smoke.test.ts       RUN_E2E=1 : Electron réel en mode factice, captures d'écran
settings.json               + section "app"
```

---

### Task 1: Types partagés, phrases du Sage, réglages de l'application

**Files:**
- Create: `app/core/types.ts`, `app/core/lines.ts`, `app/core/appSettings.ts`, `app/core/tests/lines-settings.test.ts`
- Modify: `app/package.json` (dépendances), `app/tsconfig.json`, `settings.json` (section `app`), `app/brain/settings.ts` (racine du dépôt aussi depuis `dist/`)

**Interfaces:**
- Consumes: `BrainEvent`, `TaskOutcome` (`brain/events.ts`), `Mode` (`brain/policy.ts`), `ROOT`, `Confirmation` (`brain/settings.ts`)
- Produces: `rootFrom(dir: string): string` (brain/settings.ts) ; types `Heard`, `Phase`, `ToolLine {detail, denied}`, `PendingConfirm {id, kind, detail, reason}`, `SageState`, `Input`, `Effect`, `View` ; `Line {jp, fr}`, `ackLine(mode)`, `confirmLine(c)`, `REPEAT`, `outcomeLine(outcome, actions)` ; `AppSettings {hotkey, listenTimeoutMs, python, voicePort, speaker}`, `APP_DEFAULTS`, `loadAppSettings(path?)`, `saveConfirmation(value, path?)`, `voiceCredit(speaker)`

- [ ] **Step 1: Installer les dépendances et étendre la configuration TypeScript**

Run: `cd app && npm install -D electron esbuild happy-dom playwright`
Expected: installation OK (Electron 44.x).

Modify `app/tsconfig.json` — `compilerOptions.lib` et `include` :

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "types": ["node"]
  },
  "include": ["brain/**/*.ts", "core/**/*.ts", "ui/**/*.ts", "electron/**/*.ts", "electron/**/*.cts", "e2e/**/*.ts"]
}
```

Modify `settings.json` — ajouter la section :

```json
  "app": { "hotkey": "CommandOrControl+Shift+Space", "listenTimeoutMs": 8000, "python": "runtime/rvc-venv/bin/python" }
```

- [ ] **Step 2: Écrire les tests (qui échouent)**

Create `app/core/tests/lines-settings.test.ts`:

```ts
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT, rootFrom } from "../../brain/settings.js";
import { APP_DEFAULTS, loadAppSettings, saveConfirmation, voiceCredit } from "../appSettings.js";
import { REPEAT, ackLine, confirmLine, outcomeLine } from "../lines.js";

const tmp = () => mkdtempSync(join(tmpdir(), "app-"));
const SUMMARY = { status: "success" as const, jp: "解。二つです。", fr: "Il y en a deux.", chips: [] };

describe("lines", () => {
  it("acknowledges each mode in Japanese with a French subtitle", () => {
    expect(ackLine("analyse")).toEqual({ jp: "了。解析を開始します。", fr: "Compris. Lancement de l'analyse." });
    expect(ackLine("execution")).toEqual({ jp: "了。実行を開始します。", fr: "Compris. Lancement de l'exécution." });
  });

  it("asks confirmations with the reason and the action", () => {
    expect(confirmLine({ id: "c1", kind: "action", detail: "Bash git push", reason: "opération git irréversible" }))
      .toEqual({ jp: "問。この操作を実行してもよろしいですか？", fr: "Confirmez-vous ? opération git irréversible — Bash git push" });
    expect(confirmLine({ id: "c2", kind: "continue", detail: "", reason: "" }).jp).toBe("問。処理に時間がかかっています。続けますか？");
  });

  it("announces outcomes", () => {
    expect(outcomeLine({ type: "done", mode: "analyse", summary: SUMMARY, estimatedCostUsd: 0.1 }, 3))
      .toEqual({ jp: "解。二つです。", fr: "Il y en a deux." });
    expect(outcomeLine({ type: "failed", reason: "Erreur : réseau" }, 0)).toEqual({ jp: "告。失敗しました。", fr: "Erreur : réseau" });
    expect(outcomeLine({ type: "stopped" }, 2)).toEqual({ jp: "了。停止しました。", fr: "Arrêté. 2 action(s) déjà effectuée(s)." });
    expect(outcomeLine({ type: "stopped" }, 0).fr).toBe("Arrêté. Aucune action effectuée.");
    expect(REPEAT).toEqual({ jp: "問。もう一度お願いします。", fr: "Pouvez-vous répéter ?" });
  });
});

describe("repo root", () => {
  it("is found from sources and from the compiled dist/ folder", () => {
    expect(rootFrom("/repo/app/brain")).toBe("/repo");
    expect(rootFrom("/repo/app/dist/brain")).toBe("/repo");
    expect(ROOT).toBe(resolve(import.meta.dirname, "../../.."));
  });
});

describe("app settings", () => {
  it("defaults", () => {
    expect(loadAppSettings(join(tmp(), "absent.json"))).toEqual(APP_DEFAULTS);
    expect(APP_DEFAULTS.hotkey).toBe("CommandOrControl+Shift+Space");
    expect(APP_DEFAULTS.python).toBe(resolve(ROOT, "runtime/rvc-venv/bin/python"));
  });

  it("reads the app section and the voice service port/speaker", () => {
    const p = join(tmp(), "settings.json");
    writeFileSync(p, JSON.stringify({ voice_service: { port: 9000, voice: { speaker: 14 } },
      app: { hotkey: "Alt+S", listenTimeoutMs: 5000, python: "venv/bin/python" } }));
    expect(loadAppSettings(p)).toEqual({ hotkey: "Alt+S", listenTimeoutMs: 5000, python: resolve(ROOT, "venv/bin/python"),
      voicePort: 9000, speaker: 14 });
  });

  it("a malformed file falls back to defaults when reading", () => {
    const p = join(tmp(), "settings.json");
    writeFileSync(p, "{ pas du json");
    expect(loadAppSettings(p)).toEqual(APP_DEFAULTS);
  });

  it("saveConfirmation only changes brain.confirmation", () => {
    const p = join(tmp(), "settings.json");
    writeFileSync(p, JSON.stringify({ voice_service: { port: 8765 }, brain: { confirmation: "toujours", maxTurns: 40 } }));
    saveConfirmation("risque", p);
    expect(JSON.parse(readFileSync(p, "utf8"))).toEqual({ voice_service: { port: 8765 }, brain: { confirmation: "risque", maxTurns: 40 } });
  });

  it("saveConfirmation refuses to overwrite a malformed file", () => {
    const p = join(tmp(), "settings.json");
    writeFileSync(p, "{ pas du json");
    expect(() => saveConfirmation("risque", p)).toThrow();
    expect(readFileSync(p, "utf8")).toBe("{ pas du json");
  });

  it("names the VOICEVOX voice for the credit", () => {
    expect(voiceCredit(30)).toBe("VOICEVOX:No.7");
    expect(voiceCredit(999)).toBe("VOICEVOX:speaker 999");
  });
});
```

- [ ] **Step 3: Lancer les tests pour vérifier qu'ils échouent**

Run: `cd app && npx vitest run core/tests/lines-settings.test.ts`
Expected: FAIL — modules `../appSettings.js` / `../lines.js` introuvables (et `rootFrom` absent de `brain/settings.ts`).

- [ ] **Step 4: Implémenter types.ts, lines.ts, appSettings.ts, et corriger ROOT**

Modify `app/brain/settings.ts` — remplacer la ligne `export const ROOT = …` par :

```ts
/** Repo root from this file's folder: app/brain in sources, app/dist/brain once compiled for Electron. */
export function rootFrom(dir: string): string {
  return resolve(dir, basename(dirname(dir)) === "dist" ? "../../.." : "../..");
}

export const ROOT = rootFrom(dirname(fileURLToPath(import.meta.url)));
```

et ajouter `basename` à l'import `node:path` : `import { basename, dirname, resolve } from "node:path";`.

Create `app/core/types.ts`:

```ts
import type { BrainEvent, TaskOutcome } from "../brain/events.js";
import type { Mode } from "../brain/policy.js";

/** A phrase heard by the voice service (voice/README.md). */
export interface Heard {
  text: string;
  wake: boolean;
  command: string;
  stop: boolean;
  confirm: "yes" | "no" | null;
}

export type Phase = "veille" | "ecoute" | "reflexion" | "travail" | "confirmation" | "annonce";

export interface ToolLine {
  detail: string;
  denied: boolean;
}

export interface PendingConfirm {
  id: string;
  kind: "action" | "continue";
  detail: string;
  reason: string;
}

export interface SageState {
  phase: Phase;
  command: string;
  mode: Mode | null;
  tools: ToolLine[];
  /** confirms[0] is the one on screen; the others wait their turn. */
  confirms: PendingConfirm[];
  outcome: TaskOutcome | null;
  announceId: string | null;
  warning: string | null;
  speakSeq: number;
}

export type Input =
  | { type: "heard"; heard: Heard }
  | { type: "hotkey" }
  | { type: "escape" }
  | { type: "click"; ok: boolean }
  | { type: "brain"; event: BrainEvent }
  | { type: "speechEnded"; id: string }
  | { type: "listenTimeout" };

export type Effect =
  | { type: "startTask"; command: string }
  | { type: "stopTask" }
  | { type: "answer"; id: string; ok: boolean }
  | { type: "say"; id: string; jp: string; fr: string }
  | { type: "listenTimer"; on: boolean };

/** Everything the screen needs. */
export interface View {
  phase: Phase;
  mode: Mode | null;
  command: string;
  tools: ToolLine[];
  confirm: PendingConfirm | null;
  outcome: TaskOutcome | null;
  subtitle: { jp: string; fr: string } | null;
  warning: string | null;
  voiceOnline: boolean;
}
```

Create `app/core/lines.ts`:

```ts
import type { TaskOutcome } from "../brain/events.js";
import type { Mode } from "../brain/policy.js";
import type { PendingConfirm } from "./types.js";

export interface Line {
  jp: string;
  fr: string;
}

export const ackLine = (mode: Mode): Line =>
  mode === "analyse"
    ? { jp: "了。解析を開始します。", fr: "Compris. Lancement de l'analyse." }
    : { jp: "了。実行を開始します。", fr: "Compris. Lancement de l'exécution." };

export const confirmLine = (c: PendingConfirm): Line =>
  c.kind === "continue"
    ? { jp: "問。処理に時間がかかっています。続けますか？", fr: "La tâche est longue. Voulez-vous continuer ?" }
    : { jp: "問。この操作を実行してもよろしいですか？", fr: `Confirmez-vous ? ${c.reason} — ${c.detail}` };

export const REPEAT: Line = { jp: "問。もう一度お願いします。", fr: "Pouvez-vous répéter ?" };

/** `actions` = tool calls actually performed (not denied), announced after a stop (spec §5). */
export function outcomeLine(o: TaskOutcome, actions: number): Line {
  if (o.type === "done") return { jp: o.summary.jp, fr: o.summary.fr };
  if (o.type === "failed") return { jp: "告。失敗しました。", fr: o.reason };
  return { jp: "了。停止しました。", fr: actions ? `Arrêté. ${actions} action(s) déjà effectuée(s).` : "Arrêté. Aucune action effectuée." };
}
```

Create `app/core/appSettings.ts`:

```ts
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { type Confirmation, ROOT } from "../brain/settings.js";

export interface AppSettings {
  hotkey: string;
  listenTimeoutMs: number;
  python: string;
  voicePort: number;
  speaker: number;
}

export const APP_DEFAULTS: AppSettings = {
  hotkey: "CommandOrControl+Shift+Space",
  listenTimeoutMs: 8000,
  python: resolve(ROOT, "runtime/rvc-venv/bin/python"),
  voicePort: 8765,
  speaker: 30,
};

const SETTINGS = resolve(ROOT, "settings.json");

function readLoose(path: string): Record<string, any> {
  if (!existsSync(path)) return {};
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return {};
  }
}

export function loadAppSettings(path: string = SETTINGS): AppSettings {
  const data = readLoose(path);
  const a = data.app ?? {};
  const vs = data.voice_service ?? {};
  const s: AppSettings = { ...APP_DEFAULTS };
  if (typeof a.hotkey === "string" && a.hotkey) s.hotkey = a.hotkey;
  if (typeof a.listenTimeoutMs === "number" && a.listenTimeoutMs > 0) s.listenTimeoutMs = a.listenTimeoutMs;
  if (typeof a.python === "string" && a.python) s.python = resolve(ROOT, a.python);
  if (typeof vs.port === "number") s.voicePort = vs.port;
  if (typeof vs.voice?.speaker === "number") s.speaker = vs.voice.speaker;
  return s;
}

/** Changes only brain.confirmation; throws (and writes nothing) if the file is not valid JSON. */
export function saveConfirmation(value: Confirmation, path: string = SETTINGS): void {
  const data = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  data.brain = { ...(data.brain ?? {}), confirmation: value };
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
}

const VOICE_NAMES: Record<number, string> = { 30: "No.7", 14: "冥鳴ひまり", 65: "波音リツ", 2: "四国めたん", 47: "ナースロボ＿タイプＴ" };

/** VOICEVOX voices require crediting "VOICEVOX:<name>". */
export const voiceCredit = (speaker: number) => `VOICEVOX:${VOICE_NAMES[speaker] ?? `speaker ${speaker}`}`;
```

- [ ] **Step 5: Lancer les tests pour vérifier qu'ils passent**

Run: `cd app && npx vitest run core/tests/lines-settings.test.ts && npx tsc --noEmit`
Expected: tous passent ; tsc sans erreur.

- [ ] **Step 6: Commit**

```bash
git add settings.json app/package.json app/package-lock.json app/tsconfig.json app/core
git commit -m "feat(app): shared types, Sage phrases and app settings"
```

---

### Task 2: Machine à états du Sage

**Files:**
- Create: `app/core/state.ts`
- Test: `app/core/tests/state.test.ts`

**Interfaces:**
- Consumes: types (T1), `ackLine`, `confirmLine`, `REPEAT`, `outcomeLine`, `Line` (T1)
- Produces: `INITIAL: SageState`, `MAX_TOOLS = 12`, `API_KEY_WARNING: string`, `reduce(s: SageState, input: Input): {state: SageState; effects: Effect[]}`, `toView(s: SageState, subtitle: Line | null, voiceOnline: boolean): View`

- [ ] **Step 1: Écrire les tests (qui échouent)**

Create `app/core/tests/state.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { BrainEvent } from "../../brain/events.js";
import { API_KEY_WARNING, INITIAL, MAX_TOOLS, reduce, toView } from "../state.js";
import type { Effect, Heard, Input, SageState } from "../types.js";

const heard = (h: Partial<Heard>): Input => ({ type: "heard", heard: { text: "", wake: false, command: "", stop: false, confirm: null, ...h } });
const brain = (event: BrainEvent): Input => ({ type: "brain", event });
const SUMMARY = { status: "success" as const, jp: "解。二つです。", fr: "Il y en a deux.", chips: ["2 fichiers"] };

function run(inputs: Input[], from: SageState = INITIAL) {
  let state = from;
  const effects: Effect[] = [];
  for (const i of inputs) {
    const r = reduce(state, i);
    state = r.state;
    effects.push(...r.effects);
  }
  return { state, effects };
}

const working = () => run([heard({ wake: true, command: "corrige les tests" }), brain({ type: "mode", mode: "execution" })]).state;
const confirmEvent = (id: string, kind: "action" | "continue" = "action"): Input =>
  brain({ type: "confirm", id, kind, tool: "Bash", detail: `Bash ${id}`, reason: "opération git irréversible" });

describe("reduce", () => {
  it("wake word with a command starts a task", () => {
    const { state, effects } = run([heard({ wake: true, command: "analyse ce projet." })]);
    expect(state.phase).toBe("reflexion");
    expect(state.command).toBe("analyse ce projet.");
    expect(effects).toEqual([{ type: "startTask", command: "analyse ce projet." }]);
  });

  it("wake word alone listens, then the next phrase is the command", () => {
    const a = run([heard({ wake: true, command: "" })]);
    expect(a.state.phase).toBe("ecoute");
    expect(a.effects).toEqual([{ type: "listenTimer", on: true }]);
    const b = run([heard({ text: "Analyse ce projet." })], a.state);
    expect(b.state.phase).toBe("reflexion");
    expect(b.effects).toEqual([{ type: "listenTimer", on: false }, { type: "startTask", command: "Analyse ce projet." }]);
  });

  it("listening timeout goes back to veille asking to repeat", () => {
    const { state, effects } = run([{ type: "hotkey" }, { type: "listenTimeout" }]);
    expect(state.phase).toBe("veille");
    expect(effects.at(-1)).toEqual({ type: "say", id: "s1", jp: "問。もう一度お願いします。", fr: "Pouvez-vous répéter ?" });
  });

  it("hotkey toggles listening", () => {
    expect(run([{ type: "hotkey" }]).state.phase).toBe("ecoute");
    expect(run([{ type: "hotkey" }, { type: "hotkey" }]).state.phase).toBe("veille");
  });

  it("mode acknowledges aloud and shows the panel", () => {
    const { state, effects } = run([heard({ wake: true, command: "analyse" }), brain({ type: "mode", mode: "analyse" })]);
    expect(state.phase).toBe("travail");
    expect(state.mode).toBe("analyse");
    expect(effects.at(-1)).toEqual({ type: "say", id: "s1", jp: "了。解析を開始します。", fr: "Compris. Lancement de l'analyse." });
  });

  it("appends tool lines, flags denied ones, keeps the last 12", () => {
    const inputs: Input[] = Array.from({ length: 14 }, (_, i) => brain({ type: "tool", tool: "Read", detail: `Read f${i}` }));
    inputs.push(brain({ type: "denied", tool: "Edit", detail: "Edit a.ts", reason: "x" }));
    const { state } = run(inputs, working());
    expect(state.tools).toHaveLength(MAX_TOOLS);
    expect(state.tools.at(-1)).toEqual({ detail: "Edit a.ts", denied: true });
    expect(state.tools[0].detail).toBe("Read f3");
  });

  it("asks a confirmation aloud and answers it from the voice", () => {
    const a = run([confirmEvent("c1")], working());
    expect(a.state.phase).toBe("confirmation");
    expect(a.effects).toEqual([{ type: "say", id: "s2", jp: "問。この操作を実行してもよろしいですか？",
      fr: "Confirmez-vous ? opération git irréversible — Bash c1" }]);
    const b = run([heard({ text: "Oui", confirm: "yes" })], a.state);
    expect(b.effects).toEqual([{ type: "answer", id: "c1", ok: true }]);
    expect(b.state.phase).toBe("travail");
  });

  it("answers from the panel buttons", () => {
    const a = run([confirmEvent("c1"), { type: "click", ok: false }], working());
    expect(a.effects.at(-1)).toEqual({ type: "answer", id: "c1", ok: false });
  });

  it("stray yes outside a confirmation does nothing", () => {
    for (const from of [INITIAL, working()]) {
      const { state, effects } = run([heard({ text: "oui vas-y", confirm: "yes" })], from);
      expect(effects).toEqual([]);
      expect(state).toEqual(from);
    }
  });

  it("queues two confirmations and answers them in order", () => {
    const a = run([confirmEvent("c1"), confirmEvent("c2", "continue")], working());
    expect(a.effects.filter((e) => e.type === "say")).toHaveLength(1); // only the first question is asked
    const b = run([heard({ confirm: "no" })], a.state);
    expect(b.effects[0]).toEqual({ type: "answer", id: "c1", ok: false });
    expect(b.effects[1]).toMatchObject({ type: "say", jp: "問。処理に時間がかかっています。続けますか？" });
    expect(b.state.phase).toBe("confirmation");
    const c = run([heard({ confirm: "yes" })], b.state);
    expect(c.effects).toEqual([{ type: "answer", id: "c2", ok: true }]);
    expect(c.state.phase).toBe("travail");
  });

  it("a timed-out confirmation leaves the screen and the next one is asked", () => {
    const a = run([confirmEvent("c1"), confirmEvent("c2"), brain({ type: "confirmed", id: "c1", ok: false })], working());
    expect(a.state.confirms.map((c) => c.id)).toEqual(["c2"]);
    expect(a.effects.at(-1)).toMatchObject({ type: "say", fr: expect.stringContaining("Bash c2") });
  });

  it("a second wake during a task starts nothing", () => {
    const { effects } = run([heard({ wake: true, command: "supprime tout" })], working());
    expect(effects).toEqual([]);
  });

  it("stop by voice or Escape stops the running task, even before the mode is known", () => {
    const thinking = run([heard({ wake: true, command: "analyse" })]).state;
    expect(run([heard({ wake: true, stop: true })], thinking).effects).toEqual([{ type: "stopTask" }]);
    expect(run([{ type: "escape" }], working()).effects).toEqual([{ type: "stopTask" }]);
    const confirming = run([confirmEvent("c1")], working()).state;
    expect(run([heard({ wake: true, stop: true, confirm: "no" })], confirming).effects).toEqual([{ type: "stopTask" }]);
  });

  it("announces the result, then goes back to veille when that speech ends", () => {
    const a = run([brain({ type: "done", mode: "execution", summary: SUMMARY, estimatedCostUsd: 0.1 })], working());
    expect(a.state.phase).toBe("annonce");
    expect(a.effects).toEqual([{ type: "say", id: "s2", jp: "解。二つです。", fr: "Il y en a deux." }]);
    expect(run([{ type: "speechEnded", id: "s1" }], a.state).state.phase).toBe("annonce");
    expect(run([{ type: "speechEnded", id: "s2" }], a.state).state.phase).toBe("veille");
  });

  it("announces failures and stops with what was done", () => {
    expect(run([brain({ type: "failed", reason: "Erreur : réseau" })], working()).effects)
      .toEqual([{ type: "say", id: "s2", jp: "告。失敗しました。", fr: "Erreur : réseau" }]);
    const withTools = run([brain({ type: "tool", tool: "Edit", detail: "Edit a" }),
      brain({ type: "denied", tool: "Bash", detail: "Bash rm", reason: "x" }), brain({ type: "stopped" })], working());
    expect(withTools.effects.at(-1)).toMatchObject({ jp: "了。停止しました。", fr: "Arrêté. 1 action(s) déjà effectuée(s)." });
  });

  it("warns when Claude Code bills an API key instead of the subscription", () => {
    const s = run([brain({ type: "session", apiKeySource: "ANTHROPIC_API_KEY" })], working()).state;
    expect(s.warning).toBe(API_KEY_WARNING);
    expect(run([brain({ type: "session", apiKeySource: "none" })], s).state.warning).toBeNull();
  });

  it("Escape during the announcement goes back to veille; a new command there starts a task", () => {
    const annonce = run([brain({ type: "done", mode: "analyse", summary: SUMMARY, estimatedCostUsd: 0 })], working()).state;
    expect(run([{ type: "escape" }], annonce).state.phase).toBe("veille");
    expect(run([heard({ wake: true, command: "encore" })], annonce).effects).toEqual([{ type: "startTask", command: "encore" }]);
  });

  it("toView exposes the confirmation on screen", () => {
    const s = run([confirmEvent("c1"), confirmEvent("c2")], working()).state;
    const v = toView(s, { jp: "問。", fr: "?" }, false);
    expect(v.confirm?.id).toBe("c1");
    expect(v.voiceOnline).toBe(false);
    expect(v.subtitle).toEqual({ jp: "問。", fr: "?" });
  });
});
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `cd app && npx vitest run core/tests/state.test.ts`
Expected: FAIL — module `../state.js` introuvable.

- [ ] **Step 3: Implémenter state.ts**

Create `app/core/state.ts`:

```ts
import type { BrainEvent } from "../brain/events.js";
import { type Line, REPEAT, ackLine, confirmLine, outcomeLine } from "./lines.js";
import type { Effect, Input, SageState, View } from "./types.js";

export const MAX_TOOLS = 12;
export const API_KEY_WARNING = "Attention : Claude Code utilise une clé API (facturée), pas ton abonnement.";

export const INITIAL: SageState = {
  phase: "veille", command: "", mode: null, tools: [], confirms: [], outcome: null, announceId: null, warning: null,
  speakSeq: 0,
};

type Result = { state: SageState; effects: Effect[] };

const ACTIVE = new Set(["reflexion", "travail", "confirmation"]);

function say(s: SageState, line: Line): [SageState, Effect & { type: "say" }] {
  const id = `s${s.speakSeq + 1}`;
  return [{ ...s, speakSeq: s.speakSeq + 1 }, { type: "say", id, jp: line.jp, fr: line.fr }];
}

/** Back to rest, keeping the speech counter and the credential warning. */
const rest = (s: SageState): SageState => ({ ...INITIAL, speakSeq: s.speakSeq, warning: s.warning });

const start = (s: SageState, command: string, before: Effect[] = []): Result => ({
  state: { ...rest(s), phase: "reflexion", command },
  effects: [...before, { type: "startTask", command }],
});

function answer(s: SageState, ok: boolean): Result {
  const [current, ...queued] = s.confirms;
  if (!current) return { state: s, effects: [] };
  const effects: Effect[] = [{ type: "answer", id: current.id, ok }];
  let state: SageState = { ...s, confirms: queued, phase: queued.length ? "confirmation" : "travail" };
  if (queued.length) {
    const [next, e] = say(state, confirmLine(queued[0]));
    state = next;
    effects.push(e);
  }
  return { state, effects };
}

function onBrain(s: SageState, e: BrainEvent): Result {
  const same: Result = { state: s, effects: [] };
  switch (e.type) {
    case "session":
      return { state: { ...s, warning: e.apiKeySource === "none" ? null : API_KEY_WARNING }, effects: [] };
    case "mode": {
      if (s.phase !== "reflexion") return same;
      const [state, eff] = say({ ...s, phase: "travail", mode: e.mode }, ackLine(e.mode));
      return { state, effects: [eff] };
    }
    case "tool":
    case "denied": {
      if (!ACTIVE.has(s.phase)) return same;
      const tools = [...s.tools, { detail: e.detail, denied: e.type === "denied" }].slice(-MAX_TOOLS);
      return { state: { ...s, tools }, effects: [] };
    }
    case "confirm": {
      if (!ACTIVE.has(s.phase)) return same;
      const c = { id: e.id, kind: e.kind, detail: e.detail, reason: e.reason };
      const confirms = [...s.confirms, c];
      if (s.phase === "confirmation") return { state: { ...s, confirms }, effects: [] };
      const [state, eff] = say({ ...s, confirms, phase: "confirmation" }, confirmLine(c));
      return { state, effects: [eff] };
    }
    case "confirmed": {
      const index = s.confirms.findIndex((c) => c.id === e.id);
      if (index < 0) return same; // already answered by the user
      const confirms = s.confirms.filter((c) => c.id !== e.id);
      let state: SageState = { ...s, confirms, phase: confirms.length ? "confirmation" : s.phase === "confirmation" ? "travail" : s.phase };
      const effects: Effect[] = [];
      if (index === 0 && confirms.length) {
        const [next, eff] = say(state, confirmLine(confirms[0]));
        state = next;
        effects.push(eff);
      }
      return { state, effects };
    }
    case "done":
    case "failed":
    case "stopped": {
      const actions = s.tools.filter((t) => !t.denied).length;
      const [state, eff] = say({ ...s, phase: "annonce", confirms: [], outcome: e }, outcomeLine(e, actions));
      return { state: { ...state, announceId: eff.id }, effects: [eff] };
    }
  }
}

export function reduce(s: SageState, input: Input): Result {
  const same: Result = { state: s, effects: [] };
  switch (input.type) {
    case "hotkey":
      if (s.phase === "veille" || s.phase === "annonce") {
        return { state: { ...rest(s), phase: "ecoute" }, effects: [{ type: "listenTimer", on: true }] };
      }
      if (s.phase === "ecoute") return { state: rest(s), effects: [{ type: "listenTimer", on: false }] };
      return same;
    case "escape":
      if (ACTIVE.has(s.phase)) return { state: s, effects: [{ type: "stopTask" }] };
      if (s.phase === "ecoute") return { state: rest(s), effects: [{ type: "listenTimer", on: false }] };
      if (s.phase === "annonce") return { state: rest(s), effects: [] };
      return same;
    case "listenTimeout": {
      if (s.phase !== "ecoute") return same;
      const [state, eff] = say(rest(s), REPEAT);
      return { state, effects: [eff] };
    }
    case "click":
      return s.phase === "confirmation" ? answer(s, input.ok) : same;
    case "speechEnded":
      return s.phase === "annonce" && input.id === s.announceId ? { state: rest(s), effects: [] } : same;
    case "brain":
      return onBrain(s, input.event);
    case "heard": {
      const h = input.heard;
      if (ACTIVE.has(s.phase)) {
        if (h.wake && h.stop) return { state: s, effects: [{ type: "stopTask" }] };
        if (s.phase === "confirmation" && h.confirm) return answer(s, h.confirm === "yes");
        return same; // one task at a time; a stray "oui" approves nothing
      }
      if (s.phase === "ecoute") {
        if (h.wake && h.stop) return { state: rest(s), effects: [{ type: "listenTimer", on: false }] };
        const command = (h.wake ? h.command : h.text).trim();
        return command ? start(s, command, [{ type: "listenTimer", on: false }]) : same;
      }
      if (!h.wake) return same;
      if (h.stop) return s.phase === "annonce" ? { state: rest(s), effects: [] } : same;
      const command = h.command.trim();
      if (command) return start(s, command);
      return { state: { ...rest(s), phase: "ecoute" }, effects: [{ type: "listenTimer", on: true }] };
    }
  }
}

export const toView = (s: SageState, subtitle: Line | null, voiceOnline: boolean): View => ({
  phase: s.phase, mode: s.mode, command: s.command, tools: s.tools, confirm: s.confirms[0] ?? null, outcome: s.outcome,
  subtitle, warning: s.warning, voiceOnline,
});
```

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `cd app && npx vitest run core/tests/state.test.ts && npx tsc --noEmit`
Expected: tous passent ; tsc sans erreur.

- [ ] **Step 5: Commit**

```bash
git add app/core/state.ts app/core/tests/state.test.ts
git commit -m "feat(app): pure state machine for the Sage's phases"
```

---

### Task 3: Client du service voix

**Files:**
- Create: `app/core/voiceClient.ts`
- Test: `app/core/tests/voiceClient.test.ts`

**Interfaces:**
- Consumes: `Heard` (T1)
- Produces: `SocketLike`, `Spoken {path, duration, voice, warnings}`, `VoiceStatus {connected, voicevox, rvc, listening}`, `VoiceClient(url, opts?: {connect?, retryMs?, speakTimeoutMs?})` avec `.start()`, `.stop()`, `.online: boolean`, `.status`, `.onHeard(cb)`, `.onStatus(cb)`, `.speak(id, text): Promise<Spoken | null>`, `.setListening(on)`

- [ ] **Step 1: Écrire les tests (qui échouent)**

Create `app/core/tests/voiceClient.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { Heard } from "../types.js";
import { type SocketLike, VoiceClient } from "../voiceClient.js";

class FakeSocket implements SocketLike {
  sent: any[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  send(data: string) { this.sent.push(JSON.parse(data)); }
  close() { this.closed = true; this.onclose?.(); }
  receive(msg: object) { this.onmessage?.({ data: JSON.stringify(msg) }); }
}

function setup(opts: { retryMs?: number; speakTimeoutMs?: number } = {}) {
  const sockets: FakeSocket[] = [];
  const client = new VoiceClient("ws://test", { ...opts, connect: () => { const s = new FakeSocket(); sockets.push(s); return s; } });
  client.start();
  const ready = () => sockets.at(-1)!.receive({ type: "ready", voicevox: true, rvc: true, listening: true });
  return { client, sockets, ready };
}

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

describe("VoiceClient", () => {
  it("is offline until the service says ready", () => {
    const { client, ready } = setup();
    expect(client.online).toBe(false);
    ready();
    expect(client.online).toBe(true);
    expect(client.status).toEqual({ connected: true, voicevox: true, rvc: true, listening: true });
  });

  it("speaks and resolves with the matching spoken message", async () => {
    const { client, sockets, ready } = setup();
    ready();
    const p = client.speak("s1", "了。");
    expect(sockets[0].sent).toEqual([{ type: "speak", id: "s1", text: "了。" }]);
    sockets[0].receive({ type: "spoken", id: "s2", path: "/x", duration: 1, voice: "voicevox", warnings: [] });
    sockets[0].receive({ type: "spoken", id: "s1", path: "/a.wav", duration: 2.5, voice: "voicevox+rvc", warnings: [] });
    expect(await p).toEqual({ path: "/a.wav", duration: 2.5, voice: "voicevox+rvc", warnings: [] });
  });

  it("resolves null on a service error, when offline, on timeout and on disconnect", async () => {
    const { client, sockets, ready } = setup({ speakTimeoutMs: 20, retryMs: 10_000 });
    expect(await client.speak("x", "了。")).toBeNull(); // offline
    ready();
    const e = client.speak("e1", "");
    sockets[0].receive({ type: "error", id: "e1", message: "texte vide" });
    expect(await e).toBeNull();
    expect(await client.speak("t1", "了。")).toBeNull(); // timeout
    const d = client.speak("d1", "了。");
    sockets[0].close();
    expect(await d).toBeNull();
    expect(client.online).toBe(false);
    client.stop();
  });

  it("forwards heard phrases with safe defaults", () => {
    const { client, sockets, ready } = setup();
    const got: Heard[] = [];
    client.onHeard((h) => got.push(h));
    ready();
    sockets[0].receive({ type: "heard", text: "Grand Sage, analyse", wake: true, command: "analyse", stop: false, confirm: null });
    sockets[0].receive({ type: "heard", text: "oui", confirm: "yes" });
    sockets[0].receive("pas du json" as never);
    expect(got).toEqual([
      { text: "Grand Sage, analyse", wake: true, command: "analyse", stop: false, confirm: null },
      { text: "oui", wake: false, command: "", stop: false, confirm: "yes" },
    ]);
  });

  it("toggles listening only when connected", () => {
    const { client, sockets, ready } = setup();
    client.setListening(false);
    expect(sockets[0].sent).toEqual([]);
    ready();
    client.setListening(false);
    expect(sockets[0].sent).toEqual([{ type: "listen", enabled: false }]);
  });

  it("reconnects after the service restarts, and stop() ends it", async () => {
    const { client, sockets } = setup({ retryMs: 10 });
    sockets[0].close();
    await tick(30);
    expect(sockets.length).toBeGreaterThanOrEqual(2);
    client.stop();
    const count = sockets.length;
    await tick(30);
    expect(sockets.length).toBe(count);
  });
});
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `cd app && npx vitest run core/tests/voiceClient.test.ts`
Expected: FAIL — module `../voiceClient.js` introuvable.

- [ ] **Step 3: Implémenter voiceClient.ts**

Create `app/core/voiceClient.ts`:

```ts
import type { Heard } from "./types.js";

export interface SocketLike {
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: ((ev: unknown) => void) | null;
}

export interface Spoken {
  path: string;
  duration: number;
  voice: string;
  warnings: string[];
}

export interface VoiceStatus {
  connected: boolean;
  voicevox: boolean;
  rvc: boolean;
  listening: boolean;
}

export interface VoiceClientOptions {
  connect?: (url: string) => SocketLike;
  retryMs?: number;
  speakTimeoutMs?: number;
}

const OFFLINE: VoiceStatus = { connected: false, voicevox: false, rvc: false, listening: false };

/** Client of the local voice service (voice/README.md). Every failure resolves to null, never throws. */
export class VoiceClient {
  status: VoiceStatus = { ...OFFLINE };
  private socket: SocketLike | null = null;
  private pending = new Map<string, (r: Spoken | null) => void>();
  private heardCbs: Array<(h: Heard) => void> = [];
  private statusCbs: Array<(s: VoiceStatus) => void> = [];
  private retry: ReturnType<typeof setTimeout> | undefined;
  private stopped = true;

  constructor(private readonly url: string, private readonly opts: VoiceClientOptions = {}) {}

  get online(): boolean {
    return this.status.connected;
  }

  start(): void {
    this.stopped = false;
    this.open();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.retry);
    const s = this.socket;
    this.socket = null;
    s?.close();
    this.setStatus({ ...OFFLINE });
    this.flush();
  }

  onHeard(cb: (h: Heard) => void): void {
    this.heardCbs.push(cb);
  }

  onStatus(cb: (s: VoiceStatus) => void): void {
    this.statusCbs.push(cb);
  }

  speak(id: string, text: string): Promise<Spoken | null> {
    if (!this.socket || !this.online) return Promise.resolve(null);
    const socket = this.socket;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve(null);
      }, this.opts.speakTimeoutMs ?? 30_000);
      this.pending.set(id, (r) => {
        clearTimeout(timer);
        resolve(r);
      });
      try {
        socket.send(JSON.stringify({ type: "speak", id, text }));
      } catch {
        this.pending.get(id)?.(null);
        this.pending.delete(id);
      }
    });
  }

  setListening(on: boolean): void {
    if (!this.socket || !this.online) return;
    try {
      this.socket.send(JSON.stringify({ type: "listen", enabled: on }));
    } catch {
      // the close handler will mark us offline
    }
  }

  private open(): void {
    const connect = this.opts.connect ?? ((u: string) => new WebSocket(u) as unknown as SocketLike);
    let s: SocketLike;
    try {
      s = connect(this.url);
    } catch {
      this.scheduleRetry();
      return;
    }
    this.socket = s;
    s.onmessage = (ev) => this.handle(ev.data);
    s.onerror = () => {};
    s.onclose = () => {
      if (this.socket !== s) return;
      this.socket = null;
      this.setStatus({ ...OFFLINE });
      this.flush();
      this.scheduleRetry();
    };
  }

  private scheduleRetry(): void {
    if (this.stopped) return;
    clearTimeout(this.retry);
    this.retry = setTimeout(() => this.open(), this.opts.retryMs ?? 2000);
  }

  private handle(data: unknown): void {
    let m: Record<string, unknown>;
    try {
      m = JSON.parse(String(data));
    } catch {
      return;
    }
    if (!m || typeof m !== "object") return;
    if (m.type === "ready") {
      this.setStatus({ connected: true, voicevox: m.voicevox === true, rvc: m.rvc === true, listening: m.listening === true });
    } else if (m.type === "heard") {
      const h: Heard = {
        text: String(m.text ?? ""), wake: m.wake === true, command: String(m.command ?? ""), stop: m.stop === true,
        confirm: m.confirm === "yes" || m.confirm === "no" ? m.confirm : null,
      };
      for (const cb of this.heardCbs) cb(h);
    } else if (m.type === "spoken" || m.type === "error") {
      const id = String(m.id);
      const resolve = this.pending.get(id);
      if (!resolve) return;
      this.pending.delete(id);
      resolve(m.type === "spoken"
        ? { path: String(m.path), duration: Number(m.duration) || 0, voice: String(m.voice ?? ""),
          warnings: Array.isArray(m.warnings) ? m.warnings.map(String) : [] }
        : null);
    }
  }

  private setStatus(s: VoiceStatus): void {
    this.status = s;
    for (const cb of this.statusCbs) cb(s);
  }

  private flush(): void {
    const all = [...this.pending.values()];
    this.pending.clear();
    for (const resolve of all) resolve(null);
  }
}
```

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `cd app && npx vitest run core/tests/voiceClient.test.ts && npx tsc --noEmit`
Expected: tous passent ; tsc sans erreur.

- [ ] **Step 5: Commit**

```bash
git add app/core/voiceClient.ts app/core/tests/voiceClient.test.ts
git commit -m "feat(app): WebSocket client for the voice service"
```

---

### Task 4: Orchestrateur

**Files:**
- Create: `app/core/orchestrator.ts`
- Test: `app/core/tests/orchestrator.test.ts`

**Interfaces:**
- Consumes: `reduce`, `INITIAL`, `toView` (T2), `Line` (T1), `Confirmer` (`brain/confirm.ts`), `BrainEvent` (`brain/events.ts`)
- Produces: `VoicePort {speak(id, text), setListening(on), online}`, `UiPort {render(view), play(id, audioPath | null, ms), canConfirm}`, `BrainPort {run(command, confirmer, onEvent): {stop()}}`, `Orchestrator(voice, ui, brain, {listenTimeoutMs, onPhase?})` avec `.dispatch(input)`, `.speechDone(id)`, `.refresh()`, `.phase`

- [ ] **Step 1: Écrire les tests (qui échouent)**

Create `app/core/tests/orchestrator.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { Confirmer } from "../../brain/confirm.js";
import type { BrainEvent } from "../../brain/events.js";
import { type BrainPort, Orchestrator, type UiPort, type VoicePort } from "../orchestrator.js";
import type { Heard, View } from "../types.js";

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const SUMMARY = { status: "success" as const, jp: "解。二つです。", fr: "Il y en a deux.", chips: [] };

function setup(opts: { online?: boolean; canConfirm?: boolean; listenTimeoutMs?: number } = {}) {
  const spoken: string[] = [];
  const listening: boolean[] = [];
  const voice: VoicePort = {
    online: opts.online ?? true,
    speak: async (id, text) => { spoken.push(text); return voice.online ? { path: `/tmp/${id}.wav`, duration: 1.5 } : null; },
    setListening: (on) => { listening.push(on); },
  };
  const views: View[] = [];
  const plays: Array<{ id: string; path: string | null; ms: number }> = [];
  const ui: UiPort = { canConfirm: opts.canConfirm ?? true, render: (v) => views.push(v), play: (id, path, ms) => plays.push({ id, path, ms }) };
  const task = { command: "", confirmer: null as Confirmer | null, emit: (_e: BrainEvent) => {}, stopped: false };
  const brain: BrainPort = {
    run: (command, confirmer, onEvent) => {
      Object.assign(task, { command, confirmer, emit: onEvent });
      return { stop: () => { task.stopped = true; } };
    },
  };
  const phases: string[] = [];
  const orch = new Orchestrator(voice, ui, brain, { listenTimeoutMs: opts.listenTimeoutMs ?? 50, onPhase: (p) => phases.push(p) });
  const hear = (h: Partial<Heard>) => orch.dispatch({ type: "heard", heard: { text: "", wake: false, command: "", stop: false, confirm: null, ...h } });
  return { orch, voice, ui, task, spoken, listening, views, plays, phases, hear };
}

describe("Orchestrator", () => {
  it("runs a full Analyse task and returns to veille after the announcement", async () => {
    const t = setup();
    t.hear({ wake: true, command: "analyse ce projet" });
    expect(t.task.command).toBe("analyse ce projet");
    t.task.emit({ type: "mode", mode: "analyse" });
    t.task.emit({ type: "tool", tool: "Glob", detail: "Glob **/*" });
    t.task.emit({ type: "done", mode: "analyse", summary: SUMMARY, estimatedCostUsd: 0.2 });
    await tick();
    expect(t.spoken).toEqual(["了。解析を開始します。", "解。二つです。"]);
    expect(t.plays.map((p) => p.path)).toEqual(["/tmp/s1.wav", "/tmp/s2.wav"]);
    expect(t.views.at(-1)?.phase).toBe("annonce");
    t.orch.speechDone("s2");
    expect(t.orch.phase).toBe("veille");
    expect(t.phases).toEqual(["reflexion", "travail", "annonce", "veille"]);
    expect(t.listening).toEqual([false, false, true]); // mic off while the Sage speaks, back on after the last phrase
  });

  it("a spoken yes answers the pending confirmation", async () => {
    const t = setup();
    t.hear({ wake: true, command: "corrige les tests" });
    t.task.emit({ type: "mode", mode: "execution" });
    const answer = t.task.confirmer!({ id: "c1", kind: "action", tool: "Bash", detail: "Bash git push", reason: "git" }, new AbortController().signal);
    t.task.emit({ type: "confirm", id: "c1", kind: "action", tool: "Bash", detail: "Bash git push", reason: "git" });
    expect(t.views.at(-1)?.confirm?.id).toBe("c1");
    t.hear({ text: "oui", confirm: "yes" });
    expect(await answer).toBe(true);
    expect(t.orch.phase).toBe("travail");
  });

  it("refuses at once when no confirmation is possible", async () => {
    const t = setup({ online: false, canConfirm: false });
    t.hear({ wake: true, command: "corrige" });
    expect(await t.task.confirmer!({ id: "c1", kind: "action", tool: "Bash", detail: "x", reason: "y" }, new AbortController().signal)).toBe(false);
  });

  it("voice offline falls back to timed subtitles", async () => {
    const t = setup({ online: false });
    t.hear({ wake: true, command: "analyse" });
    t.task.emit({ type: "mode", mode: "analyse" });
    t.task.emit({ type: "failed", reason: "Erreur : réseau" });
    await tick();
    expect(t.plays.every((p) => p.path === null && p.ms >= 2500)).toBe(true);
    expect(t.views.at(-1)?.subtitle).toEqual({ jp: "告。失敗しました。", fr: "Erreur : réseau" });
    expect(t.views.at(-1)?.voiceOnline).toBe(false);
    t.orch.speechDone(t.plays.at(-1)!.id);
    expect(t.orch.phase).toBe("veille");
  });

  it("listening times out back to veille with a repeat request", async () => {
    const t = setup({ listenTimeoutMs: 20 });
    t.orch.dispatch({ type: "hotkey" });
    expect(t.orch.phase).toBe("ecoute");
    await tick(60);
    expect(t.orch.phase).toBe("veille");
    expect(t.spoken).toEqual(["問。もう一度お願いします。"]);
  });

  it("a command before the timeout cancels it", async () => {
    const t = setup({ listenTimeoutMs: 20 });
    t.orch.dispatch({ type: "hotkey" });
    t.hear({ text: "analyse ce projet" });
    await tick(60);
    expect(t.orch.phase).toBe("reflexion");
    expect(t.spoken).toEqual([]);
  });

  it("Escape stops the running task", () => {
    const t = setup();
    t.hear({ wake: true, command: "corrige" });
    t.orch.dispatch({ type: "escape" });
    expect(t.task.stopped).toBe(true);
  });

  it("refresh renders the current view", () => {
    const t = setup();
    t.orch.refresh();
    expect(t.views.at(-1)?.phase).toBe("veille");
  });
});
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `cd app && npx vitest run core/tests/orchestrator.test.ts`
Expected: FAIL — module `../orchestrator.js` introuvable.

- [ ] **Step 3: Implémenter orchestrator.ts**

Create `app/core/orchestrator.ts`:

```ts
import type { Confirmer } from "../brain/confirm.js";
import type { BrainEvent } from "../brain/events.js";
import type { Line } from "./lines.js";
import { INITIAL, reduce, toView } from "./state.js";
import type { Effect, Input, Phase, SageState, View } from "./types.js";

export interface VoicePort {
  speak(id: string, text: string): Promise<{ path: string; duration: number } | null>;
  setListening(on: boolean): void;
  readonly online: boolean;
}

export interface UiPort {
  render(view: View): void;
  /** Play `audioPath` (or only show the subtitle for `ms` when null), then call Orchestrator.speechDone(id). */
  play(id: string, audioPath: string | null, ms: number): void;
  readonly canConfirm: boolean;
}

export interface BrainPort {
  run(command: string, confirmer: Confirmer, onEvent: (e: BrainEvent) => void): { stop(): void };
}

export interface OrchestratorOptions {
  listenTimeoutMs: number;
  onPhase?: (phase: Phase) => void;
}

/** Executes the effects of the pure state machine against the voice service, the screen and the brain. */
export class Orchestrator {
  private state: SageState = INITIAL;
  private subtitle: Line | null = null;
  private task: { stop(): void } | null = null;
  private pending = new Map<string, (ok: boolean) => void>();
  private listenTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly voice: VoicePort, private readonly ui: UiPort, private readonly brain: BrainPort,
    private readonly opts: OrchestratorOptions) {}

  get phase(): Phase {
    return this.state.phase;
  }

  refresh(): void {
    this.ui.render(toView(this.state, this.state.phase === "veille" ? null : this.subtitle, this.voice.online));
  }

  dispatch(input: Input): void {
    const before = this.state.phase;
    const { state, effects } = reduce(this.state, input);
    this.state = state;
    for (const e of effects) this.run(e);
    this.refresh();
    if (this.state.phase !== before) this.opts.onPhase?.(this.state.phase);
  }

  /** Called by the screen when a phrase finished playing (or its subtitle time elapsed). */
  speechDone(id: string): void {
    this.voice.setListening(true);
    this.dispatch({ type: "speechEnded", id });
  }

  private run(e: Effect): void {
    switch (e.type) {
      case "startTask": {
        const confirmer: Confirmer = (req) => {
          if (!this.ui.canConfirm && !this.voice.online) return Promise.resolve(false);
          return new Promise<boolean>((resolve) => this.pending.set(req.id, resolve));
        };
        this.task = this.brain.run(e.command, confirmer, (event) => {
          if (event.type === "done" || event.type === "failed" || event.type === "stopped") {
            this.task = null;
            for (const resolve of this.pending.values()) resolve(false);
            this.pending.clear();
          }
          this.dispatch({ type: "brain", event });
        });
        return;
      }
      case "stopTask":
        this.task?.stop();
        return;
      case "answer": {
        const resolve = this.pending.get(e.id);
        this.pending.delete(e.id);
        resolve?.(e.ok);
        return;
      }
      case "listenTimer":
        clearTimeout(this.listenTimer);
        if (e.on) this.listenTimer = setTimeout(() => this.dispatch({ type: "listenTimeout" }), this.opts.listenTimeoutMs);
        return;
      case "say":
        void this.say(e.id, { jp: e.jp, fr: e.fr });
        return;
    }
  }

  private async say(id: string, line: Line): Promise<void> {
    this.subtitle = line;
    this.voice.setListening(false); // the Sage must not hear itself
    const spoken = await this.voice.speak(id, line.jp).catch(() => null);
    const ms = spoken ? Math.round(spoken.duration * 1000) : Math.max(2500, line.fr.length * 60);
    this.refresh();
    this.ui.play(id, spoken?.path ?? null, ms);
  }
}
```

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `cd app && npx vitest run core/tests/orchestrator.test.ts && npx tsc --noEmit`
Expected: tous passent ; tsc sans erreur.

- [ ] **Step 5: Commit**

```bash
git add app/core/orchestrator.ts app/core/tests/orchestrator.test.ts
git commit -m "feat(app): orchestrator runs state-machine effects through voice, screen and brain ports"
```

---

### Task 5: Écran du Sage (HTML, CSS, rendu)

**Files:**
- Create: `app/ui/index.html`, `app/ui/sage.css`, `app/ui/render.ts`, `app/ui/main.ts`
- Test: `app/ui/tests/render.test.ts`

**Interfaces:**
- Consumes: `View` (T1)
- Produces: `render(doc: Document, v: View): void` ; `SageBridge` (type de `window.sage`) : `onView(cb)`, `onPlay(cb: ({id, url, ms}) => void)`, `speechEnded(id)`, `click(ok)`, `setInteractive(on)` ; `app/ui/index.html` charge `sage.css` et `renderer.js`

- [ ] **Step 1: Écrire la structure HTML**

Create `app/ui/index.html`:

```html
<!doctype html>
<html lang="fr">
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'self' file:; style-src 'self' 'unsafe-inline'; media-src file:" />
    <link rel="stylesheet" href="sage.css" />
    <title>Grand Sage</title>
  </head>
  <body>
    <div id="sage" data-phase="veille" data-mode="" data-voice="on" data-confirm="off" data-speaking="off">
      <div id="mini" class="core"><div class="halo"></div><div class="ring r1"></div><div class="ring r2"></div><div class="gem"></div></div>

      <div id="stage">
        <div class="nebula"></div>
        <div id="big" class="core"><div class="halo"></div><div class="ring r1"></div><div class="ring r2"></div><div class="ring r3"></div><div class="gem"></div></div>
        <div class="speaker">大賢者 · GREAT SAGE</div>
        <div id="result">
          <div id="result-title"></div>
          <div id="result-sub"></div>
          <div id="chips"></div>
        </div>
      </div>

      <div id="notice"><div class="frame"></div><div><span class="chip" id="notice-jp"></span><span id="notice-jp-rest">を開始</span></div><div id="notice-en"></div></div>

      <div id="panel">
        <div class="head"><i class="gem-icon"></i><span id="panel-title"></span><span id="badge"></span></div>
        <div id="command"></div>
        <ol id="tools"></ol>
        <div id="confirm">
          <p class="ask">《問》</p>
          <p id="confirm-text"></p>
          <div class="buttons"><button id="yes" type="button">Oui</button><button id="no" type="button">Non</button></div>
        </div>
      </div>

      <div id="subtitle"><div id="sub-jp"></div><div id="sub-fr"></div></div>
      <div id="warning"></div>
      <audio id="voice"></audio>
    </div>
    <script src="renderer.js"></script>
  </body>
</html>
```

- [ ] **Step 2: Écrire les tests du rendu (qui échouent)**

Create `app/ui/tests/render.test.ts`:

```ts
// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { View } from "../../core/types.js";
import { render } from "../render.js";

const HTML = readFileSync(join(import.meta.dirname, "../index.html"), "utf8");
const base: View = { phase: "veille", mode: null, command: "", tools: [], confirm: null, outcome: null, subtitle: null, warning: null, voiceOnline: true };
const $ = (id: string) => document.getElementById(id)!;
const SUMMARY = { status: "success" as const, jp: "解。", fr: "Fait.", chips: ["2 fichiers", "0 modification"] };

describe("render", () => {
  beforeEach(() => {
    document.body.innerHTML = HTML.replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
  });

  it("reflects phase, mode and voice status on the root", () => {
    render(document, { ...base, phase: "travail", mode: "execution", voiceOnline: false });
    expect($("sage").dataset).toMatchObject({ phase: "travail", mode: "execution", voice: "off", confirm: "off" });
    expect($("panel-title").textContent).toBe("実行中 · EXÉCUTION");
    expect($("badge").textContent).toBe("MODIFICATION AUTORISÉE");
    expect($("notice-jp").textContent).toBe("実行");
  });

  it("lists tools as text, denied ones marked", () => {
    render(document, { ...base, phase: "travail", mode: "analyse", command: "analyse",
      tools: [{ detail: "Read a.ts", denied: false }, { detail: '<img src=x onerror="alert(1)">', denied: true }] });
    const items = [...$("tools").querySelectorAll("li")];
    expect(items.map((li) => li.textContent)).toEqual(["Read a.ts", '<img src=x onerror="alert(1)">']);
    expect(items[1].classList.contains("denied")).toBe(true);
    expect($("tools").querySelector("img")).toBeNull();
    expect($("badge").textContent).toBe("LECTURE SEULE");
    expect($("command").textContent).toBe("« analyse »");
  });

  it("shows the confirmation question", () => {
    render(document, { ...base, phase: "confirmation", mode: "execution",
      confirm: { id: "c1", kind: "action", detail: "Bash git push", reason: "opération git irréversible" } });
    expect($("sage").dataset.confirm).toBe("on");
    expect($("confirm-text").textContent).toBe("opération git irréversible — Bash git push");
    render(document, { ...base, phase: "confirmation", confirm: { id: "c2", kind: "continue", detail: "", reason: "" } });
    expect($("confirm-text").textContent).toBe("Continuer la tâche ?");
  });

  it("announces success per mode, failure and stop", () => {
    render(document, { ...base, phase: "annonce", mode: "analyse", outcome: { type: "done", mode: "analyse", summary: SUMMARY, estimatedCostUsd: 0 } });
    expect($("result-title").textContent).toBe("解析完了。");
    expect($("result-sub").textContent).toBe("Analysis complete.");
    expect([...$("chips").children].map((c) => c.textContent)).toEqual(["2 fichiers", "0 modification"]);
    expect($("result").dataset.status).toBe("success");
    render(document, { ...base, phase: "annonce", mode: "execution", outcome: { type: "done", mode: "execution", summary: SUMMARY, estimatedCostUsd: 0 } });
    expect($("result-title").textContent).toBe("成功しました。");
    render(document, { ...base, phase: "annonce", outcome: { type: "failed", reason: "x" } });
    expect($("result-title").textContent).toBe("失敗");
    expect($("result-sub").textContent).toBe("Failure");
    expect($("result").dataset.status).toBe("failure");
    render(document, { ...base, phase: "annonce", outcome: { type: "stopped" } });
    expect($("result-title").textContent).toBe("停止");
  });

  it("shows subtitles and warnings, and clears them", () => {
    render(document, { ...base, phase: "reflexion", subtitle: { jp: "了。", fr: "Compris." }, warning: "Attention" });
    expect($("sub-jp").textContent).toBe("了。");
    expect($("sub-fr").textContent).toBe("Compris.");
    expect($("warning").textContent).toBe("Attention");
    render(document, base);
    expect($("sub-jp").textContent).toBe("");
    expect($("warning").textContent).toBe("");
  });
});
```

- [ ] **Step 3: Lancer les tests pour vérifier qu'ils échouent**

Run: `cd app && npx vitest run ui/tests/render.test.ts`
Expected: FAIL — module `../render.js` introuvable.

- [ ] **Step 4: Implémenter render.ts et main.ts**

Create `app/ui/render.ts`:

```ts
import type { View } from "../core/types.js";

const RESULT_TITLES = {
  analyse: ["解析完了。", "Analysis complete."],
  execution: ["成功しました。", "Successful."],
} as const;

function setText(doc: Document, id: string, value: string): void {
  const el = doc.getElementById(id);
  if (el) el.textContent = value; // model output is always inserted as text, never as HTML
}

export function render(doc: Document, v: View): void {
  const root = doc.getElementById("sage");
  if (!root) return;
  root.dataset.phase = v.phase;
  root.dataset.mode = v.mode ?? "";
  root.dataset.voice = v.voiceOnline ? "on" : "off";
  root.dataset.confirm = v.confirm ? "on" : "off";

  const exec = v.mode === "execution";
  setText(doc, "notice-jp", exec ? "実行" : "解析");
  setText(doc, "notice-en", exec ? "Execution started" : "Analysis started");
  setText(doc, "panel-title", exec ? "実行中 · EXÉCUTION" : "解析中 · ANALYSE EN COURS");
  setText(doc, "badge", exec ? "MODIFICATION AUTORISÉE" : "LECTURE SEULE");
  setText(doc, "command", v.command ? `« ${v.command} »` : "");

  const list = doc.getElementById("tools");
  if (list) {
    list.replaceChildren(...v.tools.map((t) => {
      const li = doc.createElement("li");
      li.textContent = t.detail;
      if (t.denied) li.classList.add("denied");
      return li;
    }));
  }

  const c = v.confirm;
  setText(doc, "confirm-text", !c ? "" : c.kind === "continue" ? "Continuer la tâche ?" : `${c.reason} — ${c.detail}`);

  const result = doc.getElementById("result");
  const o = v.outcome;
  let title = "";
  let sub = "";
  let status = "";
  let chips: string[] = [];
  if (o?.type === "done") {
    [title, sub] = RESULT_TITLES[o.mode];
    status = o.summary.status;
    chips = o.summary.chips;
  } else if (o?.type === "failed") {
    [title, sub, status] = ["失敗", "Failure", "failure"];
  } else if (o?.type === "stopped") {
    [title, sub, status] = ["停止", "Stopped", "stopped"];
  }
  setText(doc, "result-title", title);
  setText(doc, "result-sub", sub);
  if (result) result.dataset.status = status;
  doc.getElementById("chips")?.replaceChildren(...chips.map((text) => {
    const span = doc.createElement("span");
    span.textContent = text;
    return span;
  }));

  setText(doc, "sub-jp", v.subtitle?.jp ?? "");
  setText(doc, "sub-fr", v.subtitle?.fr ?? "");
  setText(doc, "warning", v.warning ?? "");
}
```

Create `app/ui/main.ts`:

```ts
import type { View } from "../core/types.js";
import { render } from "./render.js";

export interface SageBridge {
  onView(cb: (view: View) => void): void;
  onPlay(cb: (p: { id: string; url: string | null; ms: number }) => void): void;
  speechEnded(id: string): void;
  click(ok: boolean): void;
  setInteractive(on: boolean): void;
}

declare global {
  interface Window {
    sage: SageBridge;
  }
}

const root = document.getElementById("sage")!;
const audio = document.getElementById("voice") as HTMLAudioElement;
let current: string | null = null;
let fallback: ReturnType<typeof setTimeout> | undefined;
let interactive = false;

window.sage.onView((view) => {
  render(document, view);
  const wanted = view.phase === "confirmation"; // clicks go through the window except for the Oui/Non buttons
  if (wanted !== interactive) {
    interactive = wanted;
    window.sage.setInteractive(wanted);
  }
});

window.sage.onPlay(({ id, url, ms }) => {
  current = id;
  clearTimeout(fallback);
  audio.pause();
  root.dataset.speaking = "on";
  const done = () => {
    if (current !== id) return; // a newer phrase replaced this one
    current = null;
    root.dataset.speaking = "off";
    window.sage.speechEnded(id);
  };
  const byTime = () => {
    fallback = setTimeout(done, ms);
  };
  if (!url) return byTime();
  audio.src = url;
  audio.onended = done;
  audio.onerror = byTime;
  audio.play().catch(byTime);
});

document.getElementById("yes")!.addEventListener("click", () => window.sage.click(true));
document.getElementById("no")!.addEventListener("click", () => window.sage.click(false));
```

- [ ] **Step 5: Écrire le visuel**

Create `app/ui/sage.css`:

```css
/* Original Sage design (spec §3): faceted crystal, tilted glyph rings, turquoise / violet / gold nebula. */
:root { --cyan: #7ff0e4; --ink: #06101f; --white: #f4f4f2; font-family: "Hiragino Mincho ProN", Georgia, serif; }
html, body { margin: 0; width: 100%; height: 100%; background: transparent; overflow: hidden; color: #fff; }
#sage { position: fixed; inset: 0; pointer-events: none; }
button { pointer-events: auto; }

/* ---- the core (shared by the mini core and the stage) ---- */
.core { position: absolute; }
.core .halo { position: absolute; inset: 0; border-radius: 50%;
  background: radial-gradient(circle, rgba(255,255,250,.95) 0%, rgba(190,255,245,.5) 12%, rgba(60,210,200,.2) 30%, transparent 58%); }
.core .ring { position: absolute; inset: 14%; border-radius: 50%; border: 2px solid rgba(225,255,250,.8);
  outline: 1px dashed rgba(170,245,235,.55); outline-offset: 6px; }
.core .r1 { transform: rotateX(70deg); animation: spin 14s linear infinite; }
.core .r2 { transform: rotateZ(60deg) rotateX(62deg); animation: spin 10s linear infinite reverse; }
.core .r3 { inset: 24%; transform: rotateZ(-55deg) rotateX(75deg); animation: spin 18s linear infinite; }
.core .gem { position: absolute; left: 50%; top: 50%; width: 22%; height: 30%; transform: translate(-50%, -50%);
  clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%);
  background: linear-gradient(135deg, #fff 0%, #b8fff4 50%, #3fb7c4 100%); filter: drop-shadow(0 0 12px #5ff0e0); }
@keyframes spin { to { rotate: 360deg; } }
@keyframes pulse { 50% { transform: scale(1.12); } }
#sage[data-speaking="on"] .core .halo { animation: pulse .4s ease-in-out infinite; }

/* ---- form A: mini core, always present ---- */
#mini { right: 28px; bottom: 28px; width: 120px; height: 120px; perspective: 600px; opacity: .85; transition: opacity .3s, transform .3s; }
#sage[data-phase="ecoute"] #mini { opacity: 1; transform: scale(1.25); }
#sage[data-phase="ecoute"] #mini .halo { animation: pulse .8s ease-in-out infinite; }
#sage[data-voice="off"] #mini::after { content: ""; position: absolute; left: 10%; right: 10%; top: 50%; height: 3px;
  background: #ff6b7d; transform: rotate(-35deg); }
#sage[data-phase="reflexion"] #mini, #sage[data-phase="annonce"] #mini { opacity: 0; }

/* ---- form B: the Sage's stage (thinking, announcement) ---- */
#stage { position: absolute; inset: 0; opacity: 0; transition: opacity .4s; }
#stage .nebula { position: absolute; inset: 0; background:
  radial-gradient(ellipse 40% 45% at 30% 60%, rgba(30,160,150,.4), transparent 70%),
  radial-gradient(ellipse 35% 40% at 72% 38%, rgba(80,90,210,.35), transparent 70%),
  radial-gradient(ellipse 25% 25% at 62% 72%, rgba(210,170,70,.15), transparent 70%), rgba(3,8,20,.9); }
#big { left: 50%; top: 50%; width: 560px; height: 560px; margin: -280px 0 0 -280px; perspective: 1400px; }
#stage .speaker { position: absolute; left: 48px; top: 36px; font: 18px Menlo, monospace; letter-spacing: 8px; color: rgba(200,255,250,.8); }
#sage[data-phase="reflexion"] #stage, #sage[data-phase="annonce"] #stage { opacity: 1; }
#sage[data-phase="annonce"] #big { transform: scale(.75) translateY(90px); }
#result { position: absolute; left: 50%; top: 70px; width: 820px; margin-left: -410px; text-align: center; display: none; }
#sage[data-phase="annonce"] #result { display: block; }
#result-title { font-size: 96px; font-weight: 900; text-shadow: -3px 0 #ff2a6a, 3px 0 #2af0ff; }
#result-sub { font: 700 32px Georgia, serif; margin-top: 6px; }
#result[data-status="failure"] #result-title { font-family: Impact, "Arial Black", sans-serif; color: #fff; text-shadow: 0 0 20px #ff2a4a; }
#chips { margin-top: 18px; display: flex; gap: 14px; justify-content: center; }
#chips span { font: 700 22px Menlo, monospace; padding: 4px 14px; background: var(--white); color: #0b0b0b; }

/* ---- viewfinder notice when the mode is known ---- */
#notice { position: absolute; left: 50%; top: 50%; width: 1100px; height: 420px; margin: -210px 0 0 -550px; display: none;
  flex-direction: column; align-items: center; justify-content: center; gap: 18px; background: rgba(3,6,14,.8); }
#notice .frame { position: absolute; inset: 0; border: 2px solid rgba(190,230,255,.65); }
#notice .chip, #notice-jp { background: var(--white); color: #0b0b0b; font-weight: 800; padding: 2px 18px; }
#notice > div:nth-child(2) { font-size: 96px; font-weight: 800; }
#notice-en { font: 700 40px Georgia, serif; }
#sage[data-phase="travail"] #notice { display: flex; animation: notice 1.4s forwards; }
@keyframes notice { 0% { opacity: 0; } 12%, 70% { opacity: 1; } 100% { opacity: 0; visibility: hidden; } }

/* ---- form C: execution panel ---- */
#panel { position: absolute; right: 40px; top: 40px; width: 620px; max-height: 70vh; padding: 26px 30px; border-radius: 16px;
  background: rgba(6,14,30,.93); border: 1px solid rgba(127,240,230,.7); box-shadow: 0 0 40px rgba(40,200,190,.3);
  font-family: Menlo, monospace; display: none; }
#sage[data-phase="travail"] #panel, #sage[data-phase="confirmation"] #panel { display: block; }
#panel .head { display: flex; align-items: center; gap: 14px; font: 800 22px "Hiragino Mincho ProN", serif; }
.gem-icon { width: 26px; height: 26px; transform: rotate(45deg); background: linear-gradient(135deg, #f4feff, #6fe6e0 55%, #1b6f86); box-shadow: 0 0 14px #5ff0e0; }
#badge { margin-left: auto; font: 700 13px Menlo, monospace; letter-spacing: 1px; padding: 5px 10px; border-radius: 6px; color: var(--ink); background: #7fd8ff; }
#sage[data-mode="execution"] #badge { background: #ffb45f; }
#command { margin-top: 14px; color: #cffaf5; font: italic 18px Georgia, serif; }
#tools { margin: 18px 0 0; padding: 0; list-style: none; font-size: 17px; line-height: 1.7; color: #a9c7e0; }
#tools li::before { content: "› "; color: var(--cyan); }
#tools li.denied { text-decoration: line-through; color: #ff8a98; }
#confirm { display: none; margin-top: 20px; padding: 16px; border: 1px solid #ffb45f; border-radius: 10px; }
#sage[data-confirm="on"] #confirm { display: block; }
#confirm .ask { margin: 0; color: #ffb45f; font-size: 20px; }
#confirm-text { color: #fff; font-size: 17px; }
.buttons { display: flex; gap: 12px; }
.buttons button { font: 700 18px Menlo, monospace; padding: 8px 26px; border-radius: 8px; border: 0; cursor: pointer; }
#yes { background: var(--cyan); color: var(--ink); }
#no { background: #3a4760; color: #fff; }

/* ---- subtitles and warnings ---- */
#subtitle { position: absolute; left: 0; right: 0; bottom: 70px; text-align: center; text-shadow: 0 0 12px #000, 0 0 3px #000; }
#sub-jp { font-size: 40px; font-weight: 800; }
#sub-fr { margin-top: 6px; font: italic 24px Georgia, serif; color: #cffaf5; }
#sage[data-phase="veille"] #subtitle { display: none; }
#warning { position: absolute; left: 50%; top: 16px; transform: translateX(-50%); padding: 6px 14px; border-radius: 8px;
  background: #ffb45f; color: var(--ink); font: 700 14px Menlo, monospace; }
#warning:empty { display: none; }
```

- [ ] **Step 6: Lancer les tests pour vérifier qu'ils passent**

Run: `cd app && npx vitest run ui/tests/render.test.ts && npx tsc --noEmit`
Expected: tous passent ; tsc sans erreur.

- [ ] **Step 7: Commit**

```bash
git add app/ui
git commit -m "feat(app): Sage screen — mini core, stage, viewfinder, panel, announcement"
```

---

### Task 6: Service voix piloté par l'application, mode factice

**Files:**
- Create: `app/electron/voiceProcess.ts`, `app/electron/fake.ts`
- Test: `app/electron/tests/voiceProcess.test.ts`

**Interfaces:**
- Consumes: `VoicePort`, `BrainPort` (T4), `Heard` (T1), `Confirmer`, `BrainEvent`
- Produces: `VoiceService {stop(): Promise<void>; exited: Promise<number | null>}`, `startVoiceService({command, args, cwd, stopTimeoutMs?, log?})` ; `FakeVoice` (`VoicePort` + `start()`, `stop()`, `onHeard(cb)`, `emit(h)`), `fakeBrain: BrainPort`

- [ ] **Step 1: Écrire les tests (qui échouent)**

Create `app/electron/tests/voiceProcess.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { startVoiceService } from "../voiceProcess.js";

const node = process.execPath;

describe("startVoiceService", () => {
  it("stops a running service with SIGTERM", async () => {
    const svc = startVoiceService({ command: node, args: ["-e", "setInterval(() => {}, 1000)"], cwd: process.cwd() });
    const t0 = Date.now();
    await svc.stop();
    expect(Date.now() - t0).toBeLessThan(3000);
  });

  it("kills a service that ignores SIGTERM", async () => {
    const svc = startVoiceService({
      command: node, args: ["-e", "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"], cwd: process.cwd(),
      stopTimeoutMs: 200,
    });
    await new Promise((r) => setTimeout(r, 200)); // let it install the handler
    await svc.stop();
    expect(await svc.exited).toBeNull(); // killed by a signal
  });

  it("forwards stderr to the log and reports the exit code", async () => {
    const lines: string[] = [];
    const svc = startVoiceService({ command: node, args: ["-e", "console.error('[voice] prêt'); process.exit(3)"], cwd: process.cwd(),
      log: (l) => lines.push(l) });
    expect(await svc.exited).toBe(3);
    expect(lines.join("")).toContain("[voice] prêt");
    await svc.stop(); // already exited: returns at once
  });

  it("a missing interpreter does not throw", async () => {
    const lines: string[] = [];
    const svc = startVoiceService({ command: "/nonexistent/python", args: [], cwd: process.cwd(), log: (l) => lines.push(l) });
    expect(await svc.exited).toBeNull();
    expect(lines.join("")).toMatch(/ENOENT/);
    await svc.stop();
  });
});
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `cd app && npx vitest run electron/tests/voiceProcess.test.ts`
Expected: FAIL — module `../voiceProcess.js` introuvable.

- [ ] **Step 3: Implémenter voiceProcess.ts et fake.ts**

Create `app/electron/voiceProcess.ts`:

```ts
import { spawn } from "node:child_process";

export interface VoiceService {
  stop(): Promise<void>;
  /** Exit code, or null when killed by a signal or when it could not start. */
  readonly exited: Promise<number | null>;
}

export interface VoiceServiceOptions {
  command: string;
  args: string[];
  cwd: string;
  stopTimeoutMs?: number;
  log?: (line: string) => void;
}

/** Runs `python -m voice` as a child process; stop() sends SIGTERM (the service cleans up VOICEVOX), then SIGKILL. */
export function startVoiceService(o: VoiceServiceOptions): VoiceService {
  const child = spawn(o.command, o.args, { cwd: o.cwd, stdio: ["ignore", "ignore", "pipe"] });
  let done = false;
  const exited = new Promise<number | null>((resolve) => {
    child.once("exit", (code) => {
      done = true;
      resolve(code);
    });
    child.once("error", (err) => {
      done = true;
      o.log?.(`[voice] impossible de lancer le service : ${err.message}\n`);
      resolve(null);
    });
  });
  child.stderr?.setEncoding("utf8");
  child.stderr?.on("data", (chunk: string) => o.log?.(chunk));

  return {
    exited,
    async stop() {
      if (done) return;
      child.kill("SIGTERM");
      const timer = setTimeout(() => child.kill("SIGKILL"), o.stopTimeoutMs ?? 8000);
      await exited;
      clearTimeout(timer);
    },
  };
}
```

Create `app/electron/fake.ts`:

```ts
import type { BrainEvent } from "../brain/events.js";
import type { BrainPort, VoicePort } from "../core/orchestrator.js";
import type { Heard } from "../core/types.js";

/** Offline voice for SAGE_FAKE=1: no audio (subtitles only), phrases injected with emit(). */
export class FakeVoice implements VoicePort {
  readonly online = false;
  private cbs: Array<(h: Heard) => void> = [];
  start(): void {}
  stop(): void {}
  onHeard(cb: (h: Heard) => void): void {
    this.cbs.push(cb);
  }
  emit(h: Partial<Heard>): void {
    const heard: Heard = { text: "", wake: false, command: "", stop: false, confirm: null, ...h };
    for (const cb of this.cbs) cb(heard);
  }
  async speak(): Promise<null> {
    return null;
  }
  setListening(): void {}
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Scripted brain for demos and the end-to-end test: "corrige…" runs an Exécution with one confirmation. */
export const fakeBrain: BrainPort = {
  run(command, confirmer, onEvent) {
    let stopped = false;
    const emit = (e: BrainEvent) => {
      if (!stopped) onEvent(e);
    };
    void (async () => {
      const execution = /corrige|crée|supprime/i.test(command);
      await wait(300);
      emit({ type: "session", apiKeySource: "none" });
      emit({ type: "mode", mode: execution ? "execution" : "analyse" });
      await wait(800);
      emit({ type: "tool", tool: "Glob", detail: "Glob **/*" });
      await wait(300);
      emit({ type: "tool", tool: "Read", detail: "Read package.json" });
      if (execution) {
        await wait(300);
        emit({ type: "tool", tool: "Bash", detail: "Bash npm test" });
        const req = { id: "c1", kind: "action" as const, tool: "Edit", detail: "Edit src/utils/date.ts", reason: "modification de fichier" };
        emit({ type: "confirm", ...req });
        const ok = await confirmer(req, new AbortController().signal);
        emit({ type: "confirmed", id: "c1", ok });
        if (ok) emit({ type: "tool", tool: "Edit", detail: "Edit src/utils/date.ts" });
        else emit({ type: "denied", tool: "Edit", detail: "Edit src/utils/date.ts", reason: "refusé" });
      }
      await wait(400);
      emit({
        type: "done", mode: execution ? "execution" : "analyse", estimatedCostUsd: 0,
        summary: execution
          ? { status: "success", jp: "告。成功しました。テストを三件修正しました。", fr: "3 tests corrigés, 14/14 réussis.", chips: ["3 tests", "14/14 ✓"] }
          : { status: "success", jp: "解。ファイルは四十二件です。", fr: "Le projet contient 42 fichiers.", chips: ["42 fichiers", "0 modification"] },
      });
    })();
    return { stop: () => { stopped = true; onEvent({ type: "stopped" }); } };
  },
};
```

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `cd app && npx vitest run electron/tests/voiceProcess.test.ts && npx tsc --noEmit`
Expected: tous passent ; tsc sans erreur.

- [ ] **Step 5: Commit**

```bash
git add app/electron/voiceProcess.ts app/electron/fake.ts app/electron/tests/voiceProcess.test.ts
git commit -m "feat(app): voice service process control and offline fake mode"
```

---

### Task 7: Coquille Electron, construction et test de bout en bout

**Files:**
- Create: `app/electron/preload.cts`, `app/electron/main.ts`, `app/tsconfig.build.json`, `app/e2e/smoke.test.ts`
- Modify: `app/package.json` (`main`, scripts), `.gitignore` (`app/dist/`, `app/e2e/out/`)

**Interfaces:**
- Consumes: tout ce qui précède ; `runTask` (`brain/task.ts`), `loadBrainSettings` (`brain/settings.ts`)
- Produces: `npm run build`, `npm run app` (réel), `npm run app:fake` (démo sans voix ni Claude), test `RUN_E2E=1`

- [ ] **Step 1: Configurer la construction**

Create `app/tsconfig.build.json`:

```json
{
  "extends": "./tsconfig.json",
  "compilerOptions": { "noEmit": false, "outDir": "dist", "rootDir": "." },
  "include": ["brain/**/*.ts", "core/**/*.ts", "electron/**/*.ts", "electron/**/*.cts"],
  "exclude": ["**/tests/**", "e2e/**"]
}
```

Modify `app/package.json` — ajouter `"main": "dist/electron/main.js"` et les scripts :

```json
    "build": "tsc -p tsconfig.build.json && esbuild ui/main.ts --bundle --format=iife --platform=browser --outfile=dist/ui/renderer.js && cp ui/index.html ui/sage.css dist/ui/",
    "app": "npm run build && electron .",
    "app:fake": "npm run build && SAGE_FAKE=1 electron ."
```

Append to `.gitignore`:

```
app/dist/
app/e2e/out/
```

- [ ] **Step 2: Écrire le pont (preload)**

Create `app/electron/preload.cts`:

```ts
import { contextBridge, ipcRenderer } from "electron";

// The only API the screen gets (contextIsolation + sandbox): no Node, no file access.
contextBridge.exposeInMainWorld("sage", {
  onView: (cb: (view: unknown) => void) => ipcRenderer.on("view", (_e, view) => cb(view)),
  onPlay: (cb: (p: unknown) => void) => ipcRenderer.on("play", (_e, p) => cb(p)),
  speechEnded: (id: string) => ipcRenderer.send("speech-ended", id),
  click: (ok: boolean) => ipcRenderer.send("click", ok),
  setInteractive: (on: boolean) => ipcRenderer.send("interactive", on),
});
```

- [ ] **Step 3: Écrire le processus principal**

Create `app/electron/main.ts`:

```ts
import { BrowserWindow, Menu, Tray, app, globalShortcut, ipcMain, nativeImage, screen } from "electron";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ROOT, loadBrainSettings } from "../brain/settings.js";
import { runTask } from "../brain/task.js";
import { loadAppSettings, saveConfirmation, voiceCredit } from "../core/appSettings.js";
import { type BrainPort, Orchestrator, type UiPort } from "../core/orchestrator.js";
import type { Heard, Phase } from "../core/types.js";
import { VoiceClient } from "../core/voiceClient.js";
import { FakeVoice, fakeBrain } from "./fake.js";
import { startVoiceService } from "./voiceProcess.js";

const here = dirname(fileURLToPath(import.meta.url));
const FAKE = process.env.SAGE_FAKE === "1";

function createOverlay(): BrowserWindow {
  const { workArea } = screen.getPrimaryDisplay();
  const win = new BrowserWindow({
    ...workArea, transparent: true, frame: false, hasShadow: false, resizable: false, movable: false, alwaysOnTop: true,
    skipTaskbar: true, show: false, backgroundColor: "#00000000",
    webPreferences: { preload: join(here, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.setAlwaysOnTop(true, "screen-saver");
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setIgnoreMouseEvents(true, { forward: true }); // clicks go to the apps underneath
  void win.loadFile(join(here, "../ui/index.html"));
  win.once("ready-to-show", () => win.showInactive());
  return win;
}

function buildTray(onQuit: () => void, speaker: number): Tray {
  const tray = new Tray(nativeImage.createEmpty());
  tray.setTitle("◇");
  const refresh = () => {
    const current = loadBrainSettings().confirmation;
    const choose = (value: "toujours" | "risque") => () => {
      saveConfirmation(value);
      refresh();
    };
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: "Grand Sage", enabled: false },
      { type: "separator" },
      { label: "Confirmation", submenu: [
        { label: "Toujours demander", type: "radio", checked: current === "toujours", click: choose("toujours") },
        { label: "Seulement les actions risquées", type: "radio", checked: current === "risque", click: choose("risque") },
      ] },
      { label: `Voix : ${voiceCredit(speaker)}`, enabled: false },
      { type: "separator" },
      { label: "Quitter", click: onQuit },
    ]));
  };
  refresh();
  return tray;
}

async function main(): Promise<void> {
  await app.whenReady();
  app.dock?.hide();
  const settings = loadAppSettings();
  const win = createOverlay();

  const service = FAKE ? null : startVoiceService({
    command: settings.python, args: ["-m", "voice"], cwd: ROOT, log: (l) => process.stderr.write(l),
  });
  const fakeVoice = FAKE ? new FakeVoice() : null;
  const realVoice = FAKE ? null : new VoiceClient(`ws://127.0.0.1:${settings.voicePort}`);
  const voice = fakeVoice ?? realVoice!;

  const ui: UiPort = {
    canConfirm: true,
    render: (view) => win.webContents.send("view", view),
    play: (id, audioPath, ms) => win.webContents.send("play", { id, url: audioPath ? pathToFileURL(audioPath).href : null, ms }),
  };
  const brain: BrainPort = FAKE ? fakeBrain : {
    run: (command, confirmer, onEvent) => runTask({ command, settings: loadBrainSettings(), confirmer, onEvent }),
  };

  let escapeOn = false;
  const onPhase = (phase: Phase) => {
    const want = phase !== "veille"; // only steal Escape while the Sage is active
    if (want && !escapeOn) escapeOn = globalShortcut.register("Escape", () => orch.dispatch({ type: "escape" }));
    if (!want && escapeOn) {
      globalShortcut.unregister("Escape");
      escapeOn = false;
    }
  };
  const orch = new Orchestrator(voice, ui, brain, { listenTimeoutMs: settings.listenTimeoutMs, onPhase });

  const onHeard = (heard: Heard) => orch.dispatch({ type: "heard", heard });
  fakeVoice?.onHeard(onHeard);
  realVoice?.onHeard(onHeard);
  realVoice?.onStatus(() => orch.refresh());
  realVoice?.start();
  fakeVoice?.start();

  ipcMain.on("speech-ended", (_e, id) => orch.speechDone(String(id)));
  ipcMain.on("click", (_e, ok) => orch.dispatch({ type: "click", ok: ok === true }));
  ipcMain.on("interactive", (_e, on) => win.setIgnoreMouseEvents(on !== true, { forward: true }));

  if (!globalShortcut.register(settings.hotkey, () => orch.dispatch({ type: "hotkey" }))) {
    process.stderr.write(`[app] raccourci ${settings.hotkey} indisponible\n`);
  }

  let quitting = false;
  const quit = () => app.quit();
  app.on("will-quit", (event) => {
    if (quitting) return;
    event.preventDefault();
    quitting = true;
    globalShortcut.unregisterAll();
    realVoice?.stop();
    void (service?.stop() ?? Promise.resolve()).finally(() => app.exit(0));
  });
  buildTray(quit, settings.speaker);

  win.webContents.once("did-finish-load", () => {
    orch.refresh();
    const demo = process.env.SAGE_DEMO;
    if (fakeVoice && demo) {
      setTimeout(() => fakeVoice.emit({ text: `Grand Sage, ${demo}`, wake: true, command: demo }), 500);
    }
  });
}

void main();
```

- [ ] **Step 4: Construire et lancer la démo factice**

Run: `cd app && npx tsc --noEmit && npm run build && ls dist/electron/main.js dist/electron/preload.cjs dist/ui/renderer.js dist/ui/index.html dist/ui/sage.css`
Expected: tsc sans erreur ; les 5 fichiers existent.

Run: `cd app && SAGE_DEMO="analyse ce projet" npm run app:fake` (Ctrl+C après l'annonce)
Expected: par-dessus le bureau, le mini-noyau en bas à droite, puis la scène du Sage, le viseur 解析を開始, le panneau (Glob, Read), puis l'annonce 解析完了。 avec le sous-titre « Le projet contient 42 fichiers. », puis retour au mini-noyau.

- [ ] **Step 5: Écrire le test de bout en bout**

Create `app/e2e/smoke.test.ts`:

```ts
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { _electron as electron } from "playwright";
import { describe, expect, it } from "vitest";

const APP = join(import.meta.dirname, "..");
const OUT = join(import.meta.dirname, "out");

// Real Electron window in fake mode (no voice, no Claude). Run `npm run build` first, then RUN_E2E=1.
describe.skipIf(!process.env.RUN_E2E)("Grand Sage app (fake mode)", () => {
  async function launch(demo: string) {
    mkdirSync(OUT, { recursive: true });
    const app = await electron.launch({ args: [APP], env: { ...process.env, SAGE_FAKE: "1", SAGE_DEMO: demo } });
    const page = await app.firstWindow();
    return { app, page };
  }

  it("runs an analysis from wake word to announcement", async () => {
    const { app, page } = await launch("analyse ce projet");
    await page.waitForSelector('#sage[data-phase="travail"]', { timeout: 10_000 });
    await page.screenshot({ path: join(OUT, "1-travail.png") });
    await page.waitForSelector('#sage[data-phase="annonce"]', { timeout: 10_000 });
    expect(await page.textContent("#result-title")).toBe("解析完了。");
    await page.screenshot({ path: join(OUT, "2-annonce.png") });
    await page.waitForSelector('#sage[data-phase="veille"]', { timeout: 15_000 });
    await app.close();
  }, 60_000);

  it("asks a confirmation and continues after Oui", async () => {
    const { app, page } = await launch("corrige les tests");
    await page.waitForSelector('#sage[data-phase="confirmation"]', { timeout: 10_000 });
    expect(await page.textContent("#confirm-text")).toBe("modification de fichier — Edit src/utils/date.ts");
    await page.screenshot({ path: join(OUT, "3-confirmation.png") });
    await page.click("#yes");
    await page.waitForSelector('#sage[data-phase="annonce"]', { timeout: 10_000 });
    expect(await page.textContent("#result-title")).toBe("成功しました。");
    await page.screenshot({ path: join(OUT, "4-succes.png") });
    await app.close();
  }, 60_000);
});
```

- [ ] **Step 6: Lancer le test de bout en bout et regarder les captures**

Run: `cd app && npm run build && RUN_E2E=1 npx vitest run e2e/smoke.test.ts`
Expected: 2 passed ; `app/e2e/out/` contient `1-travail.png`, `2-annonce.png`, `3-confirmation.png`, `4-succes.png` — les ouvrir et vérifier : panneau avec badge, noyau, bouton Oui/Non, annonce 成功しました。.

- [ ] **Step 7: Essai réel (voix + Claude)**

Run: `cd app && npm run app`
Expected : autoriser le micro quand macOS le demande (l'application Electron lance le service voix) ; dire « Grand Sage, combien de fichiers Python y a-t-il dans le dossier voice ? » → réception parlée 「了。解析を開始します。」, panneau, puis annonce parlée avec la réponse. Tester aussi le raccourci `Cmd+Maj+Espace` et Échap. Quitter via l'icône ◇ de la barre de menus → le service voix et VOICEVOX s'arrêtent (`ps aux | grep -E "voice|voicevox"` n'affiche plus rien).

- [ ] **Step 8: Commit**

```bash
git add .gitignore app/package.json app/tsconfig.build.json app/electron/preload.cts app/electron/main.ts app/e2e/smoke.test.ts
git commit -m "feat(app): Electron shell — overlay window, hotkeys, menu bar, build and end-to-end test"
```
