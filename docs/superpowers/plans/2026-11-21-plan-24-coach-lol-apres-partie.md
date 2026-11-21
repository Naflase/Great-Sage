# Plan 24: League of Legends coach, post-game report Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> Each task reads alone. Tests first: red, then green. Status: proposed, waiting for the user's review.

**Goal:** Deliver the spec's « 3. Après la partie »: after a Summoner's Rift game, a Sage window shows the win **curve** minute by minute with the three moments where the game tipped and what happened at each; **plan contre réel** (CS per minute and item purchases against the pre-game plan); **à retenir**, one to three points to work on, which the Sage shows again in the next champion select on the same champion; and what has no place during the game: vision (« balises »), damage, kill participation. The report is announced by one Japanese phrase (the voice is a signal, the text is in the Sage's language).

**Architecture:**
- **Everything the report says comes from data the coach already reads, plus one client read.** The facts of the game come from the Live Client API's snapshots that plan 21's session already turns into `CoachEvent`s; the curve and its tipping points are plan 22's `stepCurve` and `tipsOf`; the plan is plan 23's `MatchPlan` of the champion played. The one new read is the League client's end-of-game stats (`/lol-end-of-game/v1/eog-stats-block`, LCU), for the player's share of their team's damage, the only fact the local API does not give. **No real end-of-game screen has been observed**: every new client fact lives in `core/coach/lcuData.ts`, is marked `// to confirm (plan 24 T14)` and is settled in T14 from a recording.
- A pure follower (`core/coach/postgame.ts`) steps on the coach's events and gives, at the end of a game, its `GameFacts` (no identity) and its points to work on (`LessonKind[]`, fixed rules on facts). A pure builder (`core/coach/report.ts`) turns facts, plan, curve and end-of-game stats into a `ReportView` of at most five text rows and an optional curve; a validator re-checks it in the window and in the page.
- **The report is one new click-through window**, built on plan 23's `clickThroughWindow` (never focusable, never clickable, shown without focus), in the band above the League client where plan 23's card sits (`REPORT = { width: 0.5, height: 0.13, top: 0.035 }`, centred); it never reaches the client's end-of-game controls at the bottom. It goes away at the next champion select, at the next game's start, after `REPORT_MAX_MS`, or when the coach or « Bilan d'après-partie » is turned off; « cache » hides it.
- **One file is kept on disk:** `userData/coach-lessons.json`, the points to work on per champion (champion key, day, kinds only: no identity, no number), bounded to 40 champions and 60 days, `0600`, written atomically, read once per launch. Plan 23's card shows them as one row in the next champion select on that champion.
- **The brain is not used.** The spec does not ask for it; every row is a fact computed on the Mac.
- `apresPartie` (« courant », already in `COACH_FUNCTIONS`) gates the whole report, the end-of-game read and the lessons file; it joins `COACH_AVAILABLE`. **The curve and its tipping points come from the win model, so they also need `pourcentage`** (« usage personnel », off by default, warning dialog) **and a usable model** (none with the placeholder weights in the installed app): one constant, `CURVE_NEEDS`, holds that rule (see « For the owner to decide »).
- Pure logic in `app/core/coach/`; I/O in `app/electron/coach/`, `app/electron/coachWiring.ts`, `app/electron/coachReport.ts` and `app/electron/main.ts`.

**Tech Stack:** TypeScript, Electron 44, `node:fs` (the lessons file), vitest, happy-dom, playwright e2e through `app/e2e/resources.ts`. **No new dependency.**

**Spec:** `docs/superpowers/specs/2026-11-11-coach-lol-design.md` (French, binding), section « 3. Après la partie », with « Règle de conduite », « Deux niveaux de fonctions », « Buts, non-buts, anti-buts » and « Contraintes ». Executors read it and plans 21, 22 and 23 (`docs/superpowers/plans/2026-11-11-plan-21-coach-lol-socle.md`, `2026-11-20-plan-22-coach-lol-pourcentage.md`, `2026-11-21-plan-23-coach-lol-avant-partie.md`) first.

**Consumed from plan 21:** `GameSnapshot`, `SnapshotPlayer`, `Position`, `Team` (`liveData.ts`); `CoachEvent`, `RESUMED_AFTER_S` (`session.ts`); `MatchPlan`, `PlannedItem` (`messages.ts`); `COACH_JP`, `CoachJpKey`, `COACH_PHRASES` (`lines.ts`); `Rect`, `BLOCK`, `DEFAULT_POSITION`, `coachBounds` (`placement.ts`, unchanged); `Coach` (`subscribe`, `setHidden`, `onCategory`, `active`), `makeCoach`, `coachMenuItem`, `listedOnly` (`coachWiring.ts`); `CoachSwitches` (`orchestrator.ts`); `cleanShort`, `textLength` (`core/untrusted.ts`); `t`, `translate`, `formatNumber` (`core/i18n.ts`); `rawGame`, `rawEvents`, `rawPlayer`, `snapshot`, `player` (`core/tests/coachFixture.ts`); `startFakeLive`, `scripted` (`e2e/fakeLiveServer.ts`); the Live API recorder `npm run coach:record`.

**Consumed from plan 22:** `WinModel`, `percentOf` (`winModel.ts`); `stepCurve`, `CURVE_START`, `Curve`, `CurveState`, `CurvePoint`, `Tip`, `TIPS` (`curve.ts`); `Cause`, `causeText` (`causes.ts`); `winModelOf`, `feedChip`, `attachWinModel` (its signature changes in T11), `recordCurve` (**replaced** by the report's own stepping: T10 builds it, T11 removes `recordCurve`) (`coachWiring.ts`); `COACH_FUNCTIONS` (already holds `apresPartie: "courant"`), `COACH_AVAILABLE`, `effective`, `listedFunctions`, `WITHDRAWN`, `CoachFunction`, `CoachSettings` (`settings.ts`); `placeholderModel`, `goldModel`, `at` (`core/tests/coachWinFixture.ts`); the fake hook `__sageCoach.curve`.

**Consumed from plan 23:** `LCU_PATHS`, `LcuRead`, `ClientPhase`, `parsePhase`, `ChampionInfo`, `GameItem` (`lcuData.ts`); `ClientLists`, `PreGamePlan` (`matchPlan.ts`); `buildKey` (`buildTable.ts`); `COMPLETED_MIN_GOLD` (`buildData.ts`); `CardView`, `planCard`, `planRows`, `CARD_ROWS`, `CARD_ROW_MAX`, `cardViewOf` (`card.ts`); `PregameCtx`, `PregameState`, `PREGAME_START`, `stepPregame`, `matchPlanFrom`, `lastPlan` (`pregame.ts`); `CARD`, `cardBounds`, `shouldShowCard` (`placement.ts`); `clickThroughWindow`, `BrowserWindowCtor` (`clickThroughWindow.ts`); `createCoachCard` (`coachCard.ts`); `LcuWatcher`, `createLcuWatcher`, `LCU_POLL_IDLE_MS` (`lcuWatcher.ts`); `Pregame` (`matchPlan()`), `makePregame`, `devFakeRun` (`coachWiring.ts`); `ownedPageFile` (`runeWriter.ts`, its file helpers moved to `smallFile.ts` in T4); `LcuRecordedLine`, `recordRound`, `LIVE_READS` (`lcuRecorder.ts`); `anonymiseLcu`, `lcuFixtureProblems` (`lcuAnonymise.ts`); `startFakeLcu`, `FakeLcuState`, `LATENCY_MAX_MS` (`e2e/fakeLcuServer.ts`); `fullChampSelect`, `rawStatics`, `SECRET_PUUID` (`core/tests/coachLcuFixture.ts`); `TEST_BUILDS_FILE`, `testBuilds` (`core/tests/coachBuildFixture.ts`); the fake hooks `__sageCoach.card`, `.said`, `.hear` and `__sageFakeFront`.

`Pregame.lastPlan()` stays as it is: the report reads `Pregame.matchPlan()` at the game's start instead (T10), because it already holds only the plan of the champion played and only while `plan` is on.

## Unverified facts (no real end-of-game screen has been observed)

Nothing below has been seen on a real game or client. Each is written from public documentation as known when this plan was written, carries `// to confirm (plan 24 T14)` in code, and is settled only from a recording in T14:

- **End-of-game stats (LCU):** the path `/lol-end-of-game/v1/eog-stats-block`; its fields `gameLength` (seconds), `localPlayer.championId`, `localPlayer.stats.TOTAL_DAMAGE_DEALT_TO_CHAMPIONS`, `teams[]` (two), `teams[].isPlayerTeam`, `teams[].players[].stats.TOTAL_DAMAGE_DEALT_TO_CHAMPIONS`; that the local player is one of the `players` of the team with `isPlayerTeam`; that the stats answer 404 until ready and then 200 within `EOG_TRIES` idle polls of 3 s; that the identities it carries are under `summonerName`, `riotIdGameName`, `riotIdTagLine`, `puuid`, `summonerId`, `gameId` (for the anonymiser).
- **Phases after a game:** that the client goes through `WaitingForStats`, `PreEndOfGame` and `EndOfGame` (all read as `endOfGame` by plan 23's `parsePhase`), and that `gameLength` matches the Live API's last game time within `EOG_SLACK_S`.
- **Live API at the end of a game:** that the `GameEnd` event with `Result` `"Win"` / `"Lose"` reaches the coach before the game closes (plan 21, also to confirm); that `scores.wardScore` is the vision score the client's end screen shows; that an item's `price` is its full price (plan 21); that `position` is filled in ranked and normal draft.
- **Activity:** that the League client's end-of-game screen is front-app category `"jeu"` (`activity.ts` maps « league client »).
- **Placement:** that the client sits centred at 1280 × 720 by default and that its end-of-game controls (« Rejouer », the honor vote) are in its lower half, so the band above the client never covers them.

## Global Constraints

- **Game data comes only from the three allowed sources** (spec: « uniquement de l'API locale officielle « Live Client Data » de Riot (`https://127.0.0.1:2999/liveclientdata/…`), du client League (LCU) … et de l'API web de Riot avec la clé personnelle de l'utilisateur »). This plan uses the first two: the Live API through plan 21's verified client, and **one more LCU read**, the end-of-game stats, through plan 23's `createLcuClient` (found from its lockfile only, `/Applications/League of Legends.app/Contents/LoL/lockfile`; `pinnedHttps.ts` with `RIOT_ROOT_CA_PEM`). **This plan makes no call to Riot's web API** and needs no Riot key. **Never game memory, never injection, never an analysed screen capture.** TLS is verified, never disabled: `rejectUnauthorized: false`, `NODE_TLS_REJECT_UNAUTHORIZED`, `--ignore-certificate-errors`, `setCertificateVerifyProc` never appear (plan 21's scan test).
- **Never tracked, in any form:** enemy ultimates, enemy summoner spells, enemy positions or movements, MMR / Elo, league points. The end-of-game parser reads only the fields listed in T1: never `spell1Id`, `spell2Id`, `items`, `perks`, names, `puuid`, `summonerId`, `gameId`, the other team's stats. The report shows the player's own facts and their team's damage total only.
- **No orders** (spec: « le Sage énonce un fait ou propose deux ou trois choix, il ne dit jamais « rentre », « attaque », « va au dragon » »). Every row is a fact with its number; the points to work on name an area and its value (« sbires 4,0/min (objectif 7) »). T2 runs plan 21's order regex `/\b(rentre|recule|attaque|vas?|prends|fais|achète|fonce|back|recall|go|attack|take|buy|push)\b/i` on every new text.
- **Never in the way of the game** (anti-but: « voler le focus, bloquer un clic, … couvrir la carte ou les sorts »): the report window is created with plan 23's `clickThroughWindow` options (`focusable: false`, `show: false`, `setIgnoreMouseEvents(true)` once, `showInactive` only); no dialog, no focus taken, no click taken; nothing waits on it; the next queue and the next champion select are never delayed (the report closes itself at the next select).
- **Grey zone, exactly as the spec's table** (« Courant: … bilan et courbe d'après-partie — activé quand le coach est activé »; « Usage personnel: pourcentage de victoire en direct … — éteint »). `apresPartie` is « courant »: on when the coach is on; it gates the report, the end-of-game read and the lessons file. **The curve and its tipping points are derived from the win model: they also need `effective(settings, "pourcentage")` (`personnel && personnelAverti`) and a usable model** (`winModelOf`: the placeholder weights are « no model » outside an unpackaged fake run, so the installed app shows no curve). That rule is the one constant `CURVE_NEEDS = "pourcentage"` (T10). Every function goes through `effective`, `listedFunctions` and `WITHDRAWN`, the one withdrawal point.
- **What is stored, exactly** (T4): `userData/coach-lessons.json` = `{"v":1,"champions":{"<champion key, lower case>":{"day":"YYYY-MM-DD","points":["deaths"|"cs"|"vision"|"kp", …]}}}`; at most `LESSONS_MAX = 3` points, `LESSON_CHAMPIONS_MAX = 40` champions, entries older than `LESSON_MAX_AGE_DAYS = 60` days dropped, file at most `LESSONS_FILE_MAX_BYTES = 8192`; mode `0600`, written to `<path>.tmp` with `O_EXCL | O_NOFOLLOW` then renamed, never through a symlink; read once per launch. **No identity, no number, no game id, no result.** The report itself, the curve, the facts and the end-of-game stats stay in memory and are dropped at the next game. The file is not part of the data export (`dataExport.ts`: « any other userData file » is never exported).
- **The developer key, PUUIDs and player names never reach a file, a log, git or a window.** This plan reads none of them; the end-of-game recorder samples (T1) hold them until `coach:anonymise-lcu` replaces them, which now also covers `riotIdGameName`, `riotIdTagLine`, `riotId`, `gameId`, `reportGameId`.
- **Untrusted text:** the only text the report shows that is not the Sage's own is item names, taken from plan 23's validated lists (`parseItems` → `cleanGameName`) and the plan's `PlannedItem.name`, cut again with `cleanShort`. Every number of the end-of-game body is validated in `parseEog`. Every row passes `cleanShort(row, REPORT_ROW_MAX)`; the window and the page both run `reportViewOf` before painting; the page writes text with `textContent` only and draws the curve from validated integers.
- **UI text only through `t()`**, fr **and** en with the same keys; `core/tests/i18n.test.ts` and `core/tests/noFrenchLiterals.test.ts` stay green. Spoken phrases are Japanese signals (`COACH_JP`); the window is in the Sage's language. **One phrase per moment:** `reportReady` once when a report first shows; the damage arriving, a switch changed or « montre » update the window silently. The reminder in champion select rides on plan 23's `planReady` (no new phrase). **A hidden coach is silent and shows nothing:** « cache » hides the report until « montre »; a report first shown while hidden or behind another app says nothing.
- **Smallest footprint.** `app/ui/coach.html`, `BLOCK`, `DEFAULT_POSITION`, `coachBounds` and `CARD` are **not modified** (T6 pins them). The report window is `REPORT = { width: 0.5, height: 0.13, top: 0.035 }` of the primary display, centred: at 1920 × 1080 it is `{ x: 480, y: 38, width: 960, height: 140 }`, its bottom (178) above the client's default top (180); at 1728 × 1117 its bottom (184) is above 198. The window is transparent; its painted box wraps its rows (plan 23's R34). Five rows at most, plus the curve block when the curve is shown. **Shown** only from the end of a game with a result and at least `REPORT_MIN_S` of game time, while the front app is a game; **gone** at the next champion select, at the next game's start, after `REPORT_MAX_MS = 300_000`, or when the coach or `apresPartie` goes off.
- **Lessons of plan 23's execution, built in from the start:** asynchronous results carry what they concern (the end-of-game stats are matched by run, champion and game length, and dropped once the report closed); what is shown is rebuilt from stored facts (`GameFacts`, `LessonKind[]`), never from translated text; everything that can stay on screen has a time bound (`REPORT_MAX_MS`); one failed read never ends a followed game (a failed end-of-game read leaves the report without its damage); every switch is re-checked right before the I/O it gates (the end-of-game read, the lessons read and write, the window), and turning a function off stops its I/O, not only its menu entry; no test-only factory is reachable from the app's sources (no identifier ending in `ForTests`; plan 23's `coachRuneWriterScan.test.ts` stays green).
- E2E only through `app/e2e/resources.ts` (`SAGE_FAKE=1`, `SAGE_E2E_QUIET=1`), hidden windows, never on the user's screen: `cd app && npm run build && RUN_E2E=1 npx vitest run e2e/<file>`. Fake-mode variables (`SAGE_COACH_PORT`, `SAGE_COACH_CA_FILE`, `SAGE_COACH_LCU_LOCKFILE`, `SAGE_COACH_BUILDS_FILE`) and the `__sageCoach` hooks are honoured only in an unpackaged fake run (`devFakeRun(FAKE, app.isPackaged)`); this plan adds no variable.
- **Realistic timing** in every test with a poll: LCU polls every 1000 ms (select) or 3000 ms (idle) plus 0–300 ms of latency; Live API game time advancing by 1.0–1.3 s per poll; never perfectly regular ticks.
- **No new dependency.** Ponytail ladder for every choice: YAGNI → reuse the codebase → stdlib / native → an installed dependency → minimal code.
- Full suite green at every task: `cd app && npm test && npm run typecheck`.
- Commits `type(scope): description` (scopes `skills orchestrator ui electron security`), English, imperative, no final period, explicit paths. **Never stage `.gitignore` or the root `settings.json`.**
- Before changing a function used in several places (`makePregame`, `stepPregame`, `planCard`, `createLcuWatcher`, `attachWinModel`, `recordCurve`, `recordRound`, `anonymiseLcu`, `ownedPageFile`, `listedFunctions`, `coachPageSpoken`): `graphify explain "<symbol>"` from the worktree root. After merge: `cd app && npm run package`, reinstall, then `graphify update .`.
- Worktree `/Users/naflase/.sage-worktrees/coach-apres-partie`, branch `feat/coach-apres-partie`; `cd app && npm ci` when `node_modules` is missing (never a link).
- Starting values (each lives in one named constant; the spec lets the builder tune them): `REPORT_MIN_S = 300`, `EARLY_S = 900`, `EARLY_WINDOW_S = 60`, `SEEN_MAX = 40`, `EARLY_DEATHS = 3`, `CS_GAP = 0.5`, `VISION_MIN = 0.5`, `VISION_MIN_SUPPORT = 1.5`, `KP_MIN = 0.35`, `KP_MIN_KILLS = 10`, `LESSONS_MAX = 3`, `LESSON_CHAMPIONS_MAX = 40`, `LESSON_MAX_AGE_DAYS = 60`, `LESSONS_FILE_MAX_BYTES = 8192`, `REPORT_ROWS = 5`, `REPORT_ROW_MAX = 60`, `TIP_ROW_MAX = 44`, `CURVE_POINTS_MAX = 240`, `REPORT = { width: 0.5, height: 0.13, top: 0.035 }`, `REPORT_MAX_MS = 300_000`, `EOG_TRIES = 5`, `EOG_SLACK_S = 30`, `EOG_RECORD_SAMPLES = 3`, `EOG_DAMAGE_MAX = 1_000_000`, `CURVE_NEEDS = "pourcentage"`.
- Task tags: `[haiku]` mechanical, `[sonnet]` standard, `[opus]` core or security. Each task is reviewed by sonnet; `[opus]` tasks and the final review by opus.

## Review Focus

1. **The wrong game.** End-of-game stats of another game (another champion, a length 5 minutes off, arriving after the report closed or after the next select began); the curve or the plan of the previous game; a plan made for a dodged champion; a game abandoned or lost from view; a remake at 4:00: never mixed into a report, never a report for them. Tests in T3, T8, T10 and T11.
2. **A switch and its I/O.** `apresPartie` turned off mid-game, right before the end, during the end-of-game tries, or in champion select: no report, no end-of-game read, the lessons file neither read nor written, the reminder row gone; `pourcentage` off or the placeholder weights in the packaged app: no curve and no tipping point, the rest of the report shown; `apresPartie` in `WITHDRAWN`: off everywhere, listed nowhere. Tests in T7, T8, T9, T10 and T11.
3. **What is kept on disk.** A hostile, huge or truncated lessons file, a symlink at its path or at its `.tmp`, a key in upper case or `__proto__`, a 41st champion, an entry 61 days old, a write that fails: refused or pruned, never a throw, never a name or a number stored, the file `0600`. Tests in T4 and T11.
4. **Identities and untrusted text.** An end-of-game body full of names, puuids, a game id and spells; a hostile item name in the client's list; a report row of 200 characters or with U+202E; a forged view sent to the page: nothing of it reaches the window, a log, the lessons file or a committed recording. Tests in T1, T5 and T6.
5. **In the way, or saying too much.** The report window focusable, clickable, covering the client's lower half, staying on screen forever, speaking while hidden or behind another app, a second phrase when the damage arrives, the reminder pushing the rune offer off the card: never. Tests in T6, T7, T10 and T11.

## File Structure

| File | Responsibility |
|---|---|
| `app/core/coach/lcuData.ts`, `app/core/tests/coachLcuFixture.ts` | The end-of-game path and its parser (the trust boundary); its raw test body |
| `app/core/coach/lcuAnonymise.ts`, `app/electron/coach/lcuRecorder.ts` | End-of-game samples in the hand-run client recordings, anonymised before commit |
| `app/core/locales/{fr,en}.coach.ts`, `app/core/coach/lines.ts` | Report texts, the switch label, one Japanese phrase |
| `app/core/coach/postgame.ts` | The facts of a finished game, the points to work on, the shared points row |
| `app/core/coach/lessons.ts`, `app/electron/coach/smallFile.ts`, `app/electron/coach/lessonFile.ts`, `app/electron/coach/runeWriter.ts` | The lessons file: format, bounds, atomic private writes (shared with the rune page id) |
| `app/core/coach/report.ts` | The report view and its validator |
| `app/core/coach/placement.ts`, `app/electron/coachReport.ts`, `app/electron/coachReportPreload.cts`, `app/ui/coachReport.{html,ts}`, `app/ui/coachReportView.ts` | The report window and page |
| `app/core/coach/card.ts`, `app/core/coach/pregame.ts` | The reminder row on the pre-game card |
| `app/electron/coach/lcuWatcher.ts` | The end-of-game read |
| `app/core/coach/settings.ts`, `app/core/menu.ts`, `app/core/orchestrator.ts` | Listing `apresPartie` |
| `app/electron/coachWiring.ts`, `app/electron/main.ts`, `app/e2e/fakeLcuServer.ts`, `app/e2e/coachReport.test.ts` | Wiring and e2e |

Tests follow the repo: `app/core/tests/coach*.test.ts`, `app/electron/tests/coach*.test.ts`, `app/ui/tests/coach*.test.ts`, `app/e2e/coachReport.test.ts`.

---

## Lot A: the facts

### Task 1 [opus]: the client's end-of-game stats in the one LCU file, recorded and anonymised

**Files:**
- Modify: `app/core/coach/lcuData.ts` (`LCU_PATHS.eog`, `EogStats`, `parseEog`), `app/core/tests/coachLcuFixture.ts` (`rawEog`, `SECRET_GAME_ID`), `app/core/coach/lcuAnonymise.ts` (identity keys), `app/electron/coach/lcuRecorder.ts` (end-of-game samples)
- Test: `app/core/tests/coachLcuData.test.ts`, `app/core/tests/coachLcuAnonymise.test.ts`, `app/electron/tests/coachLcuRecorder.test.ts`

**Interfaces:**
- Consumes: `LCU_PATHS`, `LcuRead`, `parsePhase`, `ClientPhase` (plan 23); `recordRound`, `LcuRecorder` (plan 23); `anonymiseLcu`, `lcuFixtureProblems` (plan 23); `SECRET_PUUID`.
- Produces:
```ts
// core/coach/lcuData.ts — every value below « to confirm (plan 24 T14) »
// LCU_PATHS gains:  eog: "/lol-end-of-game/v1/eog-stats-block"
export const EOG_DAMAGE_MAX = 1_000_000;
export interface EogStats { champion: number; seconds: number; damage: number; teamDamage: number }   // the player's damage to champions, their team's total
export function parseEog(body: string): EogStats | null;
// core/tests/coachLcuFixture.ts (tests only)
export const SECRET_GAME_ID = 7123456789;
export function rawEog(over?: Record<string, unknown>): any;
// electron/coach/lcuRecorder.ts
export const EOG_RECORD_SAMPLES = 3;
export async function recordRound(client: Pick<LcuClient, "get">, rec: LcuRecorder, now: number, statics: { done: boolean; eog?: number }): Promise<ClientPhase | null>;
```

Rules:
- `parseEog` (the raw body text, `JSON.parse` in a try, own properties only with `Object.hasOwn`, never throws): an object; `gameLength` an integer 0..14 400 → `seconds`; `localPlayer` an object whose `championId` is an integer > 0 and whose `stats.TOTAL_DAMAGE_DEALT_TO_CHAMPIONS` is a finite number 0..`EOG_DAMAGE_MAX` (rounded) → `damage`; `teams` an array of exactly two objects, **exactly one** with `isPlayerTeam === true`; its `players` an array of 1..5 objects, each with `stats.TOTAL_DAMAGE_DEALT_TO_CHAMPIONS` a finite number 0..`EOG_DAMAGE_MAX`; `teamDamage` = their rounded sum; `teamDamage < damage` → `null` (the local player must be among them). **Nothing else is read:** never `summonerName`, `riotIdGameName`, `riotIdTagLine`, `puuid`, `summonerId`, `gameId`, `items`, `spell1Id`, `spell2Id`, `perks`, `championName`, the other team's players.
- `rawEog()` is a won ranked game: `gameId: SECRET_GAME_ID`, `gameLength: 1201`, `localPlayer: { championId: 86, summonerName: "Pseudo1", riotIdGameName: "Pseudo1", riotIdTagLine: "EUW", puuid: SECRET_PUUID, summonerId: 777, spell1Id: 4, spell2Id: 14, items: [3078], stats: { TOTAL_DAMAGE_DEALT_TO_CHAMPIONS: 12000, WARD_PLACED: 9 } }`; `teams`: the player's (`isPlayerTeam: true`) with five players of damage 12000, 8000, 10000, 6000, 4000 (team 40 000), the other with five players; **every player carries the same identity fields as `localPlayer`** (names `Pseudo1`..`Pseudo10`, never the anonymiser's own `Joueur<n>` placeholders, so a survivor is visible).
- Anonymiser: `riotIdGameName` and `riotId` join the name keys, `riotIdTagLine` joins `tagLine` as a tag key (`TEST`), `gameId` and `reportGameId` join the numeric id keys (replaced by an index, then searched as a whole token like the other ids). Nothing else changes.
- Recorder: in phase `endOfGame` a round reads `phase` then `eog`, while `statics.eog` (absent: 0) is below `EOG_RECORD_SAMPLES`, incrementing it; any other phase sets `statics.eog = 0`. The champion-select reads are unchanged. Still `get` only.

- [ ] **Step 1: Write the failing tests.**
  - `parseEog(JSON.stringify(rawEog()))` deep equals `{ champion: 86, seconds: 1201, damage: 12000, teamDamage: 40000 }`; **`JSON.stringify(result)` contains none of `SECRET`, `Pseudo`, `7123456789`, `777`, `spell`, `EUW`**.
  - Refused (`null`), each alone: both teams `isPlayerTeam: true`; neither; three teams; six players; a damage `"12000"`; `-1`; `2e6`; `gameLength: 20000`; `championId: 0`; the player's team totalling 9000 (below the player's 12000); a body built with `JSON.parse('{"__proto__": {"gameLength": 1201}, …}')` reads no inherited field; `null`, `[]`, `"x"`, `"{oops"`; nothing throws.
  - `lcuData.ts` still holds the only occurrences of `"/lol-"` in `app/{core,electron}` outside `tests/` (plan 23's scan, unchanged and green).
  - Anonymiser: a recording with an `eog` sample of `rawEog()` and a `champSelect` sample of `rawChampSelect()` → the output holds no `Pseudo`, no `SECRET`, no `7123456789`, no `EUW` tag; the same puuid gets the same placeholder in both samples; `lcuFixtureProblems` of the output is `[]`.
  - Recorder (fake client recording calls, phases scripted): `three rounds in end of game record three eog samples, a fourth none`; `leaving end of game and coming back records again`; `in champion select no eog is read`; `only get is called`.
- [ ] **Step 2: Run** `cd app && npx vitest run core/tests/coachLcuData.test.ts core/tests/coachLcuAnonymise.test.ts electron/tests/coachLcuRecorder.test.ts`. Expected: FAIL (`parseEog` and `rawEog` not found).
- [ ] **Step 3: Implement** by the rules above (`graphify explain "anonymiseLcu"`, `graphify explain "recordRound"` first); the path and each field name carry `// to confirm (plan 24 T14)`.
- [ ] **Step 4: Run** the three files, then `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(security): read the client's end-of-game stats through the one validated module and anonymise them`

> **Human gate (does not block T2 to T13):** the user runs `npm run coach:record` and `npm run coach:record-lcu` together during one ranked or normal game, from champion select to the end-of-game screen. T14 uses those files.

### Task 2 [haiku]: texts and the spoken phrase

**Files:**
- Modify: `app/core/locales/fr.coach.ts`, `app/core/locales/en.coach.ts`, `app/core/coach/lines.ts`
- Test: `app/core/tests/coachTexts.test.ts`

**Interfaces:**
- Produces: the keys below; `COACH_JP` gains `reportReady: "告。試合の分析があります。"` (`CoachJpKey` now has 19 keys; `COACH_PHRASES` follows by construction).

| Key | fr | en |
|---|---|---|
| `coach.lessons` | À retenir : {points} | To work on: {points} |
| `coach.lesson.deaths` | {n} morts avant 15 min | {n} deaths before 15 min |
| `coach.lesson.cs` | sbires {rate}/min (objectif {target}) | CS {rate}/min (target {target}) |
| `coach.lesson.vision` | vision {rate}/min | vision {rate}/min |
| `coach.lesson.kp` | participation {p} % | kill participation {p}% |
| `coach.lesson.short.deaths` / `.cs` / `.vision` / `.kp` | morts tôt / sbires / vision / participation | early deaths / CS / vision / kill participation |
| `coach.report.items` | Plan : {items} | Plan: {items} |
| `coach.report.offPlan` | Hors plan : {items} | Off plan: {items} |
| `coach.report.itemAt` | {item} {minute} min | {item} {minute} min |
| `coach.report.itemNot` | {item} — | {item} — |
| `coach.report.vision` | Vision {n} | Vision {n} |
| `coach.report.kp` | participation {p} % | kill participation {p}% |
| `coach.report.damage` | {p} % des dégâts | {p}% of damage |
| `coach.report.tip` | {minute} min · {from} → {to} % | {minute} min · {from} → {to}% |
| `coach.report.tipCause` | {minute} min · {from} → {to} % · {cause} | {minute} min · {from} → {to}% · {cause} |
| `tray.coach.fn.apresPartie` | Bilan d'après-partie | Post-game report |

The CS row reuses plan 21's `coach.msg.check` (« Sbires {rate}/min ») and `coach.msg.checkPlan` (« Sbires {rate}/min · plan : {target} »).

- [ ] **Step 1: Extend the failing tests:** the keys above in `KEYS`; `coach.lesson.`, `coach.report.` and `coach.lessons` join `CARD_PREFIXES` so plan 21's « no order » regex runs on them in both languages; `every report text fits`: `coach.report.itemAt` with `item: "x".repeat(40)`, `minute: 99` inside `coach.report.items` is at most 60 code points (`REPORT_ROW_MAX`); `coach.report.tipCause` with `minute: 99`, `from: 99`, `to: 1` and the longest `coach.cause.*` of the language is at most 44 (`TIP_ROW_MAX`); each `coach.lesson.*` with `n: 9`, `rate: "10,5"`, `target: "10,5"`, `p: 100` inside `coach.lessons` is at most 60; the four short labels joined by `" · "` inside `coach.lessons` are at most 60 in both languages (fr 55, en 59); the spec's shape: `translate("fr", "coach.lessons", { points: "vision 0,4/min" }) === "À retenir : vision 0,4/min"`; `Object.values(COACH_JP)` has no duplicate and holds the new phrase (plan 23's R9).
- [ ] **Step 2: Run** `cd app && npx vitest run core/tests/coachTexts.test.ts`. Expected: FAIL. **Step 3: Implement.** **Step 4: Run** it with `core/tests/i18n.test.ts core/tests/noFrenchLiterals.test.ts`, then the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(skills): add the post-game report texts and its spoken phrase`

### Task 3 [opus]: the facts of a finished game and the points to work on

**Files:**
- Create: `app/core/coach/postgame.ts`
- Test: `app/core/tests/coachPostgame.test.ts`

**Interfaces:**
- Consumes: `CoachEvent` (plan 21); `GameSnapshot`, `Position` (plan 21); `MatchPlan` (plan 21, `champion` from plan 23); `buildKey` (plan 23); the T2 keys; `textLength` (`untrusted.ts`); `snapshot`, `player`, `rawEvents` (fixture).
- Produces:
```ts
export type LessonKind = "deaths" | "cs" | "vision" | "kp";
export const LESSON_ORDER: readonly LessonKind[] = ["deaths", "cs", "vision", "kp"];
export const LESSONS_MAX = 3;
export const REPORT_MIN_S = 300; export const EARLY_S = 900; export const EARLY_WINDOW_S = 60; export const SEEN_MAX = 40;
export const EARLY_DEATHS = 3; export const CS_GAP = 0.5; export const VISION_MIN = 0.5; export const VISION_MIN_SUPPORT = 1.5;
export const KP_MIN = 0.35; export const KP_MIN_KILLS = 10;
export interface Seen { id: number; price: number; minute: number | null }   // first time in the player's inventory; null: already there when a resumed game was joined
export interface Follow { champion: string; startedAt: number; resumed: boolean; deathsEarly: number | null; seen: Seen[] }
export interface GameFacts {
  champion: string; position: Position | null; result: "Win" | "Lose"; seconds: number;
  cs: number; kills: number; assists: number; teamKills: number; vision: number;
  deathsEarly: number | null;   // the player's deaths at the first poll in [EARLY_S, EARLY_S + EARLY_WINDOW_S); null when not seen
  seen: Seen[];
}
export function stepFollow(s: Follow | null, e: CoachEvent): { state: Follow | null; facts?: GameFacts | null };   // `facts` only on `end`
export const perMinute = (n: number, seconds: number): number => (seconds > 0 ? n / (seconds / 60) : 0);
export function planFor(plan: MatchPlan | null, champion: string): MatchPlan | null;   // the plan, only when made for that champion (or for none)
export function lessonsOf(f: GameFacts, plan: MatchPlan | null): LessonKind[];
export function pointsRow(points: readonly string[], max: number): string | null;    // t("coach.lessons") with the points joined by " · "
```

Rules:
- `stepFollow`. `start`: a new `Follow` with `champion` = the active player's key, `startedAt` = the snapshot's time, `resumed` = the event's flag, `seen` = the items owned now, each with `minute: null` when `resumed`, else `Math.floor(time / 60)`. `tick`: every item id not yet in `seen` is added with `Math.floor(time / 60)` and its `price` (at most `SEEN_MAX` ids; an item sold and bought again keeps its first minute). On `start` and `tick`: while `deathsEarly === null`, when `startedAt < EARLY_S` and `EARLY_S <= time < EARLY_S + EARLY_WINDOW_S`, `deathsEarly` = the player's `deaths` (a poll first seen after a gap past the window leaves it `null`: nothing is invented). `end`: `facts` from `e.last` (`seconds = Math.round(time)`, `cs`, `kills`, `assists`, `vision = wardScore` (`// to confirm (plan 24 T14)`: the client's vision score), `position` of the player; `teamKills` = the sum of `kills` of the player's team); **`facts: null` when there was no `start`, `result` is `null`, or `time < REPORT_MIN_S`**; the state goes back to `null`. A tick without a start is ignored. **The facts hold no Riot ID**: only the champion key, numbers and item ids.
- `planFor(plan, champion)`: `plan` when `plan.champion === undefined` or `buildKey(plan.champion) === buildKey(champion)`, else `null` (as `msgPlan.ts` does).
- `lessonsOf`, in `LESSON_ORDER`, at most `LESSONS_MAX`, with `plan = planFor(plan, f.champion)`:
  - `deaths`: `deathsEarly !== null && deathsEarly >= EARLY_DEATHS`;
  - `cs`: `plan?.csPerMin != null`, `position !== "UTILITY"`, `perMinute(cs, seconds) < plan.csPerMin - CS_GAP`;
  - `vision`: `seconds >= EARLY_S` and `perMinute(vision, seconds) < (position === "UTILITY" ? VISION_MIN_SUPPORT : VISION_MIN)`;
  - `kp`: `teamKills >= KP_MIN_KILLS` and `(kills + assists) / teamKills < KP_MIN`.
- `pointsRow(points, max)`: for `n` from `points.length` down to 1, `t("coach.lessons", { points: points.slice(0, n).join(" · ") })`, the first whose `textLength` is at most `max`; `null` with no point or when even one does not fit. A point is never clipped.

- [ ] **Step 1: Write the failing tests** (snapshots from the fixture, game time advancing by 1.0–1.3 s per poll from a seeded generator):
  - `a game followed from 0:30 to its end`: Trinité (3078, price 3333) first owned at 14:10 → `seen` holds `{ id: 3078, price: 3333, minute: 14 }`; sold at 15:00 and bought again at 17:00 → still 14; deaths 2 at 14:59.2 and 3 at 15:00.4 → `deathsEarly: 3`; `end` Win at 20:01 on `rawGame()`'s players → `facts` with `seconds: 1201`, `cs: 80`, `kills: 2`, `assists: 3`, `teamKills: 6`, `vision: 7.5`, `position: "TOP"`, `champion: "Garen"`.
  - `joined at 16:00 → deathsEarly null`; `a gap from 14:30 to 16:10 → deathsEarly null`; `a resumed start at 25:00 with Trinité owned → minute null`; `forty-one item ids keep forty`.
  - `no report for`: `end` with `result: null` → `facts: null`; a remake (`end` at 4:10) → `null`; an `end` without `start` → `null`; a tick without start changes nothing.
  - `no identity`: `JSON.stringify(facts)` contains neither `Joueur` nor `#TEST`.
  - `lessonsOf`: the 20:01 facts with plan `{ items: [], csPerMin: 7, champion: "Garen" }` → `["cs", "vision"]` (4,0/min < 6,5; vision 0,37/min < 0,5); with `deathsEarly: 3` → `["deaths", "cs", "vision"]`; with `deathsEarly: 2` → no `deaths`; four true at once → the first three of `LESSON_ORDER`; `position: "UTILITY"` → no `cs`, and vision measured against 1.5; **the plan of another champion (`champion: "Darius"`) → no `cs`**; no plan → no `cs`; `perMinute(cs)` exactly `target − 0.5` → no `cs` (strict); nine team kills → no `kp`; ten team kills and 3 kills + assists → `kp`; a game of 14:00 → no `vision`.
  - `pointsRow` (fr): `["vision 0,4/min"]` → `"À retenir : vision 0,4/min"`; four points whose whole row is 70 code points → the last dropped until it fits; `[]` → `null`; one point of 70 → `null`.
- [ ] **Step 2: Run** `npx vitest run core/tests/coachPostgame.test.ts`. Expected: FAIL (module not found). **Step 3: Implement.** **Step 4: Run** it and the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(skills): keep the facts of a finished game and the points to work on`

### Task 4 [opus]: the lessons file, bounded and private

**Files:**
- Create: `app/core/coach/lessons.ts`, `app/electron/coach/smallFile.ts`, `app/electron/coach/lessonFile.ts`
- Modify: `app/electron/coach/runeWriter.ts` (its private `readSmall` and the atomic write of `ownedPageFile` move to `smallFile.ts`; behaviour unchanged)
- Test: `app/core/tests/coachLessons.test.ts`, `app/electron/tests/coachLessonFile.test.ts`; `app/electron/tests/coachRuneWriter.test.ts` and `coachRuneWriterScan.test.ts` unchanged and green

**Interfaces:**
- Consumes: `LessonKind`, `LESSON_ORDER`, `LESSONS_MAX` (T3); `buildKey` (plan 23).
- Produces:
```ts
// core/coach/lessons.ts
export const LESSON_CHAMPIONS_MAX = 40; export const LESSON_MAX_AGE_DAYS = 60; export const LESSONS_FILE_MAX_BYTES = 8192;
export interface LessonEntry { day: string; points: LessonKind[] }
export interface LessonsFile { v: 1; champions: Record<string, LessonEntry> }
export const NO_LESSONS: LessonsFile;                     // { v: 1, champions: {} }, frozen
export function dayOf(d: Date): string;                   // the local date, YYYY-MM-DD
export function parseLessons(text: string | null): LessonsFile;   // never throws
export function withLessons(f: LessonsFile, champion: string, points: readonly LessonKind[], day: string): LessonsFile;
export function lessonsFor(f: LessonsFile, champion: string, day: string): LessonKind[];
export function lessonsText(f: LessonsFile): string;
// electron/coach/smallFile.ts (moved from runeWriter.ts)
export function readSmall(path: string, maxBytes: number): string | null;   // a regular file, never through a symlink, at most maxBytes
export function canWrite(path: string): boolean;                           // ownedPageFile's `writable` probe, for any path
export function writeAtomic(path: string, text: string): void;             // <path>.tmp O_EXCL|O_NOFOLLOW 0600, fsync, rename; throws on failure
// electron/coach/lessonFile.ts
export const LESSONS_FILE = "coach-lessons.json";
export interface LessonStore { read(champion: string, day: string): LessonKind[]; write(champion: string, points: readonly LessonKind[], day: string): boolean }
export function lessonFile(path: string): LessonStore;
```

Rules:
- A champion key is `buildKey(champion)` and must match `/^[a-z0-9]{1,30}$/` (so `__proto__` can never be a key); a day matches `/^\d{4}-\d{2}-\d{2}$/` and is a real date; points are distinct members of `LESSON_ORDER`, 1..`LESSONS_MAX`, kept in `LESSON_ORDER`'s order.
- `parseLessons`: `null`, not JSON, not an object, `v !== 1`, `champions` not a plain object → `NO_LESSONS`. Own properties only; an entry with a bad key, a bad day, a bad point, a duplicate, more than three points, an empty list or another own key is dropped alone; more than `LESSON_CHAMPIONS_MAX` valid entries → the newest by day kept (ties: key order).
- `withLessons`: a copy where the champion's entry is the new day and points (empty points: the entry is removed: a game with nothing to work on forgets the old points), entries older than `LESSON_MAX_AGE_DAYS` or dated after `day` removed, then the newest `LESSON_CHAMPIONS_MAX` kept. `lessonsFor`: the entry's points when its age is 0..`LESSON_MAX_AGE_DAYS` days, else `[]`. `lessonsText`: `JSON.stringify` of the file; its length is always below `LESSONS_FILE_MAX_BYTES` (40 entries of at most 72 bytes).
- `lessonFile(path)`: the file is read at the first `read` or `write` only (`readSmall(path, LESSONS_FILE_MAX_BYTES)` then `parseLessons`; any error: `NO_LESSONS`), then held in memory for the launch. `read` never throws (`[]`). `write` updates the memory copy with `withLessons`, then `writeAtomic(path, lessonsText(next))`; any error → `false`, the memory copy kept (the reminder still works in this launch). Nothing is logged by the store.
- `ownedPageFile` keeps its exact behaviour through `readSmall(path, 64)`, `canWrite`, `writeAtomic`.

- [ ] **Step 1: Write the failing tests.**
  - Format: `withLessons(NO_LESSONS, "Garen", ["vision", "cs"], "2026-11-21")` → `{ v: 1, champions: { garen: { day: "2026-11-21", points: ["cs", "vision"] } } }` (order of `LESSON_ORDER`); `lessonsFor(f, "GAREN", "2026-11-22")` → `["cs", "vision"]`; 60 days later → still; 61 days later → `[]`; `withLessons(f, "Garen", [], day)` removes Garen; a 41st champion drops the oldest; a round-trip through `lessonsText` and `parseLessons` gives the same file.
  - Refusals of `parseLessons`, each alone (the other entries kept): the key `"Garen"` (upper case), `"lee sin"`, 31 characters, a key `__proto__` built with `JSON.parse`; day `"2026-13-01"`, `"21/11/2026"`; points `["x"]`, `["cs", "cs"]`, four points, `[]`; an entry with an extra key `"riotId"`; whole file: `v: 2`, `"{oops"`, `null`, `[]` → `NO_LESSONS`; nothing throws.
  - `the file holds no identity and no number`: `lessonsText` of a full file matches `/^[{}\[\]":,a-z0-9-]*$/` and contains no digit outside the days and `"v":1`.
  - Store (temp dir): `write` then a new `lessonFile` on the same path reads the points; the file is mode `0600`; **a symlink at the path pointing to a file outside the temp dir: `read` gives `[]`, `write` replaces the link, the target is untouched**; a symlink at `<path>.tmp`: the target is untouched; a directory at the path: `write` → `false`, `read` still answers from memory; `a file of 9000 bytes reads as empty`; `the file is read once`: after the first `read`, the file deleted, `read` still answers.
  - `coachRuneWriter.test.ts` passes unchanged (the moved helpers keep `ownedPageFile`'s behaviour).
- [ ] **Step 2: Run** `npx vitest run core/tests/coachLessons.test.ts electron/tests/coachLessonFile.test.ts electron/tests/coachRuneWriter.test.ts`. Expected: FAIL (modules not found).
- [ ] **Step 3: Implement** (`graphify explain "ownedPageFile"` first; move the helpers, then build on them).
- [ ] **Step 4: Run** the three files, `electron/tests/coachRuneWriterScan.test.ts`, then the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(security): keep the points to work on per champion in one bounded private file`

## Lot B: what is shown

### Task 5 [sonnet]: the report view and its validator

**Files:**
- Create: `app/core/coach/report.ts`
- Test: `app/core/tests/coachReport.test.ts`

**Interfaces:**
- Consumes: `GameFacts`, `Seen`, `LessonKind`, `lessonsOf`, `planFor`, `perMinute`, `pointsRow` (T3); `EogStats` (T1); `Curve`, `CurvePoint` (plan 22); `causeText` (plan 22); `MatchPlan` (plan 21); `COMPLETED_MIN_GOLD` (plan 23); `cleanShort` (plan 21); the T2 keys; `formatNumber`.
- Produces:
```ts
export const REPORT_ROWS = 5; export const REPORT_ROW_MAX = 60; export const TIP_ROW_MAX = 44; export const CURVE_POINTS_MAX = 240;
export interface ReportCurve { points: CurvePoint[]; tips: Array<{ minute: number; row: string }> }   // tips: at most TIPS (3)
export interface ReportView { kind: "report"; curve: ReportCurve | null; rows: string[] }                // rows: 1..REPORT_ROWS
export interface ReportInput { facts: GameFacts; plan: MatchPlan | null; curve: Curve | null; eog: EogStats | null; itemName(id: number): string | null }
export function reportView(r: ReportInput, o: { curve: boolean }): ReportView | null;
export function reportViewOf(raw: unknown): ReportView | null;   // the window's and the page's validator
```

Rules (`plan = planFor(r.plan, facts.champion)`; a rate is `formatNumber(x, undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })`; `r.eog` is already matched to this game by the wiring):
- Rows, in this order, each through `cleanShort(row, REPORT_ROW_MAX)` (refused rows dropped), at most `REPORT_ROWS`:
  1. **À retenir**: `pointsRow(lessonsOf(facts, plan).map(text), REPORT_ROW_MAX)` with `text` = `coach.lesson.deaths` (`n: deathsEarly`), `coach.lesson.cs` (`rate` of `perMinute(cs, seconds)`, `target: formatNumber(plan.csPerMin)`), `coach.lesson.vision` (`rate` of `perMinute(vision, seconds)`), `coach.lesson.kp` (`p: Math.round(100 × (kills + assists) / teamKills)`); no point, no row.
  2. **CS**: `coach.msg.checkPlan` (`rate`, `target`) when `plan?.csPerMin != null`, else `coach.msg.check` (`rate`).
  3. **Planned items**, when `plan` has items: `coach.report.items` with, for each planned item in order, `coach.report.itemAt` (`item: cleanShort(name, 40)`, `minute` of its `seen` entry), the bare name when that minute is `null`, `coach.report.itemNot` when never seen; the last item dropped while the row is too long (a name is never clipped).
  4. **Off plan**, only with a plan: the `seen` items with `price >= COMPLETED_MIN_GOLD` that are not planned and whose `itemName(id)` survives `cleanShort(…, 40)`, by minute (`null` first), as `coach.report.itemAt` / bare names inside `coach.report.offPlan`; the last dropped while too long; none, no row.
  5. **Vision, kill participation, damage**: `coach.report.vision` (`n: Math.round(vision)`), then `coach.report.kp` when `teamKills > 0`, then `coach.report.damage` (`p: Math.round(100 × damage / teamDamage)`) when `r.eog` and `teamDamage > 0`, joined by `" · "`, the last part dropped while too long.
- Curve, only when `o.curve`, `r.curve !== null` and it has at least two points: `points` = the last `CURVE_POINTS_MAX`; `tips` = for each `r.curve.tips` (at most `TIPS`), `row` = `coach.report.tipCause` with `cause: causeText(tip.causes[0])` when it has a cause, else `coach.report.tip`, through `cleanShort(row, TIP_ROW_MAX)`. Otherwise `curve: null`.
- `null` when no row survives.
- `reportViewOf`: `kind === "report"`; `rows` an array of 1..`REPORT_ROWS` strings, each re-cleaned to `REPORT_ROW_MAX` (one refused: `null`); `curve` `null` or `{ points: 2..CURVE_POINTS_MAX objects { minute: integer 0..240, pct: integer 0..100 }, minutes strictly increasing; tips: at most TIPS objects { minute among the points' minutes, row re-cleaned to TIP_ROW_MAX } }`; the result is rebuilt from these keys only; anything else `null`.

- [ ] **Step 1: Write the failing tests** (fr unless said; facts from T3's 20:01 game; `itemName` from `rawStatics()` parsed with plan 23's `parseItems`, plus `6333 → "Danse de la mort"`):
  - `with the plan and the end-of-game stats`: plan `{ items: [Trinité, Briseur de foulées, Gage de Sterak], csPerMin: 7, champion: "Garen" }`, nothing completed, `eog` `{ champion: 86, seconds: 1201, damage: 12000, teamDamage: 40000 }` → rows exactly `["À retenir : sbires 4,0/min (objectif 7) · vision 0,4/min", "Sbires 4,0/min · plan : 7", "Plan : Trinité — · Briseur de foulées — · Gage de Sterak —", "Vision 8 · participation 83 % · 30 % des dégâts"]`, `curve: null`.
  - `bought at 14 and off plan at 18`: Trinité seen at 14 and 6333 (price 3200) at 18 → `"Plan : Trinité 14 min · Briseur de foulées — · Gage de Sterak —"` and `"Hors plan : Danse de la mort 18 min"`; an item of price 1300 is never off plan; an id without a name is skipped.
  - `without a plan`: rows `["À retenir : vision 0,4/min", "Sbires 4,0/min", "Vision 8 · participation 83 %"]`; **`a plan made for Darius` gives the same rows** (never compared to another champion's plan).
  - `en`: the second row reads `"CS 4.0/min · plan: 7"`.
  - Curve: `o.curve` true with points at 18, 19, 20 and one tip `{ minute: 19, from: 58, to: 41, causes: [{ kind: "baron", ours: false }] }` → `curve.tips` equals `[{ minute: 19, row: "19 min · 58 → 41 % · Baron adverse" }]`; `o.curve` false → `curve: null`; one point → `curve: null`.
  - Validator: a 200-character row is cut to 60; U+202E removed; six rows, `kind: "card"`, a number as row, a point `{ minute: 241 }`, `pct: 101`, minutes 19 then 18, a tip at a minute without a point, four tips → `null`; an extra key `onclick` does not survive.
  - `no row is an order` (plan 21's regex, both languages); `no row names Joueur or #` (identities never enter).
- [ ] **Step 2: Run** `npx vitest run core/tests/coachReport.test.ts`. Expected: FAIL. **Step 3: Implement.** **Step 4: Run** it and the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(skills): build the post-game report rows and its curve`

### Task 6 [sonnet]: the report window and its page

**Files:**
- Create: `app/electron/coachReport.ts`, `app/electron/coachReportPreload.cts`, `app/ui/coachReport.html`, `app/ui/coachReport.ts`, `app/ui/coachReportView.ts`
- Modify: `app/core/coach/placement.ts` (add `REPORT`, `reportBounds`, `shouldShowReport`; nothing existing changes), `app/package.json` (`build`: bundle `ui/coachReport.ts` to `dist/ui/coachReport.js`, copy `ui/coachReport.html`)
- Test: `app/core/tests/coachPlacement.test.ts`, `app/ui/tests/coachReportView.test.ts`, `app/electron/tests/coachReport.test.ts`

**Interfaces:**
- Consumes: `ReportView`, `reportViewOf` (T5); `clickThroughWindow`, `BrowserWindowCtor` (plan 23); `Rect`, `Category`.
- Produces:
```ts
// core/coach/placement.ts (BLOCK, DEFAULT_POSITION, NUDGE, coachBounds, nudge, shouldShow, CARD, cardBounds, shouldShowCard unchanged)
export const REPORT = { width: 0.5, height: 0.13, top: 0.035 };
export function reportBounds(display: Rect): Rect;                                                    // cardBounds' formula with REPORT
export function shouldShowReport(s: { open: boolean; hidden: boolean; front: Category }): boolean;   // open && !hidden && front === "jeu"
// electron/coachReport.ts
export interface CoachReportPort { show(): void; hide(): void; report(v: ReportView | null): void; destroy(): void }
export function createCoachReport(d: { BrowserWindow: BrowserWindowCtor; display(): Rect; preload: string; page: string }): CoachReportPort;
// electron/coachReportPreload.cts: window.coachReport = { onReport(cb) }   (receive only)
// ui/coachReportView.ts
export function showReport(root: HTMLElement, v: ReportView | null): void;
```

Rules:
- `createCoachReport` is `createCoachCard`'s shape on `clickThroughWindow`: created at first use, `setBounds(reportBounds(display()))` at each `show`, channel `coach-report`, sends `reportViewOf(v)` (a refused view is sent as `null`, so the page clears).
- Page: the CSP and colours of `coachCard.html`; a dark box (`#report`) wrapping its content, top centre; `#curve` (left half, only when `curve` is not null): an inline `svg` with `viewBox="0 0 100 100" preserveAspectRatio="none"`, a dashed 50 % line, one `polyline` (x = `(minute − first) / (last − first) × 100`, y = `100 − pct`, numbers only) and one `circle` per tip, the tip rows under it (`#tips`); `#rows` beside it, or the whole width without a curve. Rows `white-space: nowrap; overflow: hidden; text-overflow: ellipsis`; sizes in `vw` / `vh` of the window. Every text by `textContent`; SVG elements by `createElementNS`; nothing painted for `null`.

- [ ] **Step 1: Write the failing tests.**
  - Placement: `reportBounds({ x: 0, y: 0, width: 1920, height: 1080 })` → `{ x: 480, y: 38, width: 960, height: 140 }` (bottom 178, above the centred 1280 × 720 client's top at 180); `{ 1728 × 1117 }` → `{ x: 432, y: 39, width: 864, height: 145 }` (bottom 184 < 198); **plan 21's and 23's values are unchanged**: `BLOCK` `{ width: 0.30, height: 0.065 }`, `DEFAULT_POSITION` `{ droite: 0.004, haut: 0.03 }`, `CARD` `{ width: 0.36, height: 0.13, top: 0.035 }`, and `ui/coach.html` still holds `--fps-gap: 28vw` and `width: 15.6vw; height: 31vh`; `shouldShowReport` true only open, not hidden, front `"jeu"`.
  - View (happy-dom): `"<img src=x onerror=alert(1)>"` as a row shows as text (`querySelector("img") === null`); three rows paint three `#rows > div`; a curve of three points paints one `polyline` whose `points` attribute has three pairs and one `circle` per tip; `curve: null` hides `#curve`; `null` clears everything; a view that `reportViewOf` refuses paints nothing.
  - Window (fake `BrowserWindow`): options `focusable: false`, `show: false`; `setIgnoreMouseEvents` called with exactly `[true]`; `show()` calls `showInactive` only (never `show` or `focus`); bounds are `reportBounds`; only `reportViewOf`-accepted values are sent, a forged one as `null`; `destroy()` closes it for good.
- [ ] **Step 2: Run** the three files. Expected: FAIL. **Step 3: Implement.** **Step 4: Run** them, `npm run build`, then the full suite. Expected: PASS, `dist/ui/coachReport.html` and `dist/ui/coachReport.js` exist.
- [ ] **Step 5: Commit** `feat(ui): add the click-through post-game report window above the League client`

### Task 7 [opus]: the reminder in the next champion select on the same champion

**Files:**
- Modify: `app/core/coach/card.ts` (the reminder row), `app/core/coach/pregame.ts` (`PregameCtx.lessons`, `PregameState.champion`, readiness), `app/electron/coachWiring.ts` (only `makePregame`'s `ctx()` gains `lessons: () => []` so the build stays green; T10 gives it the gated store)
- Test: `app/core/tests/coachCard.test.ts`, `app/core/tests/coachPregame.test.ts`

**Interfaces:**
- Consumes: `LessonKind`, `pointsRow` (T3); the T2 short labels; plan 23's `planCard`, `planRows`, `stepPregame`, `offerOpen`.
- Produces:
```ts
// core/coach/card.ts — the options of planRows / planCard gain:
//   lessons?: readonly LessonKind[]        (absent: [])
export function planCard(p: PreGamePlan | null, o: { plan: boolean; runes: boolean; offer: Offer | null; lessons?: readonly LessonKind[] }): CardView | null;
// core/coach/pregame.ts
export interface PregameCtx { lists: ClientLists | null; builds: Builds; model: WinModel | null; on(f: CoachFunction): boolean;
  lessons(champion: string): readonly LessonKind[] }        // [] when none or when apresPartie is off (the wiring's gate, T10)
export interface PregameState { /* plan 23's fields */ champion: string | null }   // the key of the player's locked champion in this run
```

Rules:
- Card: the reminder row is `pointsRow(lessons.map((k) => t(\`coach.lesson.short.${k}\`)), CARD_ROW_MAX)`, placed **after the plan rows (after the CS target) and before the rune rows**; it is shown whatever the `plan` switch says (it belongs to `apresPartie`) and counts as a reason to show the card (like a row backed by the table: plan 23's B-M11). **When the rows would exceed `CARD_ROWS`, the strong / weak row is left out first**, so the reminder never pushes the rune offer off the card (plan 23's R23 stays fail-closed). With `p === null` and a reminder, the card is that row alone (`offer: null`).
- Session: on `select`, `champion` = `ctx.lists?.champions.get(view.champion)?.key ?? null` (`view.champion` null → `null`); the reminder is `champion ? ctx.lessons(champion) : []`, asked each time the card is built (so a switch change takes effect at the next `settings` step). Readiness becomes: `s.ready ||` (`s.view !== null` and (`s.plan !== null` or a reminder exists) and (`s.plan?.opponent?.sure === true` or `s.view.timer === "finalization"`)). The card is built when ready and (`s.plan` or a reminder). **No new phrase:** the first non-null card of the run says `planReady` as before; a swap, a switch or the reminder changing updates the card silently (R24 unchanged). `PREGAME_START.champion` is `null`; a new run clears it.

- [ ] **Step 1: Write the failing tests** (plan 23's fixtures and its `ctx` builder, which gains `lessons: () => []`):
  - Card (fr, the T8 plan of plan 23): with `lessons: ["cs", "vision"]` and the offer open → rows exactly `["Face à Darius : 46 % sur 52 parties", "Départ : Lame de Doran ou Bouclier de Doran", "Objectif : 7 sbires/min", "À retenir : sbires · vision", "Runes : Conquérant · Poigne de l'immortel", "« oui » importe Conquérant"]` and `offer: 5` (**this test fails when the strong / weak row is not dropped first**); a plan without strong / weak rows keeps every row; four kinds → `"À retenir : morts tôt · sbires · vision · participation"`; en `"To work on: CS · vision"`; `planCard(null, { …, lessons: ["vision"] })` → `{ kind: "plan", rows: ["À retenir : vision"], offer: null }`; `lessons: []` → plan 23's rows, unchanged (its tests green); `plan` off with a reminder → the reminder then the rune rows.
  - Session: `a lesson for Garen rides on the plan card` (Darius sure during bans → the card holds the reminder, `say: "planReady"` once); `the empty table: the reminder alone at finalization` (`EMPTY_BUILDS`, `fullChampSelect()` → `rows: ["À retenir : sbires · vision"]`, `planReady` once; during bans nothing); `a swap to Darius takes Garen's reminder away silently`; `settings with lessons now [] removes the row, no phrase`; `no lists: no reminder`; **`offerOpen` is true with six plan rows and a reminder** (the offer row survives); `the reminder for another champion is never shown` (`ctx.lessons` answers only for "garen", the player locks Darius → no row).
- [ ] **Step 2: Run** both files. Expected: FAIL. **Step 3: Implement** (`graphify explain "planCard"`, `graphify explain "stepPregame"` first). **Step 4: Run** both and the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(skills): remind the points to work on in the next champion select on the same champion`

## Lot C: reading, listing, wiring

### Task 8 [opus]: read the end-of-game stats once per game end

**Files:**
- Modify: `app/electron/coach/lcuWatcher.ts`
- Test: `app/electron/tests/coachLcuWatcher.test.ts`

**Interfaces:**
- Consumes: `parseEog`, `EogStats`, `LCU_PATHS.eog` (T1); plan 23's watcher.
- Produces:
```ts
export const EOG_TRIES = 5;
export interface LcuWatcher { /* plan 23's members */ subscribeEog(l: (s: EogStats) => void): () => void }
export function createLcuWatcher(o: { /* plan 23's options */ wantsEog?(): boolean }): LcuWatcher;   // absent: never (T11 wires it)
```

Rules:
- Entering `endOfGame` (a phase read `endOfGame` when the previous one was not) arms `EOG_TRIES` tries **when `wantsEog()`**. In each later round whose phase is `endOfGame` (the idle round, every `LCU_POLL_IDLE_MS`), with tries left: **`wantsEog()` is asked again right before the request** (false: tries cleared, nothing read), then one `get(c, "eog")`; a body that `parseEog` accepts goes to every `subscribeEog` listener once and clears the tries; anything else costs one try. The first try is in the round that read the phase.
- End-of-game failures never count toward the `shape` notice, never end a followed select, never halt the watcher; a 401 / 403 or a TLS failure on `eog` follow plan 23's rules for every read. Leaving `endOfGame` clears the tries. `stop()` and `wanted()` false clear them.
- Logs: `lcu eog ok` or `lcu eog none` once per end of game; never the body, the port or the password.
- Plan 23's champion-select behaviour is unchanged.

- [ ] **Step 1: Write the failing tests** (fake client and lockfile, fake timers, each answer delayed 0–300 ms by a seeded generator):
  - `entering end of game reads eog and gives it once`: phases `inProgress` then `endOfGame` → one `eog` request, one listener call with `rawEog()`'s stats, no further `eog` read while the phase stays `endOfGame`.
  - **`not wanted: no eog read at all`** (`wantsEog: () => false`, and `wantsEog` absent; **this test fails when the check is removed**).
  - **`turned off between two tries: no further read`** (404 on the first try, `wantsEog` false before the second → one request only).
  - `a 404 then a body: given on the second try`; `five failures: no more reads, nothing given, no notice, and the next champion select is still followed`.
  - `a second game's end reads again`; `a refused body (two player teams) costs a try`; `the eog body and the password are never logged`.
  - Plan 23's watcher tests pass unchanged.
- [ ] **Step 2: Run** `npx vitest run electron/tests/coachLcuWatcher.test.ts`. Expected: FAIL. **Step 3: Implement** (`graphify explain "createLcuWatcher"` first). **Step 4: Run** it and the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(electron): read the client's end-of-game stats once per game end`

### Task 9 [opus]: list the post-game report switch

**Files:**
- Modify: `app/core/coach/settings.ts` (`COACH_AVAILABLE`), `app/core/menu.ts` (`COACH_WORDS`), `app/core/orchestrator.ts` (the coach page's kanji only)
- Test: `app/core/tests/coachSettings.test.ts`, `app/core/tests/menuCoach.test.ts`, `app/core/tests/orchestratorCoachMenu.test.ts`, `app/electron/tests/coachWiring.test.ts`

**Interfaces:**
- Consumes: `tray.coach.fn.apresPartie` (T2); plan 22's `listedFunctions`, `coachMenuItem`, `listedOnly`, the coach page.
- Produces:
```ts
// core/coach/settings.ts
export const COACH_AVAILABLE = ["objectifs", "duel", "objets", "bilans", "plan", "runes", "profils", "apresPartie", "pourcentage", "surnombre"] as const satisfies readonly CoachFunction[];
// listedFunctions, effective, WITHDRAWN: unchanged (apresPartie is « courant » and needs no model)
```

Rules: kanji `apresPartie: "戦評"`. Voice word `["coach:apresPartie", /\b(?:apres partie|post game|report)\b/]` placed in `COACH_WORDS` **before** `coach:bilans` (« le bilan d'après-partie » contains « bilan »). The stored settings shape does not change (`apresPartie` is already a key of `COACH_FUNCTIONS` and of `COACH_DEFAULTS.fonctions`).

- [ ] **Step 1: Write the failing tests** (and update plan 23's assertions that said otherwise):
  - Settings: `COACH_AVAILABLE` equals the ten above and still ends with `"pourcentage", "surnombre"`; `listedFunctions(on(), { modelReady: false })` → `["objectifs", "duel", "objets", "bilans", "plan", "runes", "profils", "apresPartie"]` (no model needed); `withdrawn: new Set(["apresPartie"])` → not listed and `effective(on(), "apresPartie", new Set(["apresPartie"])) === false`; `COACH_DEFAULTS.fonctions` keys unchanged.
  - Voice: `coachPageSpoken("désactive le bilan d'après-partie")` → `{ key: "coach:apresPartie", on: false }`; `"active le post-game report"` → `{ key: "coach:apresPartie", on: true }`; `"désactive les bilans"` → `{ key: "coach:bilans", on: false }` (unchanged).
  - Ring page: the coach on, personal level off → node keys `["coachActif", "coach:objectifs", "coach:duel", "coach:objets", "coach:bilans", "coach:plan", "coach:runes", "coach:profils", "coach:apresPartie", "coachPersonnel", "retour"]`.
  - Tray: « Bilan d'après-partie » right after « Profils des joueurs » (before the « Clé Riot » submenu); `listedOnly`: `set("apresPartie", false)` writes when listed.
- [ ] **Step 2: Run** the four files. Expected: FAIL. **Step 3: Implement** (`graphify explain "listedFunctions"`, `graphify explain "coachPageSpoken"` first). **Step 4: Run** them and the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(orchestrator): list the post-game report switch`

### Task 10 [opus]: the report in the coach's wiring, and its lessons

**Files:**
- Modify: `app/electron/coachWiring.ts` (`makeReport`, `CURVE_NEEDS`, `REPORT_MAX_MS`, `EOG_SLACK_S`; `makePregame` gains `lessons`). `recordCurve` and `attachWinModel` stay as they are until T11 switches `main.ts` over.
- Test: `app/electron/tests/coachWiring.test.ts` (plan 22's three `recordCurve` assertions are written again against `makeReport`)

**Interfaces:**
- Consumes: `stepFollow`, `lessonsOf`, `planFor`, `GameFacts`, `Follow` (T3); `LessonStore`, `LessonKind` (T3, T4); `reportView`, `ReportView` (T5); `CoachReportPort`, `shouldShowReport` (T6); `EogStats` (T1); `LcuWatcher` (`subscribe`, `subscribeEog`, `lists`) (T8); `stepCurve`, `CURVE_START`, `Curve` (plan 22); `Coach`, `effective`, `COACH_JP`, `buildKey`, `MatchPlan`.
- Produces:
```ts
// electron/coachWiring.ts
export const REPORT_MAX_MS = 300_000; export const EOG_SLACK_S = 30;
/** The function the curve and its tipping points need besides apresPartie and a usable model (see the plan's « For the owner to decide »). */
export const CURVE_NEEDS: CoachFunction = "pourcentage";
export interface Report { active(): boolean; setHidden(on: boolean): void; onCategory(c: Category): void; settingsChanged(): void; curve(): Curve | null; dispose(): void }
export function makeReport(d: {
  settings(): CoachSettings; coach: Pick<Coach, "subscribe">; model: WinModel | null; plan(): MatchPlan | null;
  lcu: Pick<LcuWatcher, "subscribe" | "subscribeEog" | "lists"> | null; window(): CoachReportPort; lessons: Pick<LessonStore, "write">;
  speak(jp: string): void; today(): string; log(line: string): void;
}): Report;
// makePregame's dependencies gain:  lessons?(champion: string): readonly LessonKind[]   (absent: no reminder; T11 wires the store)
```

Rules for `makeReport` (one run per game; every handler in a try: a throw logs `report-error` once per launch and closes the report, the coach's other listeners untouched):
- **`start`**: closes any open report; a new run; `follow = stepFollow(null, e)`; the curve state reset; `plan = planFor(d.plan(), champion)` (read once, here: `Pregame.matchPlan()` holds only the plan of the champion played while `plan` is on).
- **`tick`**: `stepFollow`, and `stepCurve` when `d.model` exists, each in its own try; a curve that throws logs `curve-error` once per launch and drops that game's curve only (plan 22's behaviour).
- **`end`**: the curve's `done` is kept for `curve()` only when `effective(settings, "apresPartie")` at that moment (plan 22's `recordCurve` semantics, so `__sageCoach.curve` keeps working). When `facts` is not null, the coach is `actif` and `effective(settings, "apresPartie")` (**re-checked here**): (1) `lessons.write(facts.champion, lessonsOf(facts, plan), d.today())`, `apresPartie` re-checked right before the call; `false` logs `lessons-write-failed` once per launch; (2) the report opens with `{ facts, plan, curve, eog: null }` kept, its view `reportView({ …, itemName }, { curve: curveOn() })` with `curveOn = () => effective(settings, CURVE_NEEDS) && d.model !== null`, `itemName(id) = d.lcu?.lists()?.items.get(id)?.name ?? null`; the view is sent; the bound `REPORT_MAX_MS` starts; (3) **`reportReady` is spoken only if the window is shown at that moment** (`actif` and `shouldShowReport({ open, hidden, front })`); a report first shown later says nothing.
- **End-of-game stats** (`subscribeEog`): taken only while a report of the current run is open without stats, when `buildKey(d.lcu.lists()?.champions.get(s.champion)?.key ?? "") === buildKey(facts.champion)` and `|s.seconds − facts.seconds| <= EOG_SLACK_S`; the view is rebuilt with them and sent, **silently**. Anything else is dropped.
- **Closing**: the client's next `select` input, the coach's next `start`, the bound, `settingsChanged()` with the coach off or `apresPartie` off. Closing clears the bound, sends `null` (only if a view was sent) and hides.
- **Showing**: `shown = open && actif && shouldShowReport({ open, hidden, front })`, applied on every change; `setHidden` and `onCategory` re-apply; « montre » shows an open report again without a phrase. `settingsChanged()` with both on rebuilds the view from the kept facts (the curve appears or goes with `CURVE_NEEDS`) and sends it only if it differs, silently. `active()` = `shown`.
- **`dispose`**: every subscription removed, the bound cleared, the window destroyed if it was made.

Rule for `makePregame`: its `ctx().lessons` is `(c) => effective(settings(), "apresPartie") && d.lessons ? d.lessons(c) : []`, the store's read in a try (a throw: `[]`). **With `apresPartie` off the store is never read.**

- [ ] **Step 1: Write the failing tests** (fake coach stand-in emitting events, fake watcher, fake window recording calls, a memory `LessonStore`, fake timers; snapshots from T3):
  - `a won game shows the report and says reportReady once` (rows as T5's « without a plan »; `speak` called once with `COACH_JP.reportReady`; the store got `("Garen", ["vision"], today)`).
  - **`apresPartie off: no report, no lessons write`** (**fails when the switch check is removed**); **`turned off between the last tick and the end: nothing written, nothing shown`** (re-check).
  - `a remake (4:10) or an abandoned game: nothing shown, nothing written`.
  - `the report goes after REPORT_MAX_MS`; `the next champion select closes it`; `the next game's start closes it`.
  - `« cache » before the end: nothing shown and nothing said; « montre »: shown, still nothing said`; `the front app not a game: hidden; back within the bound: shown again`.
  - `the end-of-game stats of the same game add the damage silently` (the last view's extras row ends with `"30 % des dégâts"`, `speak` still called once); `stats of Darius, or 300 s off, are dropped`; `stats arriving after the next select are dropped`.
  - **`the curve shows only with pourcentage on and a model`** (personal level off → `curve: null`; on with `goldModel()` → a curve; **`model: null`** (the installed app's placeholder) → `curve: null` and the other rows shown); `pourcentage turned on while open: the curve appears, no phrase`.
  - `the plan of another champion is not compared` (`plan()` gives Darius's → rows as without a plan).
  - Plan 22's three curve assertions, against `makeReport`: `curve() keeps the last game's curve` (start, ticks, end Win → `curve().result === "Win"`; a second game replaces it); `apresPartie off at the end: curve() null`; `a throwing model: curve-error logged once, curve() null, the report still shown without a curve, the next game recorded`.
  - `a lessons write that fails: logged once, the report still shown`; `a handler that throws: report-error logged once, the report closed, the in-game coach's other listeners still called`.
  - `makePregame`: **`with apresPartie off the store's read is never called`** during a whole select; on → the reminder row reaches the card; `lessons` absent → no reminder, plan 23's wiring tests unchanged.
- [ ] **Step 2: Run** `npx vitest run electron/tests/coachWiring.test.ts`. Expected: FAIL. **Step 3: Implement** (`graphify explain "recordCurve"`, `graphify explain "makePregame"` first). **Step 4: Run** it and the full suite. Expected: PASS (`main.ts` untouched: `makeReport` is not wired yet).
- [ ] **Step 5: Commit** `feat(electron): show the post-game report after a game and keep its points to work on`

### Task 11 [opus]: wire the report into the app, e2e

**Files:**
- Create: `app/e2e/coachReport.test.ts`
- Modify: `app/electron/main.ts` (lessons store, report window, `makeReport`, the watcher's `wanted` and `wantsEog`, `makePregame`'s `lessons`, orchestrator `coach` option, category fan-out, `coachChanged`, quit, fake hooks), `app/electron/coachWiring.ts` (`recordCurve` removed: `makeReport` records the curve now; `attachWinModel` keeps the chip only), `app/e2e/fakeLcuServer.ts` (state `eog`, `paths`), `app/electron/tests/coachFakeLcu.test.ts`
- Test: `app/e2e/coachReport.test.ts`, `app/electron/tests/coachFakeLcu.test.ts`, `app/electron/tests/coachWiring.test.ts` (plan 22's `recordCurve` tests and `attachWinModel`'s curve assertions removed: T10's `makeReport` tests hold the same assertions); `app/e2e/coach.test.ts` and `app/e2e/coachPregame.test.ts` unchanged and green

**Interfaces:**
- Consumes: everything above; `orch.coachSpeak`, `orch.announce`; `devFakeRun`.
- Produces:
```ts
// electron/coachWiring.ts
export function attachWinModel(coach: Coach | null, model: WinModel | null, o: { log(line: string): void }): void;   // feedChip only
// recordCurve: removed
// e2e/fakeLcuServer.ts
export interface FakeLcuState { /* plan 23's fields */ eog: unknown }             // GET LCU_PATHS.eog answers it; default rawEog(); null → 404
export interface FakeLcu { /* plan 23's members */ readonly paths: string[] }     // every GET path, in order
// main.ts, fake mode only: globalThis.__sageCoach gains report(): ReportView | null (the last view sent); curve() reads report.curve()
```

Rules (`main.ts`):
- `const lessons = lessonFile(join(app.getPath("userData"), LESSONS_FILE))` (a temporary userData in e2e).
- The LCU watcher: `wanted` adds `"apresPartie"` to its list; `wantsEog: () => coachNow.actif && effective(coachNow, "apresPartie")`.
- The report window is created at its first use: `createCoachReport({ BrowserWindow, display: () => screen.getPrimaryDisplay().bounds, preload: join(here, "coachReportPreload.cjs"), page: join(here, "../ui/coachReport.html") })`, wrapped (as the card's port) to remember the last view for the fake hook.
- `const report = coach ? makeReport({ settings: () => coachNow, coach, model: winModel, plan: () => pregameRef?.matchPlan() ?? null, lcu: lcuWatcher, window: reportWindow, lessons, speak: coachSpeak, today: () => dayOf(new Date()), log: coachLog }) : null`, built after `makePregame` (so its coach listener runs after the pre-game one).
- `makePregame({ …, lessons: (c) => lessons.read(c, dayOf(new Date())) })`.
- `attachWinModel(coach, winModel, { log: coachLog })`; the orchestrator option `coach.active` adds `reportRef?.active()`, `setHidden` fans out to the report; `onCategory` adds `report?.onCategory(c)`; `coachChanged` adds `report?.settingsChanged()`; quit disposes the report (no curve to dispose any more); fake hooks `curve: () => report?.curve() ?? null`, `report: () => lastReport`.
- `package.json` already builds the page (T6); `coachReportPreload.cts` is compiled by `tsc` with the other preloads.

- [ ] **Step 1: Extend the fake LCU and its test:** `GET /lol-end-of-game/v1/eog-stats-block` answers `state.eog` (`null` → 404); `paths` lists every GET path in order; `coachFakeLcu.test.ts`: `eog answers rawEog() by default and 404 when null`, `paths records the reads`. Run `npx vitest run electron/tests/coachFakeLcu.test.ts`: FAIL, implement, PASS.
- [ ] **Step 2: Wire `main.ts`** as above (`graphify explain "attachWinModel"`, `graphify explain "createLcuWatcher"` first), then remove `recordCurve` and `attachWinModel`'s curve with their tests. Run `npm test && npm run typecheck`. Expected: PASS, and `grep -rn "recordCurve" app/{core,electron,ui}` finds nothing.
- [ ] **Step 3: Write `app/e2e/coachReport.test.ts`** (hidden, `fakeEnv`, plan 23's `rig` and `launch` pattern: one fake LCU sharing its certs with a fake Live API, the lockfile and builds file in the test dir, front set with `__sageFakeFront("jeu")`; the Live API serves `rawGame()` at 18:50 and 19:01, then a sample at 20:01 whose events end with `{ EventID: 9, EventName: "GameEnd", EventTime: 1201, Result: "Win" }`; screenshots only with `SAGE_E2E_SHOTS`):
  - `a won game shows the report` (coach on, no lockfile): the `coachReport.html` page's `#rows > div` read `["À retenir : vision 0,4/min", "Sbires 4,0/min", "Vision 8 · participation 83 %"]`; `__sageCoach.said` holds `"告。試合の分析があります。"` exactly once; `<ud>/coach-lessons.json` parses to `champions.garen.points` `["vision"]`, its mode is `0600`, and its text contains none of `Joueur`, `TEST`, `#`.
  - `the full report with the plan and the end-of-game stats`: phases `ChampSelect` (`fullChampSelect()`), `InProgress`, the game, then `EndOfGame` → rows `["À retenir : sbires 4,0/min (objectif 7) · vision 0,4/min", "Sbires 4,0/min · plan : 7", "Plan : Trinité — · Briseur de foulées — · Gage de Sterak —", "Vision 8 · participation 83 % · 30 % des dégâts"]`; the phrase still said once; `lcu.paths` holds the end-of-game path once.
  - `the next champion select shows the reminder`: then phase `ChampSelect` again → `__sageCoach.report()` is `null` and the card's `#plan` rows are `["Face à Darius : 46 % sur 52 parties", "Départ : Lame de Doran ou Bouclier de Doran", "Objectif : 7 sbires/min", "À retenir : sbires · vision", "Runes : Conquérant · Poigne de l'immortel", "« oui » importe Conquérant"]`; a second launch on the same user-data dir gives the same rows (read from the file).
  - **`the post-game report off: nothing shown, nothing written, no end-of-game read`** (`fonctions.apresPartie: false`): no report view after the game, no `coach-lessons.json`, `lcu.paths` never holds the end-of-game path.
  - `with the personal level on, the curve is drawn` (`personnel`, `personnelAverti`; the fake run accepts the placeholder): `#curve polyline` has three point pairs; **with the personal level off, `#curve` is hidden** and `__sageCoach.curve()` still deep equals plan 22's `{ points: [{ minute: 18, pct: 58 }, { minute: 19, pct: 58 }, { minute: 20, pct: 58 }], tips: [], result: "Win", joinedAt: 18 }`.
  - `a remake shows nothing` (GameEnd at 250 s: no view, no file).
  - Every test ends with `hidden(app)`: no window visible or focused.
- [ ] **Step 4: Run** `cd app && npm run build && RUN_E2E=1 npx vitest run e2e/coachReport.test.ts e2e/coachPregame.test.ts e2e/coach.test.ts e2e/smoke.test.ts`. Expected: PASS, no window on screen.
- [ ] **Step 5: Commit** `feat(electron): wire the post-game report into the app`

## Lot D: documents and closing

### Task 12 [haiku]: documents

**Files:**
- Modify: `docs/PRIVACY.md`, `docs/PRIVACY.fr.md`, `README.md`, `README.fr.md`, `docs/ameliorations.md`

- [ ] **Step 1: PRIVACY (en and fr, same content)**, in « League of Legends coach (optional) »: after a game, with « Post-game report » on, the coach shows a report computed on your Mac from what it already read during the game; at the client's end-of-game screen it reads the client's end-of-game stats once (only your damage to champions and your team's total; no name, no other player's id is read); the report stays in memory and is gone at the next game; the points to work on are kept in `coach-lessons.json` in the Sage's data folder: for each champion, the day and up to three kinds of point (no name, no number, no game), at most 40 champions and 60 days, readable by you only, never exported or sent; turning « Post-game report » off stops the end-of-game read and the use of that file; deleting the file forgets the points; nothing goes to Claude or Codex. The §3 table is unchanged (nothing sent).
- [ ] **Step 2: README (en and fr)**, coach subsection: what the report shows and where (above the client, click-through, gone at the next champion select or after five minutes, « cache » hides it), that the curve and its tipping points need the personal level and the trained model, that the points to work on come back on the champion-select card for the same champion.
- [ ] **Step 3: `docs/ameliorations.md`**, a section « Coach League (plan 24, à reprendre) » with unchecked lines: la courbe et ses trois bascules n'apparaissent qu'avec le niveau personnel et un modèle entraîné (plan 22 T14) — à trancher (`CURVE_NEEDS`) ; les dégâts viennent de l'écran de fin du client, le score de vision de l'API locale (`wardScore`) : à confirmer (T14) ; les minutes d'achat sont celles où le Sage a vu l'objet ; pas de bilan pour une partie quittée, perdue de vue ou de moins de 5 min ; le bilan ne se ferme qu'à la voix, à la sélection suivante, au début d'une partie ou après 5 min ; les règles et seuils des points à retenir sont des valeurs de départ ; un seul point peut être retenu (la spec dit deux ou trois) ; pas de résumé parlé du contenu (la voix japonaise ne fait que signaler) ; aucune commande pour oublier les points, sauf supprimer le fichier ; la table des builds vide (plan 23 T20) laisse le bilan sans « plan contre réel » ; chaque « à confirmer (plan 24 T14) ».
- [ ] **Step 4: Run** `cd app && npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `docs(skills): document the post-game report, its file and its limits`

### Task 13 [opus]: final review of the branch

- [ ] **Step 1: Read the whole diff of `feat/coach-apres-partie` against `main`** with the spec open, and check, with file and line for each finding: the five Review Focus lines each have a passing test that fails when its guard is removed; every requirement of « 3. Après la partie » maps to code (curve and three tipping points with their causes, CS per minute and items against the plan, the points to work on and their reminder, vision, damage, kill participation, the Sage window, the phrase); the end-of-game parser reads only T1's fields; every new client fact is in `lcuData.ts` with « to confirm (plan 24 T14) »; the lessons file holds exactly what Global Constraints says; every switch is re-checked before its I/O and off stops that I/O; the report window is click-through and never focusable; one phrase per report; no order in any new text; `coach.html`, `BLOCK`, `DEFAULT_POSITION`, `CARD` unchanged; no call to Riot's web API added; no `ForTests` identifier; `orchestrator.ts` gained only T9's kanji.
- [ ] **Step 2: Re-read the four rule sources named in the spec's « Contraintes »** (`developer.riotgames.com/policies/general`, `developer.riotgames.com/docs/lol` Game Integrity, Riot Support's memory-access article, Overwolf's League compliance guide) for: reading the client's end-of-game stats, a post-game win curve, keeping per-champion notes. A source that cannot be reached is reported to the user, not assumed. Anything forbidden goes into `WITHDRAWN` and is reported.
- [ ] **Step 3: Fix what is found**, one commit per fix (`fix(<scope>): …`), each with its test.
- [ ] **Step 4: Run** `cd app && npm test && npm run typecheck && npm run build && RUN_E2E=1 npx vitest run e2e/coachReport.test.ts e2e/coachPregame.test.ts e2e/coach.test.ts`. Expected: PASS.
- [ ] **Step 5: After the merge:** `cd app && npm run package`, reinstall, `graphify update .`. The branch stays only for T14 if it has not run.

### Task 14 [sonnet]: confirm against a real game (human gate)

Runs once the user has recorded one real game with both recorders (T1's gate), from champion select to the end-of-game screen. The curve part needs plan 22's T14 (trained weights) and the « plan contre réel » part plan 23's T20 (the builds table); each is checked when they exist, the rest at once.

**Files:**
- Create: `app/core/tests/fixtures/coach/lcu-eog-*.jsonl.gz` (anonymised, at most 400 KB each), `app/core/tests/coachReportRecordings.test.ts`
- Modify: only the lines marked « to confirm (plan 24 T14) », wherever they are (grep the whole `app/` for « to confirm (plan 24 T14) »): `app/core/coach/lcuData.ts`, `app/core/coach/postgame.ts`, `app/electron/coach/lcuWatcher.ts`, `app/core/coach/lcuAnonymise.ts`; `REPORT` in `app/core/coach/placement.ts`; `docs/ameliorations.md`

- [ ] **Step 1: Anonymise and commit excerpts:** `npm run coach:anonymise-lcu -- <raw> core/tests/fixtures/coach/lcu-eog-<name>.jsonl.gz` and plan 21's anonymiser for the Live API recording. The raw files never leave `data/`.
- [ ] **Step 2: Write `coachReportRecordings.test.ts`:** each `eog` sample either is a 404 or parses with `parseEog`; the first that parses names the champion the Live API recording's active player played and a `gameLength` within `EOG_SLACK_S` of its last game time; replaying the Live API recording's samples through plan 21's `stepSession` then `stepFollow` gives facts with a result, and `reportView` gives at least the CS and vision rows; no fixture holds `Joueur` outside the placeholders or a raw puuid (`lcuFixtureProblems` empty).
- [ ] **Step 3: Settle each « to confirm (plan 24 T14) »** from the recordings: the end-of-game path and field names, the local player among their team's players, the phases after a game, the time until the stats answer (tune `EOG_TRIES` if needed), `wardScore` against the vision score the client's end screen shows, the identity keys of the end-of-game body (add any other to the anonymiser, with its test), the front-app category of the client's end-of-game screen. Each constant changed with its test, in the file that carries the marker.
- [ ] **Step 4: On screen, with the user:** the report above the client's end-of-game screen at the user's resolution; it covers neither « Rejouer » nor the honor vote; the damage share matches the client's own numbers; the user's screenshot tunes `REPORT` if needed. Report to the user before any fix.
- [ ] **Step 5: Run** the full suite and the e2e, tick the matching lines of `docs/ameliorations.md`. **Commit** `test(skills): pin the post-game report on real anonymised recordings`

---

## Choices left to the builder, taken here

Each is my call, to be confirmed by the user.

- **No brain.** Every row is a fact computed on the Mac; nothing is sent to Claude (the spec allows it for « le bilan », it does not ask for it). Offline and instant; nothing ungrounded is shown as a fact.
- **Where each extra fact comes from:** kill participation from the Live API's scores (kills + assists over the team's kills); vision from the Live API's `wardScore`, shown as « Vision » (the spec's « balises »: the local API gives no ward count); damage from the client's end-of-game stats, as the player's share of their team's damage (the local API gives no damage). Without the client, the report has no damage part.
- **« À retenir »** is chosen by four fixed rules, in this order: three deaths or more before 15:00; CS per minute more than 0.5 under the plan's target (not for supports); vision under 0.5 per minute (1.5 for supports) in a game of 15 minutes or more; kill participation under 35 % with at least ten team kills. **One to three points**, the first that hold; a game with none shows no row and forgets the champion's old points.
- **What is kept:** only the kinds of point per champion and the day, on disk (`coach-lessons.json`), the latest game on that champion replacing the earlier one; no numbers, so the reminder says « À retenir : sbires · vision », and the report gives the numbers.
- **The reminder** is one row on plan 23's card in champion select, once the player's champion is locked and the card is ready (opponent sure or finalization); it rides on the `planReady` phrase; when the card is full, the strong / weak row gives way to it.
- **The window:** one click-through window in the band above the client, `REPORT = { width: 0.5, height: 0.13, top: 0.035 }`, shown from the game's end (a result and at least 5 minutes of game time), gone at the next champion select, the next game, after 5 minutes, or when switched off; « cache » hides it. It is not interactive, so it takes no click and no focus; it can only be dismissed by voice or time.
- **The voice:** one fixed Japanese phrase, `reportReady`, when the report first shows in view; no spoken content and no « bilan » voice command.
- **Items:** a « completed » item is one of at least `COMPLETED_MIN_GOLD` (2000), as plan 23's table; its minute is the first minute the Sage saw it in the inventory; an item already owned when the Sage joined a game in progress shows without a minute; items bought outside the plan are listed only when there is a plan.
- **The CS row** shows the game's CS per minute even without a plan (« Sbires 4,0/min »), with the target when the plan has one.
- **No report** for a game abandoned, lost from view, without a result, or shorter than 5 minutes (a remake); none of these writes a point.

## For the owner to decide

1. **The curve and its tipping points: « courant » or « usage personnel »?** The spec's table puts « bilan et courbe d'après-partie » in « courant » (« Ouvert à tous »), and plan 22 recorded the curve under `apresPartie`. The project rule given for this plan says anything derived from the win model belongs to `pourcentage`. This plan follows the project rule (`CURVE_NEEDS = "pourcentage"`): by default (personal level off) the report has no curve and no tipping point, so the spec's goal « un bilan d'après-partie qui montre où la partie a basculé » holds only for users who turned the personal level on. To follow the spec instead: `CURVE_NEEDS = "apresPartie"` and the T10 / T11 curve tests flipped. Either way, nothing shows until plan 22's T14 ships trained weights.
2. **« Peut être résumé à la voix ».** The spec's own voice rule (Japanese voice as a signal, no second voice engine) leaves the voice unable to say the content; this plan says one fixed phrase and lets the window carry the meaning. A spoken summary in the Sage's language would need the second voice engine the spec excludes.
3. **Keeping notes on disk.** The reminder « avant la prochaine partie sur le même champion » needs something kept across launches; this plan keeps kinds of point per champion for 60 days, nothing else. If even that is too much, the reminder can live in memory only (lost at each relaunch).
4. **One more client read, after the game.** The end-of-game stats are read through the LCU, which Riot tolerates but does not support (« not officially supported », already listed in `ameliorations.md`). It is gated by `apresPartie`, so withdrawing it takes the whole report; giving the damage its own switch would change the stored settings shape (`COACH_FUNCTIONS`), which no plan has done so far.
