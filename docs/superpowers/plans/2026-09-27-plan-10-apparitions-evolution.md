# Apparitions et évolution en Raphael (4b) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** New appearance animations (wake A, work panel C, the 「告」 Notice card that replaces « Rapport », announcements combo 2) and an evolution into Raphael that the Grand Sage offers himself (the Voix du Monde answers 了), then plays as a ~40 s sequence (attempts, failures, tiles ×2, gold veins, 智慧之王).

**Architecture:** Growth no longer evolves by itself: it says when the evolution is *available*; the orchestrator offers it at rest (「告」 Notice card, then an `evolution` confirmation spoken by the Sage); after « oui » the Voix du Monde (a distinct VOICEVOX voice) speaks the sequence. On « oui » the orchestrator walks a pure step list (`core/evolutionSteps.ts`) with timers, dispatching `evolutionStep` inputs; the reducer puts the step in `celebration` and says its line; the screen (`ui/evolution.ts`) shows the layer of the current step, reusing the 4a panels for attempts/failures. Appearances are CSS keyed on existing `data-*` attributes plus a small `#herald` overlay.

**Tech Stack:** TypeScript, Electron 44, vitest + happy-dom, Playwright `_electron` e2e (fake mode), Python voice service (VOICEVOX, pytest).

**Spec:** `docs/superpowers/specs/2026-09-27-apparitions-evolution-design.md`

## Global Constraints

- Réveil **A** (l'œil s'ouvre), panneau **C** (rayon qui se déplie, 「解析」/「実行」), **Notice** en fin de tâche (carte 「告」 dans un losange, « Notice. » / « Notice », sous-titre « Notice : »), annonces **combo 2** : compétence 「獲 · 得」 vert, croissance 「成 · 長」 turquoise, suggestion 「提 · 案」 bleu.
- Évolution : plus automatique ; carte 「告」 Notice. puis **le Sage propose** : 「告。進化が可能です。大賢者の進化を申請しますか？」 — « Je peux évoluer. Veux-tu que je demande l'évolution du Grand Sage ? » ; Oui → séquence ; Non, Échap, « stop » ou 30 s → report de **24 h**.
- Séquence (après « oui ») : 了 → 大賢者、進化中 → tentative/échec ×3 (1,5/1,3 · 1,1/1,0 · 0,8/0,8 s) → tuiles T1 → Repeating attempt → tuiles T1 (12×12) → tentative puis échec E4 → E1 → veines d'or F2 (s'estompent en 2 s) → anneau « Successful. » → emblème + 「智慧之王」.
- Échap / « stop » pendant la séquence → étape finale (l'évolution est acquise).
- Voix du Monde : autre locuteur VOICEVOX, sans RVC, `settings.json` `voice_service.world_speaker` (défaut 14) ; phrases préparées.
- Confort des yeux : aucun flash blanc plein écran ; aucune alternance rapide de couleurs ; au plus une coupe franche par seconde, sauf tentative ↔ échec derrière le volet sombre ; rouge sombre et désaturé ; lumière dorée qui monte en ≥ 1 s ; changements locaux dans les tuiles.
- « Réduire les animations » (`app.animations = "reduit"`) : 告 → question → 了 → emblème, en fondus ; `prefers-reduced-motion` : mêmes étapes que la séquence complète mais sans mouvement.
- Aucun personnage : noyau, anneaux, tuiles, texte seulement.
- Ne jamais indexer le `.gitignore` racine ni `settings.json`.

## Review Focus

1. La question arrive pendant que l'utilisateur donne une commande (réveil) → la commande prime, la question est reproposée au prochain repos (pas perdue, pas de report 24 h). (Task 5)
2. L'app est fermée pendant la séquence (après « oui ») → au redémarrage le Sage est Raphael (l'évolution est enregistrée au « oui »). (Task 5)
3. Une commande vocale pendant la séquence → ignorée (sauf « stop » qui saute à la fin), la séquence n'est pas coupée. (Task 5)
4. Voix hors ligne ou locuteur du Monde introuvable → la séquence avance quand même (minuteries), sous-titres affichés. (Tasks 1 et 5)
5. Deux instances des panneaux (#retry et l'évolution) sur la page → aucun identifiant dupliqué ; le compteur de réessai reste juste. (Task 6)

---

### Task 1: Voix du Monde — service vocal

**Files:**
- Modify: `voice/config.py` (`Settings.world_speaker`)
- Modify: `voice/server.py` (`VoiceServer(speaker, cache, …, world=None)`, messages `speak`/`prepare` with `voice`)
- Modify: `voice/__main__.py` (build the world `Speaker`)
- Test: `voice/tests/test_server.py` (existing server tests; find with `ls voice/tests`), `voice/tests/test_config.py`

**Interfaces:**
- Produces: WebSocket `{"type": "speak", "id", "text", "voice": "world"}` and `{"type": "prepare", "texts": [...], "world": [...]}`; `Settings.world_speaker: int = 14`.

- [ ] **Step 1: Write the failing tests**

`voice/tests/test_config.py` — append:
```python
def test_world_speaker(tmp_path):
    p = tmp_path / "settings.json"
    p.write_text('{"voice_service": {"world_speaker": 8}}')
    assert load_settings(p).world_speaker == 8
    p.write_text('{"voice_service": {}}')
    assert load_settings(p).world_speaker == 14
```

`voice/tests/test_server.py` — append (reuse the file's fake speaker / websocket helpers; if the file builds `VoiceServer(FakeSpeaker(), tmp_path)`, follow that style):
```python
def test_world_voice_uses_its_own_speaker(tmp_path):
    sage, world = FakeSpeaker("sage"), FakeSpeaker("world")
    server = VoiceServer(sage, tmp_path, world=world)
    ws = FakeWs()
    asyncio.run(server._speak(ws, {"type": "speak", "id": "a", "text": "了。", "voice": "world"}))
    asyncio.run(server._speak(ws, {"type": "speak", "id": "b", "text": "了。"}))
    assert world.said == ["了。"] and sage.said == ["了。"]

def test_world_voice_falls_back_to_the_sage(tmp_path):
    sage = FakeSpeaker("sage")
    server = VoiceServer(sage, tmp_path)
    asyncio.run(server._speak(FakeWs(), {"type": "speak", "id": "a", "text": "了。", "voice": "world"}))
    assert sage.said == ["了。"]

def test_prepared_world_phrases_are_kept_apart(tmp_path):
    sage, world = FakeSpeaker("sage"), FakeSpeaker("world")
    server = VoiceServer(sage, tmp_path, world=world)
    asyncio.run(server._prepare(FakeWs(), {"type": "prepare", "texts": ["告。"], "world": ["了。"]}))
    assert "了。" in world.said and "告。" in sage.said
    assert server._prepared("了。", "world") is not None and server._prepared("了。") is None
```
If the file has no `FakeSpeaker`/`FakeWs`, add them at the top:
```python
class FakeSpeaker:
    def __init__(self, name):
        self.name, self.said = name, []
    def signature(self):
        return self.name
    def speak(self, text, out):
        self.said.append(text)
        out.write_bytes(b"RIFF")
        return SpeakResult(path=out, duration=0.5, voice=self.name)

class FakeWs:
    def __init__(self):
        self.sent = []
    async def send(self, data):
        self.sent.append(data)
```
(imports: `asyncio`, `from voice.server import VoiceServer`, `from voice.speak import SpeakResult`.)

- [ ] **Step 2: Run to verify they fail**

Run: `runtime/rvc-venv/bin/python -m pytest -q voice/tests/test_config.py voice/tests/test_server.py`
Expected: FAIL — `world_speaker` missing; `VoiceServer() got an unexpected keyword argument 'world'`.

- [ ] **Step 3: Implement**

`voice/config.py` — `Settings` gains `world_speaker: int = 14  # Voix du Monde (spec 4b §4.1): another VOICEVOX speaker, no RVC`. Check that `load_settings` reads top-level keys of `voice_service` through `_merge(Settings(), …)`; if it only merges nested sections, add `world_speaker` the same way as `port`.

`voice/server.py`:
- `__init__(self, speaker, cache_dir, listener=None, status=None, …, world=None)`: store `self.world = world`.
- helper:
```python
    def _voice(self, name) -> object:
        """The Voix du Monde has its own speaker; without one, the Sage's voice says it."""
        return self.world if name == "world" and self.world is not None else self.speaker
```
- `_phrase_path(self, text, voice=None)` and `_prepared(self, text, voice=None)` use `self._voice(voice)` for the signature.
- `_speak`: `name = msg.get("voice")`, `ready = self._prepared(text, name)`, synthesis with `self._voice(name).speak(...)`.
- `_prepare`: iterate `[(t, None) for t in texts] + [(t, "world") for t in world_texts]` where `world_texts` is `msg.get("world") or []` filtered like `texts`; use `self._voice(v)` and `self._phrase_path(t, v)`; `keep` collects both.

`voice/__main__.py`, after `speaker = Speaker(...)`:
```python
        world_voice = replace(v, speaker=settings.world_speaker, use_rvc=False)
        world_client = VoicevoxClient(settings.voicevox_url, world_voice.speaker, world_voice.speed, world_voice.intonation)
        world = Speaker(world_voice, world_client, engine=engine, rvc=None)
```
and `server = VoiceServer(speaker, cache, world=world)` (import `replace` from `dataclasses`).

- [ ] **Step 4: Run to verify they pass**

Run: `runtime/rvc-venv/bin/python -m pytest -q voice/tests`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add voice
git commit -m "feat(voice): Voix du Monde speaker (world_speaker, no RVC)"
```

---

### Task 2: Voix du Monde — app side

**Files:**
- Modify: `app/core/voiceClient.ts` (`speak(id, text, voice?)`, `prepare` world list)
- Modify: `app/core/orchestrator.ts` (`VoicePort.speak`, `say()`, `run()` case `say`)
- Modify: `app/core/types.ts` (`Effect` `say` gains `voice?: "world"`)
- Modify: `app/electron/main.ts` (`new VoiceClient(..., { prepare, prepareWorld })`)
- Test: `app/core/tests/voiceClient.test.ts`, `app/core/tests/orchestrator.test.ts`

**Interfaces:**
- Produces: `VoicePort.speak(id: string, text: string, voice?: "world")`; `Effect` `{ type: "say"; id; jp; fr; voice?: "world" }`; `VoiceClientOptions.prepareWorld?: string[]`.

- [ ] **Step 1: Write the failing tests**

`voiceClient.test.ts` — append inside the main describe (follow the file's `setup()` / `sockets[0].sent` helpers):
```ts
  it("asks the Voix du Monde by name and prepares its phrases apart", async () => {
    const { client, sockets, ready } = setup({ prepare: ["告。"], prepareWorld: ["了。"] });
    ready();
    expect(sockets[0].sent.map((m) => JSON.parse(m))).toContainEqual({ type: "prepare", texts: ["告。"], world: ["了。"] });
    void client.speak("s1", "了。", "world");
    expect(JSON.parse(sockets[0].sent.at(-1)!)).toEqual({ type: "speak", id: "s1", text: "了。", voice: "world" });
  });
```
(If `setup` takes no options, extend it to forward options to `new VoiceClient(url, opts)`.)

- [ ] **Step 2: Run to verify they fail**

Run: `cd app && npx vitest run core/tests/voiceClient.test.ts`
Expected: FAIL — `world` missing from `prepare`; `voice` missing from `speak`.

- [ ] **Step 3: Implement**

`voiceClient.ts`: options gain `/** Voix du Monde phrases, prepared with its own speaker. */ prepareWorld?: string[];`; the ready handler sends
```ts
      if (this.opts.prepare?.length || this.opts.prepareWorld?.length) {
        this.send({ type: "prepare", texts: this.opts.prepare ?? [], world: this.opts.prepareWorld ?? [] });
      }
```
`speak(id, text, voice?: "world")` sends `{ type: "speak", id, text, ...(voice ? { voice } : {}) }`.

`orchestrator.ts`: `VoicePort.speak(id: string, text: string, voice?: "world")`; `case "say": void this.say(e.id, { jp: e.jp, fr: e.fr }, e.voice);`; `private async say(id, line, voice?: "world")` calls `this.voice.speak(id, line.jp, voice)`.

`types.ts`: `| { type: "say"; id: string; jp: string; fr: string; voice?: "world" }`.

`main.ts`: `new VoiceClient(url, { prepare: PREPARED_PHRASES, prepareWorld: WORLD_PHRASES })` — `WORLD_PHRASES` is exported by `core/evolutionSteps.ts` (Task 4); until Task 4 exists, pass `prepareWorld: []` and wire it in Task 4.

`FakeVoice.speak()` in `electron/fake.ts` keeps its signature (extra argument ignored).

- [ ] **Step 4: Run to verify they pass**

Run: `cd app && npx vitest run core/tests/voiceClient.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/core app/electron/main.ts
git commit -m "feat(voice): the app can ask for the Voix du Monde"
```

---

### Task 3: Growth — evolution available, accepted, postponed

**Files:**
- Modify: `app/core/growth.ts` (`GrowthData.evolutionReportee`, `settle`, `Gain`, `evolve`, `postponeEvolution`, `evolutionOffered`, `growthView.available`)
- Modify: `app/core/growthStore.ts` (coerce `evolutionReportee`)
- Test: `app/core/tests/growth.test.ts`

**Interfaces:**
- Produces:
  - `GrowthData.evolutionReportee: string | null` (EMPTY: `null`).
  - `Gain` becomes `{ data; unlocked }` (no `evolved`).
  - `export function evolve(d: GrowthData, now: string): GrowthData` — sets `evolution` once.
  - `export function postponeEvolution(d: GrowthData, now: string): GrowthData`.
  - `export const EVOLUTION_DELAY_MS = 24 * 60 * 60 * 1000;`
  - `export function evolutionOffered(d: GrowthData, objectif: number, now: Date): boolean`.
  - `GrowthView.available: boolean`.

- [ ] **Step 1: Write the failing tests** — replace « evolves exactly once when the objective is reached » in `growth.test.ts` by:
```ts
  it("reaching the objective makes the evolution available, it does not evolve by itself", () => {
    const g = record(EMPTY_GROWTH, task("execution"), 20, NOW);
    expect(g.data.evolution).toBeNull();
    expect(growthView(g.data, 20)).toMatchObject({ available: true, evolved: false });
    expect(evolutionOffered(g.data, 20, new Date(NOW))).toBe(true);
  });

  it("« oui » evolves once; « non » postpones the question by 24 h", () => {
    const ready = { ...EMPTY_GROWTH, points: 30 };
    const later = postponeEvolution(ready, NOW);
    expect(evolutionOffered(later, 20, new Date(Date.parse(NOW) + 23 * 3600_000))).toBe(false);
    expect(evolutionOffered(later, 20, new Date(Date.parse(NOW) + 24 * 3600_000))).toBe(true);
    const done = evolve(ready, NOW);
    expect(done.evolution).toBe(NOW);
    expect(evolve(done, "2027-01-01T00:00:00.000Z").evolution).toBe(NOW);
    expect(evolutionOffered(done, 20, new Date(NOW))).toBe(false);
    expect(growthView(done, 20)).toMatchObject({ available: false, evolved: true, stage: 4 });
  });

  it("below the objective nothing is offered", () => {
    expect(evolutionOffered({ ...EMPTY_GROWTH, points: 10 }, 20, new Date(NOW))).toBe(false);
  });
```
Add the imports `evolve, evolutionOffered, postponeEvolution` from `../growth.js`. In the store test (the file testing `growthStore`), add:
```ts
  it("keeps the date the evolution was postponed", () => {
    const f = join(mkdtempSync(join(tmpdir(), "g-")), "croissance.json");
    writeFileSync(f, JSON.stringify({ ...EMPTY_GROWTH, evolutionReportee: "2026-09-27T10:00:00.000Z" }));
    expect(loadGrowth(f).data.evolutionReportee).toBe("2026-09-27T10:00:00.000Z");
    writeFileSync(f, JSON.stringify({ ...EMPTY_GROWTH, evolutionReportee: 3 }));
    expect(loadGrowth(f).data.evolutionReportee).toBeNull();
  });
```
(use that file's loader name; check with `grep -n "export function load" app/core/growthStore.ts`.)

- [ ] **Step 2: Run to verify they fail**

Run: `cd app && npx vitest run core/tests/growth`
Expected: FAIL — imports missing, `evolution` set by `record`.

- [ ] **Step 3: Implement** — `growth.ts`:
```ts
  /** When « non » was answered to the Voix du Monde (spec 4b §4.1): asked again 24 h later. */
  evolutionReportee: string | null;
```
in `GrowthData`, `evolutionReportee: null` in `EMPTY_GROWTH`.
```ts
export interface Gain {
  data: GrowthData;
  unlocked: Array<{ id: string; nom: string }>;
}
const nothing = (data: GrowthData): Gain => ({ data, unlocked: [] });
```
`settle` ends with `return { data, unlocked };` (remove the `evolution: now` branch). Remove `evolved: false` / `evolved: true` everywhere in the file.
```ts
export const EVOLUTION_DELAY_MS = 24 * 60 * 60 * 1000;

/** The objective is reached and the question is not postponed (spec 4b §4.1). */
export function evolutionOffered(d: GrowthData, objectif: number, now: Date): boolean {
  if (d.evolution || d.points < objectif) return false;
  return !d.evolutionReportee || now.getTime() - Date.parse(d.evolutionReportee) >= EVOLUTION_DELAY_MS;
}

export const evolve = (d: GrowthData, now: string): GrowthData => (d.evolution ? d : { ...d, evolution: now, evolutionReportee: null });
export const postponeEvolution = (d: GrowthData, now: string): GrowthData => ({ ...d, evolutionReportee: now });
```
`GrowthView` gains `available: boolean;` and `growthView` sets `available: !evolved && d.points >= objectif`.

`growthStore.ts` coerce: `evolutionReportee: typeof r.evolutionReportee === "string" && !Number.isNaN(Date.parse(r.evolutionReportee)) ? r.evolutionReportee : null,`.

`orchestrator.ts` `apply()`: remove the two `gain.evolved` lines (the evolution is now offered in Task 5).

- [ ] **Step 4: Run to verify they pass**

Run: `cd app && npx vitest run core && npx tsc --noEmit`
Expected: growth tests PASS. The orchestrator tests « queues several celebrations… » and « M3: the gold theme appears with the evolution sequence » now fail (no automatic evolution) — they are rewritten in Task 5; mark them `it.skip` with the comment `// rewritten in plan 10 Task 5` for this commit and ledger a ruling.

- [ ] **Step 5: Commit**

```bash
git add app/core
git commit -m "feat(growth): the evolution is offered, not automatic"
```

---

### Task 4: `core/evolutionSteps.ts` — the sequence as data

**Files:**
- Create: `app/core/evolutionSteps.ts`
- Modify: `app/core/phrases.ts` (prepared Sage phrases), `app/electron/main.ts` (`prepareWorld: WORLD_PHRASES`)
- Test: `app/core/tests/evolutionSteps.test.ts`

**Interfaces:**
- Produces:
  - `export type EvoStepName = "notice" | "world" | "ok" | "prog" | "attempt" | "failed" | "tiles" | "tiles2" | "veins" | "ring" | "emb";`
  - `export interface EvoStep { name: EvoStepName; ms: number; voice: "sage" | "world" | null; line: Line | null }`
  - `export const NOTICE_STEP: EvoStep` (before the question), `export const EVOLUTION_QUESTION: Line`, `export const EVOLUTION_STEPS: EvoStep[]` (after « oui »), `export const REDUCED_STEPS: EvoStep[]`, `export const WORLD_PHRASES: string[]`, `export const EVOLUTION_POSTPONED: Line`.

- [ ] **Step 1: Write the failing tests** — `app/core/tests/evolutionSteps.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { PREPARED_PHRASES } from "../phrases.js";
import { EVOLUTION_STEPS, NOTICE_STEP, REDUCED_STEPS, WORLD_PHRASES, EVOLUTION_QUESTION } from "../evolutionSteps.js";

const names = (s: typeof EVOLUTION_STEPS) => s.map((x) => x.name);

describe("evolution steps", () => {
  it("follow the validated storyline", () => {
    expect(NOTICE_STEP).toMatchObject({ name: "notice", voice: "sage", line: { jp: "告。" } });
    expect(EVOLUTION_QUESTION.jp).toBe("告。進化が可能です。大賢者の進化を申請しますか？");
    expect(EVOLUTION_QUESTION.fr).toBe("Je peux évoluer. Veux-tu que je demande l'évolution du Grand Sage ?");
    expect(names(EVOLUTION_STEPS)).toEqual(["ok", "prog", "attempt", "failed", "attempt", "failed", "attempt", "failed",
      "tiles", "attempt", "tiles2", "attempt", "failed", "veins", "ring", "emb"]);
    expect(EVOLUTION_STEPS.slice(2, 8).map((s) => s.ms)).toEqual([1500, 1300, 1100, 1000, 800, 800]);
    expect(EVOLUTION_STEPS.at(-1)!.line!.jp).toBe("ユニークスキル「大賢者」が究極能力「智慧之王ラファエル」へと進化しました。");
  });

  it("is comfortable: no step shorter than 0.8 s, about 40 s in all", () => {
    for (const s of EVOLUTION_STEPS) expect(s.ms, s.name).toBeGreaterThanOrEqual(800);
    const total = EVOLUTION_STEPS.reduce((n, s) => n + s.ms, 0) + NOTICE_STEP.ms;
    expect(total).toBeGreaterThanOrEqual(35_000);
    expect(total).toBeLessThanOrEqual(50_000);
    // a hard cut (different scene without fade) only between an attempt and a failure
    const fades = new Set(["ok", "prog", "tiles", "tiles2", "veins", "ring", "emb"]);
    EVOLUTION_STEPS.forEach((s, i) => {
      const prev = EVOLUTION_STEPS[i - 1];
      if (prev && !fades.has(s.name)) expect(["attempt", "failed"]).toContain(s.name);
    });
  });

  it("reduced motion keeps only 了 and the emblem", () => {
    expect(names(REDUCED_STEPS)).toEqual(["ok", "emb"]);
  });

  it("every spoken line is prepared, each with its own voice", () => {
    for (const s of [NOTICE_STEP, ...EVOLUTION_STEPS]) {
      if (!s.line) continue;
      if (s.voice === "world") expect(WORLD_PHRASES, s.line.jp).toContain(s.line.jp);
      else expect(PREPARED_PHRASES, s.line.jp).toContain(s.line.jp);
    }
    expect(PREPARED_PHRASES).toContain(EVOLUTION_QUESTION.jp);
    expect(WORLD_PHRASES).not.toContain(EVOLUTION_QUESTION.jp);
  });
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `cd app && npx vitest run core/tests/evolutionSteps.test.ts`
Expected: FAIL — cannot resolve `../evolutionSteps.js`.

- [ ] **Step 3: Implement** — `app/core/evolutionSteps.ts`:
```ts
import type { Line } from "./lines.js";

/** The evolution into Raphael (spec 4b §4.2): what each step shows, how long, and who speaks. */
export type EvoStepName = "notice" | "world" | "ok" | "prog" | "attempt" | "failed" | "tiles" | "tiles2" | "veins" | "ring" | "emb";

export interface EvoStep {
  name: EvoStepName;
  ms: number;
  voice: "sage" | "world" | null;
  line: Line | null;
}

const S = (name: EvoStepName, ms: number, voice: EvoStep["voice"] = null, jp?: string, fr?: string): EvoStep =>
  ({ name, ms, voice, line: jp ? { jp, fr: fr ?? "" } : null });

/** Shown before the question, at rest. */
export const NOTICE_STEP = S("notice", 2200, "sage", "告。", "Notice.");

/** The Sage offers the evolution himself (spec 4b §4.1); the Voix du Monde answers after « oui ». */
export const EVOLUTION_QUESTION: Line = {
  jp: "告。進化が可能です。大賢者の進化を申請しますか？",
  fr: "Je peux évoluer. Veux-tu que je demande l'évolution du Grand Sage ?",
};

export const EVOLUTION_POSTPONED: Line = { jp: "了。", fr: "Compris. Je te le proposerai de nouveau demain." };

const FINAL = S("emb", 5200, "world", "ユニークスキル「大賢者」が究極能力「智慧之王ラファエル」へと進化しました。",
  "La compétence unique « Grand Sage » a évolué en compétence ultime « Raphael ».");

/** After « oui ». */
export const EVOLUTION_STEPS: EvoStep[] = [
  S("ok", 1500, "world", "了。", "Compris."),
  S("prog", 3000, "world", "ユニークスキル「大賢者」が進化へ挑戦します。", "Évolution du Grand Sage en cours."),
  S("attempt", 1500, "sage", "再度実行します。", "Repeating attempt."),
  S("failed", 1300, "world", "失敗しました。", "Échec."),
  S("attempt", 1100, "sage", "再度実行。", "Repeating attempt."),
  S("failed", 1000, "world", "失敗。", "Échec."),
  S("attempt", 800),
  S("failed", 800),
  S("tiles", 4500),
  S("attempt", 1200, "sage", "再度実行。", "Repeating attempt."),
  S("tiles2", 3800, "world", "失敗。", "Échec."),
  S("attempt", 1100),
  S("failed", 1300, "world", "失敗。", "Échec."),
  S("veins", 4700),
  S("ring", 2200, "world", "成功しました。", "Successful."),
  FINAL,
];

/** settings.json app.animations = "reduit": no sequence, only the answer and the result. */
export const REDUCED_STEPS: EvoStep[] = [EVOLUTION_STEPS[0], FINAL];

const spoken = (voice: EvoStep["voice"]) => [NOTICE_STEP, ...EVOLUTION_STEPS].filter((s) => s.voice === voice && s.line).map((s) => s.line!.jp);
export const WORLD_PHRASES: string[] = [...new Set(spoken("world"))];
export const SAGE_EVOLUTION_PHRASES: string[] = [...new Set([...spoken("sage"), EVOLUTION_QUESTION.jp, EVOLUTION_POSTPONED.jp])];
```
`app/core/phrases.ts`: import `SAGE_EVOLUTION_PHRASES` and spread it into `PREPARED_PHRASES`. `app/electron/main.ts`: `prepareWorld: WORLD_PHRASES` (import from `../core/evolutionSteps.js`).

- [ ] **Step 4: Run to verify they pass**

Run: `cd app && npx vitest run core && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/core app/electron/main.ts
git commit -m "feat(core): evolution steps as data, prepared voices"
```

---

### Task 5: Reducer + orchestrator — the question and the sequence

**Files:**
- Modify: `app/core/types.ts` (`PendingConfirm.kind` + `"world"`, `Celebration` evolution `step`, `Input` `evolutionAsk` / `evolutionStep`, `Effect` `skipEvolution`)
- Modify: `app/core/state.ts`, `app/core/lines.ts` (`confirmLine` for `world`)
- Modify: `app/core/orchestrator.ts` (offer at rest, answer, timers, skip, `animations` option)
- Modify: `app/electron/main.ts` (pass `animations: settings.animations`)
- Test: `app/core/tests/state.test.ts`, `app/core/tests/orchestrator.test.ts` (rewrite the two skipped tests)

**Interfaces:**
- Consumes: `evolutionOffered`, `evolve`, `postponeEvolution` (Task 3); `NOTICE_STEP`, `EVOLUTION_QUESTION`, `EVOLUTION_STEPS`, `REDUCED_STEPS`, `EVOLUTION_POSTPONED`, `EvoStepName` (Task 4); `say` voice (Task 2).
- Produces:
  - `Celebration` `{ kind: "evolution"; step: EvoStepName }` (replaces `{ kind: "evolution" }`).
  - `Input` `| { type: "evolutionAsk" }` `| { type: "evolutionStep"; step: EvoStepName; line: Line | null; voice: "sage" | "world" | null; last: boolean }`.
  - `Effect` `| { type: "skipEvolution" }`.
  - `PendingConfirm.kind` `"evolution"`; confirm id `"evolution"`.
  - `OrchestratorOptions.animations?: "complet" | "reduit"`, `evolutionQuestionMs?: number` (default 30 000), and `stepScale?: number` (tests: 0 → all steps immediate; default 1).

- [ ] **Step 1: Write the failing tests**

`state.test.ts` — append:
```ts
describe("evolution", () => {
  it("the Sage offers the evolution at rest, in his own voice", () => {
    const r = reduce(INITIAL, { type: "evolutionAsk" });
    expect(r.state.phase).toBe("confirmation");
    expect(r.state.confirms[0]).toMatchObject({ id: "evolution", kind: "evolution" });
    expect(r.effects[0]).toMatchObject({ type: "say", jp: "告。進化が可能です。大賢者の進化を申請しますか？" });
    expect(r.effects[0]).not.toHaveProperty("voice");
  });

  it("a step shows its layer and says its line; the last one ends the announcement", () => {
    const r = reduce(INITIAL, { type: "evolutionStep", step: "ok", line: { jp: "了。", fr: "Compris." }, voice: "world", last: false });
    expect(r.state).toMatchObject({ phase: "annonce", celebration: { kind: "evolution", step: "ok" }, announceId: null });
    expect(r.effects[0]).toMatchObject({ type: "say", jp: "了。", voice: "world" });
    const end = reduce(r.state, { type: "evolutionStep", step: "emb", line: { jp: "x", fr: "y" }, voice: "world", last: true });
    expect(end.state.announceId).toBe((end.effects[0] as { id: string }).id);
    const silent = reduce(r.state, { type: "evolutionStep", step: "tiles", line: null, voice: null, last: false });
    expect(silent.effects).toEqual([]);
  });

  it("during the sequence a command is ignored; stop or Escape skip to the end", () => {
    const s = reduce(INITIAL, { type: "evolutionStep", step: "tiles", line: null, voice: null, last: false }).state;
    expect(reduce(s, { type: "heard", heard: { text: "", wake: true, command: "analyse", stop: false, confirm: null } }).state).toBe(s);
    expect(reduce(s, { type: "escape" }).effects).toEqual([{ type: "skipEvolution" }]);
    expect(reduce(s, { type: "heard", heard: { text: "", wake: true, command: "", stop: true, confirm: null } }).effects).toEqual([{ type: "skipEvolution" }]);
  });
});
```

`orchestrator.test.ts` — replace the two skipped tests (« queues several celebrations… » and « M3: the gold theme appears with the evolution sequence ») by:
```ts
  it("queues the skill, then the Sage offers the evolution: the 告 card, then his question", async () => {
    const t = withGrowth({ compteurs: { analyses: 9, executions: 0, confirmations: 0, taches: 9 } }, 100, { stepScale: 0 });
    t.hear({ wake: true, command: "analyse" });
    await finish(t);
    t.orch.speechDone(t.plays.at(-1)!.id);
    await tick();
    expect(t.views.at(-1)?.celebration).toEqual({ kind: "skill", nom: "解析者 · Analyste" });
    t.orch.speechDone(t.plays.at(-1)!.id);
    await tick(); await tick();
    expect(t.views.at(-1)?.confirm).toMatchObject({ id: "evolution", kind: "evolution" });
    expect(t.spoken).toContain("告。");
    expect(t.spoken).toContain("告。進化が可能です。大賢者の進化を申請しますか？");
    expect(t.evolvedCalls()).toBe(0);
  });
```
and a new describe:
```ts
describe("evolution into Raphael", () => {
  const ready = (over: Record<string, unknown> = {}) => {
    let evolved = 0;
    const g = port({ objectif: 5 }, { points: 10 });
    const t = setup({ growth: g, onEvolved: () => { evolved++; }, stepScale: 0, ...over });
    return { t, g, evolved: () => evolved };
  };
  const toQuestion = async (t: ReturnType<typeof setup>) => {
    t.orch.flushAnnouncements();
    await tick(); await tick();
  };

  it("« oui » records the evolution at once, plays every step, then the Sage is Raphael", async () => {
    const { t, g, evolved } = ready();
    await toQuestion(t);
    t.orch.dispatch({ type: "click", id: "evolution", ok: true });
    await tick(); await tick();
    expect(g.data.evolution).not.toBeNull();                       // saved at « oui »: a crash keeps it
    const steps = t.views.map((v) => (v.celebration?.kind === "evolution" ? v.celebration.step : null)).filter(Boolean);
    expect(steps).toContain("tiles2");
    expect(steps.at(-1)).toBe("emb");
    t.orch.speechDone(t.plays.at(-1)!.id);                          // the final line ends
    await tick();
    expect(t.orch.phase).toBe("veille");
    expect(t.views.at(-1)?.growth?.evolved).toBe(true);
    expect(evolved()).toBe(1);
  });

  it("« non » postpones by 24 h and says so", async () => {
    const { t, g } = ready();
    await toQuestion(t);
    t.orch.dispatch({ type: "click", id: "evolution", ok: false });
    await tick();
    expect(g.data.evolution).toBeNull();
    expect(g.data.evolutionReportee).not.toBeNull();
    expect(t.views.at(-1)?.subtitle?.fr).toContain("Je te le proposerai de nouveau demain.");
  });

  it("no answer within the delay postpones too", async () => {
    const { t, g } = ready({ evolutionQuestionMs: 20 });
    await toQuestion(t);
    await tick(40);
    expect(g.data.evolutionReportee).not.toBeNull();
    expect(t.orch.phase).not.toBe("confirmation");
  });

  it("a command at rest takes priority: the question waits, it is not postponed", async () => {
    const { t, g } = ready();
    t.hear({ wake: true, command: "analyse" });
    t.orch.flushAnnouncements();
    await tick();
    expect(t.views.at(-1)?.confirm?.id).not.toBe("evolution");
    expect(g.data.evolutionReportee).toBeNull();
  });

  it("reduced animations: only 了 and the emblem", async () => {
    const { t } = ready({ animations: "reduit" });
    await toQuestion(t);
    t.orch.dispatch({ type: "click", id: "evolution", ok: true });
    await tick(); await tick();
    const steps = t.views.map((v) => (v.celebration?.kind === "evolution" ? v.celebration.step : null)).filter(Boolean);
    expect([...new Set(steps)]).toEqual(["ok", "emb"]);
  });

  it("stop during the sequence jumps to the emblem", async () => {
    const { t } = ready({ stepScale: 1 });
    await toQuestion(t);
    t.orch.dispatch({ type: "click", id: "evolution", ok: true });
    await tick();
    t.hear({ wake: true, stop: true });
    await tick();
    const last = t.views.at(-1)?.celebration;
    expect(last).toEqual({ kind: "evolution", step: "emb" });
  });

  it("an already evolved Sage is never asked", async () => {
    const t = setup({ growth: port({ objectif: 5 }, { points: 10, evolution: "2026-01-01T00:00:00.000Z" }), stepScale: 0 });
    await toQuestion(t);
    expect(t.views.at(-1)?.confirm ?? null).toBeNull();
  });
});
```
Helper notes: `port(opts, data)` and `withGrowth` exist in this file (see the growth describe); extend `setup(opts)` to accept and forward `stepScale`, `animations`, `evolutionQuestionMs` to `new Orchestrator(...)`, and `withGrowth(data, objectif, extra = {})` to forward `extra` to `setup`. Make the fake voice record the voice: in `setup`, `speak: async (id, text, v) => { spoken.push(v === "world" ? `world:${text}` : text); … }` (the existing tests only look for Japanese texts spoken by the Sage, which stay unprefixed).

- [ ] **Step 2: Run to verify they fail**

Run: `cd app && npx vitest run core/tests/state.test.ts core/tests/orchestrator.test.ts`
Expected: FAIL — `evolutionAsk` / `evolutionStep` unknown, no question offered.

- [ ] **Step 3: Implement**

`types.ts`:
```ts
export type Celebration = { kind: "skill"; nom: string } | { kind: "evolution"; step: EvoStepName } | { kind: "croissance" };
```
(import `type EvoStepName` from `./evolutionSteps.js`), `PendingConfirm.kind: "action" | "continue" | "suggestion" | "evolution"`, `Input` adds `| { type: "evolutionAsk" } | { type: "evolutionStep"; step: EvoStepName; line: Line | null; voice: "sage" | "world" | null; last: boolean }`, `Effect` adds `| { type: "skipEvolution" }`.

`lines.ts` `confirmLine`: before the final branch, `c.kind === "evolution" ? EVOLUTION_QUESTION :` (import from `./evolutionSteps.js`).

`state.ts`:
- `ask()` is unchanged: the Sage asks in his own voice.
- `answer()`: phase after an answer to `evolution` is `"reflexion"` (same rule as `site:` / `sugg:`).
- new cases in `reduce`:
```ts
    case "evolutionAsk": {
      if (s.phase !== "veille" && s.phase !== "annonce") return same;
      const c = { id: "evolution", kind: "evolution" as const, detail: "", reason: "Voix du Monde" };
      const [state, eff] = ask({ ...rest(s), phase: "confirmation", confirms: [c] }, c);
      return { state, effects: [eff] };
    }
    case "evolutionStep": {
      const base: SageState = { ...rest(s), phase: "annonce", celebration: { kind: "evolution", step: input.step }, announceId: null };
      if (!input.line) return { state: base, effects: [] };
      const [state, eff] = say(base, input.line);
      const effect = input.voice === "world" ? { ...eff, voice: "world" as const } : eff;
      return { state: input.last ? { ...state, announceId: eff.id } : state, effects: [effect] };
    }
```
- sequence guard at the top of `reduce` (before the `switch`):
```ts
  const evolving = s.phase === "annonce" && s.celebration?.kind === "evolution" && s.celebration.step !== "emb";
  if (evolving && (input.type === "escape" || (input.type === "heard" && input.heard.wake && input.heard.stop))) {
    return { state: s, effects: [{ type: "skipEvolution" }] };
  }
  if (evolving && (input.type === "heard" || input.type === "hotkey")) return same;
```
(`same` must be defined before this guard.)
- `speechEnded` during a sequence: the existing rule ends the announcement only when `input.id === s.announceId`; intermediate lines have `announceId === null`, so nothing else changes.

`orchestrator.ts`:
- options: `animations?: "complet" | "reduit"; evolutionQuestionMs?: number; stepScale?: number;`
- fields: `private evolutionRun = 0; private worldTimer: ReturnType<typeof setTimeout> | undefined;`
- in `flushAnnouncements()`, when the queue is empty and before the pending runs / suggestion block:
```ts
      const g = this.opts.growth;
      if (g && this.growthData && !this.evolutionRun && evolutionOffered(this.growthData, g.objectif, new Date(this.now()))) {
        void this.offerEvolution();
        return;
      }
```
- methods:
```ts
  private sleep(ms: number, run: number): Promise<boolean> {
    const scaled = ms * (this.opts.stepScale ?? 1);
    return new Promise((r) => setTimeout(() => r(this.evolutionRun === run), scaled));
  }

  /** 告, then the Voix du Monde asks (spec 4b §4.1). */
  private async offerEvolution(): Promise<void> {
    const run = ++this.evolutionRun;
    this.dispatch({ type: "evolutionStep", step: "notice", line: NOTICE_STEP.line, voice: "sage", last: false });
    if (!(await this.sleep(NOTICE_STEP.ms, run))) return;
    if (this.state.phase !== "annonce" || this.state.celebration?.kind !== "evolution") { this.evolutionRun = 0; return; } // a command took over
    this.dispatch({ type: "evolutionAsk" });
    clearTimeout(this.worldTimer);
    this.worldTimer = setTimeout(() => {
      if (this.state.phase === "confirmation" && this.state.confirms[0]?.id === "evolution") {
        this.dispatch({ type: "click", id: "evolution", ok: false });
      }
    }, this.opts.evolutionQuestionMs ?? 30_000);
  }

  private answerEvolution(ok: boolean): void {
    clearTimeout(this.worldTimer);
    const g = this.opts.growth;
    if (!g || !this.growthData) return;
    const now = new Date(this.now()).toISOString();
    if (!ok) {
      this.evolutionRun = 0;
      this.growthData = postponeEvolution(this.growthData, now);
      this.save(this.growthData);
      this.announce(EVOLUTION_POSTPONED);
      return;
    }
    this.growthData = evolve(this.growthData, now);             // saved at « oui »: a crash keeps the evolution
    this.save(this.growthData);
    this.note({ type: "evolution", texte: "智慧之王 · Raphael" });
    void this.playEvolution(this.evolutionRun);
  }

  private async playEvolution(run: number): Promise<void> {
    const steps = this.opts.animations === "reduit" ? REDUCED_STEPS : EVOLUTION_STEPS;
    for (let i = 0; i < steps.length; i++) {
      if (this.evolutionRun !== run) return;
      const s = steps[i];
      const last = i === steps.length - 1;
      if (last) { this.evolutionShown = true; this.opts.onEvolved?.(); }
      this.dispatch({ type: "evolutionStep", step: s.name, line: s.line, voice: s.voice, last });
      if (last) { this.evolutionRun = 0; return; }
      if (!(await this.sleep(s.ms, run))) return;
    }
  }

  private skipEvolution(): void {
    const run = ++this.evolutionRun;        // cancels the running timers
    const final = EVOLUTION_STEPS.at(-1)!;
    this.evolutionShown = true;
    this.opts.onEvolved?.();
    this.dispatch({ type: "evolutionStep", step: final.name, line: final.line, voice: final.voice, last: true });
    if (this.evolutionRun === run) this.evolutionRun = 0;
  }
```
- `run()` new case: `case "skipEvolution": this.skipEvolution(); return;`
- `answer` effect: at the top, `if (e.id === "evolution") { this.answerEvolution(e.ok); return; }`
- `stopTask` / dismiss: Escape during the question → the reducer turns it into `stopTask` (phase confirmation is ACTIVE); in `case "stopTask"`, before `if (this.task)`, add `if (!this.task && this.state.confirms[0]?.id === "evolution") { this.dispatch({ type: "click", id: "evolution", ok: false }); return; }`.
- imports: `evolutionOffered, evolve, postponeEvolution` from `./growth.js`; `EVOLUTION_POSTPONED, EVOLUTION_STEPS, NOTICE_STEP, REDUCED_STEPS` from `./evolutionSteps.js`.
- `EVOLUTION_LINE` is no longer queued; keep it exported (phrases test) but unused by `apply`.

`main.ts`: `new Orchestrator(..., { ..., animations: settings.animations })`.

- [ ] **Step 4: Run to verify they pass**

Run: `cd app && npx vitest run core && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/core app/electron/main.ts
git commit -m "feat(orchestrator): the Voix du Monde asks, then the evolution sequence plays"
```

---

### Task 6: Screen — the evolution layers (`ui/evolution.ts`), shared panels

**Files:**
- Create: `app/ui/evolution.ts`
- Modify: `app/ui/panels.ts` (class `retry-count`, root-scoped), `app/ui/sage.css` (panels selectors `.panels`, new section `/* ---- evolution ---- */`), `app/ui/index.html` (`#retry` gets `class="panels"`, new `<div id="evo" data-step="">` ; remove the old `#evolution` card), `app/ui/render.ts`, `app/ui/main.ts` (buttons `#evo-yes` / `#evo-no`)
- Modify: `app/ui/tests/panels.test.ts`, `app/e2e/retry.test.ts` (`#retry .retry-count`)
- Test: `app/ui/tests/evolution.test.ts`

**Interfaces:**
- Consumes: `panelsMarkup()` (4a), `View.celebration` evolution `step`, `View.confirm.kind === "evolution"`.
- Produces: `export function showEvolution(doc: Document, step: EvoStepName | "world" | null, still: boolean): void`.

- [ ] **Step 1: Write the failing tests** — `app/ui/tests/evolution.test.ts`:
```ts
// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { render } from "../render.js";
import type { View } from "../../core/types.js";

const body = readFileSync(join(import.meta.dirname, "../index.html"), "utf8").replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
const css = readFileSync(join(import.meta.dirname, "../sage.css"), "utf8");
const base: View = { phase: "annonce", mode: null, command: "", tools: [], confirm: null, outcome: null, subtitle: null, warning: null,
  voiceOnline: true, micOnline: true, celebration: null, growth: null };
const evo = () => document.getElementById("evo")!;
const step = (s: string): View => ({ ...base, celebration: { kind: "evolution", step: s as never } });

describe("evolution screen", () => {
  beforeEach(() => { document.body.innerHTML = body; });

  it("shows the layer of each step", () => {
    render(document, step("notice"));
    expect(evo().dataset.step).toBe("notice");
    expect(evo().querySelector(".notice .kj")!.textContent).toBe("告");
    render(document, { ...base, phase: "confirmation", confirm: { id: "evolution", kind: "evolution", detail: "", reason: "" } });
    expect(evo().dataset.step).toBe("world");
    expect(evo().querySelector("#evo-yes")).not.toBeNull();
    render(document, step("failed"));
    expect(evo().querySelector(".panels")!.getAttribute("data-stage")).toBe("failed");
    render(document, step("attempt"));
    expect(evo().querySelector(".panels")!.getAttribute("data-stage")).toBe("retrying");
    render(document, step("emb"));
    expect(evo().querySelector(".emb .title")!.textContent).toBe("智慧之王");
    render(document, base);
    expect(evo().dataset.step).toBe("");
  });

  it("tiles end all red, in both waves; the veins end in gold", () => {
    render(document, { ...step("tiles"), animations: "reduit" });   // still: the final state at once
    const tiles = [...evo().querySelectorAll(".fxl .tl")];
    expect(tiles).toHaveLength(81);
    expect(tiles.every((t) => t.classList.contains("f"))).toBe(true);
    render(document, { ...step("tiles2"), animations: "reduit" });
    expect(evo().querySelectorAll(".fxl .tl")).toHaveLength(144);
    render(document, { ...step("veins"), animations: "reduit" });
    expect(evo().querySelector(".fxl .sunF")).not.toBeNull();
  });

  it("one set of ids: the retry counter and the evolution panels do not collide", () => {
    render(document, step("attempt"));
    expect(document.querySelectorAll("#retry-count")).toHaveLength(0);
    expect(document.querySelectorAll("#retry .retry-count")).toHaveLength(1);
  });

  it("is comfortable: no white flash, slow infinite animations only, reduced motion handled", () => {
    const section = css.slice(css.indexOf("/* ---- evolution ---- */"), css.indexOf("/* ---- end evolution ---- */"));
    expect(section.length).toBeGreaterThan(200);
    expect(section).not.toMatch(/background:\s*#fff\b/);
    expect(section).not.toMatch(/brightness\((?:[2-9]|1\.[1-9])/);
    for (const m of section.matchAll(/animation:[^;]*?([\d.]+)s[^;]*infinite/g)) expect(Number(m[1]), m[0]).toBeGreaterThanOrEqual(3);
    expect(section).toMatch(/prefers-reduced-motion/);
  });
});
```
Update `panels.test.ts`: `document.getElementById("retry-count")` → `document.querySelector("#retry .retry-count")`; every `#retry\\[data-stage` regex → `\\.panels\\[data-stage`, `#retry\\[data-still` → `\\.panels\\[data-still`, and `#retry\\[data-stage="failed"\\] \\.shut` → `\\.panels\\[data-stage="failed"\\] \\.shut` (same for `.attempt`). `app/e2e/retry.test.ts`: `page.textContent("#retry-count")` → `page.textContent("#retry .retry-count")`.

- [ ] **Step 2: Run to verify they fail**

Run: `cd app && npx vitest run ui`
Expected: FAIL — `#evo` missing; panels tests fail on the new selectors.

- [ ] **Step 3: Implement**

Panels made reusable:
- `panels.ts`: in `panelsMarkup()`, `<span id="retry-count"></span>` → `<span class="retry-count"></span>`; `showRetry` reads `root.querySelector(".retry-count")`.
- `index.html`: `<div id="retry" class="panels" data-stage="" data-still="off"></div>`; delete the old `<div id="evolution">…</div>` line in `#stage`; add before `#subtitle`:
```html
      <div id="evo" data-step="" data-still="off"></div>
```
- `sage.css`, in the retry panels section, run this replacement (keep the `#retry { … z-index: 30 …}` base rule):
```bash
cd app && python3 - <<'EOF'
p = 'ui/sage.css'
s = open(p).read()
a, b = s.index('/* ---- retry panels ---- */'), s.index('/* ---- end retry panels ---- */')
sec = s[a:b]
head, rest = sec.split('\n', 1)
first, rest = rest.split('\n', 1)          # "#retry { position: absolute; inset: 0; z-index: 30; …"
first = first.replace('#retry {', '#retry { z-index: 30; }\n.panels {').replace(' z-index: 30;', '', 1)
rest = rest.replace('#retry[', '.panels[').replace('#retry >', '.panels >').replace('#retry .', '.panels .').replace('#retry *', '.panels *').replace('#retry,', '.panels,').replace('#retry {', '.panels {')
s = s[:a] + head + '\n' + first + '\n' + rest + s[b:]
open(p, 'w').write(s)
EOF
```
then check by eye that the section starts with `#retry { z-index: 30; }` followed by `.panels { position: absolute; inset: 0; pointer-events: none; display: none; … }`.

`app/ui/evolution.ts`:
```ts
import type { EvoStepName } from "../core/evolutionSteps.js";
import { panelsMarkup } from "./panels.js";

/** The evolution into Raphael (spec 4b §4.2): one layer per step, static markup, never user text. */
const MARKUP = `
  <div class="layer notice"><div class="stars"></div><div class="glow c"></div><div class="kj c">告</div><div class="cap">Notice.</div></div>
  <div class="layer world"><div class="stars"></div><div class="column"></div><div class="label">大賢者 · GREAT SAGE</div>
    <div class="q"><span>進化が可能です。</span><span>大賢者の進化を申請しますか？</span></div>
    <div class="btns"><button id="evo-yes" type="button">Oui</button><button id="evo-no" type="button">Non</button></div></div>
  <div class="layer ok"><div class="stars"></div><div class="column"></div><div class="box c"><b>了</b><i>Compris</i></div><div class="cap">Understood.</div></div>
  <div class="layer prog"><div class="stars"></div><div class="column"></div>
    <div class="kj2"><b>ユニークスキル</b><b class="big">大賢者、進化中</b></div><div class="bar"><i></i></div></div>
  <div class="layer panels evo-panels" data-stage="" data-still="off">${panelsMarkup()}</div>
  <div class="layer fxl"></div>
  <div class="layer ring"><div class="gr gr2 c"></div><div class="gr c glyphs"></div><div class="core c"></div><div class="cap">Successful.</div></div>
  <div class="layer emb"><div class="rays c"></div><div class="dm dm3 c"></div><div class="dm c"></div><div class="dm dm2 c"></div><div class="gem c"></div>
    <div class="title">智慧之王</div><div class="sub">RAPHAEL · ULTIMATE SKILL</div></div>`;

const GLYPHS = "智慧之王解析鑑定思考加速並列演算森羅万象";
let token = 0; // a newer step cancels the running tiles / veins

const wait = (ms: number, t: number) => new Promise<boolean>((r) => setTimeout(() => r(t === token), ms));
const div = (cls: string, parent: Element, css: Partial<CSSStyleDeclaration> = {}) => {
  const e = parent.ownerDocument.createElement("div");
  e.className = cls;
  Object.assign(e.style, css);
  parent.appendChild(e);
  return e;
};
const shake = (e: HTMLElement, s: number) => { e.style.setProperty("--s", String(s)); e.classList.remove("shk"); void e.offsetWidth; e.classList.add("shk"); };

/** T1 · contagion: failure spreads to every tile, 失敗 slams, FAILURE banners, the grid implodes (spec 4b steps 6 and 8). */
async function tiles(fx: HTMLElement, n: number, still: boolean, t: number): Promise<void> {
  fx.innerHTML = "";
  const cam = div("cam", fx);
  const grid = div("grid", cam);
  const T: HTMLElement[] = [];
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const f = still || (r * 3 + c * 5) % 5 === 0;
    const e = div(`tl ${f ? "f" : "a"}`, grid, { left: `${(c * 100) / n}%`, top: `${(r * 100) / n}%`, width: `${100 / n}%`, height: `${100 / n}%` });
    e.textContent = f ? "敗" : "再";
    e.dataset.r = String(r); e.dataset.c = String(c);
    T.push(e);
  }
  const stamp = () => {
    div("stamp on", cam).textContent = "失敗";
    div("banner t on", cam).textContent = "FAILURE";
    div("banner b on", cam).appendChild(fx.ownerDocument.createElement("span")).textContent = "FAILURE";
  };
  if (still) { stamp(); return; }
  if (n === 9) { // the attempt panel becomes one tile among many
    grid.style.transform = "scale(9)";
    if (!(await wait(60, t))) return;
    grid.style.transition = "transform .32s cubic-bezier(.2,.9,.3,1.15)"; grid.style.transform = "scale(3)";
    if (!(await wait(320, t))) return; shake(cam, 8);
    if (!(await wait(380, t))) return; grid.style.transform = "scale(1)";
    if (!(await wait(320, t))) return; shake(cam, 10);
  } else {       // bursts out of the imploded point
    grid.style.transform = "scale(.02)";
    if (!(await wait(60, t))) return;
    grid.style.transition = "transform .38s cubic-bezier(.2,.9,.3,1.25)"; grid.style.transform = "scale(1)";
    if (!(await wait(380, t))) return; shake(cam, 14);
  }
  let delay = n === 9 ? 650 : 420;
  const min = n === 9 ? 200 : 140;
  const alive = () => T.filter((e) => e.classList.contains("a"));
  let k = 0;
  while (alive().length) {
    const next = alive().filter((e) => T.some((x) => x.classList.contains("f")
      && Math.abs(Number(x.dataset.r) - Number(e.dataset.r)) + Math.abs(Number(x.dataset.c) - Number(e.dataset.c)) === 1));
    const pick = (next.length ? next : alive());
    pick.slice(0, Math.max(3, Math.ceil(pick.length * 0.55))).forEach((e, i) => {
      if ((i + k) % 1 === 0) { e.className = "tl f pop"; e.textContent = "敗"; }
    });
    k++;
    shake(cam, 6);
    if (!(await wait(delay, t))) return;
    delay = Math.max(min, delay * 0.8);
  }
  stamp(); shake(cam, 14);
  if (!(await wait(700, t))) return;
  cam.style.transition = "scale .45s cubic-bezier(.6,0,.9,.4), opacity .45s"; cam.style.scale = ".02"; cam.style.opacity = "0";
}

/** F2 · golden veins from the edges, the centre ignites, the veins fade while the gold rises (spec 4b step 10). */
async function veins(fx: HTMLElement, still: boolean, t: number): Promise<void> {
  fx.innerHTML = "";
  const doc = fx.ownerDocument;
  const cam = div("cam", fx);
  const sun = div("sunF", cam);
  if (still) { sun.classList.add("on"); return; }
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 800 450"); svg.setAttribute("preserveAspectRatio", "none");
  const g = doc.createElementNS("http://www.w3.org/2000/svg", "g"); g.setAttribute("class", "gold");
  svg.appendChild(g); cam.appendChild(svg);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const B: Array<{ d: string; t0: number; w: number }> = [];
  const grow = (x: number, y: number, a: number, len: number, depth: number, t0: number) => {
    let d = `M${x} ${y}`, px = x, py = y;
    for (let i = 1; i <= 6; i++) { const aa = a + (rnd() - 0.5) * 0.9; px += (Math.cos(aa) * len) / 6; py += (Math.sin(aa) * len) / 6; d += ` L${px.toFixed(1)} ${py.toFixed(1)}`; }
    B.push({ d, t0, w: Math.max(1, 4 - depth) });
    if (depth < 3) for (let b = 0; b < (depth ? 2 : 3); b++) grow(px, py, a + (rnd() - 0.5) * 1.4, len * 0.6, depth + 1, t0 + 1);
  };
  const starts: Array<[number, number]> = [[0, 225], [800, 225], [400, 0], [400, 450], [0, 0], [800, 450], [800, 0], [0, 450]];
  for (const [x, y] of starts) grow(x, y, Math.atan2(225 - y, 400 - x), Math.hypot(400 - x, 225 - y) * 0.55, 0, 0);
  const path = (d: string, w: number) => {
    const p = doc.createElementNS("http://www.w3.org/2000/svg", "path");
    p.setAttribute("d", d); p.setAttribute("stroke-width", String(w));
    p.setAttribute("stroke-dasharray", "600"); p.setAttribute("stroke-dashoffset", "600");
    g.appendChild(p);
    p.animate?.([{ strokeDashoffset: 600 }, { strokeDashoffset: 0 }], { duration: 260, fill: "forwards", easing: "cubic-bezier(.2,.8,.3,1)" });
  };
  if (!(await wait(350, t))) return;
  for (let pulse = 0; pulse < 4; pulse++) {
    for (const b of B.filter((x) => x.t0 === pulse)) path(b.d, b.w);
    shake(cam, 5 + pulse * 4);
    if (!(await wait(620, t))) return;
  }
  for (const [x, y] of starts) path(`M${(x + 400) / 2} ${(y + 225) / 2} L400 225`, 3);
  if (!(await wait(260, t))) return;
  shake(cam, 18);
  div("waveG", cam);
  sun.classList.add("on");
  g.animate?.([{ opacity: 1 }, { opacity: 0.55, offset: 0.35 }, { opacity: 0 }], { duration: 2000, easing: "ease-in", fill: "forwards" });
}

export function showEvolution(doc: Document, step: EvoStepName | "world" | null, still: boolean): void {
  const root = doc.getElementById("evo");
  if (!root) return;
  if (!root.firstElementChild) {
    root.innerHTML = MARKUP;
    const ring = root.querySelector(".glyphs")!;
    GLYPHS.split("").forEach((ch, i, a) => { const b = doc.createElement("b"); b.textContent = ch; b.style.rotate = `${(i * 360) / a.length}deg`; ring.appendChild(b); });
  }
  root.dataset.still = still ? "on" : "off";
  const name = step ?? "";
  if (root.dataset.step === name) return;
  root.dataset.step = name;
  const panels = root.querySelector<HTMLElement>(".evo-panels")!;
  panels.dataset.still = still ? "on" : "off";
  const stage = name === "attempt" ? "retrying" : name === "failed" ? "failed" : "";
  if (panels.dataset.stage !== stage) { panels.dataset.stage = ""; void panels.offsetWidth; panels.dataset.stage = stage; }
  const t = ++token;
  const fx = root.querySelector<HTMLElement>(".fxl")!;
  if (name === "tiles") void tiles(fx, 9, still, t);
  else if (name === "tiles2") void tiles(fx, 12, still, t);
  else if (name === "veins") void veins(fx, still, t);
}
```
Note: remove the no-op `if ((i + k) % 1 === 0)` guard when transcribing (it is always true) — write `pick.slice(…).forEach((e) => { e.className = "tl f pop"; e.textContent = "敗"; });` and drop `k`.

`render.ts`: `import { showEvolution } from "./evolution.js";` and after `showRetry(...)`:
```ts
  const evoStep = v.celebration?.kind === "evolution" ? v.celebration.step : v.confirm?.kind === "evolution" ? "world" : null;
  showEvolution(doc, evoStep, v.animations === "reduit");
```
Also: `root.dataset.celebration` stays `evolution` for every step (the old `#evolution` card is gone). In `ui/scene/engine.ts`, `view.celebration?.kind === "evolution"` keeps working.

`main.ts` (renderer): wire the evolution buttons like `#yes`/`#no`, and make the box interactive:
```ts
document.getElementById("evo")!.addEventListener("click", (ev) => {
  const id = (ev.target as HTMLElement).id;
  if (id === "evo-yes") answer(true)();
  if (id === "evo-no") answer(false)();
});
const evoBox = document.getElementById("evo")!;
evoBox.addEventListener("mouseover", (ev) => { if ((ev.target as HTMLElement).closest?.(".btns")) setInteractive(confirmId !== null); });
evoBox.addEventListener("mouseout", (ev) => { if ((ev.target as HTMLElement).closest?.(".btns")) setInteractive(false); });
```
(`answer` and `setInteractive` already exist in this file; the buttons exist once `render` ran, so the delegated listener on `#evo` works.)

`sage.css` — append:
```css
/* ---- evolution ---- */
#evo { position: absolute; inset: 0; z-index: 35; display: none; overflow: hidden; pointer-events: none; background: #050a16;
  font-family: "Hiragino Mincho ProN", Georgia, serif; color: #fff; --au: #ffc94a; --au2: #ffb45f; }
#evo:not([data-step=""]) { display: block; animation: evo-in .6s ease-out both; }
#evo .layer { position: absolute; inset: 0; opacity: 0; transition: opacity .6s ease-in-out; }
#evo .layer * { position: absolute; box-sizing: border-box; }
#evo .c { left: 50%; top: 50%; translate: -50% -50%; }
#evo .cap { left: 50%; top: 5%; translate: -50% 0; font: italic clamp(15px, 1.6vw, 26px) Georgia, serif; white-space: nowrap; text-shadow: 0 0 6px #000; }
#evo[data-step="notice"] .notice, #evo[data-step="world"] .world, #evo[data-step="ok"] .ok, #evo[data-step="prog"] .prog,
#evo[data-step="attempt"] .evo-panels, #evo[data-step="failed"] .evo-panels,
#evo[data-step="tiles"] .fxl, #evo[data-step="tiles2"] .fxl, #evo[data-step="veins"] .fxl,
#evo[data-step="ring"] .ring, #evo[data-step="emb"] .emb { opacity: 1; }
#evo .evo-panels, #evo .fxl { transition: opacity .12s linear; }
#evo .evo-panels { display: block; }
@keyframes evo-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes evo-spin { to { rotate: 360deg; } }
@keyframes evo-breathe { 50% { opacity: .75; scale: 1.04; } }
@keyframes evo-drift { to { background-position: 0 -400px; } }
@keyframes evo-settle { from { scale: 1.25; opacity: 0; filter: blur(8px); } to { scale: 1; opacity: 1; filter: none; } }
@keyframes evo-fill { to { width: 100%; } }
@keyframes evo-emb { from { scale: .4; opacity: 0; } to { scale: 1; opacity: 1; } }
#evo .stars { inset: 0; animation: evo-drift 40s linear infinite; background:
    radial-gradient(1px 1px at 10% 20%, #fff, transparent), radial-gradient(1px 1px at 30% 70%, #cfe3ff, transparent),
    radial-gradient(1.5px 1.5px at 55% 35%, #fff, transparent), radial-gradient(1px 1px at 75% 80%, #bcd, transparent),
    radial-gradient(1px 1px at 88% 15%, #fff, transparent), radial-gradient(ellipse at 50% 100%, #1b3f7a 0%, #0a1a3a 35%, #040916 75%);
  background-size: 220px 200px, 260px 240px, 300px 260px, 240px 220px, 280px 300px, 100% 100%; }
#evo .column { left: 50%; bottom: 0; width: 18%; height: 100%; translate: -50% 0;
  background: radial-gradient(ellipse at 50% 100%, rgba(140,200,255,.55) 0%, rgba(90,150,255,.18) 35%, transparent 70%); animation: evo-breathe 4s ease-in-out infinite; }
#evo .notice .glow { width: 34%; aspect-ratio: 1; border-radius: 50%; background: radial-gradient(circle, rgba(120,170,255,.35), transparent 70%); animation: evo-breathe 3s ease-in-out infinite; }
#evo .notice .kj { font-size: min(18vw, 30vh); font-weight: 800; color: #eef6ff; text-shadow: 0 0 24px rgba(120,180,255,.8); }
#evo[data-step="notice"] .notice .kj { animation: evo-settle 1.2s ease-out; }
#evo .world .label { left: 50%; top: 9%; translate: -50% 0; font: clamp(12px, 1.2vw, 18px) Menlo, monospace; letter-spacing: 5px; color: #9cc3ff; }
#evo .world .q { left: 50%; top: 32%; translate: -50% 0; text-align: center; white-space: nowrap; }
#evo .world .q span { position: static; display: block; font-size: min(4.2vw, 7vh); font-weight: 800; color: #f2f7ff; text-shadow: 0 0 14px rgba(120,180,255,.7); line-height: 1.35; }
#evo .world .btns { left: 50%; top: 66%; translate: -50% 0; display: flex; gap: 18px; pointer-events: auto; }
#evo .world .btns button { position: static; font: 700 clamp(16px, 1.6vw, 24px) Menlo, monospace; padding: 10px 30px; border-radius: 8px; border: 1px solid #9cc3ff;
  color: #e9f3ff; background: rgba(10,26,58,.7); cursor: pointer; }
#evo .world .btns #evo-yes { background: #9cc3ff; color: #06101f; }
#evo .ok .box { width: min(13vw, 22vh); aspect-ratio: 1; border: 2px solid #dbe9ff; background: rgba(6,16,31,.85); display: flex; flex-direction: column; align-items: center; justify-content: center; }
#evo .ok .box b { position: static; font-size: min(8vw, 14vh); color: #fff; line-height: 1; }
#evo .ok .box i { position: static; font: clamp(12px, 1.2vw, 18px) Georgia, serif; color: #dbe9ff; margin-top: 4px; font-style: normal; }
#evo .prog .kj2 { left: 50%; top: 44%; translate: -50% -50%; text-align: center; white-space: nowrap; }
#evo .prog .kj2 b { position: static; display: block; font-size: min(5vw, 9vh); font-weight: 800; color: #f2f7ff; text-shadow: 0 0 16px rgba(120,180,255,.8); line-height: 1.25; }
#evo .prog .kj2 b.big { font-size: min(8vw, 13vh); }
#evo .prog .bar { left: 30%; width: 40%; top: 72%; height: 3px; background: rgba(156,195,255,.25); overflow: hidden; }
#evo .prog .bar i { left: 0; top: 0; height: 100%; width: 0; background: #9cc3ff; box-shadow: 0 0 8px #9cc3ff; }
#evo[data-step="prog"] .prog .bar i { animation: evo-fill 2.6s ease-in-out forwards; }
/* tiles (T1) and veins (F2) */
#evo .fxl { background: #03060c; }
#evo .fxl .cam, #evo .fxl .grid { position: absolute; inset: 0; transform-origin: 50% 50%; }
#evo .fxl .tl { border: 1px solid #03060c; display: flex; align-items: center; justify-content: center; font: 800 min(1.6vw, 2.8vh) "Hiragino Mincho ProN", serif; transition: background .25s, color .25s; }
#evo .fxl .tl.a { background: radial-gradient(circle, #f4fffd 0 7%, #7ff0e4 15%, #17425a 45%, #07142a 85%); color: #e8fbff; }
#evo .fxl .tl.f { background: radial-gradient(circle, #6a2231 0%, #300b16 55%, #12040a 90%); color: #f1c9d0; }
@keyframes evo-pop { 0% { scale: 1; } 35% { scale: .78; } 70% { scale: 1.1; } 100% { scale: 1; } }
#evo .fxl .tl.pop { animation: evo-pop .28s cubic-bezier(.2,.9,.3,1.2); z-index: 2; }
@keyframes evo-shake { 0% { translate: 0 0; } 15% { translate: calc(var(--s) * -1px) calc(var(--s) * .5px); } 30% { translate: calc(var(--s) * .8px) calc(var(--s) * -.6px); }
  50% { translate: calc(var(--s) * -.5px) calc(var(--s) * .4px); } 70% { translate: calc(var(--s) * .3px) calc(var(--s) * -.2px); } 100% { translate: 0 0; } }
#evo .shk { animation: evo-shake .38s ease-out; }
@keyframes evo-stamp { 0% { scale: 3; opacity: 0; } 55% { scale: .92; opacity: 1; } 100% { scale: 1; opacity: 1; } }
#evo .fxl .stamp { left: 50%; top: 50%; translate: -50% -50%; font-size: min(13vw, 22vh); font-weight: 900; color: #ffd9df; letter-spacing: 8px; white-space: nowrap;
  text-shadow: 0 0 18px rgba(200,60,90,.9), 0 4px 0 #3a0a14; z-index: 10; animation: evo-stamp .34s cubic-bezier(.2,.9,.3,1.2) both; }
@keyframes evo-bannerT { from { translate: 0 -110%; } to { translate: 0 0; } }
@keyframes evo-bannerB { from { translate: 0 110%; } to { translate: 0 0; } }
#evo .fxl .banner { left: 0; right: 0; height: 18%; display: flex; align-items: center; justify-content: center; font: 900 min(6vw, 10vh) Impact, "Arial Black", sans-serif;
  letter-spacing: 14px; color: rgba(255,200,210,.85); background: rgba(40,6,14,.9); z-index: 9; }
#evo .fxl .banner.t { top: 0; animation: evo-bannerT .3s cubic-bezier(.2,.9,.3,1.2) .26s both; }
#evo .fxl .banner.b { bottom: 0; animation: evo-bannerB .3s cubic-bezier(.2,.9,.3,1.2) .26s both; }
#evo .fxl .banner.b span { position: static; transform: scaleY(-1); display: block; }
#evo .fxl svg { inset: 0; width: 100%; height: 100%; overflow: visible; }
#evo .fxl .gold { stroke: #ffd36b; fill: none; stroke-linecap: round; stroke-linejoin: round; filter: drop-shadow(0 0 4px #ffb04a) drop-shadow(0 0 10px #ff9a2e); }
#evo .fxl .sunF { left: 50%; top: 50%; translate: -50% -50%; width: 190%; aspect-ratio: 1; border-radius: 50%;
  background: radial-gradient(circle, #fff3c9 0 3%, #ffd06a 10%, #e0851c 24%, #6b2c05 44%, transparent 62%); transition: scale 1.6s ease-in-out, opacity 1s; scale: .05; opacity: 0; }
#evo .fxl .sunF.on { scale: 1; opacity: 1; }
@keyframes evo-waveG { 0% { width: 4%; opacity: 1; border-width: 8px; } 100% { width: 150%; opacity: 0; border-width: 1px; } }
#evo .fxl .waveG { left: 50%; top: 50%; translate: -50% -50%; aspect-ratio: 1; border-radius: 50%; border: 8px solid #ffd36b; box-shadow: 0 0 20px #ffb04a; animation: evo-waveG .9s cubic-bezier(.1,.7,.3,1) forwards; }
/* Successful · glyph ring */
#evo .ring { background: radial-gradient(circle, #ffd98a 0 4%, #c9690c 22%, #3d1504 60%, #0e0502 90%); }
#evo .ring .gr { width: min(46vw, 80vh); aspect-ratio: 1; border-radius: 50%; border: 2px solid var(--au); box-shadow: 0 0 16px var(--au2), inset 0 0 16px var(--au2); animation: evo-spin 24s linear infinite; }
#evo .ring .gr2 { width: min(58vw, 100vh); border-width: 1px; border-style: dashed; animation-duration: 30s; animation-direction: reverse; }
#evo .ring .glyphs b { left: 50%; top: -10px; translate: -50% 0; transform-origin: 50% calc(min(23vw, 40vh) + 10px); font: 700 min(1.6vw, 2.8vh) "Hiragino Mincho ProN", serif; color: #fff1c4; text-shadow: 0 0 6px var(--au); }
#evo .ring .core { width: min(10vw, 17vh); aspect-ratio: 1; border-radius: 50%; background: radial-gradient(circle, #fff6dc 0 35%, var(--au) 60%, transparent 72%); filter: drop-shadow(0 0 20px var(--au)); }
#evo .ring .cap { color: #fff4d0; }
/* 智慧之王 · emblem */
#evo .emb { background: radial-gradient(circle, #ffe9b0 0 4%, #d07a14 20%, #4a1a04 58%, #0e0502 90%); }
#evo .emb .rays { width: 150vmax; aspect-ratio: 1; border-radius: 50%; background: repeating-conic-gradient(rgba(255,225,150,.4) 0 .5deg, transparent .5deg 8deg);
  -webkit-mask: radial-gradient(circle, transparent 12%, #000 15%, transparent 60%); mask: radial-gradient(circle, transparent 12%, #000 15%, transparent 60%); animation: evo-spin 60s linear infinite; }
#evo .emb .dm { width: min(20vw, 34vh); aspect-ratio: 1; rotate: 45deg; border: 3px solid #fff1c4; box-shadow: 0 0 24px var(--au), inset 0 0 20px var(--au2); background: rgba(255,201,74,.16); }
#evo .emb .dm2 { width: min(13vw, 22vh); border-width: 1px; background: none; }
#evo .emb .dm3 { width: min(28vw, 48vh); border: 1px dashed rgba(255,241,196,.5); border-radius: 50%; background: none; box-shadow: none; animation: evo-spin 30s linear infinite; }
#evo .emb .gem { width: min(5vw, 8vh); aspect-ratio: 1; border-radius: 50%; background: radial-gradient(circle, #fff 0 40%, var(--au) 70%, transparent); filter: drop-shadow(0 0 12px #fff3c9); }
#evo .emb .title { left: 50%; bottom: 14%; translate: -50% 0; font: 900 min(7vw, 12vh) "Hiragino Mincho ProN", serif; letter-spacing: 10px; color: #fff4d0; text-shadow: 0 0 16px var(--au), 0 0 4px #000; white-space: nowrap; }
#evo .emb .sub { left: 50%; bottom: 9%; translate: -50% 0; font: clamp(11px, 1.1vw, 16px) Menlo, monospace; letter-spacing: 6px; color: #ffe6a8; white-space: nowrap; }
#evo[data-step="emb"] .emb .title { animation: evo-settle 1.4s ease-out; }
#evo[data-step="emb"] .emb .dm:not(.dm3) { animation: evo-emb 1.4s ease-out; }
/* the panels inside the evolution use the retry panel rules (.panels) */
#evo[data-still="on"] *, #evo[data-still="on"] { animation: none !important; }
#evo[data-still="on"] .layer { transition: opacity .6s ease-in-out !important; }
#evo[data-still="on"] .fxl .sunF { transition: none; }
@media (prefers-reduced-motion: reduce) {
  #evo *, #evo { animation: none !important; }
  #evo .layer { transition: opacity .6s ease-in-out !important; }
}
/* ---- end evolution ---- */
```
(the subtitles stay above: `#subtitle` has `z-index: 40`.)

Old CSS rules for `#evolution` (the removed card) in `sage.css`: delete them (`grep -n "#evolution" app/ui/sage.css`).

- [ ] **Step 4: Run to verify they pass**

Run: `cd app && npx vitest run ui && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/ui app/e2e/retry.test.ts
git commit -m "feat(ui): evolution screen, panels shared with the retry"
```

---

### Task 7: Appearances — wake A, panel C, the 「告」 Notice card, announcements combo 2

**Files:**
- Modify: `app/ui/index.html` (`#wake`, `#beam`, `#panel-flash`, the Notice card in `#report`, `#herald`), `app/ui/render.ts` (panel kanji, herald), `app/ui/sage.css` (section `/* ---- appearances ---- */`)
- Modify: `app/core/lines.ts` (label 告 → « Notice »), tests expecting « Rapport : » (`core/tests/memory.test.ts`, `ui/tests/render.test.ts`, `core/tests/orchestrator.test.ts:112`)
- Test: `app/ui/tests/appear.test.ts`

**Interfaces:**
- Consumes: `View.phase`, `View.mode`, `View.celebration`, `View.confirm.kind === "suggestion"`.
- Produces: `#herald` with `data-kind` `skill` | `croissance` | `suggestion` | `""`, `#herald .kl/.kr` kanji, `#herald .t` name; `#panel-flash` text 「解析」 or 「実行」.

- [ ] **Step 1: Write the failing tests** — `app/ui/tests/appear.test.ts`:
```ts
// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { render } from "../render.js";
import { labelled } from "../../core/lines.js";
import type { View } from "../../core/types.js";

const body = readFileSync(join(import.meta.dirname, "../index.html"), "utf8").replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
const css = readFileSync(join(import.meta.dirname, "../sage.css"), "utf8");
const base: View = { phase: "veille", mode: null, command: "", tools: [], confirm: null, outcome: null, subtitle: null, warning: null,
  voiceOnline: true, micOnline: true, celebration: null, growth: null };
const $ = (id: string) => document.getElementById(id)!;
const section = () => css.slice(css.indexOf("/* ---- appearances ---- */"), css.indexOf("/* ---- end appearances ---- */"));

describe("appearances", () => {
  beforeEach(() => { document.body.innerHTML = body; });

  it("wake A: the eye opens around the orb when listening starts", () => {
    expect($("wake").querySelector(".core")).not.toBeNull();
    expect(section()).toMatch(/#sage\[data-phase="ecoute"\] #wake\s*\{[^}]*animation/);
  });

  it("panel C: a beam, the panel unfolds, 解析 or 実行 prints for a moment — once per task", () => {
    render(document, { ...base, phase: "travail", mode: "analyse" });
    expect($("panel-flash").textContent).toBe("解析");
    render(document, { ...base, phase: "travail", mode: "execution" });
    expect($("panel-flash").textContent).toBe("実行");
    // the same animation value in travail and confirmation: going to a confirmation does not replay it
    const t = /#sage\[data-phase="travail"\] #panel\s*\{[^}]*animation:\s*([^;]+);/.exec(section())?.[1];
    const c = /#sage\[data-phase="confirmation"\] #panel\s*\{[^}]*animation:\s*([^;]+);/.exec(section())?.[1];
    expect(t).toBeTruthy();
    expect(c).toBe(t);
  });

  it("the end of a task shows the 告 Notice card (it replaces « Rapport »); the old red/cyan glitch is gone", () => {
    expect($("report").querySelector(".diamond")).not.toBeNull();
    expect($("report").querySelector(".kanji")!.textContent).toBe("告");
    expect($("report").querySelector(".top")!.textContent).toBe("Notice.");
    expect($("report").querySelector(".bottom")!.textContent).toBe("Notice");
    expect(css).not.toMatch(/animation:\s*report-in/);
  });

  it("the subtitle opens with « Notice : » when the Sage says 告", () => {
    expect(labelled({ jp: "告。成功しました。", fr: "3 tests corrigés." }).fr).toBe("Notice : 3 tests corrigés.");
  });

  it("announcements combo 2: kanji and colour by kind, the name as text", () => {
    render(document, { ...base, phase: "annonce", celebration: { kind: "skill", nom: "解析者 · Analyste" } });
    expect($("herald").dataset.kind).toBe("skill");
    expect($("herald").querySelector(".kl")!.textContent).toBe("獲");
    expect($("herald").querySelector(".kr")!.textContent).toBe("得");
    expect($("herald").querySelector(".t")!.textContent).toBe("解析者 · Analyste");
    render(document, { ...base, phase: "annonce", celebration: { kind: "croissance" } });
    expect($("herald").querySelector(".kl")!.textContent).toBe("成");
    render(document, { ...base, phase: "confirmation", confirm: { id: "sugg:s1", kind: "suggestion", detail: "<b>x</b>", reason: "" } });
    expect($("herald").dataset.kind).toBe("suggestion");
    expect($("herald").querySelector(".kl")!.textContent).toBe("提");
    expect($("herald").querySelector(".t")!.textContent).toBe("<b>x</b>");
    render(document, base);
    expect($("herald").dataset.kind).toBe("");
  });

  it("is comfortable: no white flash in the appearances", () => {
    expect(section().length).toBeGreaterThan(200);
    expect(section()).not.toMatch(/background:\s*#fff\b/);
    expect(section()).toMatch(/prefers-reduced-motion/);
  });
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `cd app && npx vitest run ui/tests/appear.test.ts`
Expected: FAIL — `#wake`, `#panel-flash`, `.rk`, `#herald` missing.

- [ ] **Step 3: Implement**

`index.html`:
- after `<div id="mini" class="core"></div>`: `<div id="wake"><div class="rays"></div><div class="ring w1"></div><div class="ring w2"></div><div class="core"></div></div>`
- inside `#panel`, first child: `<div id="panel-flash"></div>`; before `#panel`: `<div id="beam"></div>`
- `#report` becomes the Notice card (like the reference image: a glowing diamond, a big 告 inside, « Notice. » above, « Notice » below):
```html
      <div id="report"><div class="glow"></div><div class="diamond"></div><span class="kanji">告</span><span class="top">Notice.</span><span class="bottom">Notice</span><span id="report-jp" hidden></span><span id="report-fr" hidden></span></div>
```
(`#report-jp` / `#report-fr` stay, hidden, because `render.ts` still writes them.)
- before `#retry`: `<div id="herald" data-kind=""><div class="raysA"></div><div class="raysB"></div><div class="kl"></div><div class="kr"></div><div class="mid"></div><div class="dm"><i></i></div><div class="t"></div></div>`

`app/core/lines.ts`: `const LABELS: Record<string, string> = { "告": "Notice", "解": "Réponse", "問": "Question" };` and the comment above `labelled` becomes « 告。 → « Notice : » ». Update the tests that expected « Rapport : » (`grep -rn "Rapport :" app/core/tests app/ui/tests`) to « Notice : ». Check `labelled` is exported from `lines.ts` (export it if it is not).

`render.ts` (inside `render`):
```ts
  setText(doc, "panel-flash", v.mode === "execution" ? "実行" : v.mode === "analyse" ? "解析" : "");
  const herald = doc.getElementById("herald");
  if (herald) {
    const c = v.celebration;
    const h = v.phase === "annonce" && c?.kind === "skill" ? { kind: "skill", l: "獲", r: "得", mid: "Compétence acquise", t: c.nom }
      : v.phase === "annonce" && c?.kind === "croissance" ? { kind: "croissance", l: "成", r: "長", mid: "Croissance", t: "" }
      : v.phase === "confirmation" && v.confirm?.kind === "suggestion" ? { kind: "suggestion", l: "提", r: "案", mid: "Suggestion", t: v.confirm.detail }
      : null;
    const kind = h?.kind ?? "";
    if (herald.dataset.kind !== kind) {
      herald.dataset.kind = "";
      void (herald as HTMLElement).offsetWidth; // replay for a new announcement
      herald.dataset.kind = kind;
    }
    for (const [sel, text] of [[".kl", h?.l], [".kr", h?.r], [".mid", h?.mid], [".t", h?.t]] as const) {
      const e = herald.querySelector(sel);
      if (e) e.textContent = text ?? ""; // always as text, never HTML
    }
  }
```

`sage.css` — delete `animation: report-in .75s steps(1, end) both, ` from the `#report` display rule (keep `report-open` for now, it is overridden below) and the `@keyframes report-in` block; hide the old `#emblem` card while the herald shows a skill: `#sage[data-celebration="skill"] #emblem { display: none; }` (inside the section below). Append:
```css
/* ---- appearances ---- */
/* wake A: the eye opens around the orb */
#wake { position: absolute; right: 28px; bottom: 28px; width: 120px; height: 120px; display: none; pointer-events: none; }
#wake > div { position: absolute; left: 50%; top: 50%; translate: -50% -50%; border-radius: 50%; }
#wake .rays { width: 360px; height: 360px; background: repeating-conic-gradient(rgba(234,255,251,.5) 0 1deg, transparent 1deg 15deg);
  -webkit-mask: radial-gradient(circle, transparent 18%, #000 20%, transparent 70%); mask: radial-gradient(circle, transparent 18%, #000 20%, transparent 70%); }
#wake .ring { border: 2px solid #5ff5e6; }
#wake .w1 { width: 150px; height: 150px; } #wake .w2 { width: 230px; height: 230px; border-color: #6aa8ff; border-style: dashed; }
#wake .core { width: 44px; height: 44px; background: radial-gradient(circle, #f4fffd 0%, #5ff5e6 45%, transparent 72%); filter: drop-shadow(0 0 14px #5ff5e6); }
@keyframes wake-eye { 0% { clip-path: inset(50% 0 50% 0); opacity: 1; } 25% { clip-path: inset(46% 0 46% 0); } 55% { clip-path: inset(0 0 0 0); } 80% { opacity: 1; } 100% { clip-path: inset(0); opacity: 0; } }
@keyframes wake-flare { 0%, 20% { scale: 0; } 45% { scale: 1.6; } 70%, 100% { scale: 1; } }
@keyframes wake-grow { 0%, 30% { scale: .2; opacity: 0; } 60% { scale: 1; opacity: .9; } 100% { scale: 1.1; opacity: 0; } }
#sage[data-phase="ecoute"] #wake { display: block; animation: wake-eye .9s ease-out forwards; }
#sage[data-phase="ecoute"] #wake .core { animation: wake-flare .9s ease-out forwards; }
#sage[data-phase="ecoute"] #wake .ring, #sage[data-phase="ecoute"] #wake .rays { animation: wake-grow .9s ease-out forwards; }
/* panel C: a beam from the orb side, then the panel unfolds, 解析 / 実行 prints for a moment */
#beam { position: absolute; right: 40px; top: calc(40px + 22vh); width: 620px; height: 2px; display: none; transform-origin: 100% 50%;
  background: linear-gradient(90deg, #5ff5e6, #f4fffd); box-shadow: 0 0 14px #5ff5e6; pointer-events: none; }
@keyframes beam-out { 0% { scale: 0 1; opacity: 1; } 45% { scale: 1 1; opacity: 1; } 100% { scale: 1 1; opacity: 0; } }
@keyframes panel-unfold { 0%, 35% { clip-path: inset(49% 0 49% 0); } 100% { clip-path: inset(0); } }
@keyframes panel-flash { 0%, 30% { opacity: 0; scale: 1.6; } 45% { opacity: .9; scale: 1; } 75% { opacity: .9; } 100% { opacity: 0; } }
#sage[data-phase="travail"] #beam, #sage[data-phase="confirmation"] #beam { display: block; animation: beam-out .6s ease-out forwards; }
#sage[data-phase="travail"] #panel { animation: panel-unfold .7s cubic-bezier(.2,.8,.3,1) both; }
#sage[data-phase="confirmation"] #panel { animation: panel-unfold .7s cubic-bezier(.2,.8,.3,1) both; }
#panel-flash { position: absolute; left: 50%; top: 50%; translate: -50% -50%; font: 800 72px "Hiragino Mincho ProN", serif; color: #f4fffd;
  text-shadow: 0 0 18px #5ff5e6; opacity: 0; pointer-events: none; }
#sage[data-phase="travail"] #panel-flash, #sage[data-phase="confirmation"] #panel-flash { animation: panel-flash 1.3s ease-out both; }
/* the 告 Notice card (replaces « Rapport »): the diamond draws itself, 告 prints in the middle, « Notice. » / « Notice » */
#report { background: none !important; box-shadow: none !important; padding: 0; min-width: 0; width: min(26vw, 34vh); aspect-ratio: 1; bottom: 150px; }
#report > * { position: absolute; }
#report .glow { inset: -30%; border-radius: 50%; background: radial-gradient(circle, color-mix(in srgb, var(--c) 30%, transparent) 0%, transparent 65%); }
#report .diamond { inset: 14%; rotate: 45deg; border: 3px solid color-mix(in srgb, var(--c) 45%, #fff3e0);
  box-shadow: 0 0 18px var(--c), inset 0 0 18px color-mix(in srgb, var(--c) 60%, transparent);
  background: radial-gradient(circle, color-mix(in srgb, var(--c) 22%, transparent), rgba(10,6,4,.55)); }
#report .kanji { left: 50%; top: 50%; translate: -50% -52%; font: 900 min(12vw, 16vh) "Hiragino Mincho ProN", serif; color: #fff3e0;
  text-shadow: 0 0 14px var(--c); line-height: 1; }
#report .top { left: 50%; top: -14%; translate: -50% 0; font: italic 700 clamp(15px, 1.6vw, 24px) -apple-system, "Helvetica Neue", sans-serif; color: #fff;
  text-shadow: 0 0 6px #000; white-space: nowrap; }
#report .bottom { left: 50%; bottom: -8%; translate: -50% 0; font: 700 clamp(22px, 2.6vw, 40px) Georgia, "Times New Roman", serif; color: #fff3e0;
  text-shadow: 0 0 12px var(--c), 0 0 3px #000; white-space: nowrap; }
@keyframes notice-diamond { from { clip-path: inset(50% 50% 50% 50%); opacity: 0; } to { clip-path: inset(0); opacity: 1; } }
@keyframes notice-kanji { 0%, 30% { scale: 1.6; opacity: 0; filter: blur(6px); } 70% { scale: .96; opacity: 1; filter: none; } 100% { scale: 1; opacity: 1; } }
@keyframes notice-text { 0%, 50% { opacity: 0; } 100% { opacity: 1; } }
@keyframes notice-glow { from { opacity: 0; } to { opacity: 1; } }
#sage[data-phase="annonce"]:not([data-report=""]) #report { animation: none; }
#sage[data-phase="annonce"]:not([data-report=""]) #report .diamond { animation: notice-diamond .5s cubic-bezier(.2,.8,.3,1) both; }
#sage[data-phase="annonce"]:not([data-report=""]) #report .kanji { animation: notice-kanji .8s cubic-bezier(.2,.9,.3,1.1) both; }
#sage[data-phase="annonce"]:not([data-report=""]) #report .top,
#sage[data-phase="annonce"]:not([data-report=""]) #report .bottom { animation: notice-text .8s ease-out both; }
#sage[data-phase="annonce"]:not([data-report=""]) #report .glow { animation: notice-glow .8s ease-out both; }
/* announcements combo 2: kanji panel, then the kanji close in and burst into the diamond with the name */
#herald { position: absolute; inset: 0; display: none; pointer-events: none; z-index: 32; font-family: "Hiragino Mincho ProN", Georgia, serif; }
#herald[data-kind="skill"] { --e: #6dffa0; } #herald[data-kind="croissance"] { --e: #5ff5e6; } #herald[data-kind="suggestion"] { --e: #6aa8ff; }
#herald:not([data-kind=""]) { display: block; }
#herald > div { position: absolute; }
#herald .raysA, #herald .raysB { left: 50%; top: 50%; width: 120vmax; height: 120vmax; translate: -50% -50%; border-radius: 50%;
  background: repeating-conic-gradient(color-mix(in srgb, var(--e) 55%, transparent) 0 .6deg, transparent .6deg 9deg);
  -webkit-mask: radial-gradient(circle, transparent 8%, #000 10%, transparent 55%); mask: radial-gradient(circle, transparent 8%, #000 10%, transparent 55%); opacity: 0; }
#herald .kl, #herald .kr { top: 50%; translate: 0 -50%; font-size: min(11vw, 18vh); font-weight: 800; color: #fff; text-shadow: 0 0 18px var(--e); opacity: 0; }
#herald .kl { left: 8%; } #herald .kr { right: 8%; }
#herald .mid { left: 50%; top: 50%; translate: -50% -50%; font: 700 clamp(18px, 2vw, 32px) Georgia, serif; text-align: center; color: #fff; opacity: 0; }
#herald .dm { left: 50%; top: 50%; width: min(9vw, 15vh); aspect-ratio: 1; translate: -50% -50%; rotate: 45deg; border: 2px solid var(--e);
  background: color-mix(in srgb, var(--e) 18%, transparent); box-shadow: 0 0 18px var(--e); opacity: 0; }
#herald .dm i { position: absolute; inset: 18%; border: 1px solid var(--e); }
#herald .t { left: 50%; bottom: 22%; translate: -50% 0; font: clamp(16px, 1.8vw, 28px) Georgia, serif; letter-spacing: 2px; color: #fff; white-space: nowrap; opacity: 0; }
@keyframes h-in { 0%, 4% { opacity: 0; } 12%, 40% { opacity: 1; } 48%, 100% { opacity: 0; } }
@keyframes h-l { 0%, 4% { translate: -140px -50%; } 14%, 40% { translate: 0 -50%; } 48%, 100% { translate: 30vw -50%; scale: .4; } }
@keyframes h-r { 0%, 4% { translate: 140px -50%; } 14%, 40% { translate: 0 -50%; } 48%, 100% { translate: -30vw -50%; scale: .4; } }
@keyframes h-dm { 0%, 46% { scale: 0; rotate: -135deg; opacity: 0; } 56% { scale: 1.4; rotate: 45deg; opacity: 1; } 62%, 100% { scale: 1; rotate: 45deg; opacity: 1; } }
@keyframes h-burst { 0%, 46% { scale: 0; opacity: 0; } 54% { scale: 1.5; opacity: 1; } 62%, 100% { scale: 1; opacity: .8; } }
@keyframes h-t { 0%, 58% { opacity: 0; letter-spacing: 12px; } 68%, 100% { opacity: 1; letter-spacing: 2px; } }
@keyframes h-out { to { opacity: 0; visibility: hidden; } }
#herald:not([data-kind=""]) .raysA { animation: h-in 4.2s linear both; }
#herald:not([data-kind=""]) .kl { animation: h-in 4.2s linear both, h-l 4.2s cubic-bezier(.2,.9,.3,1) both; }
#herald:not([data-kind=""]) .kr { animation: h-in 4.2s linear both, h-r 4.2s cubic-bezier(.2,.9,.3,1) both; }
#herald:not([data-kind=""]) .mid { animation: h-in 4.2s linear both; }
#herald:not([data-kind=""]) .raysB { animation: h-burst 4.2s ease-out both; }
#herald:not([data-kind=""]) .dm { animation: h-dm 4.2s ease-out both; }
#herald:not([data-kind=""]) .t { animation: h-t 4.2s ease-out both; }
/* growth and suggestions reveal their own content after the herald */
#herald[data-kind="croissance"], #herald[data-kind="suggestion"] { animation: h-out .5s ease-in 3.2s forwards; }
#sage[data-celebration="skill"] #emblem { display: none; }
@media (prefers-reduced-motion: reduce) {
  #wake, #beam, #panel-flash, #herald .raysA, #herald .kl, #herald .kr, #herald .mid { display: none !important; }
  #panel, #report, #report *, #herald * { animation: none !important; }
  #herald .dm, #herald .t, #herald .raysB { opacity: 1; }
}
#sage[data-still="on"] #wake, #sage[data-still="on"] #beam { display: none !important; }
/* ---- end appearances ---- */
```
`render.ts` also sets `root.dataset.still = v.animations === "reduit" ? "on" : "off";` (the mini already reads the same flag).

- [ ] **Step 4: Run to verify they pass**

Run: `cd app && npx vitest run ui && npx tsc --noEmit`
Expected: PASS (fix older render tests that asserted the removed `report-in` if any).

- [ ] **Step 5: Commit**

```bash
git add app/ui
git commit -m "feat(ui): wake A, panel C, the 告 Notice card, announcements combo 2"
```

---

### Task 8: Fake mode, end-to-end and screenshots

**Files:**
- Modify: `app/e2e/growth.test.ts` (« evolves into Raphael and stays gold »)
- Create: `app/e2e/appear.test.ts`
- Modify: `app/electron/main.ts` if needed (`SAGE_STEP_SCALE` for the e2e: `stepScale: FAKE && process.env.SAGE_STEP_SCALE ? Number(process.env.SAGE_STEP_SCALE) : undefined`)

- [ ] **Step 1: Write the failing e2e tests**

`growth.test.ts` — replace the body of « evolves into Raphael and stays gold » (keep its launch helper and the `SAGE_OBJECTIF` value):
```ts
  it("the Voix du Monde asks, « Oui » plays the sequence, then the Sage stays gold", async () => {
    const { app, page, file } = await launch(/* same args as before */);
    await page.waitForSelector('#evo[data-step="notice"]', { timeout: 30_000 });
    await page.screenshot({ path: join(OUT, "evo-1-notice.png") });
    await page.waitForSelector('#evo[data-step="world"]', { timeout: 10_000 });
    await page.screenshot({ path: join(OUT, "evo-2-question.png") });
    await page.click("#evo-yes");
    for (const [step, name] of [["prog", "3-en-cours"], ["failed", "4-echec"], ["tiles", "5-tuiles"], ["veins", "6-veines"], ["ring", "7-successful"], ["emb", "8-raphael"]] as const) {
      await page.waitForSelector(`#evo[data-step="${step}"]`, { timeout: 30_000 });
      await page.waitForTimeout(700);
      await page.screenshot({ path: join(OUT, `evo-${name}.png`) });
    }
    expect(JSON.parse(readFileSync(file, "utf8")).evolution).not.toBeNull();
    await page.waitForSelector('#sage[data-phase="veille"][data-theme="raphael"]', { timeout: 30_000 });
    await app.close();
  }, 180_000);
```
(`launch` returns `file` already in this test file; adapt names to the helper.)

`app/e2e/appear.test.ts`:
```ts
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron } from "playwright";
import { describe, it } from "vitest";

const APP = join(import.meta.dirname, "..");
const OUT = join(import.meta.dirname, "out");

describe.skipIf(!process.env.RUN_E2E)("appearances (fake mode)", () => {
  it("panel C then report B", async () => {
    mkdirSync(OUT, { recursive: true });
    const dir = mkdtempSync(join(tmpdir(), "sage-appear-e2e-"));
    const app = await electron.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`], env: { ...process.env, SAGE_FAKE: "1",
      SAGE_DEMO: "analyse ce projet", SAGE_GROWTH_FILE: join(dir, "c.json"), SAGE_MEMORY_FILE: join(dir, "m.json"),
      SAGE_JOURNAL_FILE: join(dir, "j.json"), SAGE_SUGGESTIONS_FILE: join(dir, "s.json") } });
    const page = await app.firstWindow();
    await page.waitForSelector('#sage[data-phase="travail"]', { timeout: 10_000 });
    await page.waitForTimeout(450);
    await page.screenshot({ path: join(OUT, "appear-panel.png") });
    await page.waitForSelector('#sage[data-phase="annonce"]', { timeout: 15_000 });
    await page.waitForTimeout(350);
    await page.screenshot({ path: join(OUT, "appear-report.png") });
    await app.close();
  }, 60_000);
});
```

- [ ] **Step 2: Run to verify the evolution test fails**

Run: `cd app && npm run build && RUN_E2E=1 npx vitest run e2e/growth.test.ts`
Expected: FAIL until everything is wired (if it already passes after Tasks 5–7, note it in the ledger: the RED was the old test failing after Task 3).

- [ ] **Step 3: Make it pass** — wire `SAGE_STEP_SCALE` in `main.ts` only if the 180 s budget is too tight (the sequence is ~40 s, it should fit); otherwise nothing to add. Read every screenshot in `app/e2e/out/` (evo-* and appear-*) and compare with the validated mockups (`evolution-finale.html` variant A, `apparitions-v2.html`, `annonces-combo.html`, and the user's Notice reference: diamond + 告 + « Notice. » / « Notice »): no white flash, text readable, nothing cut off at the window size.

- [ ] **Step 4: Full suites**

Run: `cd app && npx vitest run && npx tsc --noEmit && npm run build && RUN_E2E=1 npx vitest run e2e` and `cd .. && runtime/rvc-venv/bin/python -m pytest -q voice/tests`
Expected: all green.

- [ ] **Step 5: Commit**

```bash
git add app/e2e app/electron/main.ts
git commit -m "test(e2e): Voix du Monde question, evolution sequence and appearances"
```
