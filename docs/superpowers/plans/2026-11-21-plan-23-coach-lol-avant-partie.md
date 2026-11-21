# Plan 23: League of Legends coach, pre-game Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> Each task reads alone. Tests first: red, then green. Status: proposed, waiting for the user's review.

**Goal:** Deliver the spec's « 1. Avant la partie »: detect champion select through the League client (LCU), show and say a short match plan (matchup, two or three rune pages and starting items, when the player is strong or weak, a CS-per-minute target), import the first rune page into one page the Sage owns after a spoken « oui », show the players' profiles (rank, win rate, favourite champions) at the loading screen with the user's own Riot key, give the « premier pourcentage » at the loading screen (personal level), and hand the planned item list and the CS target to messages n° 5 and n° 8.

**Architecture:**
- **Every LCU fact lives in one file, `core/coach/lcuData.ts`** (paths, field names, the lockfile format, the parsers that are the trust boundary). **No real League client has ever been observed:** each fact there is written from Riot's and the community's public documentation, marked `// to confirm (T19)`, and settled in T19 from a recording of a real client. A correction touches that one file and its tests.
- The LCU is found **from its lockfile in the League installation folder** (`/Applications/League of Legends.app/Contents/LoL/lockfile`), never from another process's command line and never from memory. Its HTTPS is verified **with the same pinning as the Live Client API**: T2 extracts plan 21's verified request out of `liveClient.ts` into `pinnedHttps.ts`, used by both clients, Riot's root certificate, no unverified path.
- A pure pre-game session (`core/coach/pregame.ts`) turns LCU polls into what the user sees and hears: one small click-through **card** window above the client during champion select and on the loading screen, hidden as soon as the game clock runs (the in-game coach of plans 21 and 22 then takes over, `coach.html` unchanged).
- **Plan content comes from public ranked games, aggregated by the maintainer**, like plan 22's model: build rows are saved by the same `coach:matches` fetch, `coach:builds` aggregates them into the committed table `core/coach/builds.ts`, **empty until T20**. An empty table gives no plan rows; nothing is invented. Rune, item and champion names come from the client's own local data (localised, current patch). The brain is not used.
- **One write to the client exists**: the rune page, only after « oui », only into the page the Sage created (its id kept in `userData/coach-runes.json` and its name « Grand Sage »), never a delete.
- **Riot's web API is named by one runtime module only, `electron/coach/riotWeb.ts`**, which sends the user's key (macOS Keychain, same path as the data key) to `*.api.riotgames.com` for the profiles, and only once the loading screen has begun.
- Pure logic in `app/core/coach/`; I/O in `app/electron/coach/`, `app/electron/coachWiring.ts`, `app/electron/coachCard.ts` and the maintainer scripts.

**Tech Stack:** TypeScript, Electron 44, `node:https` / `node:tls` / `node:zlib`, the global `fetch` (Riot web API, `redirect: "error"`), the macOS `security` tool (Keychain, as `core/dataKey.ts`), vitest, happy-dom, playwright e2e through `app/e2e/resources.ts`. **No new dependency.**

**Spec:** `docs/superpowers/specs/2026-11-11-coach-lol-design.md` (French, binding), section « 1. Avant la partie », and the lines of « Ce que l'utilisateur doit faire une fois » (the Riot key) and « Contraintes » (privacy). Executors read it, plan 21 (`docs/superpowers/plans/2026-11-11-plan-21-coach-lol-socle.md`) and plan 22 (`docs/superpowers/plans/2026-11-20-plan-22-coach-lol-pourcentage.md`) first.

**Consumed from plan 21:** `Team`, `Position`, `GameSnapshot`, `SnapshotPlayer` (`liveData.ts`); `CoachEvent` (`session.ts`); `MatchPlan`, `PlannedItem`, `CoachContext` (`messages.ts`); `itemMessage`, `checkMessage` (`msgPlan.ts`); `COACH_FUNCTIONS` (already holds `plan`, `runes`, `profils`), `COACH_AVAILABLE`, `effective`, `CoachSettings` (`settings.ts`); `Rect`, `shouldShow`, `BLOCK`, `coachBounds`, `DEFAULT_POSITION` (`placement.ts`); `COACH_JP`, `COACH_PHRASES` (`lines.ts`); `coachWord` (`words.ts`); `createLiveClient`, `LiveResponse`, `PeerInfo` (`liveClient.ts`); `RIOT_ROOT_CA_PEM` (`riotRootCa.ts`); `createCoachWindow` (`coachWindow.ts`); `RecordedLine`, `createRecorder` (`recorder.ts`), `AnonymiseError` (`anonymise.ts`); `cleanShort`, `cleanChampionName` (`core/untrusted.ts`); `Coach`, `makeCoach`, `coachMenuItem`, `tlsNotice` (`coachWiring.ts`); `CoachSwitches`, `coachWordHeard` (`orchestrator.ts`); `makeTestCerts` (`e2e/testCerts.ts`); `startFakeLive`, `scripted` (`e2e/fakeLiveServer.ts`); `rawGame` (`core/tests/coachFixture.ts`); `defaultRunner`, `Runner` (`core/dataKey.ts`).

**Consumed from plan 22:** `WinModel`, `percentOf`, `usableModel` (`winModel.ts`); `winModelOf` (`coachWiring.ts`: the placeholder weights are « no model » outside a development fake run); `listedFunctions`, `WITHDRAWN` (`settings.ts`); `inspectMatch` (`matchData.ts`); `gather`, `fetchItemPrices`, `createLimiter`, `KEY_SHAPE`, `riotUrls` (`scripts/coach/riotFetch.ts`); `store.ts`; `placeholderModel`, `goldModel` (`core/tests/coachWinFixture.ts`); `core/tests/coachNoWebApi.test.ts`.

**Left for plan 24 (build none of it):** the post-game window, « plan contre réel » (it will read `PreGamePlan` through `pregame.lastPlan()`, T11), « à retenir » and its reminder « avant la prochaine partie sur le même champion » (plan 24 adds that row to the card), `apresPartie` in `COACH_AVAILABLE`.

## Unverified facts (no real client has been observed)

Nothing below has been seen on a real League client or a real Riot answer. Each is written from public documentation as known when this plan was written, carries `// to confirm (T19)` (LCU, live web answers) or `// to confirm (T20)` (match-v5 fields for builds) in code, and is settled only from a recording:

- **Lockfile:** its path `/Applications/League of Legends.app/Contents/LoL/lockfile` on macOS; its format `LeagueClient:<pid>:<port>:<password>:https`; the Basic user `riot`.
- **LCU TLS:** that the client's certificate chains to Riot's published root (`riotgames.pem`, the one plan 21 pins) and names `127.0.0.1` in a way Node's `checkServerIdentity` accepts.
- **LCU endpoints and fields:** `/lol-gameflow/v1/gameflow-phase` and its values (`ChampSelect`, `GameStart`, `InProgress`, …); `/lol-gameflow/v1/session` → `gameData.queue.id`, `map.id`; `/lol-champ-select/v1/session` → `localPlayerCellId`, `isSpectating`, `myTeam[].{cellId, team, assignedPosition}`, `theirTeam[].championId`, `actions[][].{actorCellId, championId, completed, type}`, `timer.phase`; that team `1` is ORDER (blue); that enemy positions are not given; `/lol-summoner/v1/current-summoner` → `puuid`; `/riotclient/region-locale` → `region`; `/lol-game-data/assets/v1/champion-summary.json` → `{id, name, alias}` with `alias` equal to the Live API's champion key; `/lol-game-data/assets/v1/items.json` → `{id, name, priceTotal, from}`; `/lol-perks/v1/perks` → `{id, name}`; `/lol-perks/v1/styles` → `{id}`; `/lol-perks/v1/pages` → `{id, name, isEditable, current, primaryStyleId, subStyleId, selectedPerkIds}`; `/lol-perks/v1/inventory` → `ownedPageCount`; that `POST /lol-perks/v1/pages` with `current: true` creates and selects a page and answers it with its `id`; that `PUT /lol-perks/v1/pages/{id}` replaces one; the order of `selectedPerkIds` (four primary, two secondary, then the offense, flex and defense shards); the queue ids 400, 420, 430, 440, 490.
- **Timing:** that the loading screen is the phase `InProgress` (or `GameStart`) while the Live Client API still answers « loading » (plan 22's note).
- **Riot web API (documented by Riot, answers never seen):** spectator-v5 `active-games/by-summoner/{puuid}` answering at the loading screen with `participants[].{puuid, teamId, championId, bot}`, `gameQueueConfigId`, `mapId`; league-v4 `entries/by-puuid/{puuid}` with `queueType`, `tier`, `rank`, `wins`, `losses`; champion-mastery-v4 `champion-masteries/by-puuid/{puuid}/top?count=3` with `championId`.
- **match-v5 for builds (T20):** `teamPosition` values, the `perks.styles[].selections[].perk` and `perks.statPerks` shape, `totalMinionsKilled` + `neutralMinionsKilled`; Data Dragon's `into` / `maps` for « completed » items.
- **Activity:** that the champion-select window counts as category `"jeu"` (`activity.ts` maps « league client » and « league of legends »).

## Global Constraints

- **Game data comes only from the three allowed sources:** the local Live Client Data API (plans 21 and 22), the League client LCU (this plan, for champion select, the client's own lists, the rune page), Riot's web API with the user's own key (this plan, profiles only). **Never game memory, never injection, never an analysed screen capture.** The LCU is found from its lockfile only; no process list or command line is read.
- **Never tracked, in any form:** enemy ultimates, enemy summoner spells, enemy positions or movements, MMR / Elo. The champion-select parser never reads `spell1Id` / `spell2Id`, names, `puuid` or `summonerId` of any cell; the spectator parser never reads `spell1Id`, `spell2Id`, `perks` or `riotId`; the league parser never reads `leaguePoints`, streak or promotion fields. **A profile shows exactly: the public solo-queue tier and division, the solo-queue win rate with its game count, and the three champions of highest mastery.** No LP, no estimate of a hidden rating, no team average, no rank fed into the win model, the first percentage, a message or the brain.
- **No orders.** The card states facts and offers two or three choices; a choice row is shown only with at least two choices (spec: « toujours plusieurs choix »). T5 runs plan 21's order regex on every new text.
- **Never in the way of the game** (spec: « hors ligne ou sans réponse, le coach ne bloque jamais l'entrée en partie »): nothing in the pre-game path opens a dialog, takes focus or a click, or waits on an answer; every request is bounded by its timeout and the game starts whatever the coach knows.
- **The LCU is tolerated by Riot, not guaranteed:** a refused certificate, a refused password, or answers whose shape changed are **said once per launch** (`coach.notice.lcu`) and the coach continues without a pre-game plan. No lockfile (League not running, or installed elsewhere) is silence.
- **TLS is verified, never disabled.** The LCU client goes through `pinnedHttps.ts` with `RIOT_ROOT_CA_PEM`. `rejectUnauthorized: false`, `NODE_TLS_REJECT_UNAUTHORIZED`, `--ignore-certificate-errors` and `setCertificateVerifyProc` never appear (plan 21's scan test). If T19 sees the LCU's name refused, the only allowed fix is plan 21's: a `checkServerIdentity` that accepts exactly the observed name, the chain check kept.
- **The lockfile password** is read only to connect: never logged, never stored, never written to a recording, never sent anywhere but the `Authorization` header to `127.0.0.1:<port>`.
- **Writing to the client** happens only after a spoken « oui » (wake word or listening) while the offer is on the card in champion select. No setting writes silently (the spec allows none). It creates or replaces **only the page the Sage owns** (id saved in `userData/coach-runes.json` **and** name « Grand Sage » **and** editable). It never deletes a page; with no free page it writes nothing and says so. The LCU client has no delete method and `pinnedHttps` refuses any method but GET, POST, PUT.
- **Ranked anonymity:** nothing calls Riot's web API before the client's phase reaches the loading screen; champion select's identities are never read (spec: « les profils n'arrivent donc qu'à l'écran de chargement »).
- **The Riot key** is the user's own development key, pasted from the clipboard through the tray, kept in the macOS Keychain (`security`, as the data key), held in memory after the first read, sent only in the `X-Riot-Token` header to `https://<platform>.api.riotgames.com`, never logged, shown, written to a settings file or a recording. Without a key, or with a refused one, only the profiles go off, with one note per launch at most. Tests and e2e never touch the real Keychain (fake mode uses a memory store). **No runtime source outside `electron/coach/riotWeb.ts` names `api.riotgames.com` or `X-Riot-Token`; no runtime source names `RIOT_API_KEY` or Data Dragon** (T13 changes `coachNoWebApi.test.ts` to say so).
- **Grey zone, exactly as the spec's table:** `plan`, `runes`, `profils` are « courant » (on when the coach is on). The « premier pourcentage » is a win prediction: it belongs to `pourcentage` (« usage personnel », off by default, on only through the warning dialog) and needs a usable model, so **while plan 22's weights are placeholders the real app shows no first percentage**, exactly as it shows no chip. Every function goes through `effective`, `listedFunctions` and `WITHDRAWN` (the one withdrawal point).
- **Smallest footprint.** `app/ui/coach.html` and the existing `placement.ts` values (`BLOCK`, `DEFAULT_POSITION`, `coachBounds`) are **not modified** (T10 pins them). The card is one new click-through window, `CARD = { width: 0.36, height: 0.13, top: 0.035 }` of the primary display, centred, above the client window (which sits centred at 1280 × 720 by default); shown only in champion select and on the loading screen, only while the front app is a game; hidden by « cache »; gone when the game clock runs. Six rows at most; no row repeats what the client shows (the player's own champion and position are not written).
- UI text **only through `t()`**, fr **and** en with the same keys; `core/tests/i18n.test.ts` and `core/tests/noFrenchLiterals.test.ts` stay green. Spoken phrases are Japanese (`COACH_JP`), the card is in the Sage's language. **One phrase per moment:** one when the plan first shows in a champion select, one at the loading screen when the first percentage shows, one for the rune import's outcome; a champion swap, a profile arriving or a switch changed updates the card silently.
- **Untrusted text:** every string from the client or the web API (champion, item, rune names, Riot IDs, region, puuid) is validated in `lcuData.ts` / `riotWebData.ts` with `core/untrusted.ts` before it reaches a window, the voice, a log or the brain. Riot IDs are never read; puuids are opaque lookup keys held in memory only.
- E2E only through `app/e2e/resources.ts` (`SAGE_FAKE=1`, `SAGE_E2E_QUIET=1`), hidden windows, never on the user's screen, with the fake LCU of T4: `cd app && npm run build && RUN_E2E=1 npx vitest run e2e/<file>`. Fake-mode variables (`SAGE_COACH_LCU_LOCKFILE`, `SAGE_COACH_BUILDS_FILE`) are read only when `SAGE_FAKE=1`.
- **Realistic timing** in every test with a poll: LCU polls every 1000 ms plus 0–300 ms of latency, never perfectly regular ticks.
- **No new heavy dependency.** Ponytail ladder for every choice: YAGNI → reuse the codebase → stdlib / native → an installed dependency → minimal code.
- Full suite green at every task: `cd app && npm test && npm run typecheck`.
- Commits `type(scope): description` (scopes `skills orchestrator ui electron security`), English, imperative, no final period, explicit paths. **Never stage `.gitignore` or the root `settings.json`.**
- Before changing a function used in several places (`createLiveClient`, `createCoachWindow`, `coachMenuItem`, `itemMessage`, `checkMessage`, `coachWordHeard`, `dispatch`, `gather`, `fetchItemPrices`, `listedFunctions`): `graphify explain "<symbol>"` from the worktree root. After merge: `cd app && npm run package`, reinstall, then `graphify update .`.
- Worktree `/Users/naflase/.sage-worktrees/coach-avant-partie`, branch `feat/coach-avant-partie`; `cd app && npm ci` when `node_modules` is missing (never a link).
- Starting values (each lives in one named constant; the spec lets the builder tune them): `LOCKFILE_MAX_BYTES = 256`, `LCU_TIMEOUT_MS = 1500`, `LCU_MAX_BYTES = 8 * 1024 * 1024`, `LCU_POLL_IDLE_MS = 3000`, `LCU_POLL_SELECT_MS = 1000`, `LCU_FAILURES_MAX = 3`, `LCU_RECORD_EVERY_MS = 2000`, `STATIC_KEEP = 40`, `BUILD_MIN_GAMES = 20`, `MATCHUP_MIN_GAMES = 30`, `BUCKET_MIN_GAMES = 15`, `CHOICES_MAX = 3`, `START_S = 60`, `LENGTH_BUCKETS = [[0, 1500], [1500, 2100], [2100, null]]`, `STRONG_RATE = 0.52`, `WEAK_RATE = 0.48`, `OPPONENT_SURE = 0.75`, `OPPONENT_OTHER_MAX = 0.25`, `OPPONENT_MIN = 0.10`, `COMPLETED_MIN_GOLD = 2000`, `CARD = { width: 0.36, height: 0.13, top: 0.035 }`, `CARD_ROWS = 6`, `CARD_ROW_MAX = 60`, `PROFILE_ROW_MAX = 48`, `RIOT_WEB_TIMEOUT_MS = 5000`, `RIOT_WEB_MAX_BYTES = 512 * 1024`, `PROFILES_BUDGET_MS = 20_000`, `ACTIVE_GAME_TRIES = 4`, `ACTIVE_GAME_EVERY_MS = 5000`.
- Task tags: `[haiku]` mechanical, `[sonnet]` standard, `[opus]` core or security. Each task is reviewed by sonnet; `[opus]` tasks and the final review by opus.

## Review Focus

1. **Writing to the client.** A « oui » with no offer on the card, a « oui » that answers the Sage's own confirmation, two « oui » in a row, a « oui » after a champion swap, a full rune book, a user's own page named « Grand Sage », the Sage's page renamed by the user, a forged path or method: never a write outside the one owned page, never a DELETE, never a write without « oui ». Tests in T2, T12 and T16.
2. **The client fails, lies or changes.** No lockfile, a stale lockfile (401), a certificate from another CA, a champion-select body whose shape changed, a hostile champion, item or rune name, an `items.json` of 9 MB: no card, no throw, the notice said once per launch at most, never the password or a body in a log. Tests in T1, T2 and T16.
3. **Anonymity and data never tracked.** Riot's web API called during champion select; champion-select cells carrying puuids, names and summoner spells; a spectator answer with enemy spells and perks; a league entry with LP and streaks: nothing of it is read, kept or shown; no web call before the loading screen; no rank reaches the model, the first percentage or a message. Tests in T1, T9, T14 and T16.
4. **The Riot key.** Missing, malformed, expired (401), pasted twice, the Keychain refusing, a test run: profiles off with one note per launch at most, the key only in `X-Riot-Token` to `*.api.riotgames.com`, never in a URL, a log or a file of the Sage, the web API named by one module only, e2e on a memory store. Tests in T13 and T14.
5. **Saying too much, or about the wrong game.** A champion swap in finalization, a dodge then a second champion select, the loading card after a dodge, the plan of a dodged select reaching message n° 5 in a game on another champion, the first percentage from placeholder weights in the installed app, the first percentage and the plan phrase on the same moment: one phrase per moment, the card updated silently, the plan only for the champion actually played, nothing from placeholder weights outside a development fake run. Tests in T8, T9, T11 and T16.

## File Structure

| File | Responsibility |
|---|---|
| `app/core/coach/lcuData.ts`, `app/core/tests/coachLcuFixture.ts` | Every LCU fact (paths, fields, lockfile) and its parsers: the trust boundary; raw test bodies |
| `app/electron/coach/pinnedHttps.ts`, `app/electron/coach/liveClient.ts` | The one verified HTTPS request of both local APIs (extracted from plan 21) |
| `app/electron/coach/lcuClient.ts` | Lockfile reading, the LCU client: reads, and the two rune-page writes only |
| `app/electron/coach/lcuRecorder.ts`, `app/core/coach/lcuAnonymise.ts`, `app/scripts/coach-record-lcu.ts`, `app/scripts/coach-anonymise-lcu.ts` | Hand-run recording of a real client, identities replaced before any commit |
| `app/e2e/fakeLcuServer.ts` | Fake LCU for e2e (never shipped) |
| `app/core/locales/{fr,en}.coach.ts`, `app/core/coach/lines.ts` | Card texts, notices, tray labels, four Japanese phrases |
| `app/core/coach/buildTable.ts`, `app/core/coach/builds.ts`, `app/core/tests/coachBuildFixture.ts` | The committed builds table (empty until T20), its loader and lookups |
| `app/core/coach/buildData.ts`, `app/scripts/coach/riotFetch.ts`, `app/scripts/coach/store.ts`, `app/scripts/coach-builds.ts` | Maintainer: build rows from public games, aggregation, the table module |
| `app/core/coach/matchPlan.ts`, `app/core/coach/messages.ts`, `app/core/coach/msgPlan.ts` | The plan of a champion select; the planned items for messages 5 and 8 |
| `app/core/coach/firstPercent.ts` | The « premier pourcentage » at 0:00 from the two teams |
| `app/core/coach/card.ts`, `app/core/coach/placement.ts`, `app/electron/clickThroughWindow.ts`, `app/electron/coachCard.ts`, `app/electron/coachCardPreload.cts`, `app/ui/coachCard.{html,ts}`, `app/ui/coachCardView.ts` | The card: rows, bounds, window, page |
| `app/core/coach/pregame.ts` | The pre-game session: what to show and say, and when |
| `app/electron/coach/runeWriter.ts`, `app/core/coach/words.ts`, `app/core/orchestrator.ts` | The rune import and its « oui » |
| `app/core/coach/limiter.ts`, `app/core/coach/riotWebData.ts`, `app/electron/coach/riotKey.ts`, `app/electron/coach/riotWeb.ts`, `app/electron/coach/profiles.ts` | The Riot key, the one runtime client of Riot's web API, profiles |
| `app/core/coach/settings.ts`, `app/core/menu.ts`, `app/electron/coachWiring.ts` | Listing the three functions, the Riot key menu |
| `app/electron/coach/lcuWatcher.ts`, `app/electron/coachWiring.ts`, `app/electron/main.ts`, `app/e2e/coachPregame.test.ts` | Polling the client, wiring, e2e |

Tests follow the repo: `app/core/tests/coach*.test.ts`, `app/electron/tests/coach*.test.ts`, `app/ui/tests/coach*.test.ts`, `app/scripts/tests/coach*.test.ts`, `app/e2e/coachPregame.test.ts`.

---

## Lot A: the League client

### Task 1 [opus]: every LCU fact in one file, and its parsers

**Files:**
- Create: `app/core/coach/lcuData.ts`, `app/core/tests/coachLcuFixture.ts`
- Modify: `app/core/untrusted.ts` (`cleanGameName`)
- Test: `app/core/tests/coachLcuData.test.ts`, `app/core/tests/untrusted.test.ts`

**Interfaces:**
- Consumes: `Team`, `Position` (`liveData.ts`); `cleanChampionName`, `cleanShort` (`untrusted.ts`).
- Produces:
```ts
// core/untrusted.ts
export function cleanGameName(raw: unknown): string | null;   // an item or rune name: letters, marks, digits, space and . ' ’ & - : ( ) + %, a letter at least, at most 40 code points
// core/coach/lcuData.ts — every value below is « to confirm (T19) »
export const LCU_HOST = "127.0.0.1";
export const LCU_LOCKFILE = "/Applications/League of Legends.app/Contents/LoL/lockfile";
export const LCU_USER = "riot";
export const LOCKFILE_MAX_BYTES = 256;
export const LCU_PATHS = {
  phase: "/lol-gameflow/v1/gameflow-phase", gameflow: "/lol-gameflow/v1/session", champSelect: "/lol-champ-select/v1/session",
  summoner: "/lol-summoner/v1/current-summoner", region: "/riotclient/region-locale",
  champions: "/lol-game-data/assets/v1/champion-summary.json", items: "/lol-game-data/assets/v1/items.json",
  perks: "/lol-perks/v1/perks", styles: "/lol-perks/v1/styles", pages: "/lol-perks/v1/pages", inventory: "/lol-perks/v1/inventory",
} as const;
export type LcuRead = keyof typeof LCU_PATHS;
export const pagePath = (id: number): string => `/lol-perks/v1/pages/${id}`;
export const RIFT_QUEUES: ReadonlySet<number>;             // 400 draft, 420 solo/duo, 430 blind, 440 flex, 490 quickplay
export const RIFT_MAP = 11;
export const PLATFORMS = ["euw1", "eun1", "na1", "kr", "jp1", "br1", "la1", "la2", "oc1", "tr1", "ru", "me1", "ph2", "sg2", "th2", "tw2", "vn2"] as const;
export type RiotPlatform = (typeof PLATFORMS)[number];
export interface LcuAuth { port: number; password: string }   // never logged, never stored
export type ClientPhase = "none" | "lobby" | "matchmaking" | "readyCheck" | "champSelect" | "gameStart" | "inProgress" | "reconnect" | "endOfGame" | "other";
export interface ChampSelectView {
  timer: "planning" | "banPick" | "finalization" | "other";
  side: Team | null;          // the local player's team
  position: Position | null;  // the local player's assignedPosition; null in blind pick
  champion: number | null;    // the local player's locked champion id
  allies: number[];           // locked champion ids of the four others, cell order
  enemies: number[];          // champion ids the enemy side shows (non-zero), cell order
}
export interface ChampionInfo { key: string; name: string | null }   // key: the alias, as SnapshotPlayer.champion
export interface GameItem { id: number; name: string; price: number; components: number[] }
export interface OwnedPage { id: number; name: string; editable: boolean; current: boolean; primary: number; sub: number; perks: number[] }
export function parseLockfile(text: string): LcuAuth | null;
export function parsePhase(body: string): ClientPhase | null;
export function parseGameflow(body: string): { queue: number; map: number } | null;
export function parseChampSelect(body: string): ChampSelectView | null;
export function parseChampions(body: string): Map<number, ChampionInfo>;
export function parseItems(body: string): Map<number, GameItem>;
export function parsePerks(body: string): Map<number, string | null>;   // perk id → cleaned name (null when refused: the id still counts)
export function parseStyles(body: string): Set<number>;
export function parsePages(body: string): OwnedPage[] | null;
export function parseInventory(body: string): number | null;       // ownedPageCount
export function parseSummoner(body: string): string | null;         // the puuid, an opaque key
export function parseRegion(body: string): RiotPlatform | null;
// core/tests/coachLcuFixture.ts (tests only)
export const SECRET_PUUID: string;                                  // 44 characters, "SECRET" inside
export function rawChampSelect(over?: Record<string, unknown>): any;
export function fullChampSelect(): any;                             // FINALIZATION, all ten champions locked
export function rawGameflow(queue?: number, map?: number): any;
export function rawStatics(): { champions: any; items: any; perks: any; styles: any };
export function rawPages(pages?: Array<Record<string, unknown>>): any;
```

Rules (every parser takes the raw body text, `JSON.parse` inside a try, own properties only with `Object.hasOwn`, never throws):
- `parseLockfile`: at most `LOCKFILE_MAX_BYTES` characters; trimmed; exactly five `:` fields; field 0 is `LeagueClient`; pid `/^\d{1,10}$/`; port an integer 1024..65535; password `/^[A-Za-z0-9_-]{8,128}$/`; protocol `https`. Anything else: `null`.
- `parsePhase`: a JSON string. `None` → `none`, `Lobby` → `lobby`, `Matchmaking` → `matchmaking`, `ReadyCheck` → `readyCheck`, `ChampSelect` → `champSelect`, `GameStart` → `gameStart`, `InProgress` → `inProgress`, `Reconnect` → `reconnect`, `WaitingForStats` / `PreEndOfGame` / `EndOfGame` → `endOfGame`, any other string → `other`; not a string → `null`.
- `parseGameflow`: `gameData.queue.id` and `map.id`, integers; else `null`.
- `parseChampSelect`: `null` when `isSpectating === true`, when `localPlayerCellId` is not an integer, when `myTeam` is not an array of 1..5 objects or `theirTeam` not an array of 0..5 objects, when `actions` is not an array of at most 30 arrays of at most 10 objects. The local cell is the `myTeam` entry whose `cellId` is `localPlayerCellId` (none: `null`). `side`: its `team` `1` → ORDER, `2` → CHAOS, else `null`. `position`: its `assignedPosition` `top` → TOP, `jungle` → JUNGLE, `middle` → MIDDLE, `bottom` → BOTTOM, `utility` → UTILITY, else `null`. `champion`: the `championId` (integer > 0) of the last action with `type === "pick"`, `completed === true` and `actorCellId === localPlayerCellId`. `allies`: for each other `myTeam` cell in order, the same from its own completed pick. `enemies`: each `theirTeam` `championId` that is an integer > 0. `timer.phase` `PLANNING` → planning, `BAN_PICK` → banPick, `FINALIZATION` → finalization, else other. **Nothing else is read** (no `summonerId`, `puuid`, `gameName`, `tagLine`, `nameVisibilityType`, `spell1Id`, `spell2Id`, `championPickIntent`).
- `parseChampions`: an array of at most 400 objects; `id` integer > 0; `alias` `/^[A-Za-z0-9]{1,30}$/` (else the entry is dropped); `name` through `cleanChampionName` (refused: `null`).
- `parseItems`: at most 1500 objects; `id` 1..999 999; `name` through `cleanGameName` (refused: dropped); `priceTotal` integer 0..20 000; `from` an array of at most 6 such ids (absent: `[]`). A malformed entry is dropped, never the whole list.
- `parsePerks`: at most 400 objects, `id` integer > 0 (else dropped), `name` through `cleanGameName` (refused: `null`, the id kept). `parseStyles`: at most 12 objects, `id` integer > 0.
- `parsePages`: an array of at most 100 objects, each with `id` integer > 0, `name` a string (kept through `cleanShort(name, 40)`, `""` when refused: used only to compare, never shown), `isEditable` and `current` booleans, `primaryStyleId` / `subStyleId` integers, `selectedPerkIds` an array of integers (absent: `[]`); one malformed page → `null` (the writer then writes nothing).
- `parseInventory`: `ownedPageCount` integer 0..100. `parseSummoner`: `puuid` `/^[A-Za-z0-9_-]{40,100}$/`. `parseRegion`: `region` mapped by `EUW → euw1`, `EUNE → eun1`, `NA → na1`, `KR → kr`, `JP → jp1`, `BR → br1`, `LAN → la1`, `LAS → la2`, `OCE → oc1`, `TR → tr1`, `RU → ru`, `ME → me1`, `PH → ph2`, `SG → sg2`, `TH → th2`, `TW → tw2`, `VN → vn2`; else `null`.
- The fixture's `rawChampSelect()` is a ranked draft in `BAN_PICK`: `localPlayerCellId: 2`, `myTeam` five cells `team: 1`, the local one `assignedPosition: "top"`; completed picks: cell 2 → 86 (Garen), cell 0 → 64 (Lee Sin), cell 1 → 103 (Ahri); cell 3 has an uncompleted pick of 51; `theirTeam` `championId` `[122, 0, 0, 0, 0]` (Darius); **every cell carries `puuid: SECRET_PUUID`, `summonerId: 777`, `gameName: "Joueur1"`, `tagLine: "EUW"`, `spell1Id: 4`, `spell2Id: 14`**. `fullChampSelect()` is the same draft in `FINALIZATION` with every pick completed: allies Lee Sin (cell 0, jungle), Ahri (1, middle), Garen (2, me, top), Jinx (3, bottom), Thresh (4, utility); enemies Darius, Wukong, Annie, Ashe, Sett. `rawStatics()` holds the champions Garen 86, Darius 122, Lee Sin 64 (`alias: "LeeSin"`), Ahri 103, Jinx 222, Thresh 412, Sett 875, Wukong 62 (`alias: "MonkeyKing"`), Annie 1, Ashe 22 with French names; the items 1054 « Bouclier de Doran » (450), 1055 « Lame de Doran » (450), 2003 « Potion de soin » (50), 3057 « Brillance » (700), 3067 « Bracelet de Kindlegem » (400), 3078 « Trinité » (`priceTotal: 3333`, `from: [3057, 3067]`), 6631 « Briseur de foulées » (3300), 3053 « Gage de Sterak » (3200); the perks 8010 « Conquérant », 8437 « Poigne de l'immortel », 8008 « Rythme fatal », 9111 « Triomphe », 9104 « Légende : alacrité », 8014 « Coup de grâce », 8444 « Second souffle », 8242 « Inébranlable », 8446 « Démolition », 8429 « Conditionnement », 8451 « Envahissement », 5005 « Vitesse d'attaque », 5008 « Force adaptative », 5001 « PV croissants »; the styles 8000, 8100, 8200, 8300, 8400.

- [ ] **Step 1: Write the failing tests.**
  - Lockfile: `"LeagueClient:12345:54321:AbCdEf_-1234:https"` → `{ port: 54321, password: "AbCdEf_-1234" }` (also with a trailing newline); refused: four fields, six fields, `RiotClient:…`, port `0`, `70000`, `"5x"`, password `"short"`, password with a space, protocol `http`, 300 characters, `""`.
  - Phase: `'"ChampSelect"'` → `champSelect`, `'"InProgress"'` → `inProgress`, `'"WaitingForStats"'` → `endOfGame`, `'"Banana"'` → `other`; `"42"`, `"{oops"`, `"null"` → `null`.
  - Gameflow: `rawGameflow(420)` → `{ queue: 420, map: 11 }`; `RIFT_QUEUES.has(450) === false`.
  - Champion select: `parseChampSelect(JSON.stringify(rawChampSelect()))` deep equals `{ timer: "banPick", side: "ORDER", position: "TOP", champion: 86, allies: [64, 103], enemies: [122] }`; **`JSON.stringify(view)` contains none of `SECRET`, `Joueur`, `777`, `spell`**; `a hover is not a pick` (cell 3 absent from `allies`); `before my pick, champion is null`; `isSpectating: true` → `null`; `team: 2` → `CHAOS`; `assignedPosition: ""` → `position: null`; `"utility"` → `UTILITY`; `FINALIZATION` → `finalization`; six `myTeam` cells → `null`; `actions: {}` → `null`; `championId: "86"` in my action → `champion: null`; a body built with `JSON.parse('{"__proto__": {"localPlayerCellId": 2}, …}')` reads no inherited field; `null`, `[]`, `"x"`, `"{oops"` → `null`, nothing throws.
  - Champions: the fixture map has `86 → { key: "Garen", name: "Garen" }`, `62 → { key: "MonkeyKing", name: "Wukong" }`; an entry `{ id: 7, alias: "Leblanc", name: "<b>x</b>‮" }` → `name: null`; `alias: "Fiddle Sticks"` and `id: -1` are dropped.
  - Items: 3078 → `{ id: 3078, name: "Trinité", price: 3333, components: [3057, 3067] }`; a name with U+202E, `priceTotal: -1`, seven `from` ids each drop only their entry.
  - Pages, inventory, summoner, region: `parsePages(JSON.stringify(rawPages()))` keeps `current`, styles and perks; one page with `id: "12"` → `null`; `{ ownedPageCount: 5 }` → 5, `{ ownedPageCount: 500 }` → `null`; `SECRET_PUUID` comes back from `parseSummoner`, a 10-character puuid does not; `{ region: "EUW" }` → `euw1`, `{ region: "XX" }` → `null`.
  - `cleanGameName`: « Poigne de l'immortel », « Cœur gelé », « Lame-fantôme de Youmuu », « Légende : alacrité », « +9 Force adaptative » pass; `"x".repeat(41)`, `"<script>"`, `"a/b"`, `"{x}"`, a zero-width joiner, `"123"` → `null`.
  - Source pin: `lcuData.ts` holds the only occurrences of `"/lol-` in `app/{core,electron}` outside `tests/` (scan), so a correction touches one file.
- [ ] **Step 2: Run** `cd app && npx vitest run core/tests/coachLcuData.test.ts core/tests/untrusted.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** the files by the rules above; every constant and field name carries `// to confirm (T19)`.
- [ ] **Step 4: Run** both files, then `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(security): read the League client's champion select through one validated module`

### Task 2 [opus]: one pinned HTTPS for both local APIs, and the LCU client

**Files:**
- Create: `app/electron/coach/pinnedHttps.ts`, `app/electron/coach/lcuClient.ts`
- Modify: `app/electron/coach/liveClient.ts` (a thin wrapper over `pinnedHttps`; `LiveResponse` and `PeerInfo` re-exported, every import unchanged)
- Test: `app/electron/tests/coachLcuClient.test.ts`; `app/electron/tests/coachLiveClient.test.ts` unchanged and green

**Interfaces:**
- Consumes: `LCU_HOST`, `LCU_PATHS`, `LCU_USER`, `LCU_LOCKFILE`, `LOCKFILE_MAX_BYTES`, `pagePath`, `parseLockfile`, `LcuAuth`, `LcuRead` (T1); `makeTestCerts`.
- Produces:
```ts
// electron/coach/pinnedHttps.ts (the body of plan 21's createLiveClient, generalised)
export interface PeerInfo { subject: string; issuer: string; validTo: string; san: string; fingerprint256: string }
export type LiveResponse = { kind: "ok"; status: number; body: string } | { kind: "down"; code: string }
  | { kind: "tls"; code: string; peer: PeerInfo | null } | { kind: "tooBig" };
export interface PinnedRequest { method: "GET" | "POST" | "PUT"; path: string; headers?: Readonly<Record<string, string>>; body?: string }
export interface PinnedHttps { request(r: PinnedRequest): Promise<LiveResponse>; peer(): PeerInfo | null; close(): void }
export function createPinnedHttps(o: { ca: string; host: string; port: number; timeoutMs: number; maxBytes: number }): PinnedHttps;
// electron/coach/lcuClient.ts
export const LCU_TIMEOUT_MS = 1500; export const LCU_MAX_BYTES = 8 * 1024 * 1024;
export interface PageBody { name: string; primaryStyleId: number; subStyleId: number; selectedPerkIds: number[]; current: true }
export interface LcuClient {
  get(read: LcuRead): Promise<LiveResponse>;
  createPage(body: PageBody): Promise<LiveResponse>;              // POST LCU_PATHS.pages
  updatePage(id: number, body: PageBody): Promise<LiveResponse>;  // PUT pagePath(id)
  peer(): PeerInfo | null; close(): void;
}
export const SAGE_PAGE_NAME: string;   // translate("fr", "app.name"): « Grand Sage », the same in every language; the only page name ever written
export function readLockfile(read?: (path: string, maxBytes: number) => string | null, path?: string): LcuAuth | null;  // never throws
export function createLcuClient(o: { ca: string; auth: LcuAuth; timeoutMs?: number }): LcuClient;
export function pageBodyOk(b: PageBody): boolean;
```

Rules:
- `createPinnedHttps` is plan 21's code moved: one keep-alive agent with `ca: [o.ca]`, `maxSockets: 1` and the `checkServerIdentity` wrapper recording `PeerInfo` and returning `tls.checkServerIdentity`'s verdict unchanged; the timeout, the body cap and the « no redirect followed » rule as before. **A method other than GET, POST, PUT resolves `{ kind: "down", code: "refused-method" }` without opening a socket.** `createLiveClient` becomes `createPinnedHttps({ ca, host: LIVE_HOST, port, timeoutMs, maxBytes: MAX_BODY_BYTES })` with `get = () => request({ method: "GET", path: LIVE_PATH, headers: { accept: "application/json" } })`.
- `readLockfile`: the default reader `lstat`s the path, refuses anything but a regular file, reads at most `maxBytes + 1` bytes; more than `maxBytes` → `null`; then `parseLockfile`. A throwing reader → `null`.
- `createLcuClient`: host `LCU_HOST`, port `auth.port`, header `Authorization: Basic base64(LCU_USER + ":" + password)` and `accept: application/json`, built once inside the closure and never returned, logged or exposed. `get(read)` sends `LCU_PATHS[read]` only; a key outside `LCU_PATHS` resolves `{ kind: "down", code: "refused-path" }` without a socket. The two writes send `content-type: application/json` and `JSON.stringify(body)`, only when `pageBodyOk(body)` and `Number.isInteger(id) && id > 0`; otherwise `{ kind: "down", code: "refused-body" }` without a socket. `pageBodyOk`: `name === SAGE_PAGE_NAME`; both style ids integers > 0 and different; exactly 9 perk ids, integers > 0; `current === true`; no other own key. **The object has exactly the five members of `LcuClient`; nothing in these files can send DELETE.**

- [ ] **Step 1: Write the failing tests** (each starts a local `https.createServer` with `makeTestCerts`, recording method, path, headers and body):
  - `reads with Basic auth`: `get("phase")` → `{ kind: "ok", status: 200 }`; the server saw `GET /lol-gameflow/v1/gameflow-phase` and `authorization === "Basic " + Buffer.from("riot:AbCdEf_-1234").toString("base64")`.
  - `refuses a leaf signed by another CA`: `kind === "tls"`, the handler ran 0 times; `refuses a leaf that does not name 127.0.0.1`: `ERR_TLS_CERT_ALTNAME_INVALID`.
  - `a path outside LCU_PATHS sends nothing`: `get("__proto__" as LcuRead)`, `get("../x" as LcuRead)` → `refused-path`, 0 hits.
  - `a forged method sends nothing`: `createPinnedHttps(…).request({ method: "DELETE" as "GET", path: "/lol-perks/v1/pages/1" })` → `refused-method`, 0 hits (**this test fails when the method guard is removed**).
  - `writes only well-formed Sage pages`: `createPage(valid)` (named `SAGE_PAGE_NAME`) → the server saw `POST /lol-perks/v1/pages` with the JSON body; each alone: `name: "Ma page"`, 8 perks, equal styles, `current: false`, an extra key `id` → `refused-body`, 0 hits (**the name test fails when the name guard is removed**); `updatePage(0, valid)` and `updatePage(1.5, valid)` → `refused-body`; `SAGE_PAGE_NAME === "Grand Sage"` with the app language set to English.
  - `the client has five members`: `Object.keys(createLcuClient(…)).sort()` equals `["close", "createPage", "get", "peer", "updatePage"]`; the sources of `pinnedHttps.ts`, `lcuClient.ts` hold no `"DELETE"` (scan).
  - `the password is never exposed`: `JSON.stringify(client)` and every `PeerInfo` field do not contain `AbCdEf`.
  - `gives up after the timeout`, `stops past LCU_MAX_BYTES` (a 9 MB answer → `tooBig`), `does not follow a redirect` (as plan 21).
  - `readLockfile`: a reader returning the T1 line → the auth; `null`, a throwing reader, 300 characters → `null`; the default reader on a symlink in a temp dir → `null`.
  - `coachLiveClient.test.ts` runs unchanged (the refactor keeps plan 21's behaviour).
- [ ] **Step 2: Run** `npx vitest run electron/tests/coachLcuClient.test.ts electron/tests/coachLiveClient.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** (`graphify explain "createLiveClient"` first).
- [ ] **Step 4: Run** both files and the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(security): verify the League client with the same pinning as the live API and allow only rune page writes`

### Task 3 [sonnet]: record a real client by hand, anonymise before commit

**Files:**
- Create: `app/electron/coach/lcuRecorder.ts`, `app/core/coach/lcuAnonymise.ts`, `app/scripts/coach-record-lcu.ts`, `app/scripts/coach-anonymise-lcu.ts`
- Modify: `app/package.json` (scripts `coach:record-lcu`, `coach:anonymise-lcu`, both `tsx scripts/…`)
- Test: `app/electron/tests/coachLcuRecorder.test.ts`, `app/core/tests/coachLcuAnonymise.test.ts`

**Interfaces:**
- Consumes: `LcuClient`, `readLockfile`, `createLcuClient` (T2); `LCU_PATHS`, `parsePhase`, `ClientPhase` (T1); `AnonymiseError` (plan 21); `RIOT_ROOT_CA_PEM`.
- Produces:
```ts
// electron/coach/lcuRecorder.ts
export const LCU_RECORD_EVERY_MS = 2000;
export const STATIC_READS: readonly LcuRead[] = ["champions", "items", "perks", "styles", "summoner", "region"];   // once per run
export const LIVE_READS: readonly LcuRead[] = ["gameflow", "champSelect", "pages", "inventory"];                  // each round in champSelect and loading
export type LcuRecordedLine =
  | { kind: "header"; v: 1; source: "lcu"; startedAt: string; anonymised: boolean; synthetic: boolean; peer: PeerInfo | null }
  | { kind: "sample"; t: number; read: LcuRead; status: number; body: string }
  | { kind: "gap"; t: number; code: string };
export interface LcuRecorder { offer(read: LcuRead, r: LiveResponse, now: number): void; stop(): string | null; readonly path: string | null }
export function createLcuRecorder(o: { dir: string; peer(): PeerInfo | null; maxBytes?: number }): LcuRecorder;
export async function recordRound(client: Pick<LcuClient, "get">, rec: LcuRecorder, now: number, statics: { done: boolean }): Promise<ClientPhase | null>;
export function readLcuRecording(path: string): LcuRecordedLine[];
export function writeLcuRecording(path: string, lines: readonly LcuRecordedLine[]): void;
// core/coach/lcuAnonymise.ts
export const STATIC_KEEP = 40;
export function anonymiseLcu(lines: readonly LcuRecordedLine[]): LcuRecordedLine[];   // throws AnonymiseError when an original survives
export function lcuFixtureProblems(lines: readonly LcuRecordedLine[]): string[];       // [] when it may be committed
```

Decisions:
- Same file rules as plan 21's recorder: `<ROOT>/data/coach/enregistrements/lcu-YYYYMMDD-HHMMSS.jsonl.gz` (ignored by git), directory `0o700`, file `0o600`, one gzip member per line, bodies raw, the header's `peer` is the LCU's `PeerInfo` (T19 settles TLS from it). **Only `get` is ever called**; the lockfile's password and the `Authorization` header never reach the file or the terminal.
- `recordRound`: reads `phase`; in `champSelect`, `gameStart` or `inProgress` it reads `LIVE_READS`, and `STATIC_READS` once (`statics.done`). Returns the phase read.
- Script `coach-record-lcu.ts`: `readLockfile()` every 5 s until one exists, then `createLcuClient({ ca: RIOT_ROOT_CA_PEM, auth })`, `recordRound` every `LCU_RECORD_EVERY_MS` until Ctrl-C; prints state changes only (« waiting for the client », « recording to <path> », the phase when it changes); a `tls` answer prints its code and `PeerInfo` and exits 2.
- `anonymiseLcu`: in every JSON body, the values of the keys `puuid`, `summonerId`, `accountId`, `gameName`, `tagLine`, `summonerName`, `displayName`, `internalName`, `obfuscatedPuuid`, `obfuscatedSummonerId`, `playerAlias` are replaced, the same original by the same placeholder across the file (`p` + the index padded to 43 digits for puuids, the index for numeric ids, `Joueur<n>` for names, `TEST` for tags); rune page `name`s become `Page <n>` except « Grand Sage »; static lists are cut to their first `STATIC_KEEP` elements; then every original string of three characters or more is searched (case-insensitive) in the output and `AnonymiseError` is thrown if one survives. `lcuFixtureProblems`: not anonymised and not synthetic, a puuid not of the placeholder shape, a file over 400 KB.

- [ ] **Step 1: Write the failing tests:** `recordRound uses get only` (a fake client recording calls: in `champSelect` the reads are `phase` then `LIVE_READS` then `STATIC_READS`, a second round has no static read; a fake without `createPage` / `updatePage` type-checks); `three rounds at 0, 1000 and 2100 ms give samples at 0 and 2100` (one per `LCU_RECORD_EVERY_MS` per read); `a password given to the fake client never appears in the file` (`gunzipSync(file).includes("AbCdEf") === false`); `the file is 0600`; `round-trip`; anonymiser: `SECRET_PUUID` and `Joueur1` of `rawChampSelect()` are replaced everywhere and the same puuid gets the same placeholder in `champSelect` and `summoner`; `a name hidden in an unknown field throws AnonymiseError`; `a page named « Smurf de Paul » becomes « Page 1 », « Grand Sage » stays`; `items is cut to 40 entries`; `lcuFixtureProblems` reports a raw file and a 500 KB file; `every lcu-*.jsonl.gz of core/tests/fixtures/coach has no problem` (passes on none).
- [ ] **Step 2: Run** both files. Expected: FAIL. **Step 3: Implement** (`node:zlib`, no parsing in the recorder but `parsePhase`). **Step 4: Run** both, `npx tsx scripts/coach-record-lcu.ts --help` (prints its use, reads nothing), then the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(skills): record the League client by hand and anonymise its recordings`

> **Human gate (does not block T4 to T18):** the user runs `npm run coach:record-lcu` during one normal draft and one ranked champion select through to the loading screen. T19 uses those files.

### Task 4 [sonnet]: fake LCU server

**Files:**
- Create: `app/e2e/fakeLcuServer.ts`
- Test: `app/electron/tests/coachFakeLcu.test.ts`

**Interfaces:**
- Consumes: `makeTestCerts`; `LCU_PATHS`, `LCU_USER` (T1); `rawChampSelect`, `rawGameflow`, `rawStatics`, `rawPages` (T1 fixture).
- Produces:
```ts
export interface FakeLcuState { phase: string; gameflow: unknown; champSelect: unknown; pages: Array<Record<string, unknown>>; ownedPageCount: number;
  summoner: unknown; region: unknown; champions: unknown; items: unknown; perks: unknown; styles: unknown }
export interface FakeLcu {
  readonly port: number; readonly ca: string; readonly password: string;
  lockfile(dir: string): string;                       // writes `LeagueClient:1:<port>:<password>:https`, returns its path
  set(p: Partial<FakeLcuState>): void;
  readonly writes: Array<{ method: string; path: string; body: unknown }>;   // every non-GET request, refused ones included
  hits: number; refusedAuth: number;
  close(): Promise<void>;
}
export function startFakeLcu(o: { dir: string; state?: Partial<FakeLcuState>; certs?: TestCerts }): Promise<FakeLcu>;
```

Rules: HTTPS on `127.0.0.1` with `makeTestCerts` (or the given certs, so a test can share the fake Live API's CA); a request without the right Basic header answers 401 and counts in `refusedAuth`; GET of each `LCU_PATHS` value answers its state as JSON (`phase` as a JSON string); `POST /lol-perks/v1/pages` appends `{ ...body, id: max + 1, isEditable: true }` and answers it, or 400 when the editable pages already number `ownedPageCount`; `PUT /lol-perks/v1/pages/<id>` replaces an existing editable page or answers 400; **any DELETE answers 405 and is recorded in `writes`**; anything else 404. Defaults: phase `"None"`, `rawChampSelect()`, `rawGameflow(420)`, two non-editable Riot pages and one editable user page `{ id: 5, name: "Ma page", … }`, `ownedPageCount: 3`, `rawStatics()`, `{ region: "EUW" }`, `{ puuid: SECRET_PUUID }`.

- [ ] **Step 1: Write the failing tests** (through `createLcuClient`): `GET phase answers "None"`, then `"ChampSelect"` after `set`; `a wrong password gets 401 and refusedAuth counts`; `POST adds a page with a new id`; `POST past ownedPageCount answers 400`; `PUT of a non-editable page answers 400`; `a DELETE sent by a raw https.request is recorded and answered 405`; `the lockfile line parses with parseLockfile`.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run** it and the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `test(skills): add a fake League client for the pre-game tests`

## Lot B: the plan

### Task 5 [haiku]: texts and spoken phrases

**Files:**
- Modify: `app/core/locales/fr.coach.ts`, `app/core/locales/en.coach.ts`, `app/core/coach/lines.ts`
- Test: `app/core/tests/coachTexts.test.ts`

**Interfaces:**
- Produces: the keys below; `COACH_JP` gains `planReady: "告。作戦があります。"`, `firstPercent: "告。予測勝率。"`, `runesImported: "了。ルーンを設定しました。"`, `runesFailed: "告。ルーンを設定できません。"` (`CoachJpKey` now has 18 keys; `COACH_PHRASES` follows by construction).

| Key | fr | en |
|---|---|---|
| `coach.plan.matchup` | Face à {champion} : {rate} % sur {games} parties | Against {champion}: {rate}% over {games} games |
| `coach.plan.matchupLikely` | Face à {champion} (probable) : {rate} % sur {games} parties | Likely against {champion}: {rate}% over {games} games |
| `coach.plan.opponent` / `.opponentLikely` | Face à {champion} / Face à {champion} (probable) | Against {champion} / Likely against {champion} |
| `coach.plan.two` / `.three` | {a} ou {b} / {a}, {b} ou {c} | {a} or {b} / {a}, {b} or {c} |
| `coach.plan.starts` | Départ : {choices} | Start: {choices} |
| `coach.plan.curve` | Fort {strong} · faible {weak} | Strong {strong} · weak {weak} |
| `coach.plan.strong` / `.weak` | Fort {strong} / Faible {weak} | Strong {strong} / Weak {weak} |
| `coach.length.early` / `.mid` / `.late` | avant 25 min / entre 25 et 35 min / après 35 min | before 25 min / between 25 and 35 min / after 35 min |
| `coach.plan.cs` | Objectif : {n} sbires/min | Target: {n} CS/min |
| `coach.plan.runes` | Runes : {choices} | Runes: {choices} |
| `coach.plan.runesOffer` | « oui » importe {keystone} | “yes” imports {keystone} |
| `coach.plan.runesImported` | Runes importées : {keystone} | Runes imported: {keystone} |
| `coach.plan.runesNoSlot` | Aucune page de runes libre : le Sage n'en supprime aucune | No free rune page: the Sage deletes none |
| `coach.plan.runesFailed` | Import des runes impossible | Could not import the runes |
| `coach.loading.first` | Départ estimé : {p} % | Starting estimate: {p}% |
| `coach.profile.row` | {champion} · {rank} · {rate} % ({games}) | {champion} · {rank} · {rate}% ({games}) |
| `coach.profile.favs` | {row} · {names} | {row} · {names} |
| `coach.profile.unranked` | {champion} · non classé | {champion} · unranked |
| `coach.rank` | {tier} {division} | {tier} {division} |
| `coach.tier.IRON` … `.CHALLENGER` | Fer, Bronze, Argent, Or, Platine, Émeraude, Diamant, Maître, Grand maître, Challenger | Iron, Bronze, Silver, Gold, Platinum, Emerald, Diamond, Master, Grandmaster, Challenger |
| `coach.notice.lcu` | Le coach n'a pas pu lire le client League : pas de plan d'avant-partie pour l'instant. | The coach could not read the League client: no pre-game plan for now. |
| `coach.notice.riotKey` | Clé Riot refusée ou périmée : les profils restent éteints. Une clé de développement dure 24 heures. | Riot key refused or expired: player profiles stay off. A development key lasts 24 hours. |
| `coach.riotKey.saved` / `.notFound` / `.saveFailed` / `.deleted` | Clé Riot enregistrée dans le trousseau. / Le presse-papiers ne contient pas de clé Riot (RGAPI-…). / La clé Riot n'a pas pu être enregistrée. / Clé Riot supprimée. | Riot key saved in the Keychain. / The clipboard holds no Riot key (RGAPI-…). / The Riot key could not be saved. / Riot key deleted. |
| `tray.coach.fn.plan` / `.runes` / `.profils` | Plan d'avant-partie / Import des runes / Profils des joueurs | Pre-game plan / Rune import / Player profiles |
| `tray.coach.riotKey` / `.paste` / `.delete` | Clé Riot / Coller depuis le presse-papiers / Supprimer la clé | Riot key / Paste from the clipboard / Delete the key |

- [ ] **Step 1: Extend the failing tests:** the keys above in `KEYS`; the « no order » regex of plan 21 runs on `coach.plan.*`, `coach.length.*`, `coach.loading.*`, `coach.profile.*`; `every card text fits`: each `coach.plan.*` and `coach.loading.first` interpolated with `champion: "Nunu & Willump"`, `rate: 100`, `games: 9999`, `choices: "x".repeat(30)`, `keystone: "x".repeat(24)`, `n: "10,5"`, `strong` / `weak` the longest `coach.length.*` of the language, `p: 99` is at most `CARD_ROW_MAX` (60) code points in both languages; `coach.profile.row` with `champion: "Nunu & Willump"`, `rank` the longest tier + `" IV"`, `rate: 100`, `games: 9999` is at most `PROFILE_ROW_MAX` (48); the spec's shape: `translate("fr", "coach.plan.matchup", { champion: "Darius", rate: 46, games: 52 }) === "Face à Darius : 46 % sur 52 parties"`; `COACH_PHRASES` has no duplicate and holds the four new phrases.
- [ ] **Step 2: Run** `npx vitest run core/tests/coachTexts.test.ts`. Expected: FAIL. **Step 3: Implement.** **Step 4: Run** it with `core/tests/i18n.test.ts core/tests/noFrenchLiterals.test.ts`, then the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(skills): add the pre-game texts and their spoken phrases`

### Task 6 [sonnet]: the builds table, its loader and lookups

**Files:**
- Create: `app/core/coach/buildTable.ts`, `app/core/coach/builds.ts`, `app/core/tests/coachBuildFixture.ts`
- Test: `app/core/tests/coachBuildTable.test.ts`

**Interfaces:**
- Consumes: `Position` (`liveData.ts`).
- Produces:
```ts
// core/coach/buildTable.ts
export const BUILD_MIN_GAMES = 20; export const MATCHUP_MIN_GAMES = 30; export const BUCKET_MIN_GAMES = 15; export const CHOICES_MAX = 3;
export const LENGTH_BUCKETS = [[0, 1500], [1500, 2100], [2100, null]] as const;   // game seconds: before 25 min, 25 to 35, after 35
export type Length = "early" | "mid" | "late";
export const LENGTHS: readonly Length[] = ["early", "mid", "late"];
export interface RuneChoice { primary: number; sub: number; perks: number[]; games: number; wins: number }   // perks: 9 ids, the client's order
export interface StartChoice { items: number[]; games: number }                                            // sorted ids, one per copy
export interface BuildEntry { games: number; wins: number; positionShare: number; runes: RuneChoice[]; starts: StartChoice[];
  core: number[]; csPerMin: number | null; lengths: Array<{ games: number; wins: number }> }               // lengths: one per LENGTH_BUCKETS
export interface BuildsMeta { patch: string | null; platform: string | null; tier: string | null; games: number; builtAt: string | null }
export interface BuildsFile { v: 1; meta: BuildsMeta; entries: Record<string, BuildEntry>; matchups: Record<string, { games: number; wins: number }> }
export interface Builds {
  meta: BuildsMeta;
  entry(champion: string, position: Position): BuildEntry | null;
  matchup(champion: string, position: Position, opponent: string): { games: number; wins: number } | null;
  share(champion: string, position: Position): number;                  // 0 when unknown
}
export const buildKey = (champion: string): string => champion.toLowerCase();   // « FiddleSticks » and « Fiddlesticks » meet
export function loadBuilds(raw: unknown): Builds | null;   // never throws
export const EMPTY_BUILDS: Builds;
// core/coach/builds.ts — generated by `npm run coach:builds` (T7); EMPTY until T20
export const BUILDS: unknown;
// core/tests/coachBuildFixture.ts (tests only)
export const TEST_BUILDS_FILE: BuildsFile;
export function testBuilds(): Builds;   // loadBuilds(TEST_BUILDS_FILE)!
```

Rules:
- Entry keys `${buildKey(champion)}:${position}` match `/^[a-z0-9]{1,30}:(TOP|JUNGLE|MIDDLE|BOTTOM|UTILITY)$/`; matchup keys `…:${position}:${buildKey(opponent)}`, read from the first champion's side. Lookups go through `buildKey`.
- `loadBuilds` (own properties only): `v === 1`; `meta` strings `null` or `/^[\w.:-]{1,40}$/`, `games` a non-negative integer, `builtAt` `null` or an ISO date; at most 2000 entries and 20 000 matchups; per entry `games` integer ≥ `BUILD_MIN_GAMES`, `0 <= wins <= games`, `positionShare` in [0, 1], at most `CHOICES_MAX` runes (each 9 integer perks > 0, two different integer styles > 0, `games` ≥ 1, `wins <= games`), at most `CHOICES_MAX` starts (each 1..6 integer ids), `core` 0..3 integer ids, `csPerMin` `null` or 0..15, `lengths` exactly three `{ games, wins }`; per matchup `games` ≥ `MATCHUP_MIN_GAMES`, `wins <= games`. Any violation, an extra own key, `__proto__` among the keys: `null` (the whole table, as plan 22's loader). The app uses `loadBuilds(BUILDS) ?? EMPTY_BUILDS` and logs `builds-refused` once when it was refused (T16).
- `builds.ts` in this task: header `// EMPTY builds table, written by hand in plan 23 T6. Generated by \`npm run coach:builds\` in T20.` and `export const BUILDS: unknown = { v: 1, meta: { patch: null, platform: null, tier: null, games: 0, builtAt: null }, entries: {}, matchups: {} };`.
- `TEST_BUILDS_FILE` holds: `garen:TOP` (`games: 120`, `wins: 63`, `positionShare: 0.92`, runes `{ primary: 8000, sub: 8400, perks: [8010, 9111, 9104, 8014, 8444, 8242, 5005, 5008, 5001], games: 90, wins: 50 }`, `{ primary: 8400, sub: 8000, perks: [8437, 8446, 8429, 8451, 9111, 9104, 5008, 5008, 5001], games: 20, wins: 10 }`, `{ primary: 8000, sub: 8400, perks: [8008, 9111, 9104, 8014, 8444, 9999, 5005, 5008, 5001], games: 10, wins: 5 }` (9999 unknown to the client); starts `[1055, 2003]` (70), `[1054, 2003]` (40); core `[3078, 6631, 3053]`; `csPerMin: 7`; lengths `{40, 24}`, `{50, 26}`, `{30, 13}`); `darius:TOP` share 0.88; `sett:TOP` 0.55 and `sett:UTILITY` 0.40; `leesin:JUNGLE` 0.97; `ahri:MIDDLE` 0.95; `jinx:BOTTOM` 0.98; `thresh:UTILITY` 0.96 (minimal valid entries); matchup `garen:TOP:darius` `{ games: 52, wins: 24 }`.

- [ ] **Step 1: Write the failing tests:** `the shipped table loads and is empty` (`loadBuilds(BUILDS)` not null, `entry("Garen", "TOP") === null`, `share` 0); `the fixture loads` (`entry("Garen", "TOP")!.core` equals `[3078, 6631, 3053]`, `matchup("Garen", "TOP", "Darius")` equals `{ games: 52, wins: 24 }`, `share("Sett", "UTILITY") === 0.4`); `case does not matter` (`entry("GAREN", "TOP")` is the same entry); `the loader refuses` (each alone: `v: 2`; an entry with `games: 19`; `wins: 121`; `positionShare: 1.2`; runes with 8 perks; equal styles; four runes; a start of 7 items; `csPerMin: 40`; two `lengths`; a matchup of 29 games; the key `"Garen:TOP"` (upper case); `"garen:ADC"`; an extra own key `"__proto__"` built with `JSON.parse`; `meta.tier: "<b>"`; `null`, `[]`, `"x"` → `null`, nothing throws); `the table holds no player data` (`JSON.stringify(BUILDS)` and `JSON.stringify(TEST_BUILDS_FILE)` do not match `/puuid|riotId|summonerName|gameName|tagLine|#/i`).
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run** it and the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(skills): add the pre-game builds table, empty until built from public games`

### Task 7 [sonnet]: build rows from public games (maintainer only, never run by the app)

**Files:**
- Create: `app/core/coach/buildData.ts`, `app/scripts/coach-builds.ts`
- Modify: `app/scripts/coach/riotFetch.ts` (`gather` gets `saveBuild`; `fetchItemPrices` adds `completed`), `app/scripts/coach/store.ts` (builds folder), `app/scripts/coach-matches.ts` (wires `saveBuild`, `have`), `app/package.json` (script `coach:builds`), `app/core/tests/coachMatchFixture.ts` (`rawMatch` participants gain `teamPosition`, `perks`, `totalMinionsKilled`, `neutralMinionsKilled`; `rawTimeline` gains `ITEM_PURCHASED` / `ITEM_UNDO` events; plan 22's tests of `matchData.ts` stay green)
- Test: `app/core/tests/coachBuildData.test.ts`, `app/scripts/tests/coachRiotFetch.test.ts`, `app/core/tests/coachNoWebApi.test.ts` (one more ignored path)

**Interfaces:**
- Consumes: `inspectMatch` (plan 22); `rawMatch`, `rawTimeline` (`core/tests/coachMatchFixture.ts`); `BuildsFile`, `BuildsMeta`, `LENGTH_BUCKETS`, `BUILD_MIN_GAMES`, `MATCHUP_MIN_GAMES`, `CHOICES_MAX`, `buildKey`, `loadBuilds` (T6).
- Produces:
```ts
// core/coach/buildData.ts
export const START_S = 60; export const COMPLETED_MIN_GOLD = 2000;
export interface BuildRow { champion: string; position: Position; win: boolean; seconds: number; cs: number; opponent: string | null;
  runes: { primary: number; sub: number; perks: number[] } | null; starts: number[]; buys: number[] }   // buys: item ids in buying order, undone ones removed
export function buildRowsOf(match: unknown, timeline: unknown): BuildRow[] | null;   // ten rows of a game inspectMatch keeps; never throws; no identity
export function aggregateBuilds(rows: readonly BuildRow[], completed: ReadonlySet<number>, meta: BuildsMeta): BuildsFile;
export function buildsModule(f: BuildsFile): string;   // the text of core/coach/builds.ts
// scripts/coach/riotFetch.ts
export interface ItemPrices { patch: string; version: string; prices: Record<string, number>; consumables: number[]; completed: number[] }
// gather(o): o gains `saveBuild?(id: string, rows: BuildRow[]): void`; Tally gains `noBuild: number`
// scripts/coach/store.ts
export const buildsDir = (root: string): string => join(root, "data/coach/builds");
export function saveBuildRows(dir: string, id: string, rows: readonly BuildRow[]): void;   // <id>.json.gz, 0600
export const savedBuildIds: (dir: string) => Set<string>;
export function readBuildRows(dir: string): { rows: BuildRow[]; unreadable: number };
```

Rules:
- `buildRowsOf` returns `null` unless `inspectMatch(match, timeline).stored` is not null (same refusals as the training set). Fields read, **nothing else** (each « to confirm (T20) »): `info.gameDuration`; `info.participants[].{participantId, teamId, championName, teamPosition, win, totalMinionsKilled, neutralMinionsKilled, perks.statPerks.{offense, flex, defense}, perks.styles[].{description, style, selections[].perk}}`; timeline `ITEM_PURCHASED`, `ITEM_UNDO` with `participantId`, `itemId`, `beforeId`, `timestamp`. Never `puuid`, `riotId*`, `summoner*` (spells included), `challenges`, frame positions. `teamPosition` `TOP` / `JUNGLE` / `MIDDLE` / `BOTTOM` / `UTILITY`, else the row's game gives `null` (positions are needed for every row). `champion` keeps the plan 22 rule (`[A-Za-z0-9]{1,30}`, else `"Unknown"`). `perks` = the four `primaryStyle` selections, the two `subStyle` selections, then `offense`, `flex`, `defense`; any other shape → `runes: null`. `buys`: purchases in order, an `ITEM_UNDO` removing the last purchase of its `beforeId`; `starts` = the ids of `buys` bought at `timestamp <= START_S × 1000`, sorted. `opponent` = the champion of the other team's row with the same `position`. `cs = totalMinionsKilled + neutralMinionsKilled`; `seconds = gameDuration`.
- `aggregateBuilds`: rows grouped by `${buildKey(champion)}:${position}`; a group with fewer than `BUILD_MIN_GAMES` rows gives no entry; `positionShare = group size / rows of that champion`; runes: full pages grouped by `primary`, `sub` and the nine perks, the `CHOICES_MAX` most played (ties: more wins, then the lower first perk id); starts: the same with the sorted non-empty `starts`; `core`: greedy, the most frequent first id of `buys ∩ completed`, then the most frequent second among rows whose first is that one, then the third (ties: the lower id); `csPerMin`: the median of `cs / (seconds / 60)` over the won games, rounded to 0.1, `null` without a win; `lengths` per `LENGTH_BUCKETS` by `seconds`; matchups per champion, position and opponent with at least `MATCHUP_MIN_GAMES` rows. The result passes `loadBuilds`.
- `buildsModule`: `// Generated by scripts/coach-builds.ts on <builtAt>; do not edit by hand. <games> ranked games, <platform>, <tier>, patch <patch>.` then `export const BUILDS: unknown = <JSON, two-space indent>;` and a final newline.
- `fetchItemPrices` adds `completed`: ids with `gold.purchasable === true`, `maps["11"] === true`, no `into` (or an empty one), `gold.total >= COMPLETED_MIN_GOLD`, not `consumed`, no tag `Consumable` or `Trinket` (« to confirm (T20) »). Readers of the prices file ignore the new field.
- `gather` calls `saveBuild(id, rows)` right after `save` when `buildRowsOf(match, timeline)` gives rows, else counts `noBuild`. `coach-matches.ts` passes `have = (id) => savedIds.has(id) && savedBuildIds.has(id)`, so a game saved before this plan is fetched again for its build rows. `summaryLines` prints `noBuild` when above 0.
- `coach-builds.ts`: reads `data/coach/builds`, the manifest and `items-<patch>.json`, aggregates, prints the number of games, entries and matchups, and **writes `core/coach/builds.ts` only when there is at least one entry**; otherwise it writes nothing and exits 1. `--help` prints its use and reads nothing. It sends nothing anywhere.

- [ ] **Step 1: Write the failing tests.**
  - `no identity survives`: `JSON.stringify(buildRowsOf(rawMatch(), rawTimeline()))` holds neither `SECRET-PUUID` nor `Joueur`, nor the keys `puuid`, `summoner1Id`, `riotIdGameName`.
  - `a game the training set refuses gives no row` (`queueId: 450`); `a missing teamPosition gives null`; `ten rows, opponents by position` (the ORDER TOP row's `opponent` is the CHAOS TOP champion).
  - `runes in the client's order` (a participant with primary 8000 selections 8010, 9111, 9104, 8014, sub 8400 selections 8444, 8242, stats 5005, 5008, 5001 → `perks` `[8010, 9111, 9104, 8014, 8444, 8242, 5005, 5008, 5001]`); `a fifth primary selection gives runes null`.
  - `starts and undo`: buys 1055 at 10 s, 2003 at 12 s, 1054 at 20 s then `ITEM_UNDO` before 1054, 3078 at 600 s → `starts` `[1055, 2003]`, `buys` `[1055, 2003, 3078]`.
  - Aggregation: 25 Garen TOP rows (20 wins) and 5 Garen MIDDLE rows → one `garen:TOP` entry, `positionShare: 0.83` (to two decimals), no MIDDLE entry; `the most played page comes first`; `core greedy` (rows with first completed 3078 ×15, 6631 ×10; after 3078, 6631 ×9 → `core` starts `[3078, 6631]`); `csPerMin is the median of the wins`; `lengths by duration` (rows at 1499, 1500, 2100 s fall into buckets 0, 1, 2); `a matchup of 29 rows is not kept, of 30 is`; `the result loads with loadBuilds`; `buildsModule's JSON, cut from the text, loads and gives the same entries`.
  - Scripts (fakes, as plan 22): `gather calls saveBuild once per kept game`; `a game already stored without build rows is fetched again`; `fetchItemPrices marks 3078 completed, 1055 and 2003 not, a trinket not`.
  - `git check-ignore -q data/coach/builds/x.json.gz` exits 0.
- [ ] **Step 2: Run** the three files. Expected: FAIL. **Step 3: Implement** (`graphify explain "gather"`, `graphify explain "fetchItemPrices"` first). **Step 4: Run** them, `npx tsx scripts/coach-builds.ts --help`, then the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(skills): keep build rows of public ranked games and aggregate them into the pre-game table`

### Task 8 [sonnet]: the match plan, and the planned items of messages 5 and 8

**Files:**
- Create: `app/core/coach/matchPlan.ts`
- Modify: `app/core/coach/messages.ts` (`MatchPlan.champion`), `app/core/coach/msgPlan.ts` (a plan for another champion is no plan)
- Test: `app/core/tests/coachMatchPlan.test.ts`, `app/core/tests/coachMsgPlan.test.ts`

**Interfaces:**
- Consumes: `ChampSelectView`, `ChampionInfo`, `GameItem` (T1); `Builds`, `Length`, `buildKey`, `CHOICES_MAX`, `BUCKET_MIN_GAMES` (T6); `testBuilds` (T6 fixture); `rawStatics` (T1 fixture); `PlannedItem`, `MatchPlan` (plan 21).
- Produces:
```ts
// core/coach/messages.ts
export interface MatchPlan { items: readonly PlannedItem[]; csPerMin: number | null; champion?: string }   // champion: the key the plan was made for
// core/coach/matchPlan.ts
export const OPPONENT_SURE = 0.75; export const OPPONENT_OTHER_MAX = 0.25; export const OPPONENT_MIN = 0.10; export const STRONG_RATE = 0.52; export const WEAK_RATE = 0.48;
export interface ClientLists { champions: ReadonlyMap<number, ChampionInfo>; items: ReadonlyMap<number, GameItem>; perks: ReadonlyMap<number, string | null>; styles: ReadonlySet<number> }
export interface Opponent { champion: string; name: string | null; sure: boolean }
export interface RunePick { keystone: string; primary: number; sub: number; perks: number[] }
export interface PreGamePlan {
  champion: string; position: Position; opponent: Opponent | null;
  matchup: { rate: number; games: number } | null;   // rate: whole percent
  runes: RunePick[]; starts: string[]; core: PlannedItem[];   // starts: each starting set named by its most expensive item
  strong: Length | null; weak: Length | null; csPerMin: number | null;
}
export function positionOf(view: ChampSelectView, champion: string, builds: Builds): Position | null;
export function opponentOf(view: ChampSelectView, position: Position, lists: ClientLists, builds: Builds): Opponent | null;
export function planOf(view: ChampSelectView, lists: ClientLists, builds: Builds): PreGamePlan | null;   // null until the player's champion is locked
export function matchPlanOf(p: PreGamePlan): MatchPlan;    // { items: core, csPerMin, champion }
export function samePick(a: RunePick, b: RunePick): boolean;
```

Rules:
- `planOf`: `null` when `view.champion` is null or not in `lists.champions`. `position = positionOf(…)`: `view.position`, else the position of highest `share` for the champion when it is at least 0.5, else `null` → `planOf` gives `null`.
- `opponentOf`: enemy keys through `lists.champions` (unknown ids dropped). **Sure** when exactly one enemy has `share(e, position) >= OPPONENT_SURE` and every other enemy has less than `OPPONENT_OTHER_MAX`. Otherwise, only when `view.timer === "finalization"` and five enemies are known: among the 120 ways to give the five enemies the five positions, the one maximising `Σ ln(share + 0.01)` (the first in enumeration order on a tie) names the one on `position`, `sure: false`, **only when that enemy's `share` on `position` is at least `OPPONENT_MIN`** (an empty or thin table never names an arbitrary opponent). Otherwise `null`. `name` = the client's display name of that champion. Enemy positions are never read from the client (it gives none: « to confirm (T19) »).
- `matchup`: `builds.matchup(champion, position, opponent.champion)` → `rate = Math.round(100 × wins / games)`.
- `runes`: the entry's choices whose two styles are in `lists.styles`, nine perks are keys of `lists.perks` and keystone name `lists.perks.get(perks[0])` is not `null`; up to `CHOICES_MAX`, table order. `starts`: each set named by the `lists.items` name of its most expensive item (ties: the lower id); a set with an unknown id is dropped; two sets giving the same name count once. `core`: ids mapped to `PlannedItem { id, name, price, components }` from `lists.items`; unknown ids dropped. `strong` / `weak`: among the buckets with `games >= BUCKET_MIN_GAMES`, `strong` the highest win rate when `>= STRONG_RATE`, `weak` the lowest when `<= WEAK_RATE` and not `strong`. No entry: `runes`, `starts`, `core` empty, `strong`, `weak`, `csPerMin` null; the opponent and the matchup still come.
- `msgPlan.ts`: `itemMessage` and `checkMessage` read `ctx.plan` only when `plan.champion === undefined` or `buildKey(plan.champion) === buildKey(me.champion)`; otherwise as `null` (n° 5 silent, n° 8 without target). The plans of plan 21's tests have no `champion` and behave as before.

- [ ] **Step 1: Write the failing tests** (`lists` built from `rawStatics()` parsed with T1; `view` from `rawChampSelect()`):
  - `the fixture's plan`: Garen TOP against Darius **sure** (0.88, no other enemy), `matchup: { rate: 46, games: 52 }`; `runes` keystones `["Conquérant", "Poigne de l'immortel"]` (the page with perk 9999 dropped); `starts` `["Lame de Doran", "Bouclier de Doran"]`; `a perk whose name the client sends refused still counts, a keystone refused drops its page`; `core[0]` deep equals `{ id: 3078, name: "Trinité", price: 3333, components: [3057, 3067] }`; `strong: "early"` (60 %), `weak: "late"` (43 %); `csPerMin: 7`.
  - `no lock, no plan`; `blind pick: position from the table` (`assignedPosition: ""` → TOP); `a champion the table does not know and no position: null`.
  - `Sett alone at top during bans is not known` (`enemies: [Sett]`, `banPick` → `opponent: null`); `at finalization the assignment names him, not sure` (enemies Sett, Lee Sin, Ahri, Jinx, Thresh → `{ champion: "Sett", sure: false }`); `Darius and Sett at finalization: Darius is named, not sure` (enemies Darius, Sett, Lee Sin, Ahri, Jinx: Darius at top, Sett at support).
  - `an empty table names no opponent`: with `EMPTY_BUILDS` and `fullChampSelect()` every share is 0 → `opponent: null` (**this test fails when the `OPPONENT_MIN` check is removed**); `runes` `[]`, `starts` `[]`.
  - `matchPlanOf` deep equals `{ items: plan.core, csPerMin: 7, champion: "Garen" }`.
  - `msgPlan`: with `{ items: [Trinité], csPerMin: 7, champion: "Darius" }` while the active player is Garen, n° 5 never pends and the 10-minute check reads `"Sbires 6,2/min"`; with `champion: "garen"` (case) it reads `"Sbires 6,2/min · plan : 7"`; plan 21's tests stay green.
- [ ] **Step 2: Run** both files. Expected: FAIL. **Step 3: Implement** (`graphify explain "itemMessage"`, `graphify explain "checkMessage"` first). **Step 4: Run** both and the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(skills): make the match plan of a champion select and give its items to the in-game messages`

### Task 9 [sonnet]: the first percentage at the loading screen

**Files:**
- Create: `app/core/coach/firstPercent.ts`
- Test: `app/core/tests/coachFirstPercent.test.ts`

**Interfaces:**
- Consumes: `ChampSelectView`, `ChampionInfo` (T1); `WinModel`, `percentOf` (plan 22); `placeholderModel`, `goldModel` (plan 22 fixture); `GameSnapshot`.
- Produces:
```ts
export function loadingSnapshot(view: ChampSelectView, champions: ReadonlyMap<number, ChampionInfo>): GameSnapshot | null;
export function firstPercent(model: WinModel, view: ChampSelectView, champions: ReadonlyMap<number, ChampionInfo>): number | null;
```

Rules: `loadingSnapshot` needs `view.side`, `view.champion`, four `allies` and five `enemies`, all in `champions`; otherwise `null`. Players: index 0 the player, 1..4 the allies (team `side`), 5..9 the enemies (the other team); each `champion` = the key, `championName` = the name, `riotId: null`, `position: null`, `level: 1`, `bot: false`, `dead: false`, every number 0, `items: []`, `itemValue: 0`; `time: 0`, `me: 0`, `opponent: null`, `gold: 0`, `events: []`. `firstPercent = percentOf(model, snapshot)` or `null`. **Its inputs are the two teams and the side only: no profile, rank or name can reach it** (the signature has no such parameter).

- [ ] **Step 1: Write the failing tests:** the view of `fullChampSelect()` → `firstPercent(placeholderModel(), …) === 51` with `side: "ORDER"` and `49` with `"CHAOS"` (the placeholder weighs only the side at 0:00); `goldModel()` → 50; `nine champions → null`; `an id not in the list → null`; `side null → null`; `the snapshot is a game at 0:00` (`time` 0, ten players, five per team, no event); `the same view gives the same value twice` (pure).
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run** it and the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(skills): estimate the starting win percentage from the two teams`

## Lot C: show it, say it, import

### Task 10 [sonnet]: the card, its window and its page

**Files:**
- Create: `app/core/coach/card.ts`, `app/electron/clickThroughWindow.ts`, `app/electron/coachCard.ts`, `app/electron/coachCardPreload.cts`, `app/ui/coachCard.html`, `app/ui/coachCard.ts`, `app/ui/coachCardView.ts`
- Modify: `app/core/coach/placement.ts` (add `CARD`, `cardBounds`, `shouldShowCard`; nothing existing changes), `app/electron/coachWindow.ts` (built on `clickThroughWindow`, same behaviour), `app/package.json` (`build`: bundle `ui/coachCard.ts` to `dist/ui/coachCard.js`, copy `ui/coachCard.html`)
- Test: `app/core/tests/coachCard.test.ts`, `app/core/tests/coachPlacement.test.ts`, `app/ui/tests/coachCardView.test.ts`, `app/electron/tests/coachCard.test.ts`; `app/electron/tests/coachWindow.test.ts` unchanged and green

**Interfaces:**
- Consumes: `PreGamePlan`, `RunePick` (T8); `Length` (T6); the T5 keys; `cleanShort`; `Rect`; `createCoachWindow`'s options (plan 21).
- Produces:
```ts
// core/coach/card.ts
export const CARD_ROWS = 6; export const CARD_ROW_MAX = 60; export const PROFILE_ROW_MAX = 48; export const TEAM_ROWS = 5;
export type Offer = "open" | "imported" | "noSlot" | "failed";
export type CardView =
  | { kind: "plan"; rows: string[] }                                                // 1..CARD_ROWS
  | { kind: "loading"; head: string | null; allies: string[]; enemies: string[] };  // 0..TEAM_ROWS each; something present
export interface ProfileRows { allies: string[]; enemies: string[] }
export function planRows(p: PreGamePlan, o: { plan: boolean; runes: boolean; offer: Offer | null }): string[];
export function planCard(p: PreGamePlan | null, o: { plan: boolean; runes: boolean; offer: Offer | null }): CardView | null;   // null when no row
export function loadingCard(first: number | null, profiles: ProfileRows | null): CardView | null;
export function cardViewOf(raw: unknown): CardView | null;   // the window's and the page's validator
// core/coach/placement.ts (BLOCK, DEFAULT_POSITION, NUDGE, coachBounds, nudge, shouldShow unchanged)
export const CARD = { width: 0.36, height: 0.13, top: 0.035 };
export function cardBounds(display: Rect): Rect;
export function shouldShowCard(s: { staged: boolean; hidden: boolean; front: Category }): boolean;   // staged && !hidden && front === "jeu"
// electron/clickThroughWindow.ts (plan 21's window options, shared)
export function clickThroughWindow(d: { BrowserWindow: BrowserWindowCtor; preload: string; page: string }):
  { show(): void; hide(): void; setBounds(r: Rect): void; send(channel: string, value: unknown): void; destroy(): void };
// electron/coachCard.ts
export interface CoachCardPort { show(): void; hide(): void; card(v: CardView | null): void; destroy(): void }
export function createCoachCard(d: { BrowserWindow: BrowserWindowCtor; display(): Rect; preload: string; page: string }): CoachCardPort;
// electron/coachCardPreload.cts: window.coachCard = { onCard(cb) }   (receive only)
// ui/coachCardView.ts
export function showCard(root: HTMLElement, v: CardView | null): void;
```

Rules:
- `planRows`, in this order, each cut with `cleanShort(row, CARD_ROW_MAX)`: with `o.plan`: the opponent row (`champion` = `opponent.name ?? opponent.champion`; `matchup` → `coach.plan.matchup` / `matchupLikely`; no matchup → `coach.plan.opponent` / `opponentLikely`; no opponent → none); starts with at least two choices → `coach.plan.starts` with `choices` = `coach.plan.two` / `three` of the names; `strong` and `weak` → `coach.plan.curve`, only one → `coach.plan.strong` / `weak`, with `coach.length.*`; `csPerMin` → `coach.plan.cs` (`n` through `formatNumber`, one decimal at most). With `o.runes` and at least two rune choices: `coach.plan.runes` (keystones joined by `" · "`), then the offer row: `open` → `runesOffer`, `imported` → `runesImported`, `noSlot` → `runesNoSlot`, `failed` → `runesFailed` (keystone of `runes[0]`). At most `CARD_ROWS`. The player's own champion and position are never written (the client shows them).
- `loadingCard`: `head` = `coach.loading.first` with `p` when `first !== null`; profile rows cut to `PROFILE_ROW_MAX`; `null` when nothing.
- `cardViewOf`: `kind` known; rows strings re-cleaned with the same limits; counts within the limits; anything else `null`.
- `cardBounds`: `width = round(CARD.width × display.width)`, `height = round(CARD.height × display.height)`, `x = display.x + round((display.width − width) / 2)`, `y = display.y + round(CARD.top × display.height)`.
- `clickThroughWindow` holds plan 21's options verbatim (`transparent`, `frame: false`, **`focusable: false`**, `show: false`, `skipTaskbar`, sandboxed preload, `setAlwaysOnTop(true, "screen-saver")`, `setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })`, **`setIgnoreMouseEvents(true)` once**, `showInactive` only, the send queue until `did-finish-load`); `createCoachWindow` and `createCoachCard` are both built on it. The card is created lazily at the first card and sent only what `cardViewOf` accepts, on channel `coach-card`.
- Page: the CSP of `coach.html`; `#plan` (rows) and `#loading` (`#head`, two columns `#allies` / `#enemies`), sizes in `vw` / `vh` of the card window, `white-space: nowrap; overflow: hidden; text-overflow: ellipsis` per row, the colours of `coach.html`; text with `textContent` only; nothing painted for `null`.

- [ ] **Step 1: Write the failing tests.**
  - Rows (fr, the T8 fixture plan): `planRows(plan, { plan: true, runes: true, offer: "open" })` equals `["Face à Darius : 46 % sur 52 parties", "Départ : Lame de Doran ou Bouclier de Doran", "Fort avant 25 min · faible après 35 min", "Objectif : 7 sbires/min", "Runes : Conquérant · Poigne de l'immortel", "« oui » importe Conquérant"]`; en `"Against Darius: 46% over 52 games"` first; `plan off: only the two rune rows`; `runes off: no rune row`; `one rune choice: no rune row and no offer` (spec: always several choices); `opponent not sure: "Face à Sett (probable)"`; `imported`, `noSlot`, `failed` rows; `no row: planCard is null`; `no row names Garen or TOP`.
  - Loading: `loadingCard(51, null)` → `{ kind: "loading", head: "Départ estimé : 51 %", allies: [], enemies: [] }`; `loadingCard(null, null) === null`.
  - Validator: a 200-character row is cut; seven plan rows, `kind: "x"`, six allies, a number as row → `null`; U+202E removed.
  - Placement: `cardBounds({ x: 0, y: 0, width: 1920, height: 1080 })` → `{ x: 615, y: 38, width: 691, height: 140 }` (its bottom, 178, above a centred 1280 × 720 client whose top is at 180); 1728 × 1117 → `{ x: 553, y: 39, width: 622, height: 145 }` (above a centred 1280 × 720 client, whose top is at 198); **plan 21's values are unchanged**: `BLOCK` equals `{ width: 0.30, height: 0.065 }`, `DEFAULT_POSITION` `{ droite: 0.004, haut: 0.03 }`, and `ui/coach.html` still holds `--fps-gap: 28vw` and `width: 15.6vw; height: 31vh`; `shouldShowCard` true only staged, not hidden, front `"jeu"`.
  - View (happy-dom): `"<img src=x onerror=alert(1)>"` as a row shows as text (`querySelector("img") === null`); `a loading card fills two columns`; `null clears everything`.
  - Window (fake `BrowserWindow`): the card's options have `focusable: false` and `show: false`; `setIgnoreMouseEvents` called with exactly `[true]`; `show()` calls `showInactive` only; bounds are `cardBounds`; only `cardViewOf`-accepted values are sent; `coachWindow.test.ts` passes unchanged.
- [ ] **Step 2: Run** the five files. Expected: FAIL. **Step 3: Implement** (`graphify explain "createCoachWindow"` first). **Step 4: Run** them, `npm run build`, then the full suite. Expected: PASS, `dist/ui/coachCard.html` and `dist/ui/coachCard.js` exist.
- [ ] **Step 5: Commit** `feat(ui): add the click-through pre-game card above the League client`

### Task 11 [opus]: the pre-game session

**Files:**
- Create: `app/core/coach/pregame.ts`
- Test: `app/core/tests/coachPregame.test.ts`

**Interfaces:**
- Consumes: `ChampSelectView` (T1); `Builds` (T6); `ClientLists`, `PreGamePlan`, `planOf`, `matchPlanOf`, `samePick` (T8); `firstPercent` (T9); `CardView`, `Offer`, `ProfileRows`, `planCard`, `loadingCard` (T10); `WinModel`; `CoachFunction`; `CoachJpKey`; `MatchPlan`.
- Produces:
```ts
export type PregameInput =
  | { type: "select"; view: ChampSelectView }      // each champion-select poll of a Rift queue
  | { type: "loading" }                            // the client reached gameStart / inProgress after a select
  | { type: "gone" }                               // the select or the loading ended without a game, or the client went away
  | { type: "live"; champion: string }             // the coach's start event: the active player's champion key
  | { type: "ended" }                              // the coach's end event
  | { type: "offer"; result: Offer }               // the rune writer's outcome
  | { type: "profiles"; rows: ProfileRows }
  | { type: "settings" };                          // switches changed: rebuild the card for the current stage
export interface PregameCtx { lists: ClientLists | null; builds: Builds; model: WinModel | null; on(f: CoachFunction): boolean }
export interface PregameState {
  stage: "idle" | "select" | "loading" | "game";
  view: ChampSelectView | null; plan: PreGamePlan | null; offer: Offer | null; offered: RunePick | null;
  first: number | null; profiles: ProfileRows | null; card: CardView | null;   // card: the last one sent
  said: readonly CoachJpKey[];   // phrases said in this select-to-game run
}
export const PREGAME_START: PregameState;
export function stepPregame(s: PregameState, i: PregameInput, ctx: PregameCtx): { state: PregameState; card?: CardView | null; say?: CoachJpKey };  // no `card` key: unchanged
export function offerOpen(s: PregameState): boolean;                                            // stage select, offer "open", a pick offered
export function matchPlanFrom(s: PregameState, on: (f: CoachFunction) => boolean): MatchPlan | null;
export function lastPlan(s: PregameState): PreGamePlan | null;                                  // for plan 24
```

Rules:
- `select`: from `idle`, `loading` or `game` a select starts a new run (`said` cleared, `offer` null). `plan = ctx.lists ? planOf(view, ctx.lists, ctx.builds) : null`. The plan card is ready when `plan` exists and (`plan.opponent?.sure === true` or `view.timer === "finalization"`). The offer: `"open"` when `on("runes")` and `plan.runes.length >= 2`, unless `offer` is `"imported"` and `samePick(offered, plan.runes[0])`; `offered = plan.runes[0]`; a different first pick reopens it. Card = `planCard(plan, { plan: on("plan"), runes: on("runes"), offer })` when ready, else `null`. **`say: "planReady"` the first time in the run a non-null card goes out**; later cards go out silently and only when they differ from `s.card`.
- `loading` (only after `select`): stage `loading`, offer closed; `first = on("pourcentage") && ctx.model && ctx.lists ? firstPercent(ctx.model, view, lists.champions) : null`; card `loadingCard(first, profiles)`; **`say: "firstPercent"` once in the run when `first !== null`**. A `loading` from `idle` changes nothing.
- `profiles` (stage `loading` only, and `on("profils")`): kept, the card rebuilt, no phrase.
- `live`: stage `game`, card `null`; the plan is kept only when `buildKey(plan.champion) === buildKey(champion)`, else dropped. `ended` and `gone`: `PREGAME_START` with card `null` (sent only if one was shown).
- `offer`: only in stage `select`; `offer = result`; card rebuilt; `say: "runesImported"` for `imported`, `"runesFailed"` for `noSlot` and `failed`.
- `settings`: the card of the current stage rebuilt with the switches now (a switch off removes its rows at once, `pourcentage` off removes the head row); no phrase.
- `matchPlanFrom`: `on("plan") && s.plan ? matchPlanOf(s.plan) : null`.
- No input says two phrases; two inputs of the same moment (a `loading` right after the select's first card) say at most one phrase each, and the first percentage phrase is never said in the same run before the plan phrase has had its moment (they belong to two stages).

- [ ] **Step 1: Write the failing tests** (`ctx` with the T1 lists, `testBuilds()`, `placeholderModel()`, every function on; polls built from `rawChampSelect` as a client answers them about every 1000–1300 ms):
  - `bans then the opponent is known`: a select with Darius known → `card.kind === "plan"`, `say: "planReady"`; the same view again → no `card` key, no `say`.
  - `no lock, no card`; `Sett during bans: nothing; at finalization: the card with "Face à Sett (probable)" and one phrase`.
  - `a champion swap in finalization updates the card silently` (the player's pick becomes Darius → new rows, no `say`; the offer reopens with Darius's first page).
  - `the import's outcome`: `offer: "imported"` → the last row `"Runes importées : Conquérant"` and `say: "runesImported"`; the same pick polled again keeps `imported`; `noSlot` → `"Aucune page de runes libre : le Sage n'en supprime aucune"` and `runesFailed`; `offerOpen` false after `imported`.
  - `loading with the personal level on`: after a select on `fullChampSelect()`, `{ type: "loading" }` → `{ kind: "loading", head: "Départ estimé : 51 %", allies: [], enemies: [] }`, `say: "firstPercent"`; `after an incomplete select (rawChampSelect): no head`; a second `loading` says nothing; **`with ctx.model null (placeholder refused): no head, no phrase, no card`**; `pourcentage off: no head`.
  - `profiles at loading` → the card gains the rows, no phrase; `profiles during select are ignored`.
  - `the game starts`: `live` with `"Garen"` → card `null`, `matchPlanFrom` gives the plan; `live` with `"Darius"` → `matchPlanFrom` null (**the plan of another champion never reaches message n° 5**); `ended` → null.
  - `a dodge`: select, then `gone` → card `null`; a second select → `planReady` said again (a new run); **a `loading` after `gone` shows nothing**.
  - `switches`: `settings` with `plan` off → the card keeps only the two rune rows; `runes` off too → card `null`; `plan` off → `matchPlanFrom` null.
  - `one phrase per input`: over a whole run (12 polls of bans, finalization on `fullChampSelect()`, a swap, an import, loading, profiles, live), the list of `say` values is exactly `["planReady", "runesImported", "firstPercent"]`.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run** it and the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(skills): decide what the pre-game card shows and says, once per moment`

### Task 12 [opus]: the rune import and its « oui »

**Files:**
- Create: `app/electron/coach/runeWriter.ts`
- Modify: `app/core/coach/words.ts` (`coachYes`), `app/core/orchestrator.ts` (`OrchestratorOptions.coach.runes`, one intercept next to `coachWordHeard`)
- Test: `app/electron/tests/coachRuneWriter.test.ts`, `app/core/tests/coachWords.test.ts`, `app/core/tests/orchestratorCoach.test.ts`

**Interfaces:**
- Consumes: `LcuClient`, `PageBody`, `pageBodyOk`, `SAGE_PAGE_NAME` (T2); `parsePages`, `parseInventory`, `OwnedPage` (T1); `RunePick` (T8); `Offer` (T10); `startFakeLcu` (T4); `norm` (`core/quick.ts`).
- Produces:
```ts
// electron/coach/runeWriter.ts
export type ImportResult = "imported" | "already" | "noSlot" | "failed";
export interface OwnedPageFile { read(): number | null; write(id: number): void }
export function ownedPageFile(path: string): OwnedPageFile;   // {"v":1,"page":<id>}, 0600, atomic; a missing or bad file reads null
export function createRuneWriter(o: { client(): Pick<LcuClient, "get" | "createPage" | "updatePage"> | null; owned: OwnedPageFile; log(line: string): void }):
  { write(pick: RunePick): Promise<ImportResult> };
export const offerOf = (r: ImportResult): Offer => (r === "already" ? "imported" : r);
// core/coach/words.ts
export function coachYes(text: string): boolean;   // whole phrase on norm(text): oui | ouais | yes | importe les runes | import the runes
// core/orchestrator.ts
interface OrchestratorOptions { coach?: { active(): boolean; setHidden(on: boolean): void; switches?: CoachSwitches;
  runes?: { offered(): boolean; accept(): void } } }
```

Rules:
- `write(pick)`, one at a time (a call during a write returns the running promise):
  1. `client()` null → `failed`. `GET pages` → `parsePages`; not `ok` / 200 or `null` → `failed`.
  2. `mine` = the page with `id === owned.read()` **and** `name === SAGE_PAGE_NAME` **and** `editable`. A page named « Grand Sage » with another id is the user's: never touched.
  3. `body = { name: SAGE_PAGE_NAME, primaryStyleId: pick.primary, subStyleId: pick.sub, selectedPerkIds: pick.perks, current: true }`; refused by `pageBodyOk(body)` → `failed`.
  4. `mine` holds the same styles and perks and is `current` → `already`, nothing written. `mine` otherwise → `updatePage(mine.id, body)`; 2xx → `imported`.
  5. No `mine` → `GET inventory`; `ownedPageCount` unknown, or editable pages `>= ownedPageCount` → `noSlot`, **nothing written, nothing deleted**; else `createPage(body)`; 2xx whose body has an integer `id` > 0 → `owned.write(id)`, `imported`.
  6. Any other answer → `failed`. Logs `runes <result> <status>` only.
- `coachYes`: the whole normalised phrase is one of the five; `"oui oui"`, `"oui mais non"`, `"yes please do it"`, `""` → false.
- Orchestrator: in `dispatch`, right after the `coachWordHeard` intercept, `coachYesHeard(h)`: only when `opts.coach?.runes`, `!h.stop`, `h.wake || phase === "ecoute"`, **the phase is `veille` or `ecoute`** (a « oui » answering the Sage's own confirmation, or said in the ring menu, is never taken), `coachYes(h.wake ? h.command : h.text)` and `runes.offered()` (in `safely`) is true. Then: `ecoute` → `escape`; `safely(() => runes.accept())`; handled, **no answer from the orchestrator** (the card and the coach phrase say the outcome, T11). Otherwise the phrase goes on exactly as today.

- [ ] **Step 1: Write the failing tests.**
  - Writer (against `startFakeLcu`, through `createLcuClient`; the T8 fixture pick): `first import creates one page`: `writes` is exactly one `POST /lol-perks/v1/pages` with `name: "Grand Sage"`, `current: true`, the nine perks; the file holds its id; result `imported`. `second import replaces that page only` (another pick → one `PUT /lol-perks/v1/pages/<that id>`). `the same pick again: already, no write`. **`a user page named « Grand Sage » the Sage did not create is never written`** (pages hold `{ id: 7, name: "Grand Sage", isEditable: true }`, the file says nothing → a POST, never a PUT of 7; **this test fails when the id check is removed**). **`the Sage's page renamed by the user is theirs`** (file says 12, page 12 named « Rush top » → a POST, no PUT of 12). `a full book: noSlot and no write at all` (`writes` empty). `never a DELETE` (in every test `writes.some((w) => w.method === "DELETE") === false`). `a 500 on POST: failed, the file unchanged`; `no client: failed`; `two writes at once send one request`. `ownedPageFile`: round-trip, `0600`, a file holding `{"page":"x"}` reads null.
  - Words: the five phrases true; the four refusals false.
  - Orchestrator (the harness): `with an offer, « Grand Sage, oui » accepts once and dispatches nothing else` (`accept` called once, phase still `veille`, no reply, no brain call); `while listening, « oui » accepts and the Sage stops listening`; `no offer: « oui » goes on as today`; **`during a confirmation, « oui » answers the confirmation and accept is never called`** (**this test fails when the phase guard is removed**); `in the ring menu, « oui » is not taken`; `an offered() that throws: as no offer`.
- [ ] **Step 2: Run** the three files. Expected: FAIL. **Step 3: Implement** (`graphify explain "coachWordHeard"`, `graphify explain "dispatch"` first). **Step 4: Run** them, `core/tests/orchestratorOutput.test.ts`, then the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(security): import the planned runes into the Sage's own page after a spoken yes`

## Lot D: profiles

### Task 13 [opus]: the Riot key and the one runtime client of Riot's web API

**Files:**
- Create: `app/core/coach/limiter.ts`, `app/core/coach/riotWebData.ts`, `app/electron/coach/riotKey.ts`, `app/electron/coach/riotWeb.ts`
- Modify: `app/scripts/coach/riotFetch.ts` (re-exports `createLimiter`, `LIMITS`, `Clock`, `Limiter` from `limiter.ts` and `KEY_SHAPE` as `RIOT_KEY_SHAPE`; its tests unchanged), `app/electron/coachWiring.ts` (`coachMenuItem`: the « Clé Riot » submenu), `app/core/tests/coachNoWebApi.test.ts`
- Test: `app/electron/tests/coachRiotKey.test.ts`, `app/electron/tests/coachRiotWeb.test.ts`, `app/core/tests/coachNoWebApi.test.ts`, `app/electron/tests/coachWiring.test.ts`; `app/scripts/tests/coachRiotFetch.test.ts` unchanged and green

**Interfaces:**
- Consumes: `RiotPlatform`, `PLATFORMS` (T1); `Runner`, `defaultRunner` (`core/dataKey.ts`); the T5 keys.
- Produces:
```ts
// core/coach/limiter.ts (moved unchanged from riotFetch.ts)
export const LIMITS: readonly { count: number; ms: number }[]; export interface Clock { now(): number; sleep(ms: number): Promise<void> }
export interface Limiter { wait(): Promise<void> } export function createLimiter(o: Clock, limits?: ReadonlyArray<{ count: number; ms: number }>): Limiter;
// core/coach/riotWebData.ts (T14 adds the paths and parsers)
export const RIOT_KEY_SHAPE = /^RGAPI-[0-9a-f-]{36}$/;
// electron/coach/riotKey.ts
export const RIOT_KEY_SERVICE = "Grand Sage — Riot"; export const RIOT_KEY_ACCOUNT = "cle-riot";
export interface RiotKeyStore { get(): Promise<string | null>; set(key: string): Promise<boolean>; clear(): Promise<boolean>; known(): boolean }
export function createRiotKeyStore(o: { run: Runner } | { memory: true }): RiotKeyStore;
export function keyFromClipboard(text: unknown): string | null;   // trimmed, RIOT_KEY_SHAPE, else null
// electron/coach/riotWeb.ts — the ONE runtime module that names Riot's web API host and header
export const RIOT_WEB_TIMEOUT_MS = 5000; export const RIOT_WEB_MAX_BYTES = 512 * 1024;
export type WebAnswer = { kind: "ok"; body: unknown } | { kind: "refused" } | { kind: "none" } | { kind: "busy" } | { kind: "down" };
export interface RiotWebHttp { get(url: string, headers: Readonly<Record<string, string>>): Promise<{ status: number; body: string }> }
export interface RiotWeb { get(platform: RiotPlatform, path: string): Promise<WebAnswer> }
export function createRiotWeb(o: { key(): Promise<string | null>; http: RiotWebHttp; limiter: Limiter; log(line: string): void }): RiotWeb;
export function fetchRiotWebHttp(fetchImpl?: typeof fetch): RiotWebHttp;   // redirect "error", RIOT_WEB_TIMEOUT_MS, body cut at RIOT_WEB_MAX_BYTES
// electron/coachWiring.ts
export function coachMenuItem(now: CoachSettings, act: { … unchanged … }, listed?: readonly CoachAvailable[],
  riotKey?: { known: boolean; paste(): void; clear(): void }): MenuItemConstructorOptions;
```

Rules:
- Key store, Keychain mode (same tool and runner as `dataKey.ts`): `set` refuses a key not matching `RIOT_KEY_SHAPE` (false, nothing run), else `security add-generic-password -U -s RIOT_KEY_SERVICE -a RIOT_KEY_ACCOUNT -w <key>` (exit 0 → true and kept in memory); `get` returns the memory copy, else `security find-generic-password -s … -a … -w`, keeps the trimmed output only when it matches the shape (exit 44: `null`); `clear` runs `delete-generic-password -s … -a …` and forgets the memory copy (exit 0 or 44 → true). `known()` is true after a successful `get` or `set`. Never logs or returns the `security` output. Memory mode never runs anything (fake mode and tests).
- `keyFromClipboard`: a string, trimmed, at most 64 characters, matching the shape.
- `createRiotWeb.get`: `platform` must be in `PLATFORMS` and `path` match `/^\/lol\/[a-z0-9-]+\/v\d\/[A-Za-z0-9/_%?=&.-]{1,200}$/`, else `down` without a call; no key → `refused` without a call; `url = "https://" + platform + ".api.riotgames.com" + path`; `limiter.wait()` then `http.get(url, { "X-Riot-Token": key, accept: "application/json" })`; 200 + JSON → `ok`; 401 / 403 → `refused`; 404 → `none`; 429 → `busy` (no retry: a profile late after the game starts is useless); any other status, a throw, a non-JSON body → `down`. `log` receives `riot <status>` or `riot error` only, never a URL, a puuid or the key.
- Tray: the « Clé Riot » submenu (`tray.coach.riotKey`) comes right after the « courant » functions when `riotKey` is given: « Coller depuis le presse-papiers » (enabled while the coach is on), « Supprimer la clé » (enabled when `known`). `main.ts` (T16) reads `clipboard.readText()` **only on that click**, and announces `coach.riotKey.saved` / `notFound` / `saveFailed` / `deleted`.
- `coachNoWebApi.test.ts` becomes « the app names Riot's web API in one module only »:
```ts
const WEB_API_MODULE = "electron/coach/riotWeb.ts";                    // the one runtime module allowed to name the host and the header
const FORBIDDEN_OUTSIDE = ["api.riotgames.com", "X-Riot-Token"];      // forbidden in every shipped source but WEB_API_MODULE
const FORBIDDEN_EVERYWHERE = ["RIOT_API_KEY", "ddragon.leagueoflegends.com"];   // the maintainer's key variable and Data Dragon: never in the app
```
  The tests: every `FORBIDDEN_EVERYWHERE` term has no offender; every `FORBIDDEN_OUTSIDE` term's offenders, once `WEB_API_MODULE` is removed, are `[]`; `WEB_API_MODULE` exists and contains both terms (the exemption is not stale); the only shipped sources importing `riotWeb.js` are `electron/coach/profiles.ts` and `electron/main.ts`; plan 22's « the scan would catch a mention » and git-ignore tests stay.

- [ ] **Step 1: Write the failing tests.**
  - Key store (a fake `Runner` recording calls): `set` of a malformed key runs nothing; `set` of a good key runs `add-generic-password -U -s "Grand Sage — Riot" -a cle-riot -w <key>`, then `get` runs nothing more; `get` with exit 44 → null; `get` with an output that is not a key → null; `clear` forgets; **`memory mode never runs anything`** (the fake runner throws if called); `known()` follows. `keyFromClipboard`: `"  RGAPI-0123…  "` → the key; `"rgapi-…"`, 80 characters, a number → null.
  - Web client (fake `RiotWebHttp`, fake limiter): `the key travels only in X-Riot-Token` (no recorded URL contains it); `the URL is https://euw1.api.riotgames.com/lol/league/v4/entries/by-puuid/<id>`; `a platform outside PLATFORMS, a path with "@evil.test", "//", ".." or a space: down and no call` (**this test fails when the path check is removed**); `no key: refused and no call`; `401 → refused, 404 → none, 429 → busy and one call only, 500 → down, "{oops" → down`; `nothing logged holds the key, a puuid or "api.riotgames"`; `fetchRiotWebHttp uses redirect "error"` (a fake `fetch` sees the option).
  - Tray: `riotKey given: the submenu sits after the « courant » functions`; `« Supprimer la clé » disabled when not known`; `absent: no submenu` (plan 21's and 22's menu tests unchanged).
  - `coachNoWebApi.test.ts` as above (red until `riotWeb.ts` exists and contains both terms).
- [ ] **Step 2: Run** the four files. Expected: FAIL. **Step 3: Implement** (move the limiter first; `graphify explain "coachMenuItem"`). **Step 4: Run** them, `scripts/tests/coachRiotFetch.test.ts`, then the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(security): keep the user's Riot key in the Keychain and name Riot's web API in one module only`

### Task 14 [sonnet]: the players' profiles at the loading screen

**Files:**
- Modify: `app/core/coach/riotWebData.ts` (paths and parsers)
- Create: `app/electron/coach/profiles.ts`
- Test: `app/core/tests/coachRiotWebData.test.ts`, `app/electron/tests/coachProfiles.test.ts`

**Interfaces:**
- Consumes: `RiotWeb`, `WebAnswer` (T13); `ChampionInfo`, `RiotPlatform`, `RIFT_QUEUES`, `RIFT_MAP` (T1); `ProfileRows`, `PROFILE_ROW_MAX`, `TEAM_ROWS` (T10); `Team`; the T5 keys; `cleanShort`.
- Produces:
```ts
// core/coach/riotWebData.ts — every shape « to confirm (T19) » on a real answer
export const activeGamePath = (puuid: string): string => `/lol/spectator/v5/active-games/by-summoner/${encodeURIComponent(puuid)}`;
export const leaguePath = (puuid: string): string => `/lol/league/v4/entries/by-puuid/${encodeURIComponent(puuid)}`;
export const masteryPath = (puuid: string): string => `/lol/champion-mastery/v4/champion-masteries/by-puuid/${encodeURIComponent(puuid)}/top?count=3`;
export const TIERS = ["IRON", "BRONZE", "SILVER", "GOLD", "PLATINUM", "EMERALD", "DIAMOND", "MASTER", "GRANDMASTER", "CHALLENGER"] as const;
export type Tier = (typeof TIERS)[number];
export interface Participant { puuid: string; team: Team; championId: number }
export interface SoloRank { tier: Tier; division: "I" | "II" | "III" | "IV" | null; wins: number; losses: number }   // division null from MASTER up
export interface Profile { ally: boolean; champion: string; rank: SoloRank | "unranked" | null; favourites: string[] }   // champion: display name
export function parseActiveGame(body: unknown): { queue: number; map: number; participants: Participant[] } | null;
export function parseSoloRank(body: unknown): SoloRank | "unranked" | null;
export function parseTopMastery(body: unknown): number[];
export function profileRows(profiles: readonly Profile[]): ProfileRows;
// electron/coach/profiles.ts
export const PROFILES_BUDGET_MS = 20_000; export const ACTIVE_GAME_TRIES = 4; export const ACTIVE_GAME_EVERY_MS = 5000;
export interface ProfilesFetch { fetch(o: { platform: RiotPlatform; me: string; champions: ReadonlyMap<number, ChampionInfo> }): Promise<Profile[] | null>; off(): boolean }
export function createProfiles(o: { web: RiotWeb; now(): number; sleep(ms: number): Promise<void>; log(line: string): void }): ProfilesFetch;
```

Rules:
- `parseActiveGame` reads **only** `gameQueueConfigId`, `mapId` and `participants[].{puuid, teamId, championId, bot}`: exactly ten objects, `puuid` of the T1 shape, `teamId` 100 → ORDER, 200 → CHAOS, `championId` integer > 0, `bot` boolean; else `null`. Never `spell1Id`, `spell2Id`, `perks`, `riotId`, `summonerId`, `profileIconId`, `bannedChampions`.
- `parseSoloRank`: an array of at most 10 objects; the one with `queueType === "RANKED_SOLO_5x5"`; `tier` in `TIERS`, `rank` I–IV (ignored and `null` from MASTER up), `wins` / `losses` integers 0..20 000; none → `"unranked"`; malformed → `null`. Never `leaguePoints`, `hotStreak`, `veteran`, `freshBlood`, `inactive`, `miniSeries`, `leagueId`, ids.
- `parseTopMastery`: at most three integer `championId` > 0, in order.
- `fetch`: active game by `me` (`none` → wait `ACTIVE_GAME_EVERY_MS`, at most `ACTIVE_GAME_TRIES` tries); `queue` not in `RIFT_QUEUES` or `map !== RIFT_MAP`, or `me` not among the ten → `null`. Then for each participant **but the player and the bots**, in spectator order: league then mastery. Anything after `PROFILES_BUDGET_MS` from the start is not fetched (that player's `rank` `null`, `favourites` `[]`). `refused` at any point → `off()` true for the launch, `null` at once, no further call. `busy` / `down` for one call → that part `null` / `[]`. `champion` and `favourites` are display names from `champions` (an unknown id: that champion is skipped in `favourites`; an unknown player champion drops the profile). Logs `profiles <n>`, `profiles none`, `profiles off` only. Puuids live in the closure of one fetch.
- `profileRows`: allies then enemies; rank → `coach.profile.row` with `rank` = `coach.rank` of `coach.tier.<tier>` and the division (from MASTER up the tier alone), `rate = Math.round(100 × wins / (wins + losses))`, `games = wins + losses`; `"unranked"` or zero games → `coach.profile.unranked`; `null` → the champion name alone; then `coach.profile.favs` with the names joined by `", "` only when the result fits `PROFILE_ROW_MAX`. Each team at most `TEAM_ROWS`. **No row holds a Riot ID or a puuid; the player's own row is not shown** (the client shows it).

- [ ] **Step 1: Write the failing tests.**
  - Parsers: a spectator body whose participants carry `spell1Id: 4`, `spell2Id: 14`, `perks: {…}`, `riotId: "Joueur3#EUW"` → `JSON.stringify(result)` holds none of `spell`, `perks`, `Joueur`, `#EUW`; nine participants → null; `teamId: 300` → null. League: `[{ queueType: "RANKED_FLEX_SR", … }, { queueType: "RANKED_SOLO_5x5", tier: "EMERALD", rank: "II", wins: 65, losses: 55, leaguePoints: 75, hotStreak: true }]` → `{ tier: "EMERALD", division: "II", wins: 65, losses: 55 }` and `JSON.stringify` holds neither `75` nor `hotStreak`; `[]` → `"unranked"`; `tier: "WOOD"` → null; `MASTER` with `rank: "I"` → `division: null`. Mastery: four entries → three ids.
  - Rows (fr): Darius EMERALD II 65/55, favourites Darius, Sett, Garen → `"Darius · Émeraude II · 54 % (120) · Darius, Sett, Garen"`; a `"Nunu & Willump"` row with a long favourite list keeps the row without favourites when they do not fit; unranked → `"Ahri · non classé"`; MASTER → `"Jinx · Maître · …"`.
  - Fetch (fake `RiotWeb`, fake clock): `ten participants give nine profiles, eight allies-or-enemies calls each in league-then-mastery order` (18 calls after the spectator one); `the player's own puuid is never asked for its league`; `a bot is skipped`; `none three times then ok: profiles after 15 s`; `none four times: null`; **`refused on the third call: null, off() true, and no fourth call`**; `busy on one league: that rank null, the rest kept`; `past 20 s of a slow fake: the remaining players without rank`; `ARAM (450): null`; `nothing logged holds a puuid`.
- [ ] **Step 2: Run** both files. Expected: FAIL. **Step 3: Implement.** **Step 4: Run** both and the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(skills): show the players' public profiles at the loading screen with the user's Riot key`

## Lot E: settings and wiring

### Task 15 [opus]: list the three pre-game functions

**Files:**
- Modify: `app/core/coach/settings.ts` (`COACH_AVAILABLE`), `app/core/menu.ts` (`COACH_WORDS`), `app/core/orchestrator.ts` (the coach page's kanji only)
- Test: `app/core/tests/coachSettings.test.ts`, `app/core/tests/menuCoach.test.ts`, `app/core/tests/orchestratorCoachMenu.test.ts`, `app/electron/tests/coachWiring.test.ts`

**Interfaces:**
- Consumes: the T5 tray labels; plan 22's `listedFunctions`, `coachMenuItem`, `listedOnly`, the coach page.
- Produces:
```ts
// core/coach/settings.ts
export const COACH_AVAILABLE = ["objectifs", "duel", "objets", "bilans", "plan", "runes", "profils", "pourcentage", "surnombre"] as const satisfies readonly CoachFunction[];
// listedFunctions, effective, WITHDRAWN: unchanged (the three are « courant »)
```

Rules: kanji on the ring page `plan: "作戦"`, `runes: "符文"`, `profils: "戦歴"`. Voice words added to `COACH_WORDS` after `coach:bilans` and before `coachPersonnel`: `["coach:plan", /\bplan\b/]`, `["coach:runes", /\brunes?\b/]`, `["coach:profils", /\b(?:profils?|profiles?)\b/]`. `profils` is listed with or without a key (the key is a separate menu item, T13).

- [ ] **Step 1: Write the failing tests** (and update the plan 21 / 22 assertions that said otherwise):
  - Settings: `COACH_AVAILABLE` equals the nine above and still ends with `"pourcentage", "surnombre"`; `listedFunctions(on(), { modelReady: true })` → `["objectifs", "duel", "objets", "bilans", "plan", "runes", "profils"]`; with the personal level → all nine; `withdrawn: new Set(["runes"])` → no `"runes"`, and `effective(on(), "runes", new Set(["runes"])) === false`; the stored shape is unchanged (`COACH_DEFAULTS.fonctions` keys equal before and after).
  - Voice: `coachPageSpoken("désactive le plan")` → `{ key: "coach:plan", on: false }`; `"active les runes"` → `{ key: "coach:runes", on: true }`; `"coupe les profils"` → `{ key: "coach:profils", on: false }`; `"plan"` and `"runes"` leave the « not a coach switch » list of `menuCoach.test.ts` (`"retour"`, `"bonjour"` stay); `"personal advantage"` still picks `coachPersonnel`.
  - Ring page: the coach on, personal level off → node keys `["coachActif", "coach:objectifs", "coach:duel", "coach:objets", "coach:bilans", "coach:plan", "coach:runes", "coach:profils", "coachPersonnel", "retour"]`.
  - Tray and `listedOnly`: the three labels « Plan d'avant-partie », « Import des runes », « Profils des joueurs » after « Bilans à 10 et 20 minutes »; in the « a switch not listed right now writes nothing » test, `set("plan", false)` now writes when `plan` is listed and still not when it is absent from `listed`.
- [ ] **Step 2: Run** the four files. Expected: FAIL. **Step 3: Implement** (`graphify explain "listedFunctions"`, `graphify explain "coachPageSpoken"` first). **Step 4: Run** them and the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(orchestrator): list the pre-game plan, rune import and player profiles switches`

### Task 16 [opus]: poll the client, wire the pre-game coach, e2e

**Files:**
- Create: `app/electron/coach/lcuWatcher.ts`, `app/e2e/coachPregame.test.ts`
- Modify: `app/electron/coachWiring.ts` (`makePregame`, `lcuNotice`, `riotKeyNotice`), `app/electron/main.ts` (construction, category fan-out, engine `plan`, orchestrator `coach` option, tray, quit, fake hooks)
- Test: `app/electron/tests/coachLcuWatcher.test.ts`, `app/electron/tests/coachWiring.test.ts`, `app/e2e/coachPregame.test.ts`

**Interfaces:**
- Consumes: everything above; `Coach` (`subscribe`), `makeCoach`, `winModelOf`, `tlsNotice`'s pattern (plan 21 / 22); `orch.coachSpeak`, `orch.announce`, `orch.dispatch`.
- Produces:
```ts
// electron/coach/lcuWatcher.ts
export const LCU_POLL_IDLE_MS = 3000; export const LCU_POLL_SELECT_MS = 1000; export const LCU_FAILURES_MAX = 3;
export type LcuNotice = "tls" | "auth" | "shape";
export interface LcuWatcher {
  start(): void; stop(): void; setFront(c: Category): void;
  subscribe(l: (i: PregameInput) => void): () => void;
  lists(): ClientLists | null; client(): LcuClient | null; platform(): RiotPlatform | null; me(): string | null; phase(): ClientPhase | null;
}
export function createLcuWatcher(o: { lockfile(): LcuAuth | null; connect(auth: LcuAuth): LcuClient; wanted(): boolean; now(): number;
  onNotice(n: LcuNotice): void; log(line: string): void }): LcuWatcher;
// electron/coachWiring.ts
export const LCU_NOTICE_JP = "告。クライアントを読めません。"; export const RIOT_KEY_NOTICE_JP = "告。ライアットキーが無効です。";
export interface Pregame { active(): boolean; setHidden(on: boolean): void; onCategory(c: Category): void; offered(): boolean; accept(): void;
  matchPlan(): MatchPlan | null; lastPlan(): PreGamePlan | null; settingsChanged(): void; dispose(): void }
export function makePregame(d: { settings(): CoachSettings; watcher: LcuWatcher; coach: Pick<Coach, "subscribe"> | null; card(): CoachCardPort;
  builds: Builds; model: WinModel | null; speak(jp: string): void; writer: { write(p: RunePick): Promise<ImportResult> };
  profiles: ProfilesFetch | null; riotKey: Pick<RiotKeyStore, "known"> ; announce(line: Line): void }): Pregame;
export function lcuNotice(o: { announce(line: Line): void; log(line: string): void }): (n: LcuNotice) => void;   // once per launch
// main.ts, fake mode only: globalThis.__sageCoach gains card(): CardView | null, said: string[], hear(text: string): void
```

Rules:
- **Watcher.** Polls only while `wanted()` and (front `"jeu"` or a select / loading is being followed); one request in flight; latency never shortens the interval. No client: `lockfile()`, `null` → idle, silent, tried again at the next idle poll. `phase` every `LCU_POLL_IDLE_MS`. Entering `champSelect`: `gameflow` once (queue not in `RIFT_QUEUES` or map not `RIFT_MAP` → this select is ignored, no input); `champions`, `items`, `perks`, `styles`, `summoner`, `region` once per connection; then `champSelect` every `LCU_POLL_SELECT_MS` → `select` inputs. `gameStart` / `inProgress` after a followed select → one `loading`. `none`, `lobby`, `matchmaking`, `readyCheck` after a followed select or loading → `gone`. `down` → the client is dropped (the lockfile is read again next time), `gone` if a select was followed. `tls` `LCU_FAILURES_MAX` times in a row → `onNotice("tls")`, halted for the launch. 401 / 403 → the lockfile read again once; a second one in a row → `onNotice("auth")`, halted. A followed select whose body does not parse `LCU_FAILURES_MAX` times in a row → `onNotice("shape")` (once per launch), polling goes on. Logs codes and counts only: never the lockfile, the port, the password, a body or a name.
- **`makePregame`** steps `stepPregame` (T11) with `ctx = { lists: watcher.lists(), builds, model, on: (f) => effective(settings(), f) }` on every watcher input, on the coach's `start` (`live` with `snapshot.players[snapshot.me].champion`) and `end` (`ended`), on `settingsChanged()` (`settings`); a `card` goes to the card window, shown while `shouldShowCard({ staged: stage is select or loading, hidden, front })` and the coach is `actif`; a `say` goes to `speak(COACH_JP[key])` when the coach is `actif`. `accept()`: only while `offerOpen(state)` and the watcher's phase is `champSelect`: `writer.write(state.offered)` → `offer` input with `offerOf(result)`. At `loading`, when `effective(…, "profils")`, `riotKey.known()`, `watcher.platform()` and `watcher.me()`: `profiles.fetch(…)` → `profiles` input; `null` with `profiles.off()` → `announce({ jp: RIOT_KEY_NOTICE_JP, fr: t("coach.notice.riotKey") })` once per launch. **Nothing calls `profiles.fetch` before `loading`.** `active()` = a card is shown or an offer is open. A throw in a step is caught, logged once as `pregame-error`, the card cleared and the state reset.
- **`main.ts`:** `builds = loadBuilds(FAKE && SAGE_COACH_BUILDS_FILE ? JSON of that file : BUILDS) ?? EMPTY_BUILDS` (`builds-refused` logged once when refused). Real mode: `lockfile: () => readLockfile()`, `connect: (auth) => createLcuClient({ ca: RIOT_ROOT_CA_PEM, auth })`; fake mode: `SAGE_COACH_LCU_LOCKFILE` and the CA of `SAGE_COACH_CA_FILE`, no LCU without them. `wanted: () => coachNow.actif && ["plan", "runes", "profils", "pourcentage"].some((f) => effective(coachNow, f))`. Writer with `ownedPageFile(join(app.getPath("userData"), "coach-runes.json"))`. Key store `{ memory: true }` when `FAKE`, else `{ run: defaultRunner }`; web client `createRiotWeb({ key: () => store.get(), http: fetchRiotWebHttp(), limiter: createLimiter({ now: Date.now, sleep }), log: coachLog })` (fake mode: no web client, profiles `null`). Engine: `plan: () => pregame?.matchPlan() ?? null`. Orchestrator option `coach`: `active: () => (coachRef?.active() ?? false) || (pregameRef?.active() ?? false)`, `setHidden` fans out to both, `runes: { offered: () => pregameRef?.offered() ?? false, accept: () => pregameRef?.accept() }`. Category fan-out adds `pregame.onCategory(c)` and `lcuWatcher.setFront(c)`. Tray: `coachMenuItem(…, coachListed(), { known: store.known(), paste, clear })`, `paste` reading `clipboard.readText()` once. `coachChanged` calls `pregame.settingsChanged()`. Quit disposes the watcher, the card and the pregame. Fake hooks: `card()` (the last view sent), `said` (the coach's JP phrases), `hear(text)` → `orch.dispatch({ type: "heard", heard: { text, command: text, wake: true, stop: false, confirm: null } })`.

- [ ] **Step 1: Write the failing tests.**
  - Watcher (fake client and lockfile, fake timers, **each answer delayed 0–300 ms**): `coach off: no lockfile read, no request`; `no lockfile: silent, no notice`; `the phase is polled every 3 s and the select every 1 s, never two requests at once`; `a ranked select gives select inputs, then loading once, then nothing until the next select`; `an ARAM select (450) gives no input`; `a dodge gives gone`; `a client gone mid-select gives gone and the lockfile is read again`; `three TLS failures: one tls notice, no more requests`; `401 twice: one auth notice`; `a changed shape three times: one shape notice, polling goes on`; `nothing logged holds the password, the port or a body` (the log lines matched against them).
  - Wiring (fakes for every port): `the card shows in a select only while the front is a game and the coach is on`; `« cache » hides it, « montre » shows it`; `the coach turned off mid-select hides the card and stops polling`; `planReady is spoken once per select`; **`accept() with no open offer writes nothing`**; `accept() during the loading screen writes nothing`; **`profiles are never fetched during champion select`** (the fake `ProfilesFetch` records 0 calls until `loading`; **this test fails when the stage check is removed**); `profiles off with a refused key: one note per launch over two games`; `no key: no fetch, no note`; `the live game's start hides the card`; `the plan reaches the engine for the champion played only`; `a pregame step that throws: logged once, card cleared, the in-game coach unaffected`; `lcuNotice says the notice once per launch`.
- [ ] **Step 2: Run** both files. Expected: FAIL. **Step 3: Implement** `lcuWatcher.ts`, `makePregame`, then the `main.ts` wiring. **Step 4: Run** them and the full suite. Expected: PASS.
- [ ] **Step 5: Write `app/e2e/coachPregame.test.ts`** (hidden, `fakeEnv`, one fake LCU sharing its certs with a fake Live API, the lockfile in the test dir, a builds file written from `TEST_BUILDS_FILE`, front set with `__sageFakeFront("jeu")`):
  - `coach off by default: the client is never called` (after 7 s `fake.hits === 0`, no `coachCard.html` window).
  - `champion select shows the plan card`: coach on, phase `ChampSelect` → the `coachCard.html` page's `#plan` rows equal T10's six rows for the fixture; `__sageCoach.said` equals `["告。作戦があります。"]`; a screenshot to `.superpowers/sdd/2026-11-21-plan-23-coach-lol-avant-partie/shots/card.png`.
  - `« oui » imports into one page the Sage owns`: `hear("oui")` → `fake.writes` is exactly one `POST /lol-perks/v1/pages` named « Grand Sage »; the last row reads « Runes importées : Conquérant »; `hear("oui")` again → no new write; a second launch on the same user-data dir with another pick → one `PUT` of that page's id; **no `DELETE` ever, and the user's page 5 is never written**.
  - `a full rune book: nothing written` (`ownedPageCount` equal to the editable pages → `writes` empty, the row « Aucune page de runes libre … »).
  - `the loading screen gives the first percentage with the personal level on` (`personnel`, `personnelAverti` true, fake mode accepts the placeholder): the fake serves `fullChampSelect()`, then phase `InProgress` → `#head` « Départ estimé : 51 % »; then the fake Live API serves a game → the card window is hidden; **with the personal level off, no head and no card**.
  - `an ARAM champion select shows nothing`; `no lockfile: nothing shown, no note`; `a client whose certificate comes from another CA is never read` (its request handler ran 0 times with the right password).
  - Every test ends with `hidden(app)`: no window visible or focused.
- [ ] **Step 6: Run** `cd app && npm run build && RUN_E2E=1 npx vitest run e2e/coachPregame.test.ts e2e/coach.test.ts e2e/smoke.test.ts`. Expected: PASS, no window on screen.
- [ ] **Step 7: Commit** `feat(electron): follow champion select through the League client and wire the pre-game coach`

## Lot F: documents and closing

### Task 17 [haiku]: documents

**Files:**
- Modify: `docs/PRIVACY.md`, `docs/PRIVACY.fr.md`, `README.md`, `README.fr.md`, `docs/ameliorations.md`

- [ ] **Step 1: PRIVACY (en and fr, same content)**, in « League of Legends coach (optional) », replacing the « Later versions will add their own lines » and « In this version, nothing is sent » lines: during champion select and the loading screen the coach reads the League client on your Mac (`127.0.0.1`), found through its lockfile in the League app folder, verified with Riot's root certificate; the lockfile's password is used only to connect, never logged or stored; it reads your locked champion, your position, the champions shown, the client's champion, item and rune lists, your rune pages; it never reads other players' names in champion select; the only thing it writes is one rune page named « Grand Sage », after you say « oui », and it never deletes a page; the page's id is kept in `coach-runes.json` in the Sage's folder; with your own Riot key (optional, kept in the macOS Keychain, never in a file or a log) it asks Riot's web API, at the loading screen only, for the current game's players, their solo-queue rank and win rate and their top three champions; these answers stay in memory; no rank is used for any estimate; the plan's statistics come from a table built by the maintainer from public ranked games and shipped with the Sage; nothing goes to the provider (Claude or Codex). §3's table: one line « Riot web API (optional, your key): the players of your game, at the loading screen ».
- [ ] **Step 2: README (en and fr)**, coach subsection: what the card shows in champion select and where, « Grand Sage, oui » imports the first rune page into the « Grand Sage » page (never another one), the loading-screen profiles need a Riot development key pasted from the clipboard through ◇ ▸ Coach League ▸ Clé Riot and **expire every 24 hours**, the first percentage is part of the personal level, maintainers build the table with `npm run coach:matches` then `npm run coach:builds`, recorders `coach:record-lcu` / `coach:anonymise-lcu`.
- [ ] **Step 3: `docs/ameliorations.md`**, a section « Coach League (plan 23, à reprendre) » with unchecked lines: la table du plan est vide tant que la T20 n'a pas tourné (pas de duel, de départ, de courbe ni d'objectif de sbires) ; l'adversaire direct est deviné d'après les champions (le client ne donne pas les postes adverses) ; une clé Riot de développement dure 24 heures : profils éteints le lendemain ; un dossier League ailleurs que dans `/Applications` n'est pas trouvé ; le Sage lancé pendant l'écran de chargement n'a pas de premier pourcentage ; « oui » n'importe que la première page proposée ; la carte ne suit pas une fenêtre du client déplacée ; chaque « à confirmer » de `lcuData.ts`, `riotWebData.ts` et `buildData.ts` jusqu'aux T19 et T20 ; l'usage d'une clé de développement par une app distribuée est à revoir avec Riot avant toute publication.
- [ ] **Step 4: Run** `cd app && npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `docs(skills): document the pre-game coach, its client access, its key and its limits`

### Task 18 [opus]: final review of the branch

- [ ] **Step 1: Read the whole diff of `feat/coach-avant-partie` against `main`** with the spec open, and check, with file and line for each finding: the five Review Focus lines each have a passing test that fails when its guard is removed; the only write to the client is the owned page, after « oui »; no DELETE can be sent; the lockfile password reaches only the `Authorization` header; every LCU fact is in `lcuData.ts` and carries « to confirm »; no web call before `loading`; no field read about enemy spells, perks, positions, LP or names; no rank reaches the model or a message; no order in any new text; one phrase per moment; `coach.html` and plan 21's placement values unchanged; `riotWeb.ts` is the only runtime module naming the web API; the key never leaves the Keychain but in `X-Riot-Token`; e2e never touch the Keychain; `orchestrator.ts` gained only what T12 and T15 list.
- [ ] **Step 2: Re-read the four rule sources named in the spec's « Contraintes »** (Riot general policies, the League docs' Game Integrity section, Riot Support's memory-access article, Overwolf's League compliance guide) for: reading the LCU, writing a rune page, champion-select anonymity, profiles at the loading screen, a development key used by a desktop app. A source that cannot be reached is reported to the user, not assumed. Anything forbidden goes into `WITHDRAWN` and is reported.
- [ ] **Step 3: Fix what is found**, one commit per fix (`fix(<scope>): …`), each with its test.
- [ ] **Step 4: Run** `cd app && npm test && npm run typecheck && npm run build && RUN_E2E=1 npx vitest run e2e/coachPregame.test.ts e2e/coach.test.ts`. Expected: PASS.
- [ ] **Step 5: After the merge:** `cd app && npm run package`, reinstall, `graphify update .`. The branch stays only for T19 and T20 if they have not run.

### Task 19 [sonnet]: confirm against a real client (human gate)

Runs once the user has recorded a normal draft and a ranked champion select through the loading screen with `npm run coach:record-lcu` (T3), and, for the profiles step, pasted a Riot development key.

**Order (the shipped table is empty, so no rune offer and no plan card exist before T20):** T19 Steps 1-4 and the profiles part of Step 6, then T20, then T19 Step 5 (a real rune import) and the plan-card screenshot of Step 6.

**Files:**
- Create: `app/core/tests/fixtures/coach/lcu-*.jsonl.gz` (anonymised, at most 400 KB each), `app/core/tests/coachLcuRecordings.test.ts`
- Modify: only the lines marked « to confirm (T19) », wherever they are: not only `app/core/coach/lcuData.ts` and `app/core/coach/riotWebData.ts`, but also `lcuWatcher.ts`, `pregame.ts`, `matchPlan.ts`, `runeWriter.ts`, `profiles.ts`, `untrusted.ts`, `lcuAnonymise.ts`, `lcuClient.ts`, `riotWeb.ts` (grep the whole `app/` for both « to confirm » and « To confirm »); `app/electron/coach/pinnedHttps.ts` (only if TLS failed), `CARD` in `app/core/coach/placement.ts`, `docs/ameliorations.md`

- [ ] **Step 1: TLS.** Read the recording header's `peer`. If verification failed, report the code and the peer to the user **before** changing anything; the only allowed fix keeps the chain check against Riot's root and accepts exactly the observed name.
- [ ] **Step 2: Anonymise and commit excerpts:** `npm run coach:anonymise-lcu -- <raw> core/tests/fixtures/coach/lcu-<name>.jsonl.gz` (the script creates the folder). The raw files never leave `data/`.
- [ ] **Step 3: Write `coachLcuRecordings.test.ts`:** for every fixture, each `phase` sample parses to a known phase; each `champSelect` sample parses to a view whose `champion`, once locked, stays locked; the ranked one's view never needed an enemy position; `pages` and `inventory` parse; static samples parse with at least one entry; replaying the samples through `stepPregame`, with the test builds file (`TEST_BUILDS_FILE`: the shipped table is empty and would give no phrase at all), says at most three phrases and never two in one input.
- [ ] **Step 4: Settle each « to confirm »** from the recordings (paths, field names, phase values, team 1 = ORDER, `assignedPosition` values, `alias` equal to the Live API key, `ownedPageCount`, the region values, the loading-screen phase), changing the constant and its test together, in the file that carries the marker. Two more checks: the front-app category of the real League client and of its champion-select window (everything is gated on `"jeu"`, `activity.ts`); a champion trade in finalization (B-I1): `myTeam[].championId` follows the trade while `actions` keep the old picks (the card, the rune offer and the game plan are checked in Step 5, after T20).
- [ ] **Step 5: One rune import, by the user, in a normal game's champion select:** « Grand Sage, oui »; the recorder's `pages` samples before and after show exactly one page named « Grand Sage » created or changed and every other page byte-identical; confirm the `selectedPerkIds` order in the client's rune screen. In a select with a champion trade in finalization (B-I1), the card, the rune offer and the plan handed to the game follow the new champion. Report to the user before any fix.
- [ ] **Step 6: Profiles, with the user's key, in one game:** the loading card shows nine rows; no recording of Riot's web answers exists (the client recorder reads only the League client), so the answers' shapes are checked by hand with the key against `riotWebData.ts` and its « to confirm » settled from what was seen, or a web recorder is added in a later plan; the user's screenshot of the card above the client at their resolution tunes `CARD` if it covers the client (the plan card's screenshot only after T20).
- [ ] **Step 7: Run** the full suite and the e2e, tick the matching lines of `docs/ameliorations.md`. **Commit** `test(skills): pin the pre-game coach on real anonymised client recordings`

### Task 20 [opus]: build the plan's table from public games (human gate)

Runs with plan 22's T14 (the same Riot development key and the same fetch), after this plan is merged, so that one `coach:matches` run saves both the training matches and the build rows.

**Files:**
- Modify: `app/core/coach/builds.ts` (generated), only the lines marked « to confirm (T20) » of `app/core/coach/buildData.ts` and `app/scripts/coach/riotFetch.ts` (`completed`), `docs/ameliorations.md`, this plan (a « Builds » section appended)

- [ ] **Step 1: Key.** The user exports `RIOT_API_KEY` in the terminal session only; never written to a file, a commit or a log.
- [ ] **Step 2: Fetch.** `cd app && npm run coach:matches -- --platform euw1 --tier EMERALD --games 2000` (plan 22's command; it now saves build rows too). Report kept, refused and `noBuild` counts.
- [ ] **Step 3: Settle T7's « to confirm » on the fetched games**, each with its test changed together: `teamPosition` values; the perks order against a page the user can see in the client; `completed` holds the usual first legendary items and no component, boot or support item; every `championName` meets a client `alias` through `buildKey` (this needs a T19 client recording of `champion-summary.json`).
- [ ] **Step 4: Build.** `npm run coach:builds`. Report the number of entries and matchups; with 2000 games most matchups stay under `MATCHUP_MIN_GAMES`: report that to the user, who decides whether to fetch more (`--games` higher, the fetch resumes) before shipping.
- [ ] **Step 5: Ship.** The generated `builds.ts` loads; T6's « the shipped table loads » test becomes « the shipped table has at least 100 entries »; append a « Builds » section to this plan with games, patch, region, tier, entries, matchups; tick the matching lines of `docs/ameliorations.md`.
- [ ] **Step 6: Commit** `feat(skills): ship the pre-game builds table built from public ranked games`, then `cd app && npm run package`, reinstall, `graphify update .`, delete the branch once T19 is done too.

---

## Rulings on points the spec leaves open

Each is my call, to be confirmed by the user; the first five should be confirmed first.

- **Writing runes (confirm first).** Only after a spoken « oui » while the offer is on the card; no setting imports by itself (the spec gives none, and this is the most conservative reading). « oui » imports the **first** proposed page only; the other choices are shown for information. The Sage owns one page: created on the first import, named « Grand Sage » (the French app name, the same in every language so a language switch keeps ownership), its id kept in `userData/coach-runes.json`; a page is the Sage's only when id, name and editability all match. With no free page it writes nothing and says so; it never deletes or overwrites a page of the user.
- **What a profile shows (confirm first).** The narrowest reading of « rang, taux de victoire, champions favoris »: the public solo-queue tier and division (no LP), the solo-queue win rate with its game count, the three champions of highest mastery. No hidden-rating estimate, no team average, nothing fed to the model, the first percentage or a message. Players are named by their champion, never by their Riot ID; the player's own row is left out.
- **The user's Riot key (confirm first).** Pasted from the clipboard through the tray (a key cannot be dictated, and this needs no new window), read only on that click, kept in the macOS Keychain with the same `security` tool as the data key (which passes the secret as a `-w` argument for the instant the tool runs, as `dataKey.ts` already does). A development key expires every 24 hours: profiles then go off with one note per launch. Riot's policies reserve development keys for development; using one in a desktop app is to be reviewed with Riot before any publication (already noted for plan 22's model).
- **Plan content (confirm first).** Statistics from public ranked games aggregated by the maintainer (the same fetch as plan 22's model), committed as a table, empty until T20; rune, item and champion names from the client itself. The brain is not used: offline and instant, nothing is sent to Claude, and nothing ungrounded is shown as a fact. Consequence: with 2000 games most matchups lack data and their row is left out rather than guessed.
- **The « premier pourcentage » (confirm first).** It shares the `pourcentage` switch (the same prediction; `COACH_FUNCTIONS` has no key of its own and adding one would change the stored settings shape plan 21 froze). It is computed from the champion select's two teams and the side (the live API gives nothing during loading), shown as the card's head row and said once; with placeholder weights the real app shows nothing.
- **Finding the client:** the lockfile in `/Applications/League of Legends.app/Contents/LoL/`, the same folder plan 21 already reads `game.cfg` from, rather than another process's command line: a file the client writes for this purpose, no process list read, no other process inspected. A League installed elsewhere is not found (listed in `ameliorations.md`).
- **The direct opponent** is inferred (the client is not expected to give enemy positions): « connu » when one enemy plays the player's position in at least 75 % of the table's games and no other in 25 % or more; otherwise, at finalization, the most likely assignment of the five enemies, kept only when that champion plays the position in at least 10 % of its games; the row then says « (probable) ».
- **« Premiers objets »** read as the starting items (bought by 1:00), each set named by its most expensive item (« Lame de Doran ou Bouclier de Doran »: the potions are the same in every set); the « liste d'objets prévue » for message n° 5 is the three most common first completed items, chosen greedily.
- **« Quand le joueur est fort, quand il est faible »** read as the champion's win rate by game length (before 25, 25 to 35, after 35 minutes): strong at 52 % or more, weak at 48 % or less, each bucket needing 15 games.
- **The CS target** is the median CS per minute of the champion's won games in that position.
- **Where the card shows:** a 0.36 × 0.13 card centred at the top of the screen, above the client's default centred window; only in champion select and on the loading screen; hidden when the live game starts; the player's own champion and position are never written (the client shows them).
- **What is said:** one Japanese phrase when the plan first shows in a champion select, one at the loading screen when the first percentage shows, one for the import's outcome; changes after that are silent. Profiles are shown, never said.
- **The LCU notice** is said once per launch for a refused certificate, a refused password or a changed answer shape; no lockfile is silence (League is simply not running).
- **Profiles timing:** fetched once per game at the loading screen through spectator-v5 (Riot's documented way to list the current game's players by the player's own PUUID), league-v4 and champion-mastery-v4; a 429 is not retried, the whole fetch is bounded to 20 s, and nothing is fetched during champion select.
- **Keys of the builds table** are lower-case champion keys, so the Live API's, the client's and match-v5's spellings meet.
- **The web API module** is `electron/coach/riotWeb.ts`; `coachNoWebApi.test.ts` now allows exactly that file to name `api.riotgames.com` and `X-Riot-Token`, and still forbids `RIOT_API_KEY` and Data Dragon in every shipped source.
- **No e2e for profiles:** they need Riot's web API, which e2e never calls; unit and wiring tests cover them with fakes, T19 checks them once for real.
