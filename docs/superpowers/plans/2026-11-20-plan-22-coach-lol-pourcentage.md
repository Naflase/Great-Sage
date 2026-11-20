# Plan 22: League of Legends coach, win percentage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> Each task reads alone. Tests first: red, then green. Status: proposed, waiting for the user's review.

**Goal:** Deliver the « usage personnel » half of the in-game coach and the data of the post-game curve: a small win-probability model that runs on the Mac, its live chip « 62 % ▲ », messages n° 2 (the percentage moves by 5 points), n° 3 (the player's death) and n° 4 (numbers advantage), the minute-by-minute curve with its three tipping points, and the maintainer scripts that train the model once, outside the app, on public ranked games.

**Architecture:**
- One pure function, `winProbability(model, snapshot)`, serves the chip, messages 2 and 3, and the curve (spec: « la même fonction sert au pourcentage en direct et à la courbe »). It reads only a `GameSnapshot` (plan 21), through `winFeatures(snapshot)`.
- The model is a logistic regression whose weights vary linearly with game time between five knots. Its weights live in one generated file, `core/coach/winWeights.ts`, validated by `loadWinModel` before use. **Until T14 that file holds hand-specified placeholder weights, marked `placeholder: true`; the real app refuses them** (no chip, no message 2 or 3, no curve), only fake mode (`SAGE_FAKE=1`) accepts them so the tests and the e2e run before any training.
- Training happens once, by the maintainer, outside the app (spec § « Le pourcentage de victoire »): `npm run coach:matches` fetches public ranked games (league-v4, match-v5 + timeline) with a Riot developer key, `npm run coach:train` replays each timeline **as `GameSnapshot`s**, so training and the app read the very same `winFeatures`, fits, measures calibration on held-out games, and writes the weights file only when it passes. The app downloads no game and trains nothing.
- Messages 2, 3, 4 are `MessageDef`s of the plan 21 engine (one line at a time, primed at `start`, silent while their function is off). The chip and the curve listen to `Coach.subscribe()`; the chip goes out through `Coach.chip()`.
- Pure logic in `app/core/coach/`; I/O in `app/electron/` and in the maintainer scripts `app/scripts/`.

**Tech Stack:** TypeScript, Electron 44, vitest, happy-dom, playwright e2e through `app/e2e/resources.ts`, `node:zlib` and the global `fetch` in the maintainer scripts only. **No new dependency** (the fit is a 85-parameter Newton solve written in the repo).

**Spec:** `docs/superpowers/specs/2026-11-11-coach-lol-design.md` (French, binding). Executors read it and plan 21 (`docs/superpowers/plans/2026-11-11-plan-21-coach-lol-socle.md`) first.

**Consumed from plan 21:** `GameSnapshot`, `SnapshotPlayer`, `LiveEvent`, `Team`, `DragonKind` (`liveData.ts`); `CoachEvent` (`session.ts`); `objectiveState`, `SOUL_POINT` (`objectives.ts`); `MessageDef`, `Pending`, `CoachContext`, `PRIORITY`, `MESSAGE_FUNCTION` (`messages.ts`); `createEngine` (`engine.ts`); `COACH_FUNCTIONS`, `COACH_AVAILABLE`, `effective`, `CoachSettings` (`settings.ts`); `ChipView`, `chipOf`, `CHIP_MAX` (`view.ts`); `COACH_JP`, `COACH_PHRASES`, `LINE_MAX` (`lines.ts`); `CHAMPIONS` (`champions.ts`); `Coach.chip()`, `Coach.subscribe()`, `coachMenuItem` (`electron/coachWiring.ts`); `CoachSwitches` (`core/orchestrator.ts`); `rawGame`, `snapshot`, `player` (`core/tests/coachFixture.ts`); `startFakeLive`, `scripted` (`e2e/fakeLiveServer.ts`).

**Left for later plans (build none of it):**
- **Plan 23**: the « premier pourcentage » said at the loading screen (the local API answers `loading` until the game clock runs, so no `GameSnapshot` exists then; plan 23 brings the LCU and the loading-screen data). Here the chip's first value is the one of the first snapshot, at about 0:00.
- **Plan 24**: the post-game window that draws the curve and says its tipping points, « plan contre réel », « à retenir ». It consumes `Curve` from `recordCurve(...).last()` (T8) and appends `"apresPartie"` to `COACH_AVAILABLE`.

## Global Constraints

- **At run time the app reads game data only from the local Live Client Data API** (`127.0.0.1:2999`, plan 21). **Never read game memory, never inject, never analyse a screen capture.** This plan opens no new socket in the app. Riot's web API (league-v4, match-v5) and Data Dragon are called **only by the maintainer scripts** of T11, by hand, at authoring time, with the maintainer's developer key (spec: « entraîné une fois, hors de l'app, par le mainteneur »). No source under `app/{brain,core,electron,ui}` outside `tests/` names `api.riotgames.com`, `X-Riot-Token` or `RIOT_API_KEY` (scan test in T11).
- **Never tracked, in any form:** enemy ultimates, enemy summoner spells, enemy positions or movements, MMR / Elo. The model's seventeen features are scoreboard facts (spec list: time, kills, turrets, inhibitors, dragons and soul, Baron, Herald and grubs, levels, item value, composition); no feature, message or training column touches spells, cooldowns, positions or ranks of a player. The rank tier of the training games is a property of the training set, written once in the weights file's `meta`, never a player's.
- **No orders.** A line states a fact. The new lines are numbers and causes (« 62 % ▲ 6 · Baron pris », « Mort n° 3 · 62 → 55 % », « 5 contre 3 pendant 28 s »); T2 runs plan 21's order regex on them.
- **Grey zone, exactly as the spec's table:** the live percentage (chip + messages 2 and 3) is function `pourcentage`, message 4 is `surnombre`; both belong to the « usage personnel » level, **off by default, on only through the warning dialog** (`personnel && personnelAverti`, plan 21). The post-game curve is « courant » (spec: « Ouvert à tous ») and belongs to `apresPartie`. **One place withdraws a function the day Riot forbids it or the other helpers drop it: `WITHDRAWN` in `core/coach/settings.ts`** (T7); a function in it is off everywhere and listed nowhere.
- **Placeholder weights are never shown to the user.** `winWeights.ts` holds hand-specified numbers until T14; `usableModel(…, { allowPlaceholder: FAKE })` makes the real app treat them as « no model ». A trained file whose calibration misses one threshold of `SHIP` is refused the same way (spec: « un modèle mal calibré n'est pas livré »).
- **Smallest footprint.** The chip uses the slot plan 21 placed: `#pastille` in `app/ui/coach.html`, `width: 15.6vw; height: 31vh` of the 0.30 × 0.065 coach block (about 90 × 22 px at 1080p), shifted left by `--fps-gap: 28vw` so it never covers the game's « FPS: » label. **This plan changes no size, offset or position** in `coach.html` or `placement.ts`; T5 pins them. Nothing else is painted; « cache » hides the chip with the line.
- UI text **only through `t()`**, fr **and** en with the same keys; `core/tests/i18n.test.ts` and `core/tests/noFrenchLiterals.test.ts` stay green. Spoken phrases are Japanese (`COACH_JP`), the shown line is in the Sage's language.
- **Maintainer data stays out of git and out of the app.** The developer key is read from the environment only, sent only in the `X-Riot-Token` header, never written, never logged. PUUIDs live in memory only during a fetch. Stored matches keep no PUUID, no Riot ID, no summoner name, and live under `data/coach/matchs/` (ignored by `data/.gitignore`, directory `0o700`, files `0o600`). The weights file holds numbers and its `meta` only.
- E2E only through `app/e2e/resources.ts` (`SAGE_FAKE=1`, `SAGE_E2E_QUIET=1`), hidden windows, never on the user's screen: `cd app && npm run build && RUN_E2E=1 npx vitest run e2e/<file>`.
- **No new heavy dependency.** Ponytail ladder for every choice: YAGNI → reuse the codebase → stdlib / native → an installed dependency → minimal code.
- Full suite green at every task: `cd app && npm test && npm run typecheck`.
- Commits `type(scope): description` (scopes `skills orchestrator ui electron security`), English, imperative, no final period, explicit paths. **Never stage `.gitignore` or the root `settings.json`.**
- Before changing a function used in several places (`effective`, `coachMenuItem`, `makeCoach`, `coachSwitch`, `coachPageSpoken`): `graphify explain "<symbol>"` from the worktree root. After merge: `cd app && npm run package`, reinstall, then `graphify update .`.
- Worktree `/Users/naflase/.sage-worktrees/coach-lol`, branch `feat/coach-lol`; `cd app && npm ci` when `node_modules` is missing (never a link).
- Starting values (each lives in one named constant; the spec lets the builder tune them after trials): `KNOTS = [0, 600, 1200, 1800, 2400]`, `BARON_BUFF_S = 180`, `ELDER_BUFF_S = 150`, `P_MIN = 0.01`, `P_MAX = 0.99`, `WEIGHT_MAX = 10`, `SWING_POINTS = 5`, `SWING_GAP_S = 60`, `SWING_VALID_S = 20`, `DEATH_VALID_S = 15`, `FIGHT_MIN_KILLS = 2`, `OUTNUMBER_MIN = 2`, `OUTNUMBER_MIN_S = 10`, `OUTNUMBER_VALID_S = 5`, `TREND_WINDOW_S = 60`, `TREND_POINTS = 2`, `CHIP_HISTORY_S = 120`, `TIPS = 3`, `TIP_MIN_GAP_MIN = 2`, `L2 = 1`, `ITERS = 25`, `TOL = 1e-6`, `BINS = 10`, `GAMES = 2000`, held-out share 1/5, `SHIP = { minGames: 300, logLoss: 0.693, ece: 0.03, bucketMin: 200, bucketEce: 0.05, early: 0.06, lateAccuracy: 0.70 }`.
- Task tags: `[haiku]` mechanical, `[sonnet]` standard, `[opus]` core or security. Each task is reviewed by sonnet; `[opus]` tasks and the final review by opus.

## Review Focus

1. **Untrained or broken weights.** Placeholder weights in the packaged app; a weights file with a `NaN`, a missing, extra or reordered feature, a knot out of order, a row of the wrong length; a trained file whose calibration misses one `SHIP` threshold: no chip, no message 2 or 3, no curve, no throw, and « pourcentage » is not listed in the tray or the ring menu; only fake mode accepts the placeholder. Tests in T1, T7 and T8.
2. **The personal level changes mid-game.** Turned off: the chip goes at once, messages 2, 3, 4 stop and nothing already queued goes out; turned back on: the current value shows at once and no past swing or death is said; a function put in `WITHDRAWN`: as if off, and listed nowhere. The curve (« courant ») keeps recording. Tests in T3, T5, T7 and T8.
3. **Training and live disagree.** The model learns from match-v5 timelines and runs on Live Client snapshots. The timeline is replayed as `GameSnapshot`s so both sides go through the same `winFeatures`; a stored match describing the state of the live fixture gives exactly the live fixture's features; unknown champions, empty inventories, a game at 0:00 and a reconnect at 17:00 give finite features. Tests in T1 and T9.
4. **Noise and the past.** A value jittering by one point around the threshold, a reconnect at 25:00 after a Baron, an ace while the Sage was away, a loss of five minutes: one swing line per real 5-point move, never two within 60 s, nothing about what happened before the Sage joined, a death said once, no curve point invented for minutes not seen. Tests in T3, T5 and T6.
5. **Maintainer data leaking.** The developer key, a PUUID or a fetched player's name reaching a log, a stored match, a file under git, the weights file or the app; the app at run time naming Riot's web API. Tests in T1, T9 and T11.

## File Structure

| File | Responsibility |
|---|---|
| `app/core/coach/winModel.ts` | Features, the formula, `SHIP`, loader and validation |
| `app/core/coach/winWeights.ts` | The weights file (placeholder until T14, then generated by `coach:train`) |
| `app/core/tests/coachWinFixture.ts` | Test-only models: a frozen copy of the placeholder, a gold-only model, snapshot builders |
| `app/core/locales/{fr,en}.coach.ts`, `app/core/coach/lines.ts` | New lines, causes, chip text, four Japanese phrases |
| `app/core/coach/causes.ts`, `app/core/coach/msgWin.ts` | What happened between two moments; messages 2 and 3 |
| `app/core/coach/msgOutnumber.ts` | Message 4 (`messages.ts` and its `PRIORITY` unchanged) |
| `app/core/coach/chip.ts`, `app/electron/coachWiring.ts` | The chip's value and trend; the coach keeping the last value |
| `app/core/coach/curve.ts` | The minute-by-minute curve and its three tipping points |
| `app/core/coach/settings.ts`, `app/core/menu.ts`, `app/core/orchestrator.ts` | Listing the two functions, `WITHDRAWN`, the voice words |
| `app/electron/main.ts`, `app/e2e/coach.test.ts` | Wiring and e2e |
| `app/core/coach/matchData.ts`, `app/core/tests/coachMatchFixture.ts` | match-v5 + timeline: validate, strip identities, replay as snapshots |
| `app/core/coach/winTrain.ts` | Design rows, the Newton fit, calibration, the weights module text |
| `app/scripts/coach/riotFetch.ts`, `app/scripts/coach-matches.ts`, `app/scripts/coach-train.ts` | Maintainer scripts (never shipped, never run by the app) |

Tests follow the repo: `app/core/tests/coach*.test.ts`, `app/electron/tests/coach*.test.ts`, `app/ui/tests/coach*.test.ts`, `app/scripts/tests/coach*.test.ts`, `app/e2e/coach.test.ts`.

---

## Lot A: the model

### Task 1 [opus]: features, formula, placeholder weights, loader

**Files:**
- Create: `app/core/coach/winModel.ts`, `app/core/coach/winWeights.ts`, `app/core/tests/coachWinFixture.ts`
- Test: `app/core/tests/coachWinModel.test.ts`

**Interfaces:**
- Consumes: `GameSnapshot`, `Team` (`liveData.ts`); `objectiveState` (`objectives.ts`); `CHAMPIONS` (`champions.ts`); `snapshot`, `player` (`coachFixture.ts`).
- Produces:
```ts
// core/coach/winModel.ts
export const FEATURES = ["side", "gold", "kills", "levels", "turrets", "inhibs", "dragons", "soul", "barons",
  "baronBuff", "elderBuff", "heralds", "grubs", "atakhan", "front", "carry", "mixed"] as const;
export type Feature = (typeof FEATURES)[number];
export const BARON_BUFF_S = 180; export const ELDER_BUFF_S = 150;
export const P_MIN = 0.01; export const P_MAX = 0.99; export const WEIGHT_MAX = 10; export const KNOTS_MAX = 12;
export interface Bucket { from: number; to: number | null; n: number; ece: number; accuracy: number }  // game seconds [from, to)
export interface Calibration { games: number; rows: number; logLoss: number; brier: number; ece: number;
  early: number;   // mean |p − 0.5| before 3:00
  late: number;    // accuracy from 20:00
  buckets: Bucket[] }
export const SHIP = { minGames: 300, logLoss: 0.693, ece: 0.03, bucketMin: 200, bucketEce: 0.05, early: 0.06, lateAccuracy: 0.70 } as const;
export interface ModelMeta { patch: string | null; platform: string | null; tier: string | null; games: number; trainedAt: string | null }
export interface WinWeightsFile { v: 1; placeholder: boolean; meta: ModelMeta; knots: number[]; features: Feature[];
  weights: Record<Feature, number[]>; calibration: Calibration | null }
export interface WinModel { placeholder: boolean; knots: readonly number[]; rows: readonly (readonly number[])[];  // rows[j]: FEATURES[j] at each knot
  meta: ModelMeta; calibration: Calibration | null }
export function winFeatures(s: GameSnapshot): number[];                          // FEATURES order, the active player's team against the other
export function weightAt(row: readonly number[], knots: readonly number[], time: number): number;
export function winProbability(m: WinModel, s: GameSnapshot): number;            // the active player's team wins, P_MIN..P_MAX
export function percentOf(m: WinModel, s: GameSnapshot): number;                 // Math.round(100 × winProbability)
export function shippable(c: Calibration): boolean;
export function loadWinModel(raw: unknown): WinModel | null;                     // never throws
export function usableModel(m: WinModel | null, o: { allowPlaceholder: boolean }): WinModel | null;
// core/coach/winWeights.ts
export const WIN_WEIGHTS: unknown;   // a WinWeightsFile; unknown so that only loadWinModel reads it
// core/tests/coachWinFixture.ts (tests only)
export const PLACEHOLDER_FILE: WinWeightsFile;      // a frozen copy of T1's placeholder: tests that pin numbers use it, so T14 breaks none
export function placeholderModel(): WinModel;       // loadWinModel(PLACEHOLDER_FILE)!
export function goldModel(): WinModel;              // knots [0, 3600], weight 1 on "gold", 0 elsewhere: p = σ(item lead in thousands)
export function at(pct: number, time: number, events?: GameSnapshot["events"]): GameSnapshot;  // a snapshot goldModel() reads as `pct`
```

**The features** (`mine` = `players[me].team`, `theirs` the other, `ob = objectiveState(s)`; every one is « mine − theirs », so the CHAOS view is the ORDER view negated):

| Feature | Value |
|---|---|
| `side` | `+1` when `mine === "ORDER"`, else `−1` |
| `gold` | (Σ `itemValue` of `mine` − Σ of `theirs`) / 1000 |
| `kills` | Σ `kills` of `mine` − Σ of `theirs` |
| `levels` | Σ `level` of `mine` − Σ of `theirs` |
| `turrets` | `ob.turretsLost[theirs] − ob.turretsLost[mine]` |
| `inhibs` | inhibitors of `theirs` down now − of `mine` (`ob.inhibs` by `side`) |
| `dragons` | `ob.dragons[mine] − ob.dragons[theirs]` |
| `soul` | `+1` when `ob.soul === mine`, `−1` when `theirs`, else `0` |
| `barons` | `ob.barons[mine] − ob.barons[theirs]` |
| `baronBuff` | the latest `BaronKill` with a known team and `s.time − at < BARON_BUFF_S`: `+1` mine, `−1` theirs; else `0` |
| `elderBuff` | the same for `DragonKill` with `dragon === "Elder"` and `ELDER_BUFF_S` |
| `heralds`, `grubs`, `atakhan` | count of `HeraldKill`, `HordeKill`, `AtakhanKill` with team `mine` − with team `theirs` |
| `front`, `carry` | players whose `CHAMPIONS[champion].family` is that family, `mine` − `theirs`; an unknown champion counts nowhere |
| `mixed` | `min(#ap, #ad)` of `mine` − of `theirs`, known champions only (a team with both damage types is harder to itemise against) |

**The formula** (written once, in `winProbability`):

```
w_j(t) = weightAt(rows[j], knots, t):
           t <= knots[0]              → rows[j][0]
           t >= knots[K − 1]          → rows[j][K − 1]
           knots[i] <= t <= knots[i+1] → rows[j][i] + (t − knots[i]) / (knots[i+1] − knots[i]) × (rows[j][i+1] − rows[j][i])
z      = Σ_j w_j(s.time) × winFeatures(s)[j]          (no intercept: the side feature carries the blue-side edge)
p      = min(P_MAX, max(P_MIN, 1 / (1 + e^(−z))))
```

No intercept and antisymmetric features give `p(ORDER) + p(CHAOS) = 1` exactly. Time enters through the knots (the weight of a gold lead shrinks as the game goes on).

**`winWeights.ts` in this task: PLACEHOLDER, hand-specified, not trained.** Header comment, verbatim: `// PLACEHOLDER weights, written by hand in plan 22 T1, not trained. The real app refuses them (usableModel). Replaced by \`npm run coach:train\` in T14.` Content: `v: 1`, `placeholder: true`, `meta: { patch: null, platform: null, tier: null, games: 0, trainedAt: null }`, `knots: [0, 600, 1200, 1800, 2400]`, `features` = `FEATURES`, `calibration: null`, and these weights (each « placeholder, replaced by T14 »):

| Feature | 0:00 | 10:00 | 20:00 | 30:00 | 40:00 |
|---|---|---|---|---|---|
| `side` | 0.04 | 0.04 | 0.04 | 0.04 | 0.04 |
| `gold` | 0.40 | 0.35 | 0.25 | 0.18 | 0.14 |
| `kills` | 0.05 | 0.04 | 0.03 | 0.02 | 0.02 |
| `levels` | 0.05 | 0.05 | 0.04 | 0.03 | 0.03 |
| `turrets` | 0.15 | 0.15 | 0.12 | 0.10 | 0.10 |
| `inhibs` | 0 | 0.30 | 0.40 | 0.50 | 0.60 |
| `dragons` | 0.10 | 0.10 | 0.12 | 0.12 | 0.12 |
| `soul` | 0 | 0 | 0.50 | 0.60 | 0.70 |
| `barons` | 0 | 0 | 0.10 | 0.10 | 0.10 |
| `baronBuff` | 0 | 0 | 0.60 | 0.70 | 0.80 |
| `elderBuff` | 0 | 0 | 0 | 0.90 | 1.00 |
| `heralds` | 0.10 | 0.10 | 0.05 | 0 | 0 |
| `grubs` | 0.05 | 0.05 | 0.03 | 0 | 0 |
| `atakhan` | 0 | 0 | 0.20 | 0.20 | 0.20 |
| `front`, `carry`, `mixed` | 0 | 0 | 0 | 0 | 0 |

`PLACEHOLDER_FILE` in the test fixture holds the same numbers, typed `WinWeightsFile`.

**Loader rules** (`loadWinModel`, own properties only, `Object.hasOwn`): `v === 1`; `placeholder` boolean; `knots` 2..`KNOTS_MAX` integers, `knots[0] === 0`, strictly increasing, last ≤ 14 400; `features` equal to `FEATURES` element by element; `weights` has exactly the keys of `FEATURES`, each an array of `knots.length` finite numbers with `|w| <= WEIGHT_MAX`; `meta` strings are `null` or match `/^[\w.:-]{1,40}$/`, `games` a non-negative integer; `calibration` is `null` or every number finite. A non-placeholder file also needs `calibration !== null && shippable(calibration)`. Anything else: `null`. `shippable(c)`: `c.games >= 300 && c.logLoss < 0.693 && c.ece <= 0.03 && every bucket with n >= 200 has ece <= 0.05 && c.early <= 0.06 && c.late >= 0.70`. `usableModel(m, o)`: `null` for `null`, `null` for a placeholder unless `o.allowPlaceholder`, else `m`.

- [ ] **Step 1: Write the failing tests** (`const M = placeholderModel()`; `fx = snapshot()` is the plan 21 fixture at 10:00):
  - `the fixture's features`: `expect(winFeatures(fx)).toEqual([1, 0.2, 1, 0, 1, 0, 1, 0, 0, 0, 0, 0, -1, 0, 0, -1, 1])`.
  - `CHAOS sees the same game negated`: `winFeatures(snapshot({ me: 5 })).every((v, i) => v + winFeatures(fx)[i] === 0)` is true.
  - `the formula`: `expect(winProbability(M, fx)).toBeCloseTo(0.5866, 4)`; `percentOf(M, fx) === 59`; `expect(winProbability(M, snapshot({ time: 900 }))).toBeCloseTo(0.5842, 4)` (between two knots); `expect(winProbability(M, snapshot({ me: 5 })) + winProbability(M, fx)).toBeCloseTo(1, 12)`.
  - `an even game at 0:00 is close to 50 %`: ten `player({ team, champion: "Garen" })`, five per team, no event, `time: 0` → `percentOf === 51` for ORDER, `49` for CHAOS.
  - `clamped`: ORDER with 60 000 more in items at 50:00 → `0.99`; the mirror → `0.01`.
  - `weightAt`: `weightAt([0, 1], [0, 600], -5) === 0`, `(…, 300) === 0.5`, `(…, 900) === 1`.
  - `buffs expire`: `BaronKill` by an ORDER player at 1530 → `baronBuff` is `1` at 1709, `0` at 1710; Elder at 1530 → `elderBuff` `1` at 1679, `0` at 1680.
  - `odd snapshots give finite features`: an unknown champion `"Zzz"` counts in no family; all items empty; 2000 events at 17:00 (reconnect); `opponent: null` → every feature `Number.isFinite`.
  - `the shipped file loads`: `loadWinModel(WIN_WEIGHTS)` is not null, `rows.length === 17`, each of length `knots.length`; `usableModel(…, { allowPlaceholder: true })` not null; while `WIN_WEIGHTS.placeholder` is true, `usableModel(…, { allowPlaceholder: false }) === null`.
  - `properties that survive training` (on `WIN_WEIGHTS`, not on the placeholder copy): the even game at 0:00 gives a value in `[0.44, 0.56]`; at 20:00 a +3000 item lead > the even game > a −3000 lead; values stay in `[0.01, 0.99]`.
  - `the loader refuses`: each of `v: 2`; one weight `NaN`; one weight `11`; `features` with two names swapped; `weights` missing `"mixed"`; an extra own key `"__proto__"` in `weights` (built with `JSON.parse`); `knots: [0, 600, 600, 1800, 2400]`; `knots` starting at 60; a row of 4 numbers; `placeholder: false` with `calibration: null`; `placeholder: false` with a calibration of `ece: 0.04`; `meta.tier: "<b>"`; `null`, `[]`, `"x"` → `null`, and nothing throws.
  - `a trained file that passes loads as trained`: `PLACEHOLDER_FILE` with `placeholder: false` and a passing calibration → `placeholder === false`, `usableModel(…, { allowPlaceholder: false })` not null.
  - `shippable` (one base calibration that passes, then each change alone): `games: 299` false; `logLoss: 0.693` false; `ece: 0.031` false; a bucket `{ n: 250, ece: 0.051 }` false; a bucket `{ n: 150, ece: 0.2 }` true (too small to judge); `early: 0.061` false; `late: 0.699` false.
  - `the weights file holds no player data`: `JSON.stringify(WIN_WEIGHTS)` does not match `/puuid|riotId|summonerName|gameName|tagLine|#/i`.
  - `goldModel and at() agree`: `percentOf(goldModel(), at(62, 1000)) === 62` for 3, 50, 62, 97.
- [ ] **Step 2: Run** `cd app && npx vitest run core/tests/coachWinModel.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** the three files by the interfaces and the formula above.
- [ ] **Step 4: Run** the file, then `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(skills): add the coach win model, its placeholder weights and their validation`

### Task 2 [haiku]: texts and spoken phrases

**Files:**
- Modify: `app/core/locales/fr.coach.ts`, `app/core/locales/en.coach.ts`, `app/core/coach/lines.ts`
- Test: `app/core/tests/coachTexts.test.ts`

**Interfaces:**
- Produces: the keys below; `COACH_JP` gains `swingUp: "告。勝率上昇。"`, `swingDown: "告。勝率低下。"`, `death: "告。戦闘不能。"`, `outnumber: "告。数的優位。"` (`CoachJpKey` now has 14 keys; `COACH_PHRASES` follows by construction).

| Key | fr | en |
|---|---|---|
| `coach.chip` | {p} % | {p}% |
| `coach.msg.swingUp` | {p} % ▲ {d} · {cause} | {p}% ▲ {d} · {cause} |
| `coach.msg.swingDown` | {p} % ▼ {d} · {cause} | {p}% ▼ {d} · {cause} |
| `coach.msg.swingUpBare` | {p} % ▲ {d} | {p}% ▲ {d} |
| `coach.msg.swingDownBare` | {p} % ▼ {d} | {p}% ▼ {d} |
| `coach.msg.death` | Mort n° {n} · {before} → {after} % | Death #{n} · {before} → {after}% |
| `coach.msg.outnumber` | {us} contre {them} pendant {s} s | {us} vs {them} for {s} s |
| `coach.cause.elder.ours` / `.theirs` | Ancestral pris / Ancestral adverse | Elder taken / Enemy Elder |
| `coach.cause.baron.ours` / `.theirs` | Baron pris / Baron adverse | Baron taken / Enemy Baron |
| `coach.cause.soul.ours` / `.theirs` | Âme prise / Âme adverse | Soul taken / Enemy soul |
| `coach.cause.atakhan.ours` / `.theirs` | Atakhan pris / Atakhan adverse | Atakhan taken / Enemy Atakhan |
| `coach.cause.inhib.ours` / `.theirs` | Inhibiteur détruit / Inhibiteur perdu | Inhibitor destroyed / Inhibitor lost |
| `coach.cause.ace.ours` / `.theirs` | As / As adverse | Ace / Enemy ace |
| `coach.cause.fight.ours` / `.theirs` | Combat gagné / Combat perdu | Fight won / Fight lost |
| `coach.cause.dragon.ours` / `.theirs` | Dragon pris / Dragon adverse | Dragon taken / Enemy dragon |
| `coach.cause.herald.ours` / `.theirs` | Héraut pris / Héraut adverse | Herald taken / Enemy Herald |
| `coach.cause.grubs.ours` / `.theirs` | Larves prises / Larves adverses | Grubs taken / Enemy grubs |
| `coach.cause.turret.ours` / `.theirs` | Tourelle détruite / Tourelle perdue | Turret destroyed / Turret lost |
| `tray.coach.fn.pourcentage` | Pourcentage de victoire en direct | Live win percentage |
| `tray.coach.fn.surnombre` | Surnombre | Numbers advantage |

- [ ] **Step 1: Extend the failing tests:** add the 31 keys to `KEYS`; the « no order » and « fits » tests cover `coach.cause.*` too, with params extended by `p: 99, d: 99, before: 99, after: 99, us: 5, them: 0, s: 99, cause: <the longest cause of the language>`; `the spec's examples`: `translate("fr", "coach.msg.swingUp", { p: 62, d: 6, cause: "Baron pris" }) === "62 % ▲ 6 · Baron pris"`, `translate("fr", "coach.msg.death", { n: 3, before: 62, after: 55 }) === "Mort n° 3 · 62 → 55 %"`, `translate("fr", "coach.msg.outnumber", { us: 5, them: 3, s: 28 }) === "5 contre 3 pendant 28 s"`; `translate("fr", "coach.chip", { p: 99 })` fits `CHIP_MAX`; `COACH_PHRASES` has no duplicate and contains the four new phrases.
- [ ] **Step 2: Run** `npx vitest run core/tests/coachTexts.test.ts`. Expected: FAIL. **Step 3: Implement.** **Step 4: Run** it with `core/tests/i18n.test.ts core/tests/noFrenchLiterals.test.ts`, then the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(skills): add the win percentage texts and their spoken phrases`

## Lot B: the messages

### Task 3 [sonnet]: messages n° 2 and n° 3, and what happened

**Files:**
- Create: `app/core/coach/causes.ts`, `app/core/coach/msgWin.ts`
- Test: `app/core/tests/coachCauses.test.ts`, `app/core/tests/coachMsgWin.test.ts`

**Interfaces:**
- Consumes: `WinModel`, `percentOf` (T1); `goldModel`, `at`, `placeholderModel` (T1 fixture); `COACH_JP`, the T2 keys; `MessageDef`, `Pending`, `CoachContext`, `createEngine` (plan 21); `SOUL_POINT`; `t`.
- Produces:
```ts
// core/coach/causes.ts (the curve of T6 reads it too)
export type CauseKind = "elder" | "baron" | "soul" | "atakhan" | "inhib" | "ace" | "fight" | "dragon" | "herald" | "grubs" | "turret";
export const CAUSE_ORDER: readonly CauseKind[] = ["elder", "baron", "soul", "atakhan", "inhib", "ace", "fight", "dragon", "herald", "grubs", "turret"];
export const FIGHT_MIN_KILLS = 2;
export interface Cause { kind: CauseKind; ours: boolean }
export function causesOf(s: GameSnapshot, from: number, to: number): Cause[];  // events with from < at <= to; CAUSE_ORDER order; one per kind and side
export function causeText(c: Cause): string;                                    // t(`coach.cause.${kind}.${ours ? "ours" : "theirs"}`)
// core/coach/msgWin.ts
export const SWING_POINTS = 5; export const SWING_GAP_S = 60; export const SWING_VALID_S = 20; export const DEATH_VALID_S = 15;
export interface SwingState { ref: number | null; refAt: number; lastAt: number; n: number }  // ref: the percentage last told (or seen at start)
export interface DeathState { last: number | null }                                            // the percentage of the previous poll
export function swingMessage(model: WinModel): MessageDef<SwingState>;   // id 2
export function deathMessage(model: WinModel): MessageDef<DeathState>;   // id 3
```

Rules:
- **Causes**, seen from the active player's team: `BaronKill`, `AtakhanKill`, `HeraldKill`, `HordeKill` (grubs) and the Elder `DragonKill` by their `team`; an elemental `DragonKill` that is the `SOUL_POINT + 1`-th of its team in `s.events` is `soul`, any other is `dragon`; `InhibKilled` and `TurretKilled` with `side` the other team are ours, with `side` ours are theirs; `Ace` by `team`; `fight` when, among `ChampionKill`s of the window, enemy victims minus allied victims is `>= FIGHT_MIN_KILLS` (ours) or `<= −FIGHT_MIN_KILLS` (theirs). Events of unknown team count for nobody.
- **n° 2.** `pct = percentOf(model, snapshot)`. When `ref === null` (the first step, which the engine's priming makes the `start`): `ref = pct`, `refAt = time`, `lastAt = −Infinity`, nothing pends. When `|pct − ref| >= SWING_POINTS` and `time − lastAt >= SWING_GAP_S`: one pending, key `swing:<n + 1>`, `until = time + SWING_VALID_S`, `valid` while the percentage still differs from the old `ref` by `SWING_POINTS` or more on the same side; the line is built when it goes out: `d = |pct − oldRef|` at that moment, `cause = causesOf(snapshot, oldRefAt, time)[0]`; `coach.msg.swingUp` / `swingDown` with `{ p, d, cause: causeText(cause) }`, or the `…Bare` key when there is no cause; spoken `COACH_JP.swingUp` / `swingDown`. The state then becomes `{ ref: pct, refAt: time, lastAt: time, n: n + 1 }`.
- **n° 3.** A `ChampionKill` in `fresh` whose `victim === snapshot.me`, with `last !== null`: one pending, key `death:<players[me].deaths>`, `until = time + DEATH_VALID_S`, `valid: () => true`, line `coach.msg.death` with `{ n: deaths, before: last, after: pct }`, spoken `COACH_JP.death`. `last = pct` after every step. Without the percentage (function off, no model) nothing is said at all (spec, n° 3: *mon choix* of the spec's author).

- [ ] **Step 1: Write the failing tests.**
  - Causes: `a Baron of ours in the window` → `[{ kind: "baron", ours: true }]`; `an event at exactly from is outside`; `the fourth ORDER elemental is soul, not dragon`; `three kills on CHAOS and one back is no fight, four and one is fight ours`; `TurretKilled Turret_T2_… is turret ours, Turret_T1_… theirs`; `an Ace by CHAOS is ace theirs`; `the Elder comes before the Baron`; `a kill by a turret (killer null) on an ally counts as an allied victim`; `seen from CHAOS every ours flips`.
  - n° 2 with `placeholderModel()`: tick at 1500 on the fixture (58) primes `ref`; tick at 1540 whose events add a `BaronKill` by `Joueur2` at 1530 → `{ jp: "告。勝率上昇。", fr: "75 % ▲ 17 · Baron pris" }`; en `"75% ▲ 17 · Baron taken"`; at 1711 (buff gone, 60) → `"60 % ▼ 15"` (no event in the window: bare line).
  - n° 2 with `goldModel()` and `at()`: `jitter around the threshold`: 58 → 62 → 59 → 62 says nothing; `one line per move`: 58 → 64 gives `"64 % ▲ 6"`, then 66 nothing; `never two within 60 s`: told at 1000, `at(58, 1030)` nothing, `at(58, 1061)` gives `"58 % ▼ 6"`; `no longer true when it goes out`: the pending of 58 → 64 has `valid(ctx of at(60, …)) === false`.
  - Through `createEngine` (`defs: [swingMessage(M), deathMessage(M)]`): `joining at 25:00 after a Baron says nothing` (start at 1540 with the Baron in `snapshot.events`, then a tick at the same value); `the function off says nothing, and switching it on replays nothing` (`enabled: (f) => f !== "pourcentage"` for three ticks across a 17-point move, then on at the same value: `null`).
  - n° 3 with `placeholderModel()`: tick at 900 (58); tick at 901 where `Joueur1` (me) is dead with `deaths: 3`, a CHAOS player has one more kill, `fresh` holds `ChampionKill` victim 0 and a `TurretKilled` `Turret_T1_L_03_A` → `{ jp: "告。戦闘不能。", fr: "Mort n° 3 · 58 → 54 %" }`; en `"Death #3 · 58 → 54%"`; `an ally's death says nothing`; `the same death in a later tick (not fresh) says nothing`; `joining while dead says nothing` (primed); `no line holds "Joueur", a clock or the raw gold`.
- [ ] **Step 2: Run** both files. Expected: FAIL. **Step 3: Implement.** **Step 4: Run** both and the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(skills): say when the win percentage moves by five points and what it became at a death`

### Task 4 [sonnet]: message n° 4, numbers advantage

**Files:**
- Create: `app/core/coach/msgOutnumber.ts`
- Test: `app/core/tests/coachMsgOutnumber.test.ts`, `app/core/tests/coachEngine.test.ts`

**Interfaces:**
- Consumes: `MessageDef`, `CoachContext`, `createEngine`, `PRIORITY`, `LINE_MS`, `GAP_MS`, `objectivesMessage` (plan 21); `COACH_JP`, `coach.msg.outnumber` (T2); `deathMessage`, `swingMessage`, `placeholderModel` (T1, T3); `t`.
- Produces:
```ts
// core/coach/msgOutnumber.ts
export const OUTNUMBER_MIN = 2; export const OUTNUMBER_MIN_S = 10; export const OUTNUMBER_VALID_S = 5;
export interface Outnumber { us: number; them: number; seconds: number }
export function outnumber(s: GameSnapshot): Outnumber | null;
export const outnumberMessage: MessageDef<{ last: number }>;   // id 4; last: the id of the last kill looked at
// core/coach/messages.ts is NOT modified: PRIORITY stays the spec's table order, as ruled during plan 21
// (the spec is binding over plan 21's {4:1, 1:2, 3:3, 2:4, …}):
// { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8 }
```

Rules:
- `outnumber(s)`: `us` = allied players not `dead`, `them` = enemies not `dead`, `d = us − them`. `null` when `d < OUTNUMBER_MIN`, or a dead enemy has `respawnIn <= 0` (unknown). Otherwise sort the dead enemies' `respawnIn` ascending: the advantage lasts until the `(d − OUTNUMBER_MIN + 1)`-th of them is back, so `seconds = Math.floor(sorted[d − OUTNUMBER_MIN])`; `null` when `seconds < OUTNUMBER_MIN_S`. Allied respawns only widen the gap and are ignored. Only our advantage is told (spec: « ennemis morts, as »).
- n° 4: when `fresh` holds a `ChampionKill` whose victim is an enemy, or an `Ace` by our team, with an id above `state.last`, and `outnumber(snapshot)` is not null: one pending, key `outnumber:<that event's id>`, `until = time + OUTNUMBER_VALID_S`, `valid` while `outnumber` is not null; the line is built when it goes out, from the snapshot of that moment: `coach.msg.outnumber` with `{ us, them, s: seconds }`, spoken `COACH_JP.outnumber`.
- The priority order is the spec's table order and is not changed: an objective reminder (1) goes before a swing (2), a swing before a death (3), a death before the numbers advantage (4). N° 4 waits like any other line; when it is still true on the first tick after the previous line's `LINE_MS + GAP_MS` (4.5 s) and within `OUTNUMBER_VALID_S`, it goes out then, with the duration of that moment; otherwise it is dropped unsaid.

- [ ] **Step 1: Write the failing tests.**
  - `outnumber`: enemies 5 and 6 dead with `respawnIn` 28.4 and 35 → `{ us: 5, them: 3, seconds: 28 }`; one enemy dead → `null`; all five dead with 20, 25, 30, 35, 40 → `{ us: 5, them: 0, seconds: 35 }`; 5 v 3 with an ally dead → `null`; a dead enemy with `respawnIn: 0` → `null`; timers 9 and 35 → `null`.
  - Message: a fresh kill of enemy 6 bringing 5 v 3 → `{ jp: "告。数的優位。", fr: "5 contre 3 pendant 28 s" }`, en `"5 vs 3 for 28 s"`; `the line reads the moment it goes out` (3 s later, `respawnIn` 25.4 → `"… pendant 25 s"`); `an enemy back before it goes out: not valid`; `a kill on an ally says nothing`; `joining with enemies already dead says nothing` (primed through `createEngine`); `a third enemy down is a new line` (`"5 contre 2 pendant …"`, new key); `no line holds "Joueur" or a clock (/\d:\d\d/)`.
  - Engine: `PRIORITY keeps the spec's order`: `expect(PRIORITY).toEqual({ 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8 })`; `an objective reminder of the same tick goes first, the outnumber follows while it still holds` (reminder and outnumber pending on the tick at game time t, `now` 0 → the reminder; tick at t + 5, `now` 5000, the advantage still on → `"5 contre 3 pendant …"` with the duration read at t + 5); `an outnumber over before its turn is never said` (same, but enemy 6 back at t + 5 → `null`); `a swing goes before a death of the same tick` (both pending on one tick → the swing line first, `"Mort n° …"` on the next free tick).
- [ ] **Step 2: Run** both files. Expected: FAIL. **Step 3: Implement** `msgOutnumber.ts` only. **Step 4: Run** both and the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(skills): tell a numbers advantage while it lasts`

## Lot C: the chip and the curve

### Task 5 [sonnet]: the chip, its trend, and the coach keeping the last value

**Files:**
- Create: `app/core/coach/chip.ts`
- Modify: `app/electron/coachWiring.ts` (`makeCoach`: the last chip value; `feedChip`)
- Test: `app/core/tests/coachChip.test.ts`, `app/electron/tests/coachWiring.test.ts`, `app/ui/tests/coachView.test.ts`

**Interfaces:**
- Consumes: `WinModel`, `percentOf` (T1); `coach.chip` (T2); `CoachEvent`; `ChipView`; `Coach`, `makeCoach`, `effective`.
- Produces:
```ts
// core/coach/chip.ts
export const TREND_WINDOW_S = 60; export const TREND_POINTS = 2; export const CHIP_HISTORY_S = 120;
export interface ChipState { samples: ReadonlyArray<{ at: number; pct: number }>; shown: ChipView | null }
export const CHIP_START: ChipState;   // { samples: [], shown: null }
export function stepChip(s: ChipState, e: CoachEvent, model: WinModel): { state: ChipState; chip?: ChipView | null }; // no `chip` key: unchanged
// electron/coachWiring.ts
export function feedChip(coach: Pick<Coach, "subscribe" | "chip">, model: WinModel, log?: (line: string) => void): () => void;  // unsubscribe
```

Rules:
- `start`: samples `[{ at: time, pct }]`, chip `{ text: t("coach.chip", { p: pct }), trend: "flat" }` (also when resumed: the current value shows at once).
- `tick`: add the sample; the reference is the latest sample with `at <= time − TREND_WINDOW_S`, or the first one when the game was joined less than 60 s ago; `Δ = pct − ref.pct`: `up` when `Δ >= TREND_POINTS`, `down` when `Δ <= −TREND_POINTS`, else `flat`. Samples older than `time − CHIP_HISTORY_S` are dropped, the reference kept. A chip goes out only when its text or trend differs from `shown`.
- `end`: `{ state: CHIP_START, chip: null }`.
- `makeCoach.chip(v)` now keeps `v` as the last value while a game is live (shown or not); `settingsChanged()` sends that value when `effective(settings, "pourcentage")`, else `chip(null)`, so turning the level on shows the value at once and turning it off removes it at once; `end` forgets it. `feedChip` steps `stepChip` on each event and calls `coach.chip` for each change; a throw is caught, logged once as `chip-error`, and the chip is cleared.
- `coach.html` and `placement.ts` are **not** modified.

- [ ] **Step 1: Write the failing tests.**
  - Chip (`placeholderModel()`, fr): `start on the fixture at 1130` → `chip: { text: "58 %", trend: "flat" }`; en `"58%"`; `the same value again changes nothing` (`"chip" in r === false`); `a Baron at 1530`: samples at 1480 (58) and 1540 (75) → `{ text: "75 %", trend: "up" }`; at 1711 (60) → `{ text: "60 %", trend: "down" }`; 60 s later at the same value → `flat`; `a one-point jitter keeps the trend flat`; `end gives null and CHIP_START`; `history never holds more than 120 s plus the reference`.
  - Wiring (the existing fakes of `coachWiring.test.ts`): `turning the personal level on mid-game shows the last value at once` (chip given while off → window got only `null`; `set({ personnel: true })`, `settingsChanged()` → `win.chip` last called with that value); `turning it off mid-game clears the chip at once`; `a second game never shows the first game's value`; `feedChip calls coach.chip once per change`; `a model that throws: logged once as chip-error, the chip cleared, the coach's lines still go out`.
  - UI: `the chip keeps plan 21's slot`: `ui/coach.html` still contains `--fps-gap: 28vw`, `width: 15.6vw; height: 31vh` and `white-space: nowrap`; `showChip(root, { text: "99 %", trend: "up" })` sets `#pastille` text `"99 % ▲"` as one text node.
- [ ] **Step 2: Run** the three files. Expected: FAIL. **Step 3: Implement.** **Step 4: Run** them and the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): show the live win percentage in the coach's chip with its trend`

### Task 6 [sonnet]: the curve and its three tipping points

**Files:**
- Create: `app/core/coach/curve.ts`
- Test: `app/core/tests/coachCurve.test.ts`

**Interfaces:**
- Consumes: `WinModel`, `percentOf` (T1); `Cause`, `causesOf` (T3); `CoachEvent`; `goldModel`, `at`, `placeholderModel`.
- Produces (what plan 24's window draws):
```ts
export const TIPS = 3; export const TIP_MIN_GAP_MIN = 2;
export interface CurvePoint { minute: number; pct: number }
export interface Tip { minute: number; from: number; to: number; causes: Cause[] }
export interface Curve { points: CurvePoint[]; tips: Tip[]; result: "Win" | "Lose" | null; joinedAt: number }  // joinedAt: first minute seen
export interface CurveState { points: CurvePoint[] }
export const CURVE_START: CurveState;
export function stepCurve(s: CurveState, e: CoachEvent, model: WinModel): { state: CurveState; done?: Curve };
export function tipsOf(points: readonly CurvePoint[], last: GameSnapshot): Tip[];
```

Rules:
- `start`: `points = [{ minute: Math.floor(time / 60), pct }]`. `tick`: a point when `Math.floor(time / 60)` is above the last point's minute (one per minute, the first poll of that minute). `end`: a point for `last` when its minute is new, then `done = { points, tips: tipsOf(points, last), result, joinedAt: points[0].minute }` and the state is reset. An `end` with no point gives no `done`. Minutes not seen (before the Sage joined, during a loss) get no point: nothing is invented.
- `tipsOf`: for each `i >= 1`, `Δ = points[i].pct − points[i − 1].pct`; candidates with `|Δ| >= 1`, sorted by `|Δ|` descending then minute ascending; taken greedily while their minute is at least `TIP_MIN_GAP_MIN` away from every tip already taken, up to `TIPS`; returned by minute; `causes = causesOf(last, points[i − 1].minute × 60, points[i].minute × 60)`.
- The curve is memory only (no file): plan 24 decides what is kept.

- [ ] **Step 1: Write the failing tests:** `one point per minute` (ticks every 20 s from 0:00 to 30:00 → 31 points, minutes 0..30); `the same function as the chip` (the fixture at 18:50 gives the point `{ minute: 18, pct: 58 }` with `placeholderModel()`, equal to `percentOf`); with `goldModel()`: `the three largest moves, by minute` (moves of +12 at 8, −20 at 15, +9 at 22, +4 at 27 → tips at 8, 15, 22); `two adjacent big moves keep the larger` (+15 at 10, +14 at 11, +5 at 20 → 10 and 20); `a Baron at 24:30 makes the tip of minute 25 hold { kind: "baron", ours: true }`; `joined at 17:00` → `joinedAt === 17`, no point before 17; `a loss of five minutes invents nothing` (points 20 then 25); `the result is the game's` (`Win`, `Lose`, `null` for a lost connection); `an end without start gives nothing`; `two games are independent`.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run** it and the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(skills): keep the win percentage curve of a game and its three tipping points`

## Lot D: settings and wiring

### Task 7 [opus]: list the two functions, one withdrawal point, voice words

**Files:**
- Modify: `app/core/coach/settings.ts`, `app/electron/coachWiring.ts` (`coachMenuItem`), `app/core/menu.ts` (`COACH_WORDS`), `app/core/orchestrator.ts` (`CoachSwitches.listed`, the coach page, `coachSwitch`)
- Test: `app/core/tests/coachSettings.test.ts`, `app/electron/tests/coachWiring.test.ts`, `app/core/tests/menuCoach.test.ts`, `app/core/tests/orchestratorCoachMenu.test.ts`

**Interfaces:**
- Consumes: T2's tray labels; plan 21's settings, menu and orchestrator coach page.
- Produces:
```ts
// core/coach/settings.ts
export const COACH_AVAILABLE = ["objectifs", "duel", "objets", "bilans", "pourcentage", "surnombre"] as const satisfies readonly CoachFunction[];
/** The one place to withdraw a function the day Riot forbids it or the other League helpers drop it: off everywhere, listed nowhere. */
export const WITHDRAWN: ReadonlySet<CoachFunction> = new Set<CoachFunction>();
export function effective(c: CoachSettings, f: CoachFunction, withdrawn?: ReadonlySet<CoachFunction>): boolean;  // also false when withdrawn (default WITHDRAWN)
export function listedFunctions(c: CoachSettings, o: { modelReady: boolean; withdrawn?: ReadonlySet<CoachFunction> }): CoachAvailable[];
// electron/coachWiring.ts
export function coachMenuItem(now: CoachSettings, act: { … unchanged … }, listed?: readonly CoachAvailable[]): MenuItemConstructorOptions; // absent: the « courant » functions only
// core/orchestrator.ts
interface CoachSwitches { /* … */ listed?(): readonly CoachAvailable[] }   // absent: the « courant » functions only, as in plan 21
```

Rules:
- `listedFunctions`: the « courant » functions of `COACH_AVAILABLE`; the « personnel » ones only while `c.personnel`; `pourcentage` only when `o.modelReady`; nothing in `withdrawn`. Order: `COACH_AVAILABLE`'s.
- Tray: « Activé », separator, the listed « courant » functions (disabled while the coach is off), separator, the personal checkbox, then the listed « personnel » functions (disabled while the coach is off), then « Position ». Ring page: `coachActif`, the listed « courant » keys, `coachPersonnel`, the listed « personnel » keys, `retour`; kanji `pourcentage: "勝率"`, `surnombre: "数的"`.
- `coachSwitch` refuses a `coach:<f>` key whose function is not in `listed()` (nothing saved, no answer), so a word heard for a hidden function writes nothing.
- Voice words on the coach page, added to `COACH_WORDS`: `["coach:pourcentage", /\b(?:pourcentage|percentage)\b/]`, `["coach:surnombre", /\b(?:surnombre|outnumber(?:ed)?|advantage)\b/]`.

- [ ] **Step 1: Write the failing tests** (and update the three plan 21 assertions that said « no pourcentage »).
  - Settings: `COACH_AVAILABLE` ends with `"pourcentage", "surnombre"`; `effective(on({ personnel: true }), "pourcentage", new Set(["pourcentage"])) === false`; `listedFunctions`: personal off → `["objectifs", "duel", "objets", "bilans"]`; on and `modelReady` → all six; on and not ready → five, no `"pourcentage"`; `withdrawn: new Set(["surnombre"])` → no `"surnombre"`.
  - Tray (`coachMenuItem` with `listedFunctions(…)`): personal off → no `pourcentage` / `surnombre` item (replaces plan 21's « only COACH_AVAILABLE functions are listed »); personal on → the labels « Pourcentage de victoire en direct » and « Surnombre » come right after « Usage personnel (zone grise) »; coach off → both disabled.
  - Ring page (`orchestratorCoachMenu.test.ts`): personal on, `listed` of six → node keys `["coachActif", "coach:objectifs", "coach:duel", "coach:objets", "coach:bilans", "coachPersonnel", "coach:pourcentage", "coach:surnombre", "retour"]`; no `listed` → plan 21's list; `coach:pourcentage` while not listed → `setFunction` never called (the existing « a key outside the list is never written » test keeps passing, now through `listed`).
  - Voice (`menuCoach.test.ts`): `coachPageSpoken("désactive le pourcentage")` → `{ key: "coach:pourcentage", on: false }`; `"active le surnombre"` → `{ key: "coach:surnombre", on: true }`; `"pourcentage"` leaves the « not a coach switch » list, `"plan"` stays in it.
- [ ] **Step 2: Run** the four files. Expected: FAIL. **Step 3: Implement** (`graphify explain "effective"`, `graphify explain "coachMenuItem"`, `graphify explain "coachSwitch"` first). **Step 4: Run** them and the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(orchestrator): list the win percentage and numbers advantage switches under the personal level`

### Task 8 [opus]: wiring and e2e

**Files:**
- Modify: `app/electron/coachWiring.ts` (`recordCurve`), `app/electron/main.ts` (model, defs, chip, curve, menus, fake hook), `app/e2e/coach.test.ts`
- Test: `app/electron/tests/coachWiring.test.ts`, `app/e2e/coach.test.ts`

**Interfaces:**
- Consumes: `loadWinModel`, `usableModel`, `WIN_WEIGHTS` (T1); `swingMessage`, `deathMessage` (T3); `outnumberMessage` (T4); `feedChip` (T5); `stepCurve`, `Curve` (T6); `listedFunctions` (T7).
- Produces:
```ts
// electron/coachWiring.ts
export function recordCurve(coach: Pick<Coach, "subscribe">, model: WinModel, on: () => boolean, log?: (line: string) => void): { last(): Curve | null; dispose(): void };
export function coachDefs(model: WinModel | null): MessageDef<any>[];   // the engine's defs: messages 2 and 3 only with a model
// main.ts, fake mode only: globalThis.__sageCoach gains curve(): Curve | null
```

Decisions:
- `main.ts`: `const winModel = usableModel(loadWinModel(WIN_WEIGHTS), { allowPlaceholder: FAKE })`; when it is `null` outside fake mode, `coachLog("model-refused")` once. Engine defs: `coachDefs(winModel)` = plan 21's five (`objectivesMessage`, `itemMessage`, `checkMessage`, `duelMessage`, `threatMessage`), `outnumberMessage`, then `swingMessage(winModel)` and `deathMessage(winModel)` only when `winModel` exists. With a coach and a model: `feedChip(coach, winModel, coachLog)` and `curve = recordCurve(coach, winModel, () => effective(coachNow, "apresPartie"), coachLog)`. Tray: `coachMenuItem(coachNow, act, listedFunctions(coachNow, { modelReady: winModel !== null }))`; ring: `switches.listed` returns the same. `__sageCoach.curve = () => curve?.last() ?? null`. Quit disposes the curve.
- `recordCurve` steps `stepCurve` on every event; at `done` it keeps the curve only when `on()` (otherwise `last()` is `null`); one curve, the last game's, in memory only; a throw is logged once as `curve-error` and that game's curve is dropped.

- [ ] **Step 1: Write the failing wiring tests:** `no model: no message 2 or 3` (`coachDefs(null).map((d) => d.id)` equals `[1, 5, 8, 6, 7, 4]`; with `placeholderModel()` it ends with `2, 3`); `the real app refuses the placeholder` (`coachDefs(usableModel(loadWinModel(WIN_WEIGHTS), { allowPlaceholder: false }))` has no id 2 or 3 while `WIN_WEIGHTS` is the placeholder); `recordCurve keeps the last game's curve` (start, ticks, end Win → `last().result === "Win"`; a second game replaces it); `off at the end: no curve kept`; `a throwing model: curve-error logged once, last() null, the next game recorded`.
- [ ] **Step 2: Run** `npx vitest run electron/tests/coachWiring.test.ts`. Expected: FAIL. **Step 3: Implement** `recordCurve`, then the `main.ts` wiring. **Step 4: Run** it and the full suite. Expected: PASS.
- [ ] **Step 5: Extend `app/e2e/coach.test.ts`** (fake mode accepts the placeholder; `game()` gains an optional extra-samples argument):
  - `the chip shows the live percentage with the personal level on`: settings `coach: { actif: true, personnel: true, personnelAverti: true }`, game at 18:50 → the `coach.html` page's `#pastille` is visible with text `"58 %"`; at 19:01 still `"58 %"`; a screenshot of the coach page to `.superpowers/sdd/2026-11-20-plan-22-coach-lol-pourcentage/shots/chip.png`.
  - `no chip with the personal level off`: plan 21's Baron test keeps `#pastille` hidden (unchanged, it must stay green).
  - `the curve of a won game`: a third sample at 20:01 whose events end with `{ EventID: 9, EventName: "GameEnd", EventTime: 1201, Result: "Win" }` → `__sageCoach.curve()` deep equals `{ points: [{ minute: 18, pct: 58 }, { minute: 19, pct: 58 }, { minute: 20, pct: 58 }], tips: [], result: "Win", joinedAt: 18 }`.
  - Every test ends with `hidden(app)`: no window visible or focused.
- [ ] **Step 6: Run** `cd app && npm run build && RUN_E2E=1 npx vitest run e2e/coach.test.ts e2e/smoke.test.ts`. Expected: PASS, no window on screen.
- [ ] **Step 7: Commit** `feat(electron): wire the win model, its chip, its messages and the curve into the coach`

## Lot E: training (maintainer only, never run by the app)

### Task 9 [opus]: match data, stripped and replayed as snapshots

**Files:**
- Create: `app/core/coach/matchData.ts`, `app/core/tests/coachMatchFixture.ts`
- Test: `app/core/tests/coachMatchData.test.ts`

**Interfaces:**
- Consumes: `GameSnapshot`, `LiveEvent`, `Team`, `DragonKind` (plan 21); `winFeatures` (T1); `snapshot`, `objectiveState`.
- Produces:
```ts
// core/coach/matchData.ts
export const QUEUE_SOLO = 420; export const RIFT_MAP = 11; export const MIN_DURATION_S = 300; export const FRAMES_MAX = 200; export const AGREE = 0.10;
export type StoredEvent = { at: number } & (                     // at: game seconds; players are indexes 0..9
  | { kind: "kill"; killer: number | null; victim: number }
  | { kind: "tower" | "inhib"; side: Team; lane: "L" | "C" | "R" }  // side: the team that lost it
  | { kind: "dragon"; dragon: DragonKind; team: Team }
  | { kind: "baron" | "herald" | "horde" | "atakhan"; team: Team }
  | { kind: "buy" | "sell" | "destroy"; player: number; item: number }
  | { kind: "undo"; player: number; before: number; after: number });
export interface StoredMatch { v: 1; id: string; patch: string; winner: Team; champions: string[]; teams: Team[];
  finalItems: number[][]; frames: Array<{ at: number; levels: number[] }>; events: StoredEvent[] }
export function storedMatch(match: unknown, timeline: unknown): StoredMatch | null;   // never throws; keeps no identity
export function snapshotsOf(m: StoredMatch, prices: ReadonlyMap<number, number>): Array<{ snapshot: GameSnapshot; win: boolean }>;
export function inventoryAgrees(m: StoredMatch, prices: ReadonlyMap<number, number>): boolean;
// core/tests/coachMatchFixture.ts (tests only)
export function rawMatch(over?: Record<string, unknown>): any;     // match-v5 shape, with puuid "SECRET-PUUID-n", riotIdGameName "Joueurn"
export function rawTimeline(over?: Record<string, unknown>): any;  // timeline shape: frames at 0, 60 000 … 600 000 ms
```

Raw fields read (match-v5): `metadata.matchId` (`/^[A-Z0-9]{2,6}_\d{1,15}$/`), `info.{gameVersion, gameDuration, queueId, mapId, gameEndedInEarlySurrender, participants[].{participantId, teamId, championName, win, item0..item6}}`; timeline: `info.frames[].{timestamp, participantFrames["1".."10"].level, events[].{type, timestamp, killerId, victimId, teamId, buildingType, laneType, monsterType, monsterSubType, killerTeamId, participantId, itemId, beforeId, afterId}}`. **Nothing else is read**: no `puuid`, `riotIdGameName`, `riotIdTagline`, `summonerName`, `summonerId`, rank, spells, runes, positions (`position` of frames is never read).

Rules:
- Refused (`null`): `queueId !== 420`, `mapId !== 11`, `gameDuration < 300`, `gameEndedInEarlySurrender === true`, anything but ten participants with ids 1..10 once each and five per `teamId` 100 / 200, `win` not the same within a team or the same for both, a number of the wrong type, more than `FRAMES_MAX` frames. `championName` outside `/^[A-Za-z0-9]{1,30}$/` becomes `"Unknown"`. Unknown event types are skipped.
- Mapping (each « to confirm » in T14 on the fetched games): `teamId` 100 → ORDER, 200 → CHAOS; `BUILDING_KILL.teamId` is the team that **owned** the building; `laneType` `TOP_LANE` → `L`, `MID_LANE` → `C`, `BOT_LANE` → `R`; `ELITE_MONSTER_KILL` `DRAGON` + `FIRE_DRAGON`… `CHEMTECH_DRAGON`, `ELDER_DRAGON` → `DragonKind`, `BARON_NASHOR` → `baron`, `RIFTHERALD` → `herald`, `HORDE` → `horde`, `ATAKHAN` → `atakhan`, team from `killerTeamId`; `killerId` 0 (a turret or a minion) → `killer: null`; `ITEM_UNDO`: `before` removed when not 0, `after` added when not 0. `patch` = the first two parts of `gameVersion`.
- `snapshotsOf`: one snapshot per frame from 1:00, `time = timestamp / 1000`, `me` = the first ORDER player, `opponent: null`, `gold: 0`; each player has `champion`, `team`, the frame's `level`, `kills` / `deaths` from the kills up to `time`, `items` from replaying buys, sells, destroys and undos up to `time` with `price = prices.get(id) ?? 0` and `count` per id, `itemValue` as in `liveData.ts` (Σ price × count); `championName`, `riotId`, `position` `null`; `bot`, `dead` false; other numbers 0. `events` are the stored events up to `time` turned into `LiveEvent`s with ids in order: `ChampionKill`, `TurretKilled`, `InhibKilled`, `DragonKill` (`stolen: false`), `BaronKill`, `HeraldKill`, `HordeKill`, `AtakhanKill`. `win = winner === "ORDER"`. **The live path and the training path meet at `GameSnapshot`, then share `winFeatures`.**
- `inventoryAgrees`: the replayed inventory value at the last frame is within `AGREE` (10 %) of the value of `finalItems` for at least nine players of ten; T11 drops matches that disagree and counts them.

- [ ] **Step 1: Write the failing tests.**
  - `no identity survives`: `JSON.stringify(storedMatch(rawMatch(), rawTimeline()))` contains neither `"SECRET-PUUID"` nor `"Joueur"` nor the keys `puuid`, `riotIdGameName`, `summonerName`.
  - `refusals`: `queueId: 450`, `mapId: 12`, `gameDuration: 200`, `gameEndedInEarlySurrender: true`, nine participants, six against four, a repeated `participantId`, both teams `win: true`, a frame `level: "9"`, 5000 frames → `null`; `null`, `[]`, `"x"` → `null`; never throws.
  - `a frame at 10:00 becomes a snapshot`: `time === 600`, ten players, levels from the frame, `kills` from the kills up to 600 (a kill at 601 not counted), the player who bought 1055 and two 2003 then destroyed one 2003 has `itemValue === 500` (prices `1055 → 450`, `2003 → 50`, `1036 → 350`); a `BUILDING_KILL` tower of `teamId` 200 gives `objectiveState(snapshot).turretsLost.CHAOS === 1`; a `FIRE_DRAGON` of `killerTeamId` 100 gives `dragons.ORDER === 1`; `win` follows the winner.
  - `undo`: buy 3078 then `ITEM_UNDO` before 3078 after 0 → `itemValue === 0`.
  - **Parity:** a stored match describing the plan 21 fixture's state at 10:00 (its ten champions, levels 9, kills 2,1,1,1,1 / 1,1,1,1,1, Doran's Blade and two potions for the first player, one 1036 for each other, a CHAOS top tower lost, an ORDER Fire dragon, a CHAOS grub) → `expect(winFeatures(snapshotsOf(m, prices)[9].snapshot)).toEqual(winFeatures(snapshot()))`.
  - `inventoryAgrees` is true for the fixture, false when `finalItems` holds an item never bought by three players.
- [ ] **Step 2: Run** `npx vitest run core/tests/coachMatchData.test.ts`. Expected: FAIL. **Step 3: Implement.** **Step 4: Run** it and the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(security): validate public match data, strip identities and replay it as game snapshots`

### Task 10 [sonnet]: the fit, the calibration and the weights module

**Files:**
- Create: `app/core/coach/winTrain.ts`
- Test: `app/core/tests/coachWinTrain.test.ts`

**Interfaces:**
- Consumes: `FEATURES`, `Feature`, `WinWeightsFile`, `Calibration`, `winFeatures`, `winProbability`, `loadWinModel` (T1).
- Produces:
```ts
export const L2 = 1; export const ITERS = 25; export const TOL = 1e-6; export const BINS = 10;
export const BUCKETS: ReadonlyArray<readonly [number, number | null]> = [[0, 600], [600, 1200], [1200, 1800], [1800, null]];
export const EARLY_S = 180; export const LATE_S = 1200;
export function hats(time: number, knots: readonly number[]): number[];                       // the knots' weights at `time`, summing to 1
export function designRow(x: readonly number[], time: number, knots: readonly number[]): Float64Array; // x[j] × hats[k] at index j × K + k
export function fitLogistic(rows: readonly Float64Array[], y: readonly (0 | 1)[], o?: { l2?: number; iters?: number; tol?: number }): Float64Array;
export function toWeights(theta: Float64Array, knots: readonly number[]): Record<Feature, number[]>;
export function calibrationOf(rows: ReadonlyArray<{ p: number; y: 0 | 1; time: number }>, games: number): Calibration;
export function heldOut(matchId: string): boolean;          // FNV-1a 32-bit of the id, % 5 === 0
export function weightsModule(f: WinWeightsFile): string;   // the text of core/coach/winWeights.ts
```

Rules:
- `hats` is the linear interpolation of T1's `weightAt` written as a basis: `Σ_k θ[j·K + k] × hats(t)[k] === weightAt(θ_j, knots, t)`, so a fitted `θ` is exactly the model's `rows`.
- `fitLogistic` maximises `Σ [y log σ(θ·r) + (1 − y) log(1 − σ(θ·r))] − (l2 / 2) |θ|²` from `θ = 0` by Newton steps: gradient `Σ (y − p) r − l2 θ`, Hessian `−Σ p (1 − p) r rᵀ − l2 I`, the step solved by a Cholesky factorisation written in the file; it stops after `iters` steps or when the largest change is under `tol`. No intercept (T1).
- `calibrationOf`: `logLoss = −mean(y ln p + (1 − y) ln(1 − p))`; `brier = mean((p − y)²)`; `ece = Σ_b (n_b / N) |mean p_b − mean y_b|` over `BINS` equal bins of `p`; `early` = mean `|p − 0.5|` for `time < EARLY_S`; `late` = share of rows with `time >= LATE_S` where `(p > 0.5) === (y === 1)`; one `Bucket` per `BUCKETS` range with its `n`, `ece` and `accuracy`.
- `weightsModule`: the header `// Generated by scripts/coach-train.ts on <trainedAt>; do not edit by hand. <games> ranked games, <platform>, <tier>, patch <patch>.`, then `export const WIN_WEIGHTS: unknown = <JSON, two-space indent>;` and a final newline.

- [ ] **Step 1: Write the failing tests:** `hats` (`[0, 600, 1200]` at 300 → `[0.5, 0.5, 0]`, at −1 → `[1, 0, 0]`, at 5000 → `[0, 0, 1]`, each sums to 1); `parity with the runtime formula`: for a seeded random `θ` (mulberry32, seed 7) and the fixture snapshot, `σ(θ · designRow(winFeatures(s), s.time, KNOTS))` equals `winProbability` of the model built from `toWeights(θ, KNOTS)` (toBeCloseTo 12, inside the clamp); `the fit recovers known weights`: 20 000 rows of 3 features on knots `[0, 1200]`, labels drawn from a known `θ`, `l2: 0.01` → every fitted value within 0.08 of the truth; `separable data stays finite` (`|θ| < 50` with `l2: 1`); `no row gives θ = 0`; `calibrationOf`: 100 rows at `p = 0.7` with 70 ones → `ece` 0; 100 rows at `0.9` with 50 ones → `ece` 0.4; rows `{ p: 0.8, y: 1 }`, `{ p: 0.6, y: 0 }` → `logLoss` 0.5697 (4 decimals), `brier` 0.2; `late` counts `p = 0.5` as wrong; buckets hold their `n`; `heldOut` is stable and keeps between 18 % and 22 % of `EUW1_1` … `EUW1_10000`; `weightsModule`'s JSON, cut from the text, goes through `loadWinModel` and gives back the same rows.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run** it and the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(skills): fit the win model and measure its calibration on held-out games`

### Task 11 [sonnet]: the maintainer scripts

**Files:**
- Create: `app/scripts/coach/riotFetch.ts`, `app/scripts/coach-matches.ts`, `app/scripts/coach-train.ts`
- Modify: `app/package.json` (scripts `coach:matches`, `coach:train`, both `tsx scripts/…`)
- Test: `app/scripts/tests/coachRiotFetch.test.ts`, `app/core/tests/coachNoWebApi.test.ts`

**Interfaces:**
- Consumes: `storedMatch`, `snapshotsOf`, `inventoryAgrees`, `StoredMatch` (T9); `designRow`, `fitLogistic`, `toWeights`, `calibrationOf`, `heldOut`, `weightsModule` (T10); `shippable`, `winFeatures`, `FEATURES` (T1).
- Produces:
```ts
// scripts/coach/riotFetch.ts
export const PLATFORMS = { euw1: "europe", eun1: "europe", na1: "americas", kr: "asia" } as const;
export type Platform = keyof typeof PLATFORMS;
export const TIERS = ["IRON", "BRONZE", "SILVER", "GOLD", "PLATINUM", "EMERALD", "DIAMOND"] as const;
export const DIVISIONS = ["I", "II", "III", "IV"] as const;
export const LIMITS = [{ count: 20, ms: 1000 }, { count: 100, ms: 120_000 }] as const;  // a developer key's limits
export const KEY_SHAPE = /^RGAPI-[0-9a-f-]{36}$/;
export class KeyRefused extends Error {}
export interface Http { get(url: string, headers: Record<string, string>): Promise<{ status: number; body: string; retryAfter: number | null }> }
export function createLimiter(o: { now(): number; sleep(ms: number): Promise<void> }, limits?: ReadonlyArray<{ count: number; ms: number }>): { wait(): Promise<void> };
export function riotUrls(p: Platform): { entries(tier: string, division: string, page: number): string; ids(puuid: string, start: number): string; match(id: string): string; timeline(id: string): string };
export function createRiot(o: { key: string; http: Http; limiter: { wait(): Promise<void> }; sleep(ms: number): Promise<void>; log(line: string): void }): { json(url: string): Promise<unknown | null> };
```

Decisions:
- URLs: `https://<platform>.api.riotgames.com/lol/league/v4/entries/RANKED_SOLO_5x5/<tier>/<division>?page=<n>`; `https://<region>.api.riotgames.com/lol/match/v5/matches/by-puuid/<puuid>/ids?queue=420&type=ranked&start=<n>&count=100` (PUUID percent-encoded); `…/lol/match/v5/matches/<id>` and `…/<id>/timeline`. The key goes only in the `X-Riot-Token` header. A 429 sleeps `retryAfter` seconds (10 when absent) and retries, at most 3 times, then `null`; 401 / 403 throw `KeyRefused`; 404 and other errors give `null`. `log` receives a status and a count only (`"429 wait 10s"`, `"404 skip"`), never a URL, a PUUID or the key.
- `coach-matches.ts`: `RIOT_API_KEY` from the environment, refused unless it matches `KEY_SHAPE`; options `--platform euw1 --tier EMERALD --games 2000` (defaults; region and tier are the builder's choice in the spec, **my call: EUW, Emerald I–IV**, written in the weights file's `meta`). It walks the divisions' league pages, keeps PUUIDs in memory only, dedups match ids, keeps only the most frequent patch's games, writes each `storedMatch` (never the raw answer) as `data/coach/matchs/<id>.json.gz` (`0o600`, directory `0o700`), skips ids already there, saves Data Dragon's `item.json` prices (`gold.total`) of that patch as `data/coach/matchs/items-<patch>.json`, and a `manifest.json` (`platform`, `tier`, `patch`, `count`, `fetchedAt`). A Ctrl-C keeps what is written. About 2 calls per game: 2000 games take about 90 minutes at the developer key's limits.
- `coach-train.ts`: reads that folder, drops matches where `inventoryAgrees` is false (counted), one row per snapshot of `snapshotsOf`, held-out by `heldOut(id)`, fits with `L2` and `ITERS`, prints the `Calibration` as a table, and **writes `core/coach/winWeights.ts` only when `shippable`** (`placeholder: false`, `meta` from the manifest, `trainedAt` now); otherwise it writes nothing and exits 1.

- [ ] **Step 1: Write the failing tests.**
  - `coachRiotFetch.test.ts` (fake `Http`, fake clock): `the limiter never lets 21 calls through in one second, nor 101 in two minutes`; `the key travels only in X-Riot-Token` (no recorded URL contains it); `nothing logged holds the key, a PUUID or a URL` (a PUUID `"SECRET-PUUID"` in an `ids` URL); `a 429 waits Retry-After then retries, three times at most`; `401 throws KeyRefused`; `404 gives null`; `riotUrls("euw1")` uses `euw1.api.riotgames.com` for entries and `europe.api.riotgames.com` for matches; `a malformed key is refused` (`KEY_SHAPE`).
  - `coachNoWebApi.test.ts`: scanning `app/{brain,core,electron,ui}/**/*.{ts,cts}` outside `tests/` finds none of `api.riotgames.com`, `X-Riot-Token`, `RIOT_API_KEY`; `git check-ignore -q data/coach/matchs/x.json.gz` (from the repo root) exits 0.
- [ ] **Step 2: Run** both files. Expected: FAIL. **Step 3: Implement** the three scripts. **Step 4: Run** both, `npx tsx scripts/coach-train.ts --help` (prints its options, reads nothing), then the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(skills): add the maintainer scripts that fetch public ranked games and train the win model`

## Lot F: documents and closing

### Task 12 [haiku]: documents

**Files:**
- Modify: `docs/PRIVACY.md`, `docs/PRIVACY.fr.md`, `README.md`, `README.fr.md`, `docs/ameliorations.md`

- [ ] **Step 1: PRIVACY (en and fr, same content)**, in the « League of Legends coach » subsection: the live win percentage and the curve are computed on the Mac by a small model shipped with the Sage, from the same local API; the app downloads no game and trains nothing; the model was trained by the maintainer, outside the app, on public ranked games from Riot's match API, and its file holds numbers only, no player; the curve stays in memory. The §3 table is unchanged (nothing sent).
- [ ] **Step 2: README (en and fr)**, in the coach subsection: the personal-use level (off, warning) now brings the chip under the game clock, « 62 % ▲ 6 · Baron pris », « Mort n° 3 · 62 → 55 % », « 5 contre 3 pendant 28 s »; each has its switch; maintainers retrain with `npm run coach:matches` then `npm run coach:train` (a developer key in `RIOT_API_KEY`, never in a file).
- [ ] **Step 3: `docs/ameliorations.md`**, a section « Coach League (plan 22, à reprendre) » with unchecked lines: le pourcentage reste caché dans l'app tant que les poids sont provisoires (T14) ; le premier pourcentage de l'écran de chargement attend le plan 23 ; la courbe n'a pas les minutes d'avant l'arrivée du Sage dans la partie ; le message n° 4 ne dit que l'avantage, jamais « 3 contre 5 » ; le modèle est entraîné sur une seule région et une seule tranche de rang (EUW, Émeraude) ; la valeur des objets des parties d'entraînement est reconstruite depuis les achats : à comparer à un enregistrement réel ; chaque « à confirmer » de la T9 jusqu'à la T14.
- [ ] **Step 4: Run** `cd app && npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `docs(skills): document the coach win percentage, its model and its limits`

### Task 13 [opus]: final review of the branch

- [ ] **Step 1: Read the whole diff of `feat/coach-lol` against `main`** with the spec open, and check, with file and line for each finding: the five Review Focus lines each have a passing test; the placeholder can reach the screen only with `SAGE_FAKE=1`; `WITHDRAWN` really removes a function from `effective`, the tray, the ring page and the voice; no feature, message or script field touches enemy spells, ultimates, positions or a player's rank; no order in any new text; `coach.html` and `placement.ts` unchanged; no runtime source names Riot's web API; the scripts never write a PUUID, a name or the key; `orchestrator.ts` gained only what T7 lists.
- [ ] **Step 2: Re-read the four rule sources named in the spec's « Contraintes »** (Riot general policies, the League docs' Game Integrity section, Riot Support's memory-access article, Overwolf's League compliance guide) for a live win-probability display and its messages; a source that cannot be reached is reported to the user, not assumed. Anything forbidden goes into `WITHDRAWN` and is reported.
- [ ] **Step 3: Fix what is found**, one commit per fix (`fix(<scope>): …`), each with its test.
- [ ] **Step 4: Run** `cd app && npm test && npm run typecheck && npm run build && RUN_E2E=1 npx vitest run e2e/coach.test.ts`. Expected: PASS.
- [ ] **Step 5: After the merge:** `cd app && npm run package`, reinstall, `graphify update .`. The branch stays for T14 only if T14 has not run; otherwise delete it.

### Task 14 [opus]: train, calibrate and ship the weights (human gate)

Runs once the user has a Riot developer key (developer.riotgames.com, free, valid 24 hours) and about two hours. Real recordings of plan 21 are **not** needed to train; they are used in Step 6 when they exist.

**Files:**
- Modify: `app/core/coach/winWeights.ts` (generated), only the lines marked « to confirm » of `app/core/coach/matchData.ts`, `docs/ameliorations.md`, this plan (a « Calibration » section appended)
- Test: the existing suite (T1's « properties that survive training » run on the trained file)

- [ ] **Step 1: Key.** The user exports `RIOT_API_KEY` in the terminal session only; it is never written to a file, a commit or a log.
- [ ] **Step 2: Fetch.** `cd app && npm run coach:matches -- --platform euw1 --tier EMERALD --games 2000`. Report the count kept and dropped.
- [ ] **Step 3: Settle T9's « to confirm » on the fetched games**, each with its test changed together: `teamId` 100 is ORDER (the team that lost fewer towers wins most often); `BUILDING_KILL.teamId` is the owner; the `laneType` letters; the `ITEM_UNDO` reading; `inventoryAgrees` holds for at least 95 % of the games; every `championName` is a key of `CHAMPIONS` (list the missing ones and add them through `scripts/coach-champions.ts`).
- [ ] **Step 4: Train.** `npm run coach:train`. If the model is not shippable: report the table to the user and commit nothing; at most two retries changing only `KNOTS` or `L2` (documented here), then stop and report.
- [ ] **Step 5: Ship.** The generated `winWeights.ts` has `placeholder: false`, its `meta` and its `calibration`. Run the full suite (T1's property tests now run on it) and the e2e. Append a « Calibration » section at the end of this plan with the printed table, the region, the tier, the patch and the number of held-out games (spec: « l'écrit dans le bilan du projet »), tick the matching lines of `docs/ameliorations.md`.
- [ ] **Step 6: Live parity, when plan 21's recordings exist** (`core/tests/fixtures/coach/*.jsonl.gz`): replay each through `parseLive` and `winProbability`; check every value lies in `[0.01, 0.99]`, the first one of each game in `[0.40, 0.60]`, and no jump over 25 points between two samples 10 s apart without a `BaronKill`, `DragonKill` Elder, `InhibKilled` or `Ace` between them; a recording that fails is reported with its time, not « fixed » by editing weights.
- [ ] **Step 7: Commit** `feat(skills): ship the win model trained on public ranked games`, then `cd app && npm run package`, reinstall, `graphify update .`, delete the branch.

---

## Rulings on points the spec leaves open

- **Model type:** a logistic regression whose seventeen weights vary linearly in game time between five knots (0, 10, 20, 30, 40 min), with no intercept. It is tiny (85 numbers), runs without network, is fitted by a Newton solve written in the repo, and gives the two teams percentages that sum to 100.
- **The features** are the spec's scoreboard list read from `GameSnapshot`, plus three my-call additions it does not name: Baron and Elder buffs still running (derived from the event times), and Atakhan.
- **Item value, not gold:** the Live API gives no enemy gold, so the model reads `itemValue` like message n° 6; training rebuilds it from the timeline's purchase events with Data Dragon's prices, and `inventoryAgrees` drops games where that reconstruction fails.
- **The placeholder is invisible to the user.** The spec says a badly calibrated model is not shipped; placeholder weights are therefore refused outside fake mode, and « pourcentage » is not listed until T14 ships real weights. Message n° 4 needs no model and works at once.
- **`SHIP` thresholds** (300 held-out games, log loss under 0.693, ECE ≤ 0.03 overall and ≤ 0.05 per ten-minute bucket of at least 200 rows, mean distance to 50 % under 3:00 ≤ 0.06, accuracy from 20:00 ≥ 0.70) turn the spec's « proche de 50 % en début de partie, fiable surtout après 20 minutes » and « un modèle mal calibré n'est pas livré » into numbers.
- **Training set:** EUW, Emerald I to IV, solo queue, 2000 games of one patch, one held out in five; written in the weights file's `meta`.
- **Refresh:** the percentage is computed at each poll (1 s); the chip changes only when its text or its trend does. The trend compares with the value of 60 s earlier, 2 points or more.
- **Message n° 2** compares with the last value told (or seen on joining), at most one line per 60 s, and names the weightiest thing that happened since (Elder, Baron, soul, Atakhan, inhibitor, ace, fight, dragon, Herald, grubs, turret).
- **Message n° 3** is said at every death while the percentage is on, even when the value hardly moves.
- **Message n° 4** tells only our advantage of at least two players for at least 10 s; its duration is the time until enough enemies are back to end it. It takes its turn in the spec's priority order (`PRIORITY` unchanged, 1 to 8, per the plan 21 ruling) and is dropped if it ends before its turn.
- **The two personal functions are listed only while the personal level is on**, after its switch, in the tray and the ring menu; the ring page stays as short as in plan 21 otherwise.
- **The curve** is a « courant » function (`apresPartie`), as the spec's table says; it keeps one point per minute seen and invents none; its three tipping points are the largest one-minute moves at least two minutes apart. It stays in memory for plan 24.
