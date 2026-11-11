# Plan 21: League of Legends coach, base (socle) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> Each task reads alone. Tests first: red, then green. Status: proposed, waiting for the user's review.

**Goal:** Deliver the base of the League coach: a recorder of Riot's local Live Client Data API, a verified live reader with a replaying fake server, the coach settings, the engine of the « courant » messages n° 1, 5, 6, 7, 8 (shown and spoken), and the in-game display (4 s line + slot of the permanent chip).

**Architecture:**
- Pure logic lives in `app/core/coach/` (validation, session, messages, engine, placement, settings); I/O lives in `app/electron/coach/` and `app/electron/coachWiring.ts`. `main.ts` and `orchestrator.ts` only wire (the orchestrator is 2,489 lines: two small methods and one intercept, nothing else).
- One socket only: `https://127.0.0.1:2999/liveclientdata/allgamedata`, one GET per tick, verified against Riot's root certificate. Everything read becomes a validated `GameSnapshot`; consumers receive a `CoachEvent` stream (`start` / `tick` / `end`).
- Messages are `MessageDef`s given to an engine that lets one line out at a time. The line is shown in a dedicated click-through window and spoken through a narrow orchestrator entry that skips the in-game auto-mute and never touches the state machine.

**Tech Stack:** TypeScript, Electron 44, `node:https` / `node:tls` / `node:zlib`, vitest, happy-dom, playwright e2e through `app/e2e/resources.ts`. **No new dependency.**

**Spec:** `docs/superpowers/specs/2026-11-11-coach-lol-design.md` (French, binding). Executors read both.

**Later plans (interfaces here are designed for them; build none of it now):**
- **Plan 22**: win-probability model, live value of the chip, messages n° 2, 3, 4, post-game curve. Consumes `GameSnapshot`, `CoachEvent`, `objectiveState()`, `MessageDef`, `PRIORITY`, `Coach.chip()`, `Coach.subscribe()`; appends `"pourcentage"`, `"surnombre"` to `COACH_AVAILABLE`.
- **Plan 23**: pre-game (LCU, match plan, runes, profiles). Supplies `MatchPlan` (replaces the `plan: () => null` stub), uses `cleanRiotId`; appends `"plan"`, `"runes"`, `"profils"`.
- **Plan 24**: full post-game report. Consumes `Coach.subscribe()` (`tick` history and `end`); appends `"apresPartie"`.

## Global Constraints

- **Never read game memory**, never inject, never analyse a screen capture. Game data comes **only** from the three allowed sources: the local Live Client Data API (this plan), the League client LCU (plan 23), Riot's web API with the user's own key (plan 23). Plan 21 opens no other socket and sends nothing to the brain or the network.
- **Never tracked, in any form:** enemy ultimates, enemy summoner spells, enemy positions or movements, MMR / Elo. `GameSnapshot` has no field for spells, abilities or cooldowns, so they cannot leak into a message.
- **No orders.** A line states a fact or offers two or three choices; never « rentre », « attaque », « va au dragon ». Message n° 7 always offers at least two choices.
- **Never repeat what the game HUD shows as is** (score, K/D/A, creep count, clock, gold, map timers). A line carries a difference, a rate or a consequence.
- TLS: the API's certificate is verified with **Riot's published root certificate**. `rejectUnauthorized: false`, `NODE_TLS_REJECT_UNAUTHORIZED`, `--ignore-certificate-errors` and `setCertificateVerifyProc` never appear, not even for a diagnostic.
- **Untrusted API text** (player names, champion names, item names, any string) is validated in `core/untrusted.ts` / `core/coach/liveData.ts` before it reaches the screen, the voice, a log or the brain. Player names are never shown, spoken or logged in this plan. Logs carry codes and counts only.
- The coach is **off by default**; every function has its own switch; the « usage personnel » level is off by default and can only turn on through the warning dialog.
- UI text **only through `t()`**, fr **and** en with the same keys; `core/tests/i18n.test.ts` and `core/tests/noFrenchLiterals.test.ts` stay green. Spoken phrases are Japanese (the Sage's voice is the signal); the shown line is in the Sage's language.
- E2E only through `app/e2e/resources.ts` (`SAGE_FAKE=1`, `SAGE_E2E_QUIET=1`), hidden windows, never on the user's screen: `cd app && npm run build && RUN_E2E=1 npx vitest run e2e/<file>`.
- **No new heavy dependency.** Ponytail ladder for every choice: YAGNI → reuse the codebase → stdlib / native → an installed dependency → minimal code.
- Full suite green at every task: `cd app && npm test && npm run typecheck`.
- Commits `type(scope): description` (scopes `skills orchestrator ui electron security`), English, imperative, no final period, explicit paths. **Never stage `.gitignore` or the root `settings.json`.**
- Before changing a function used in several places (`speechDone`, `dispatch`, `buildTray`, `loadAppSettings`): `graphify explain "<symbol>"` from the worktree root. After merge: `cd app && npm run package`, then `graphify update .`.
- Worktree `/private/tmp/sage-lol`, branch `feat/coach-lol`; `cd app && npm ci` when `node_modules` is missing (never a link).
- Starting values (the spec lets the builder tune them after trials; each lives in one named constant): `LINE_MS = 4000`, `GAP_MS = 500`, `QUEUE_MAX = 4`, `LINE_MAX = 64`, `POLL_LIVE_MS = 1000`, `POLL_IDLE_MS = 5000`, `FETCH_TIMEOUT_MS = 800`, `MAX_BODY_BYTES = 2 * 1024 * 1024`, `LOST_AFTER_MISSES = 5`, `END_AFTER_MS = 180_000`, `RESUMED_AFTER_S = 90`, `RECORD_EVERY_MS = 5000`, `GOLD_CAPS = [400, 1000, 2000]`, `CS_CAPS = [15, 30]`, `THREAT_SHARE = 0.65`, `THREAT_MIN_GOLD = 6000`, `CHECK_AT_S = [600, 1200]`, `CHECK_WINDOW_S = 30`, `REMINDER_S = 60`, `REMINDER_MIN_S = 45`.
- Task tags: `[haiku]` mechanical, `[sonnet]` standard, `[opus]` core or security. Each task is reviewed by sonnet; `[opus]` tasks and the final review by opus.

## Review Focus

1. **API absent, slow or half-started.** Connection refused in the lobby, a 404 while loading, an answer slower than the timeout, a first snapshot at `gameTime` 0 with no event and no item: no line, no throw, never two requests in flight, the coach starts when the game does. Tests in T1 and T5.
2. **Not a Rift game.** ARAM, Arena, practice tool, TFT, spectating, a custom game with fewer than ten players: the coach stays silent and its window is never shown. Tests in T3, T5 and the T14 e2e.
3. **Malformed or hostile names.** A Riot ID with bidi or zero-width characters, HTML, 10,000 characters or `__proto__`; a champion name in another script: nothing of it reaches the screen, the voice or a log, and the player is still matched. Tests in T2, T3 and T13.
4. **Display impossible.** League in exclusive fullscreen, or « cache » said: the voice still speaks, the window never takes focus or a click, and the user is told once, after the game. Tests in T13 and T14.
5. **Restart or reconnect mid-match.** The Sage or the game client restarts at minute 17: no past message is replayed, no second « 10 minutes » check, the same game is recognised and the engine's memory survives a short loss. Tests in T5 and T8.

## File Structure

| File | Responsibility |
|---|---|
| `app/core/coach/riotRootCa.ts` | Riot's root certificate (PEM) and its fingerprint |
| `app/electron/coach/liveClient.ts` | The one verified HTTPS GET to the local API |
| `app/electron/coach/recorder.ts`, `app/scripts/coach-record.ts` | Raw replayable recordings, started by hand |
| `app/core/coach/anonymise.ts`, `app/scripts/coach-anonymise.ts` | Player names replaced before any commit |
| `app/core/coach/liveData.ts` | `GameSnapshot`, `LiveEvent`, `parseLive` (trust boundary) |
| `app/core/coach/session.ts`, `app/electron/coach/watcher.ts` | Game start / end / reconnect; the poll loop |
| `app/core/coach/settings.ts` (+ `core/appSettings.ts`) | Coach switches, levels, position |
| `app/core/locales/{fr,en}.coach.ts`, `app/core/coach/lines.ts` | Shown texts; Japanese spoken phrases |
| `app/core/coach/messages.ts`, `engine.ts` | Message contract, priorities, one line at a time |
| `app/core/coach/objectives.ts`, `msgObjectives.ts`, `msgPlan.ts`, `msgDuel.ts`, `msgThreat.ts`, `champions.ts` | Messages 1, 5 + 8, 6, 7 and the champion table |
| `app/core/coach/placement.ts`, `app/electron/coachWindow.ts`, `app/electron/coachPreload.cts`, `app/ui/coach.{html,ts}`, `app/ui/coachView.ts` | The in-game window |
| `app/electron/coach/windowMode.ts`, `app/electron/coachWiring.ts` | Fullscreen notice, tray menu, warning, glue |
| `app/e2e/testCerts.ts`, `app/e2e/fakeLiveServer.ts`, `app/core/tests/coachFixture.ts` | Test doubles (never shipped) |

Tests follow the repo: `app/core/tests/coach*.test.ts`, `app/electron/tests/coach*.test.ts`, `app/ui/tests/coach*.test.ts`, `app/e2e/coach.test.ts`.

---

## Lot A: read the game

### Task 1 [opus]: verified client of the local API

**Files:**
- Create: `app/core/coach/riotRootCa.ts`, `app/electron/coach/liveClient.ts`, `app/e2e/testCerts.ts`
- Test: `app/electron/tests/coachLiveClient.test.ts`

**Interfaces:**
- Produces:
```ts
// core/coach/riotRootCa.ts
export const RIOT_ROOT_CA_PEM: string;     // https://static.developer.riotgames.com/docs/lol/riotgames.pem, byte for byte
export const RIOT_ROOT_CA_SHA256: string;  // its fingerprint256 ("AB:CD:…"), computed when downloaded
// electron/coach/liveClient.ts
export const LIVE_HOST = "127.0.0.1"; export const LIVE_PORT = 2999;
export const LIVE_PATH = "/liveclientdata/allgamedata";
export const FETCH_TIMEOUT_MS = 800; export const MAX_BODY_BYTES = 2 * 1024 * 1024;
export interface PeerInfo { subject: string; issuer: string; validTo: string; san: string; fingerprint256: string }
export type LiveResponse =
  | { kind: "ok"; status: number; body: string }   // any HTTP status; redirects are never followed
  | { kind: "down"; code: string }                 // ECONNREFUSED, ECONNRESET, "timeout"
  | { kind: "tls"; code: string; peer: PeerInfo | null }  // verification failed; peer known only when the chain was valid
  | { kind: "tooBig" };
export interface LiveClient { get(): Promise<LiveResponse>; peer(): PeerInfo | null; close(): void }
export function createLiveClient(opts: { ca: string; port?: number; timeoutMs?: number }): LiveClient;
// e2e/testCerts.ts (tests only)
export interface TestCerts { ca: string; cert: string; key: string }
export function makeTestCerts(dir: string, opts?: { san?: string }): TestCerts; // default san "IP:127.0.0.1"
```

Decisions: `node:https` with `ca: [opts.ca]`, a keep-alive agent, host fixed to `LIVE_HOST`; `get()` never rejects. `PeerInfo` is captured by a `checkServerIdentity` wrapper that calls `tls.checkServerIdentity` and returns its result unchanged (no insecure handshake, ever). `makeTestCerts` shells out to `/usr/bin/openssl` with `execFileSync` in a temp dir (a CA, then a leaf signed by it): no private key is committed.

**To confirm against the first recording:** that Riot's leaf chains to the published root and names `127.0.0.1`. If the first real run answers `tls`, the fix is decided in T17 from the recorded `code` and `PeerInfo` (a `checkServerIdentity` that accepts exactly the observed name, chain check kept). Never by loosening verification.

- [ ] **Step 1: Download the root and check it.** `curl -fsS https://static.developer.riotgames.com/docs/lol/riotgames.pem`, paste into `RIOT_ROOT_CA_PEM`, compute `new X509Certificate(pem).fingerprint256` into `RIOT_ROOT_CA_SHA256`. If `validTo` is in the past: **stop and report**, do not continue the task.
- [ ] **Step 2: Write the failing tests** (each starts a local `https.createServer` with `makeTestCerts`):
  - `returns the body when the leaf is signed by the given CA`: `{ kind: "ok", status: 200, body: '{"a":1}' }`.
  - `refuses a leaf signed by another CA`: `kind === "tls"`, and the server's request handler ran 0 times.
  - `refuses a self-signed leaf`: `kind === "tls"`.
  - `refuses a leaf that does not name 127.0.0.1` (`san: "DNS:example.test"`): `kind === "tls"`, `code === "ERR_TLS_CERT_ALTNAME_INVALID"`, `peer` not null.
  - `reports down when nothing listens`: `{ kind: "down", code: "ECONNREFUSED" }`.
  - `gives up after the timeout` (handler never answers, `timeoutMs: 100`): `{ kind: "down", code: "timeout" }` in under 400 ms, socket destroyed.
  - `stops reading past MAX_BODY_BYTES` (server streams 3 MB): `{ kind: "tooBig" }`.
  - `does not follow a redirect`: a 302 to another port gives `{ kind: "ok", status: 302 }`, the other port received nothing.
  - `the bundled root parses and matches its fingerprint`: `X509Certificate(RIOT_ROOT_CA_PEM).fingerprint256 === RIOT_ROOT_CA_SHA256`, `.ca === true`, subject contains `Riot Games`.
  - `no source disables TLS verification`: scanning `app/{brain,core,electron,ui,scripts,e2e}/**/*.{ts,cts}` outside `tests/` finds none of `rejectUnauthorized: false`, `NODE_TLS_REJECT_UNAUTHORIZED`, `ignore-certificate-errors`, `setCertificateVerifyProc`.
- [ ] **Step 3: Run** `cd app && npx vitest run electron/tests/coachLiveClient.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 4: Implement** the three files.
- [ ] **Step 5: Run** the file, then `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(security): verify the local League API against Riot's root certificate`

### Task 2 [sonnet]: recorder and anonymiser

**Files:**
- Create: `app/electron/coach/recorder.ts`, `app/scripts/coach-record.ts`, `app/core/coach/anonymise.ts`, `app/scripts/coach-anonymise.ts`
- Modify: `app/package.json` (scripts `coach:record`, `coach:anonymise`, both `tsx scripts/…`)
- Test: `app/electron/tests/coachRecorder.test.ts`, `app/core/tests/coachAnonymise.test.ts`

**Interfaces:**
- Consumes: `createLiveClient`, `LiveResponse`, `PeerInfo`, `RIOT_ROOT_CA_PEM` (T1).
- Produces:
```ts
// electron/coach/recorder.ts
export const RECORD_EVERY_MS = 5000; export const MAX_RECORD_MS = 90 * 60_000; export const MAX_RECORD_BYTES = 200 * 1024 * 1024;
export type RecordedLine =
  | { kind: "header"; v: 1; startedAt: string; anonymised: boolean; synthetic: boolean; peer: PeerInfo | null }
  | { kind: "sample"; t: number; status: number; body: string }   // t: ms since the header; body: the raw text, untouched
  | { kind: "gap"; t: number; code: string };
export interface Recorder { offer(r: LiveResponse, now: number): void; stop(): string | null; readonly path: string | null }
export function createRecorder(opts: { dir: string; peer(): PeerInfo | null; maxBytes?: number }): Recorder;
export function readRecording(path: string): RecordedLine[];      // gunzip, one JSON per line; throws when v !== 1
export function writeRecording(path: string, lines: readonly RecordedLine[]): void;
// core/coach/anonymise.ts
export class AnonymiseError extends Error {}
export function anonymise(lines: readonly RecordedLine[], opts?: { everyMs?: number; fromMs?: number; toMs?: number }): RecordedLine[];
export function fixtureProblems(lines: readonly RecordedLine[]): string[];  // [] when a recording may be committed
```

Decisions:
- **Manual activation** is the script: `cd app && npm run coach:record` polls every second until Ctrl-C and prints only state changes (waiting, recording to `<path>`, TLS failure with its code and `PeerInfo`, then exit code 2). The app never records by itself.
- Files: `<ROOT>/data/coach/enregistrements/partie-YYYYMMDD-HHMMSS.jsonl.gz` (`data/` is already ignored by `data/.gitignore`), directory mode `0o700`, file mode `0o600`, created at the first `ok` answer with status 200, one `sample` at most every `RECORD_EVERY_MS`, a run of identical failures written as one `gap`, closed by `stop()`, after `MAX_RECORD_MS` or `MAX_RECORD_BYTES`. Each line is appended synchronously as its own gzip member (a crash loses nothing; `gunzipSync` reads concatenated members). Bodies are stored raw so the « to confirm » fields of T3 can be checked.
- `anonymise` maps the players of the first parsable sample, in `allPlayers` order, to `Joueur1`…`Joueur10` with tag `TEST` and rewrites `summonerName`, `riotId`, `riotIdGameName`, `riotIdTagLine` (`activePlayer`, `allPlayers`) and `KillerName`, `VictimName`, `Recipient`, `Acer`, `Assisters[]` (events); names of non-players (turrets, minions, monsters) stay. It deletes the keys `rawDescription`, `fullRunes`, `abilities`, `runes`, `summonerSpells`, `skinName`, `rawSkinName`, `skinID`, drops a sample whose body is not JSON, sets `anonymised: true`, then searches the whole output for every original name of three characters or more (case-insensitive) and throws `AnonymiseError` if one survives. The script writes nothing when it throws.
- Committed fixtures live in `app/core/tests/fixtures/coach/*.jsonl.gz`, each at most 400 KB (`--every`, `--from`, `--to` cut them down).

- [ ] **Step 1: Write the failing tests.**
  - Recorder: `nothing offered: stop() is null and the folder is empty`; `three ok answers at 0, 1000 and 5000 ms give two samples`; `a body that is not JSON ("{oops") is stored byte for byte`; `ten refusals in a row give one gap`; `stops at maxBytes and the file still reads`; `the file is 0600`; `readRecording(writeRecording(x))` round-trips; `a v2 header throws`.
  - Anonymise: `the same player gets the same placeholder in allPlayers and in events` (kill by `Joueur3` on `Joueur7`); `a name hidden in an unknown field throws AnonymiseError` (`"note": "Zed Main was here"`); `a name with regex characters, an emoji or U+202E is replaced`; `Turret_T2_L_03_A stays`; `enemy summonerSpells are gone from the output`; `a sample that is not JSON is dropped`; `everyMs 10000 keeps one sample in two and the header`; `fixtureProblems` reports a header neither anonymised nor synthetic, a player name that is not `Joueur\d{1,2}`, a file over 400 KB; `every file of core/tests/fixtures/coach has no problem` (passes on an empty folder).
- [ ] **Step 2: Run** both files. Expected: FAIL.
- [ ] **Step 3: Implement** (`node:zlib` gzip, no parsing in the recorder).
- [ ] **Step 4: Run** both files, then the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(skills): record the local League API by hand and anonymise recordings`

> **Human gate (does not block T3 to T16):** the user runs `npm run coach:record` during two or three real games in borderless mode. T17 uses those files.

### Task 3 [opus]: validated game snapshot

**Files:**
- Create: `app/core/coach/liveData.ts`, `app/core/tests/coachFixture.ts`
- Modify: `app/core/untrusted.ts` (two cleaners)
- Test: `app/core/tests/coachLiveData.test.ts`, `app/core/tests/untrusted.test.ts`

**Interfaces:**
- Produces (the contract plans 22 and 24 consume):
```ts
// core/untrusted.ts
export function cleanChampionName(raw: unknown): string | null; // NFC, 1..30 code points, ^[\p{L}\p{M}\p{N} .'’&-]+$ with a letter, no silent mark
export function cleanRiotId(name: unknown, tag: unknown): string | null; // "name#tag": name 1..16 code points, tag 1..5 [\p{L}\p{N}], no Cc/Cf
// core/coach/liveData.ts
export type Team = "ORDER" | "CHAOS";
export type Position = "TOP" | "JUNGLE" | "MIDDLE" | "BOTTOM" | "UTILITY";
export type DragonKind = "Fire" | "Earth" | "Water" | "Air" | "Hextech" | "Chemtech" | "Elder";
export interface SnapshotItem { id: number; price: number; count: number }
export interface SnapshotPlayer {
  champion: string;             // stable key cut from rawChampionName: [A-Za-z0-9]{1,30}
  championName: string | null;  // display name in the game client's language, cleaned; null when refused
  riotId: string | null;        // cleaned; for plan 23 only, never shown, spoken or logged
  team: Team; position: Position | null; level: number; bot: boolean;
  dead: boolean; respawnIn: number;
  kills: number; deaths: number; assists: number; cs: number; wardScore: number;
  items: SnapshotItem[]; itemValue: number;   // sum of price × count
}
type At = { id: number; at: number };          // EventID, EventTime (game seconds)
export type LiveEvent = At & (
  | { kind: "GameStart" | "MinionsSpawning" | "FirstBrick" }
  | { kind: "ChampionKill"; killer: number | null; victim: number | null; assists: number }  // indexes into players
  | { kind: "FirstBlood"; by: number | null }
  | { kind: "Multikill"; by: number | null; streak: number }
  | { kind: "Ace"; team: Team }
  | { kind: "TurretKilled"; side: Team; by: number | null }                // side: the team that lost it
  | { kind: "InhibKilled" | "InhibRespawned"; side: Team; lane: "L" | "C" | "R" }
  | { kind: "DragonKill"; dragon: DragonKind; team: Team | null; stolen: boolean }
  | { kind: "BaronKill" | "HeraldKill" | "HordeKill" | "AtakhanKill"; team: Team | null; stolen: boolean }
  | { kind: "GameEnd"; result: "Win" | "Lose" });
export interface GameSnapshot {
  time: number;            // gameData.gameTime, seconds
  me: number;              // index of the active player in players
  opponent: number | null; // same position, other team; null when positions are unknown
  gold: number;            // activePlayer.currentGold
  players: SnapshotPlayer[]; // exactly 10, five per team
  events: LiveEvent[];     // the whole game so far, ordered by id
}
export type Parsed =
  | { kind: "snapshot"; snapshot: GameSnapshot; dropped: number }   // dropped: unknown or malformed events
  | { kind: "loading" } | { kind: "invalid" }
  | { kind: "other"; reason: "mode" | "spectator" | "players" };
export function parseLive(status: number, body: string): Parsed;   // never throws
// core/tests/coachFixture.ts (tests only)
export function rawGame(over?: { time?: number; mode?: string; map?: number; players?: unknown[]; events?: unknown[]; active?: unknown }): any; // a full raw allgamedata object
export function snapshot(over?: Partial<GameSnapshot>): GameSnapshot;
export function player(over?: Partial<SnapshotPlayer>): SnapshotPlayer;
```

Raw shape read (Riot's documented `allgamedata`): `activePlayer.{currentGold, level, summonerName, riotId, riotIdGameName, riotIdTagLine}`; `allPlayers[].{championName, rawChampionName, isBot, isDead, respawnTimer, level, position, team, summonerName, riotId, riotIdGameName, riotIdTagLine, scores.{kills, deaths, assists, creepScore, wardScore}, items[].{itemID, price, count}}`; `events.Events[].{EventID, EventName, EventTime, KillerName, VictimName, Assisters, Recipient, Acer, AcingTeam, KillStreak, TurretKilled, InhibKilled, InhibRespawned, DragonType, Stolen, Result}`; `gameData.{gameMode, gameTime, mapNumber}`. Nothing else is read: `summonerSpells`, `abilities`, `runes` are never touched.

Rules: status other than 200 is `loading`; a body that is not a JSON object is `invalid`; `gameMode !== "CLASSIC"` or `mapNumber !== 11` is `other/mode`; an `activePlayer` without identity (or with an `error` key) is `other/spectator`; anything but ten valid players, five per team, holding the active player exactly once is `other/players`. A number of the wrong type or not finite invalidates its player; one out of range is clamped (`time` 0..14400, `level` 1..30, `gold` 0..500000, scores 0..9999, `price` 0..20000, `count` 1..20, at most 7 items, at most 2000 events read). Only own properties are read (`Object.hasOwn`). The active player is matched by raw `riotId` equality, then `summonerName`; raw names are compared, never stored. Event names resolve to player indexes, `null` for a non-player. `side` comes from `T1` (ORDER) / `T2` (CHAOS) in the structure name, `lane` from its `L|C|R` part. An unknown `EventName` or a malformed event is dropped and counted.

**To confirm against the first recording** (each is one line of `liveData.ts`): `price` is the full price of an item; `creepScore` moves in steps of 10; the exact `position` values and when they are empty; `T1` = ORDER; `rawChampionName` = `game_character_displayname_<Key>`; the event names `HordeKill` and `AtakhanKill` and their fields; `DragonType` spellings; the spectator shape; whether loading answers 404 or refuses the connection.

- [ ] **Step 1: Write the failing tests.**
  - `a full Rift game gives a snapshot`: ten players, `me` and `opponent` right (TOP against TOP), `itemValue` = 450 + 2 × 50 for a Doran's Blade and two potions, `events` ordered by id, `dropped === 0`.
  - `status 404 is loading`; `"{oops" is invalid`; `"[]" is invalid`.
  - `ARAM`, `PRACTICETOOL`, `CHERRY` and `mapNumber 12` are `other/mode`; `an activePlayer with an error key is other/spectator`; `nine players`, `six against four` and `the active player missing` are `other/players`.
  - `hostile Riot IDs never enter the snapshot`: for a name of `"‮gnp.exe"`, `"<img src=x onerror=alert(1)>"`, `"a".repeat(10000)`, `"__proto__"`, `"constructor"`: the snapshot exists, that player's `riotId` is `null`, `JSON.stringify(snapshot)` does not contain the raw string, and `me` is still found when the hostile name is the active player's.
  - `a hostile display name keeps the key`: `championName: "<b>Zed</b>"` gives `championName === null`, `champion === "Zed"`; `rawChampionName: "../../etc"` makes the game `other/players`.
  - `a Hangul or Cyrillic champion name is kept`.
  - `numbers`: `currentGold: "500"` and `level: NaN` invalidate; `currentGold: -5` gives 0; `gameTime: 1e9` gives 14400.
  - `events`: 5000 events read as 2000; `EventName: "Mystery"` dropped with `dropped === 1`; a kill by `Turret_T2_L_03_A` has `killer === null`; a `DragonKill` by an ORDER player has `team === "ORDER"`; `InhibKilled: "Barracks_T2_C1"` gives `side: "CHAOS", lane: "C"`.
  - `a body with "__proto__" keys pollutes nothing`: `({} as any).x === undefined` afterwards.
  - `a snapshot player has exactly the declared keys` (sorted key list compared): no spells, abilities or runes.
  - `position "" gives opponent null`.
  - `cleanChampionName` accepts `Kai'Sa`, `Dr. Mundo`, `Nunu & Willump`, `Jarvan IV`; refuses `""`, 31 characters, `"Zed​"`, `"a/b"`. `cleanRiotId("Joueur1", "TEST") === "Joueur1#TEST"`; refuses a 17-character name, a tag `"A B"`, a name with U+202E.
- [ ] **Step 2: Run** `npx vitest run core/tests/coachLiveData.test.ts core/tests/untrusted.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** both files, then the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(security): validate the League game snapshot as untrusted input`

### Task 4 [sonnet]: fake Live Client server

**Files:**
- Create: `app/e2e/fakeLiveServer.ts`
- Test: `app/electron/tests/coachFakeServer.test.ts`

**Interfaces:**
- Consumes: `RecordedLine`, `readRecording` (T2); `makeTestCerts` (T1); `rawGame` (T3).
- Produces:
```ts
export type FakeMode = "ok" | "down" | "loading" | "slow" | "garbage" | "huge";
export interface FakeLive {
  readonly port: number; readonly ca: string; hits: number;
  setTime(ms: number): void;        // replay clock: serves the last sample with t <= ms
  mode(m: FakeMode): void;          // loading: 404 JSON error; slow: answers after 3 s; garbage: "{oops"; huge: 3 MB
  close(): Promise<void>;
}
export function startFakeLive(opts: { lines: readonly RecordedLine[]; dir: string }): Promise<FakeLive>; // HTTPS on 127.0.0.1, port 0
export function scripted(samples: ReadonlyArray<{ t: number; raw: unknown }>): RecordedLine[];          // a synthetic recording
```
`down` closes the listener and `ok` reopens it on the same port. Only `GET /liveclientdata/allgamedata` answers; any other path is a 404.

- [ ] **Step 1: Write the failing tests** (through `createLiveClient({ ca: fake.ca, port: fake.port })`): `replays the sample of the replay clock` (samples at 0 and 5000: `setTime(4999)` serves the first, `setTime(5000)` the second); `each mode gives its LiveResponse` (`down` → `down`, `loading` → `ok` 404, `slow` → `down/timeout`, `garbage` → `ok` with `"{oops"`, `huge` → `tooBig`); `hits counts requests`; `a client with another CA is refused`; `a committed recording replays through parseLive without invalid samples` (skipped while the fixture folder is empty).
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run** the file and the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `test(skills): add a fake Live Client server that replays recordings`

### Task 5 [sonnet]: game session and watcher

**Files:**
- Create: `app/core/coach/session.ts`, `app/electron/coach/watcher.ts`
- Test: `app/core/tests/coachSession.test.ts`, `app/electron/tests/coachWatcher.test.ts`

**Interfaces:**
- Consumes: `Parsed`, `GameSnapshot`, `LiveEvent`, `parseLive` (T3); `LiveClient`, `PeerInfo` (T1); `Category` (`core/activity.ts`); `startFakeLive`, `scripted` (T4).
- Produces (the event stream plans 22 and 24 consume):
```ts
// core/coach/session.ts
export const POLL_LIVE_MS = 1000; export const POLL_IDLE_MS = 5000;
export const LOST_AFTER_MISSES = 5; export const END_AFTER_MS = 180_000; export const RESUMED_AFTER_S = 90;
export type CoachEvent =
  | { type: "start"; snapshot: GameSnapshot; resumed: boolean }      // resumed: joined after RESUMED_AFTER_S
  | { type: "tick"; snapshot: GameSnapshot; fresh: LiveEvent[] }     // fresh: events with an id above the last one seen
  | { type: "end"; result: "Win" | "Lose" | null; last: GameSnapshot };
export type SessionPhase = "idle" | "live" | "lost";
export interface SessionState { phase: SessionPhase; key: string | null; ended: string | null; last: GameSnapshot | null; seen: number; misses: number; lostAt: number | null }
export const INITIAL_SESSION: SessionState;
export function gameKey(s: GameSnapshot): string;  // the ten "team:champion" pairs, sorted and joined
export function stepSession(s: SessionState, input: Parsed | { kind: "down" }, now: number): { state: SessionState; events: CoachEvent[] };
// electron/coach/watcher.ts
export interface Watcher { start(): void; stop(): void; setFront(c: Category): void; subscribe(l: (e: CoachEvent) => void): () => void; phase(): SessionPhase }
export function createWatcher(o: { client: LiveClient; wanted(): boolean; now(): number; onTlsFailure(code: string, peer: PeerInfo | null): void; log?(line: string): void }): Watcher;
```

`stepSession` rules:
- `idle` + snapshot whose key is not `ended` → `start` (no `tick` for that poll), `seen` = its highest event id.
- `live` + snapshot of the same key with `time >= last.time - 5` → `tick`; a `GameEnd` among `fresh` then gives `end` with its result, `ended = key`, back to `idle` (the post-game seconds of the same game start nothing).
- `live` or `lost` + snapshot of another key, or time going back by more than 5 s → `end(null)` for the old game, then `start`.
- `live` + `down` / `loading` / `invalid` → `misses + 1`, no event; at `LOST_AFTER_MISSES` → `lost` with `lostAt = now`.
- `lost` + snapshot of the same key → `live` and a `tick` (no `start`: consumers keep their memory); `lost` for `END_AFTER_MS` → `end(null)`, `idle`.
- `other` in any phase → `end(null)` when a game was running, then `idle`. `idle` + `down` clears `ended`.

Watcher rules: an `ok` answer goes through `parseLive(status, body)`, `down` is passed as `{ kind: "down" }`, and the result feeds `stepSession`. It polls only while `wanted()` and (the front category is `"jeu"` or the phase is not `idle`), every `POLL_LIVE_MS` outside `idle`, else every `POLL_IDLE_MS`; a tick is skipped while a request is in flight; three `tls` answers in a row stop it for the session and call `onTlsFailure` once; `tooBig` counts as `invalid`; a listener that throws is isolated; `log` receives codes and counts only.

- [ ] **Step 1: Write the failing tests.**
  - Session: `a game is seen from loading to its end` (`down`, `loading`, snapshot at 12 s → `start` with `resumed: false`; next → `tick`; `GameEnd` Win → `end` Win; the following snapshots of that game emit nothing); `joining at 17:00 starts resumed`; `fresh holds only new events` (ids 0..3 then 0..5 → `fresh` ids 4, 5); `four misses keep the game live, the fifth loses it, nothing is emitted`; `the same game coming back after a loss ticks without a start`; `a loss of END_AFTER_MS ends with result null`; `ten other champions end the old game and start a new one`; `ARAM during a game ends it; ARAM from idle emits nothing`; `a first snapshot at time 0 with no event and no item starts without throwing`; `gameKey ignores player order`.
  - Watcher (fake timers, fake server): `not wanted: no request in 30 s`; `wanted but front "autre" and idle: no request`; `front "jeu": one request every 5 s, then every second once live`; `a slow answer never leaves two requests in flight` (`slow` mode, 10 s: `hits` at most 10 and never concurrent); `the game goes on being polled after alt-tab to "autre"`; `three tls answers stop the polling and call onTlsFailure once`; `a throwing subscriber does not stop the others`; `stop() clears the timer`.
- [ ] **Step 2: Run** both files. Expected: FAIL. **Step 3: Implement.** **Step 4: Run** both and the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(skills): detect the start, end and reconnection of a Rift game`

## Lot B: settings and texts

### Task 6 [sonnet]: coach settings

**Files:**
- Create: `app/core/coach/settings.ts`, `app/core/coach/placement.ts`
- Modify: `app/core/appSettings.ts` (`AppSettings.coach`, `APP_DEFAULTS`, `loadAppSettings`, four savers next to `saveMuet`)
- Test: `app/core/tests/coachSettings.test.ts`, `app/core/tests/coachPlacement.test.ts`, `app/core/tests/appSettings.test.ts`

**Interfaces:**
- Produces:
```ts
// core/coach/settings.ts
export type CoachLevel = "courant" | "personnel";
export const COACH_FUNCTIONS = {
  objectifs: "courant", duel: "courant", objets: "courant", bilans: "courant",       // messages 1 · 6 · 5 and 7 · 8
  plan: "courant", runes: "courant", profils: "courant", apresPartie: "courant",     // plans 23 and 24
  pourcentage: "personnel", surnombre: "personnel",                                  // plan 22: chip, messages 2 and 3 · message 4
} as const;
export type CoachFunction = keyof typeof COACH_FUNCTIONS;
export const COACH_AVAILABLE: CoachFunction[] = ["objectifs", "duel", "objets", "bilans"]; // what the menu lists; later plans append
export interface CoachPosition { droite: number; haut: number }  // offsets from the screen's top-right corner, fractions 0..0.5
export interface CoachSettings { actif: boolean; personnel: boolean; fonctions: Record<CoachFunction, boolean>; position: CoachPosition }
export const COACH_DEFAULTS: CoachSettings; // actif false, personnel false, every function true, position DEFAULT_POSITION
export function readCoach(raw: unknown): CoachSettings;                      // never throws
export function effective(c: CoachSettings, f: CoachFunction): boolean;      // actif && fonctions[f] && (courant || personnel)
// core/coach/placement.ts
export interface Rect { x: number; y: number; width: number; height: number }
export const DEFAULT_POSITION: CoachPosition = { droite: 0.004, haut: 0.03 };
export const BLOCK = { width: 0.30, height: 0.065 };  // of the display
export const NUDGE = 0.004;
export function coachBounds(display: Rect, p: CoachPosition): Rect;  // rounded integers, inside the display
export function nudge(p: CoachPosition, dir: "up" | "down" | "left" | "right"): CoachPosition; // clamped 0..0.5
export function shouldShow(s: { live: boolean; hidden: boolean; front: Category }): boolean;   // live && !hidden && front === "jeu"
// core/appSettings.ts
export function saveCoachActif(on: boolean, path?: string): void;
export function saveCoachFunction(f: CoachFunction, on: boolean, path?: string): void;  // RangeError, nothing written, for an unknown key
export function saveCoachPersonnel(on: boolean, path?: string): void;  // writes coach.personnel and coach.personnelAverti together
export function saveCoachPosition(p: CoachPosition, path?: string): void;
```

Decisions: section `coach` of `settings.json`, written with the existing atomic `update()`. **`personnel` is read as true only when `coach.personnel === true && coach.personnelAverti === true`**: a file edited by hand or restored from a backup cannot turn the level on without the flag the warning dialog writes. `COACH_DEFAULTS.fonctions` holds all ten keys so later plans change no stored shape. `coachBounds`: `width = round(BLOCK.width × display.width)`, `height = round(BLOCK.height × display.height)`, `x = display.x + display.width − width − round(droite × display.width)`, `y = display.y + round(haut × display.height)`. The default position is an estimate from the validated mock-up (block under the game's score strip, flush right), tuned in T17.

- [ ] **Step 1: Write the failing tests.**
  - `no file: the coach is off, the personal level is off, every function is on`.
  - `personnel without personnelAverti stays off`; `with both it is on`; `saveCoachPersonnel(true)` writes both, `(false)` clears both.
  - `effective`: coach off → false for all ten; coach on → true for `objectifs`, false for `pourcentage`; coach on + personal → true for `pourcentage`; a function switched off → false.
  - `hostile input gives the defaults`: `readCoach([])`, `readCoach("x")`, `fonctions: { "__proto__": true, objectifs: "yes" }` (`objectifs` stays true, nothing inherited), `position: { droite: 9, haut: NaN }` → `droite` 0.5, `haut` default.
  - `savers keep every other key of the file and of coach`; `saveCoachFunction("triche" as any, true)` throws `RangeError` and leaves the file byte-identical.
  - `coachBounds` with the default position: 1920×1080 at (0,0) → `{ x: 1336, y: 32, width: 576, height: 70 }`; 2560×1440 → `{ x: 1782, y: 43, width: 768, height: 94 }`; 1728×1117 → `{ x: 1203, y: 34, width: 518, height: 73 }`; a display at `x: -1920` → `x: -584`.
  - `nudge` moves by 0.004 and clamps at 0 and 0.5; `shouldShow` is true only for live, not hidden, front `"jeu"`.
- [ ] **Step 2: Run** the three files. Expected: FAIL. **Step 3: Implement.** **Step 4: Run** them and the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(skills): add the coach settings, off by default, with one switch per function`

### Task 7 [haiku]: texts and spoken phrases

**Files:**
- Create: `app/core/locales/fr.coach.ts`, `app/core/locales/en.coach.ts`, `app/core/coach/lines.ts`
- Modify: `app/core/locales/fr.ts`, `app/core/locales/en.ts` (spread `fr_coach` / `en_coach`, like `fr_electron`)
- Test: `app/core/tests/coachTexts.test.ts`

**Interfaces:**
- Produces: the message keys below; `export const COACH_JP: Record<CoachJpKey, string>` and `export const COACH_PHRASES: string[]` (its distinct values, for the voice service's prepared list) in `core/coach/lines.ts`; `export const LINE_MAX = 64`; `export function clock(seconds: number): string` (`59` → `"0:59"`, `60` → `"1:00"`).

| Key | fr | en |
|---|---|---|
| `coach.msg.dragonSoul` | Dragon {clock} · âme en jeu | Dragon {clock} · soul at stake |
| `coach.msg.baron` | Baron {clock} | Baron {clock} |
| `coach.msg.elder` | Dragon ancestral {clock} | Elder Dragon {clock} |
| `coach.msg.inhibAlly` | Inhibiteur allié {clock} | Allied inhibitor {clock} |
| `coach.msg.inhibEnemy` | Inhibiteur adverse {clock} | Enemy inhibitor {clock} |
| `coach.msg.itemAffordable` | {item} payable | {item} affordable |
| `coach.msg.goldAhead` | +{gold} d'or en objets sur {champion} | +{gold} gold in items over {champion} |
| `coach.msg.goldBehind` | −{gold} d'or en objets face à {champion} | −{gold} gold in items against {champion} |
| `coach.msg.csAhead` | +{n} sbires sur {champion} | +{n} CS over {champion} |
| `coach.msg.csBehind` | −{n} sbires face à {champion} | −{n} CS against {champion} |
| `coach.msg.level6Ahead` | Niveau 6 avant {champion} | Level 6 before {champion} |
| `coach.msg.level6Behind` | {champion} niveau 6 avant toi | {champion} level 6 before you |
| `coach.opponent` | l'adversaire direct | your lane opponent |
| `coach.msg.threatMagic` | Surtout magique en face → {choices} | Mostly magic damage → {choices} |
| `coach.msg.threatPhysical` | Surtout physique en face → {choices} | Mostly physical damage → {choices} |
| `coach.choice.magic.front` | Force de la nature ou Mercure | Force of Nature or Mercury's Treads |
| `coach.choice.magic.mage` | Voile de la banshee ou Mercure | Banshee's Veil or Mercury's Treads |
| `coach.choice.magic.carry` | Gueule de Malmortius ou Mercure | Maw of Malmortius or Mercury's Treads |
| `coach.choice.physical.front` | Cœur gelé ou Coques en acier | Frozen Heart or Plated Steelcaps |
| `coach.choice.physical.mage` | Sablier de Zhonya ou Coques en acier | Zhonya's Hourglass or Plated Steelcaps |
| `coach.choice.physical.carry` | Ange gardien ou Coques en acier | Guardian Angel or Plated Steelcaps |
| `coach.msg.check` | Sbires {rate}/min | CS {rate}/min |
| `coach.msg.checkPlan` | Sbires {rate}/min · plan : {target} | CS {rate}/min · plan: {target} |
| `coach.hidden` / `coach.shown` | Coach masqué. / Coach affiché. | Coach hidden. / Coach shown. |
| `coach.enabled` | Coach activé. League doit être en mode sans bordure ou fenêtré. | Coach on. League must run in borderless or windowed mode. |
| `coach.notice.fullscreen` | Le coach n'a rien pu afficher : League est en plein écran exclusif. Choisis « sans bordure » dans les options vidéo du jeu. | The coach could not show anything: League runs in exclusive fullscreen. Choose "borderless" in the game's video options. |
| `coach.notice.tls` | Le coach ne peut pas vérifier le certificat de League : il reste éteint jusqu'au prochain lancement. | The coach cannot verify League's certificate: it stays off until the next launch. |
| `tray.coach` / `tray.coach.on` | Coach League / Activé | League coach / On |
| `tray.coach.fn.objectifs` | Rappels d'objectifs | Objective reminders |
| `tray.coach.fn.duel` | Faits face à l'adversaire direct | Facts against your lane opponent |
| `tray.coach.fn.objets` | Choix d'objets | Item choices |
| `tray.coach.fn.bilans` | Bilans à 10 et 20 minutes | Checks at 10 and 20 minutes |
| `tray.coach.personal` | Usage personnel (zone grise) | Personal use (grey area) |
| `tray.coach.position` + `.up` `.down` `.left` `.right` `.reset` | Position · Monter · Descendre · Vers la gauche · Vers la droite · Réinitialiser | Position · Up · Down · Left · Right · Reset |
| `dialog.coach.personal.message` | Activer les fonctions à usage personnel ? | Turn on the personal-use functions? |
| `dialog.coach.personal.detail` | Zone grise : aucun autre logiciel d'aide ne fait cela en partie, et Riot ne l'a pas validé. Les activer peut faire courir un risque à ton compte League. | Grey area: no other helper app does this in game, and Riot has not approved it. Turning them on may put your League account at risk. |
| `dialog.coach.personal.keepOff` / `.enable` | Laisser éteint / Activer à mes risques | Keep off / Turn on at my own risk |

The six `coach.choice.*` lines use short item names so the longest line stays within `LINE_MAX` (63 characters in both languages); the names are checked against the current patch in T17.

`COACH_JP` (`CoachJpKey` is the union of its ten keys; fixed phrases, so the voice service prepares them and they play at once): `dragonSoul` 「告。一分後、ドラゴン。」 · `baron` 「告。一分後、バロン。」 · `elder` 「告。一分後、エルダードラゴン。」 · `inhib` 「告。一分後、インヒビター復活。」 · `item` 「告。次のアイテムが買えます。」 · `ahead` 「告。相手より優勢です。」 · `behind` 「告。相手より劣勢です。」 · `threat` 「告。相手の構成が変わりました。」 · `check10` 「告。十分経過。」 · `check20` 「告。二十分経過。」

- [ ] **Step 1: Write the failing tests:** `every coach key exists in fr and en` (the table above, as a key list); `no coach text is an order`: no `coach.msg.*` or `coach.choice.*` value matches `/\b(rentre|recule|attaque|vas?|prends|fais|achète|fonce|back|recall|go|attack|take|buy|push)\b/i` in either language; `every coach.choice offers two items` (contains ` ou ` / ` or `); `every coach.msg line fits` (interpolated with `clock: "1:00"`, `gold: 2000`, `n: 30`, `champion: "Nunu & Willump"`, `item: "x".repeat(30)`, the longest `choices`: at most `LINE_MAX` code points in both languages); `clock(59) === "0:59"`, `clock(60) === "1:00"`, `clock(-3) === "0:00"`; `COACH_PHRASES` has no duplicate.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run** it with `core/tests/i18n.test.ts core/tests/noFrenchLiterals.test.ts`, then the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(skills): add the coach texts in French and English and its spoken phrases`

## Lot C: messages

### Task 8 [opus]: message contract and engine

**Files:**
- Create: `app/core/coach/messages.ts`, `app/core/coach/engine.ts`
- Test: `app/core/tests/coachEngine.test.ts`

**Interfaces:**
- Consumes: `CoachEvent` (T5), `GameSnapshot`, `LiveEvent` (T3), `CoachFunction` (T6), `LINE_MAX` (T7), `Line` (`core/lines.ts`: `jp` spoken, `fr` shown in the active language), `cleanShort` (`core/untrusted.ts`).
- Produces (the registry the personal-level messages of plan 22 join):
```ts
// core/coach/messages.ts
export type MessageId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;                    // the spec's numbers
export const PRIORITY: Record<MessageId, number> = { 4: 1, 1: 2, 3: 3, 2: 4, 5: 5, 6: 6, 7: 7, 8: 8 }; // lower goes first
export const MESSAGE_FUNCTION: Record<MessageId, CoachFunction> =
  { 1: "objectifs", 2: "pourcentage", 3: "pourcentage", 4: "surnombre", 5: "objets", 6: "duel", 7: "objets", 8: "bilans" };
export interface PlannedItem { id: number; name: string; price: number; components: readonly number[] }
export interface MatchPlan { items: readonly PlannedItem[]; csPerMin: number | null }   // supplied by plan 23
export interface CoachContext { snapshot: GameSnapshot; fresh: readonly LiveEvent[]; plan: MatchPlan | null }
export interface Pending {
  key: string;                          // one per fact: the same key is never queued twice in a game
  until: number;                        // game seconds: dropped unsaid after that
  valid(ctx: CoachContext): boolean;    // « still true », asked again just before it goes out
  line(ctx: CoachContext): Line;        // built when it goes out
}
export interface MessageDef<S = unknown> { id: MessageId; init(): S; step(state: S, ctx: CoachContext): { state: S; pending: Pending[] } }
// core/coach/engine.ts
export const LINE_MS = 4000; export const GAP_MS = 500; export const QUEUE_MAX = 4;
export interface Engine { handle(e: CoachEvent, now: number): Line | null }  // at most one line per call
export function createEngine(o: { defs: readonly MessageDef<any>[]; enabled(f: CoachFunction): boolean; plan(): MatchPlan | null; log?(line: string): void }): Engine;
```

Engine rules:
- `start`: every state is reset, then each def is **primed**: `step` runs once with `fresh = snapshot.events` and its pendings are thrown away. Nothing of the past is ever said, whether the game is new or resumed.
- `tick`: every def steps, even when its function is switched off (its pendings are then thrown away, so switching it back on mid-game replays nothing). New pendings join the queue unless their key was already queued or said in this game; over `QUEUE_MAX` the lowest priority goes. Pendings past `until` or no longer `valid` are dropped. If `now >= busyUntil` and the queue is not empty: the lowest `PRIORITY` goes out (the oldest on a tie), its function is checked again, its `fr` is cut with `cleanShort(…, LINE_MAX)`, `busyUntil = now + LINE_MS + GAP_MS`, and it is returned. The next one follows on a later tick if it is still valid.
- `end`: queue and states are cleared.
- A def whose `step`, `valid` or `line` throws is switched off for that game and logged by its id only; the others go on.

- [ ] **Step 1: Write the failing tests** (defs written in the test; `snapshot()` from T3):
  - `one line at a time`: two pendings on one tick → one line; nothing during the next 4.5 s of ticks; then the other.
  - `the more important goes first`: ids 8 and 1 pending together → 1, then 8.
  - `the second follows only if still true`: its `valid` turns false during the wait → never said.
  - `a pending past until is dropped`.
  - `the same key is said once per game`, and again in the next game after `end` + `start`.
  - `joining at minute 17 says nothing of the past`: a def that pends at every `DragonKill` in `fresh`, started with three kills in `snapshot.events` → no line; a fourth kill on a tick → one line.
  - `a short loss keeps the memory`: ticks, 60 s without events, ticks again → keys already said stay said.
  - `a function switched off is silent and replays nothing when switched back on`.
  - `a def that throws is switched off, the others still speak`.
  - `the queue never exceeds QUEUE_MAX` (six pendings: the two lowest priorities are dropped).
  - `a line longer than LINE_MAX is cut`; `end clears the queue`; `a tick before any start returns null`.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run** the file and the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(skills): add the coach message engine, one line at a time by priority`

### Task 9 [sonnet]: message n° 1, objectives that weigh

**Files:**
- Create: `app/core/coach/objectives.ts`, `app/core/coach/msgObjectives.ts`
- Test: `app/core/tests/coachObjectives.test.ts`

**Interfaces:**
- Consumes: `GameSnapshot`, `Team`, `LiveEvent` (T3); `MessageDef`, `Pending`, `CoachContext` (T8); `COACH_JP`, `clock` (T7); `t`.
- Produces:
```ts
// core/coach/objectives.ts  (plan 22's model reads it too)
export const TIMERS = { dragonRespawn: 300, elderDelay: 360, baronFirst: 1200, baronRespawn: 360, inhibRespawn: 300 }; // seconds
export const SOUL_POINT = 3;   // dragons of one team: the next one gives the soul
export interface ObjectiveState {
  dragons: Record<Team, number>; soul: Team | null;        // elemental dragons; soul at SOUL_POINT + 1
  barons: Record<Team, number>; turretsLost: Record<Team, number>;
  dragonAt: number | null; elderAt: number | null; baronAt: number;  // next spawn, game seconds; null when unknown or none
  inhibs: Array<{ side: Team; lane: "L" | "C" | "R"; respawnAt: number }>;  // down now
}
export function objectiveState(s: GameSnapshot): ObjectiveState;  // from snapshot.events only: right after a reconnect too
// core/coach/msgObjectives.ts
export const REMINDER_S = 60; export const REMINDER_MIN_S = 45;
export const objectivesMessage: MessageDef<{ told: string[] }>;   // id 1
```

Rules: a reminder is pending when the spawn is between `REMINDER_S` and `REMINDER_MIN_S` away, `valid` while at least `REMINDER_MIN_S` remain, `until = spawn - REMINDER_MIN_S`, key `kind@spawn`. The line shows the real time left, `clock(spawn - time)`. Kinds: **dragon only when either team stands at `SOUL_POINT` and no soul is taken** (`coach.msg.dragonSoul`); Baron, first spawn and respawns (`coach.msg.baron`); Elder (`coach.msg.elder`); an inhibitor of the player's team (`coach.msg.inhibAlly`) or of the other (`coach.msg.inhibEnemy`). An ordinary dragon, the Herald and the grubs trigger nothing: the game announces them. The `TIMERS` values are checked against the current patch in T17.

- [ ] **Step 1: Write the failing tests:** `objectiveState counts dragons per team and names the soul` (ORDER kills at 400, 760, 1100 → `dragons.ORDER === 3`, `soul === null`, `dragonAt === 1400`; a fourth → `soul === "ORDER"`, `dragonAt === null`, `elderAt` = kill + 360); `a stolen dragon counts for the team that killed it`; `a dragon whose killer is unknown counts for nobody and still moves dragonAt`; `baronAt is 1200 until a kill, then kill + 360`; `an inhibitor is down until InhibRespawned or respawnAt`; `the first dragon and a second dragon remind nothing`; `at soul point the line reads "Dragon 1:00 · âme en jeu"` at spawn − 60 and `"Dragon 0:50 · âme en jeu"` when it goes out 10 s later; `Baron at 19:00 reads "Baron 1:00"`; `the Elder and both inhibitor sides have their line`; `a reminder with 44 s left is no longer valid`; `each spawn is reminded once`; `no line holds a player name, a score or the game clock`.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run** the file and the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(skills): remind the objectives that weigh one minute ahead`

### Task 10 [sonnet]: messages n° 5 and n° 8, against the plan

**Files:**
- Create: `app/core/coach/msgPlan.ts`
- Test: `app/core/tests/coachMsgPlan.test.ts`

**Interfaces:**
- Consumes: `MessageDef`, `MatchPlan`, `PlannedItem`, `CoachContext` (T8); `COACH_JP` (T7); `formatNumber`, `t` (`core/i18n.ts`); `cleanShort`.
- Produces: `export const itemMessage: MessageDef<{ told: number[] }>` (id 5); `export const checkMessage: MessageDef<{ told: number[] }>` (id 8); `export const CHECK_AT_S = [600, 1200]; export const CHECK_WINDOW_S = 30;`

Rules:
- **n° 5.** With `ctx.plan === null` or an empty list: nothing (in this plan the wiring passes `plan: () => null`; plan 23 supplies the list). Otherwise the target is the first planned item the player does not own; `left = price − Σ price of owned items whose id is in components` (each owned copy once, never below 0); pending when `snapshot.gold >= left`, key `item:<id>`, `until = time + 60`, `valid` while still affordable and not owned. Line: `t("coach.msg.itemAffordable", { item: cleanShort(name, 30) })`; a name refused by `cleanShort` gives no message.
- **n° 8.** For each mark of `CHECK_AT_S`, pending when `mark <= time < mark + CHECK_WINDOW_S`, key `check:<mark>`, `until = mark + CHECK_WINDOW_S`. `rate = cs / (time / 60)`, one decimal in the active language (`formatNumber`, « 6,2 » in French). Line `coach.msg.checkPlan` with `target = plan.csPerMin` when the plan has one, else `coach.msg.check`. The raw creep count never appears.

- [ ] **Step 1: Write the failing tests:** `no plan: message 5 never pends`; `Trinité payable when gold covers what is left` (plan item 3078, price 3333, components [3057, 3067]; owned 3057 at 700 → left 2633: gold 2632 → nothing, 2633 → `"Trinité payable"`); `an owned planned item is skipped for the next one`; `each item is told once`; `no longer valid once gold is spent`; `a hostile item name` (`"<b>x</b>‮"`) shows cleaned or not at all, never raw; `the 10-minute check reads "Sbires 6,2/min · plan : 7"` (cs 62 at 600 s, `csPerMin: 7`, fr) and `"CS 6.2/min · plan: 7"` in en; `without a plan it reads "Sbires 6,2/min"`; `joining at 10:40 gives no 10-minute check` (primed by the engine, and outside the window); `the 20-minute check comes once`; `the line never contains the raw cs count "62"`.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run** the file and the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(skills): say when the next planned item is affordable and check farm at 10 and 20 minutes`

### Task 11 [sonnet]: messages n° 6 and n° 7, the opponents

**Files:**
- Create: `app/core/coach/msgDuel.ts`, `app/core/coach/msgThreat.ts`, `app/core/coach/champions.ts`, `app/scripts/coach-champions.ts`
- Test: `app/core/tests/coachMsgDuel.test.ts`, `app/core/tests/coachMsgThreat.test.ts`

**Interfaces:**
- Consumes: `MessageDef`, `CoachContext` (T8); `SnapshotPlayer` (T3); `COACH_JP` (T7); `t`.
- Produces:
```ts
// core/coach/champions.ts (generated, committed; the app downloads nothing)
export const CHAMPIONS_PATCH: string;
export const CHAMPIONS: Readonly<Record<string, { damage: "ap" | "ad"; family: "front" | "mage" | "carry" }>>; // key = SnapshotPlayer.champion
// core/coach/msgDuel.ts
export const GOLD_CAPS = [400, 1000, 2000]; export const CS_CAPS = [15, 30];
export const duelMessage: MessageDef<{ told: string[] }>;      // id 6
// core/coach/msgThreat.ts
export const THREAT_SHARE = 0.65; export const THREAT_MIN_GOLD = 6000;
export type Threat = "magic" | "physical" | "mixed";
export function threatOf(enemies: readonly SnapshotPlayer[]): Threat | null;  // null below THREAT_MIN_GOLD or with fewer than 4 known champions
export const threatMessage: MessageDef<{ last: Threat | null }>;  // id 7
```

Decisions:
- `champions.ts` is written by the maintainer script `npx tsx scripts/coach-champions.ts` from Riot's public Data Dragon (`champion.json` of the newest version): `damage = info.magic > info.attack ? "ap" : "ad"`; `family` from `tags[0]`: Tank, Fighter → `front`; Mage, Support → `mage`; Marksman, Assassin → `carry`. Static reference data fetched once at authoring time, like the model weights of plan 22; never at run time.
- **n° 6** needs `snapshot.opponent`; without one it is silent. With `me` and `opp`: gold `d = me.itemValue − opp.itemValue`: for each cap of `GOLD_CAPS`, when `|d| >= cap` and `gold:<sign>:<cap>` is not told → pending with the **highest** cap reached (lower caps of that sign are marked told with it), line `coach.msg.goldAhead` / `goldBehind` with `gold: cap`, `valid` while `|d| >= cap` on the same side. Creeps: the same with `cs` and `CS_CAPS` (`coach.msg.csAhead` / `csBehind`). Level 6: when exactly one of the two is at level 6 or more and the key `six` is not told → `level6Ahead` / `level6Behind`; when both pass 6 on the same tick, `six` is marked told without a line. Each pending: `until = time + 30`, marked told when produced. `champion` in the lines is `opp.championName ?? t("coach.opponent")`. Spoken: `COACH_JP.ahead` / `behind`. The text says « en objets » because the enemy's gold is not in the API.
- **n° 7.** Share = item value of the enemies whose champion is `ap` / item value of all classified enemies. `>= THREAT_SHARE` → `magic`; `<= 1 − THREAT_SHARE` → `physical`; else `mixed`. Pending when the threat is `magic` or `physical` and differs from `state.last`; key `threat:<threat>:<n>` (n counts the changes), `until = time + 60`, `valid` while `threatOf` still gives it. Line `coach.msg.threatMagic` / `threatPhysical` with `choices = t("coach.choice.<threat>.<family>")`, `family` being the player's own (`front` when unknown): always two items.

- [ ] **Step 1: Write the failing tests:**
  - Duel: `no opponent: silent`; `+400 once the item gap reaches 400` (`"+400 d'or en objets sur Darius"`), nothing at 399; `jumping from 0 to 1100 tells 1000 only, and 400 is never told later`; `behind reads "−400 d'or en objets face à Darius"`; `a gap that closes during the wait is not said`; `+15 sbires` at 15, not at 14; `level 6 first` both ways; `both at 6 on one tick: nothing`; `a refused champion name reads "sur l'adversaire direct"`; `joining late tells no cap already crossed` (through the engine's priming); `no line holds the raw gold, the raw cs or a player name`.
  - Threat: `threatOf` is null under 6000 gold or with two unknown champions; `magic` at a 0.65 share, `mixed` at 0.64, `physical` at 0.35; `the first clear threat is told with two choices for the player's family` (`"Surtout magique en face → Force de la nature ou Mercure"` for a `front` player); `mixed tells nothing`; `magic → mixed → magic tells nothing new; magic → physical tells once`; `an unknown own champion gets the front choices`.
  - Table: `CHAMPIONS` has at least 160 keys, all `[A-Za-z0-9]+`; `Annie` is `ap`/`mage`, `Darius` `ad`/`front`, `Jinx` `ad`/`carry`, `MonkeyKing` exists.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Generate `champions.ts`, then implement.** **Step 4: Run** both files and the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(skills): tell the caps crossed against the lane opponent and a change of enemy damage`

## Lot D: say it and show it

### Task 12 [opus]: the coach's voice past the game mute, « cache » / « montre »

**Files:**
- Create: `app/core/coach/words.ts`
- Modify: `app/core/orchestrator.ts` (`UiPort`, `OrchestratorOptions`, two public methods, one intercept at the top of `dispatch` next to `SPOKEN_PROVIDER`, the guard in `speechDone`, the timer in `dispose`), `app/core/tests/orchestratorHarness.ts` (record `coachPlay` calls), `app/ui/index.html` (`<audio id="coach-voice">`), `app/ui/main.ts`, `app/electron/preload.cts` (`onCoachPlay`, `coachEnded`)
- Test: `app/core/tests/orchestratorCoach.test.ts`, `app/core/tests/coachWords.test.ts`, `app/ui/tests/main.test.ts`

**Interfaces:**
- Consumes: `VoicePort.speak`, `VoicePort.setListening`, `outputOf`, `autoMuted` (existing); `t("coach.hidden" | "coach.shown")` (T7).
- Produces:
```ts
// core/coach/words.ts
export type CoachWord = "hide" | "show";
export function coachWord(text: string): CoachWord | null;  // whole phrase, on norm(text)
//   hide: cache | cache toi | cache le coach | masque le coach | hide | hide the coach
//   show: montre | montre toi | montre le coach | affiche le coach | show | show the coach
// core/orchestrator.ts
export const COACH_VOICE_LATE_MS = 2500; export const COACH_SPEECH_GRACE_MS = 1000;
interface UiPort { /** Plays a coach phrase on its own audio channel, then calls Orchestrator.coachSpeechDone(id). */ coachPlay?(id: string, audioPath: string, ms: number): void }
interface OrchestratorOptions { coach?: { active(): boolean; setHidden(on: boolean): void } }
class Orchestrator {
  /** A coach phrase in the Sage's voice, whatever the in-game auto-mute; never through the state machine. False when not spoken. */
  coachSpeak(jp: string): Promise<boolean>;
  coachSpeechDone(id: string): void;
}
// preload: window.sage.onCoachPlay(cb: (p: { id: string; url: string; ms: number }) => void); window.sage.coachEnded(id: string)
```

Decisions (the narrowest existing path is `voice.speak` itself: `say()` is where the output mode turns a phrase into a written note, so the coach does not go through it):
- `coachSpeak` returns false, and synthesises nothing, when the mute is **manual** (`output.manual`), a video is in front, the Sage is speaking (`this.speaking`), the phase is `ecoute`, or `ui.coachPlay` is absent. The game's automatic mute alone does not stop it. Otherwise it closes the microphone, calls `voice.speak(id, jp)`, and plays the result through `ui.coachPlay`; a failed synthesis, or one that took more than `COACH_VOICE_LATE_MS`, plays nothing and reopens the microphone.
- The microphone reopens in `coachSpeechDone`, or after the phrase's duration + `COACH_SPEECH_GRACE_MS` if the screen never answers, and only when the Sage is not speaking. `speechDone` does not reopen it while a coach phrase plays.
- The state, the subtitle, the notes and the announcements queue are never touched: an announcement made during a game is still a written note.
- In the renderer the coach phrase plays on `#coach-voice`; the `play` handler's `current`, its fallback timer and `data-speaking` are not touched (a coach phrase must never swallow the end of a Sage phrase).
- Words: when `opts.coach?.active()` and the phrase heard with the wake word (or in `ecoute`) is a `coachWord`, `setHidden` is called and the answer `{ jp: "了。", fr: t("coach.hidden" | "coach.shown") }` takes the same path as `setGrant`'s answer (it waits for rest when the Sage is busy); nothing reaches the reducer or the brain. With the coach off the phrase is handled exactly as today.

- [ ] **Step 1: Write the failing tests.**
  - `in a game the coach speaks and the Sage does not`: category `"jeu"`; `coachSpeak("告。一分後、バロン。")` resolves true, `voice.speak` got that text, one `coachPlay`, no ordinary `play`, no note, phase still `veille`; then `announce(line)` gives a written note and no `voice.speak`.
  - `not spoken`: manual mute; category `"video"`; a Sage phrase playing; phase `ecoute`; voice offline (`speak` resolves null); a synthesis of 3 s. Each: false, no `coachPlay`, microphone open afterwards.
  - `the microphone is closed while the phrase plays and reopens at coachSpeechDone`; `a Sage speechDone during a coach phrase does not reopen it`; `coachSpeechDone during a Sage phrase does not reopen it`; `a screen that never answers: reopened after duration + 1000 ms` (fake timers); `dispose clears that timer`.
  - Words: `« Grand Sage, cache »` → `setHidden(true)`, answer `"Coach masqué."`, no task started; `« montre »` → `setHidden(false)`; `hide` / `show the coach`; `« cache le fichier secret »` and `« montre ta croissance »` behave as before; coach inactive → `« cache »` reaches the reducer as before; said during a task, the answer waits for rest.
  - `coachWord`: the twelve phrases above; `null` for `"cache cache"`, `"montre moi le code"`, `""`.
  - Renderer: `coach-play` plays on `#coach-voice` and reports `coachEnded(id)` on `ended` and on `error`; a Sage `play` in progress still reports its own `speechEnded`.
- [ ] **Step 2: Run** the three files. Expected: FAIL. **Step 3: Implement** (`graphify explain "speechDone"` first). **Step 4: Run** them, `core/tests/orchestratorOutput.test.ts`, then the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(orchestrator): let coach phrases through the in-game mute and hide or show the coach by voice`

### Task 13 [sonnet]: the in-game window

**Files:**
- Create: `app/core/coach/view.ts`, `app/ui/coach.html`, `app/ui/coach.ts`, `app/ui/coachView.ts`, `app/electron/coachPreload.cts`, `app/electron/coachWindow.ts`
- Modify: `app/package.json` (`build`: bundle `ui/coach.ts` to `dist/ui/coach.js`, copy `ui/coach.html`)
- Test: `app/core/tests/coachView.test.ts`, `app/ui/tests/coachView.test.ts`, `app/electron/tests/coachWindow.test.ts`

**Interfaces:**
- Consumes: `coachBounds`, `CoachPosition`, `Rect` (T6); `LINE_MAX` (T7); `cleanShort`.
- Produces:
```ts
// core/coach/view.ts (shared by main and the page)
export interface LineView { text: string; ms: number }
export interface ChipView { text: string; trend: "up" | "down" | "flat" }   // « 62 % » + ▲ / ▼ / nothing; sent by plan 22
export function lineOf(raw: unknown): LineView | null;  // text 1..LINE_MAX after cleanShort, ms 500..10000
export function chipOf(raw: unknown): ChipView | null;  // text 1..8 after cleanShort, a known trend
// ui/coachView.ts
export function showLine(root: HTMLElement, v: LineView | null): void;  // textContent of #ligne; cleared after v.ms; a new line replaces the old one
export function showChip(root: HTMLElement, v: ChipView | null): void;  // #pastille is `hidden` until a chip arrives
// electron/coachPreload.cts: window.coach = { onLine(cb), onChip(cb) }   (receive only: the page can send nothing)
// electron/coachWindow.ts
export interface CoachWindowPort { show(): void; hide(): void; place(p: CoachPosition): void; line(v: LineView | null): void; chip(v: ChipView | null): void; destroy(): void }
export function createCoachWindow(d: { BrowserWindow: BrowserWindowCtor; display(): Rect; preload: string; page: string }): CoachWindowPort;
```

Decisions:
- `BrowserWindowCtor` is a structural type declared in `coachWindow.ts` (the methods used, as `OverlayWindow` in `overlayInput.ts`), so the test passes a fake.
- A dedicated small window, not a layer of the overlay: the overlay covers the work area, not the screen; it becomes clickable through its `interactive` channel; and its single `play` channel must not be shared. Created lazily at the first game.
- Options: `transparent`, `frame: false`, `hasShadow: false`, `resizable: false`, `movable: false`, **`focusable: false`**, `skipTaskbar: true`, `show: false`, `backgroundColor: "#00000000"`, `webPreferences: { preload, contextIsolation: true, sandbox: true, nodeIntegration: false }`. Then `setAlwaysOnTop(true, "screen-saver")`, `setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })`, **`setIgnoreMouseEvents(true)` once and for good** (no `forward`: the page needs no hover). `show()` is `showInactive()` only. Bounds: `coachBounds(display(), position)` on the primary display's full `bounds`.
- Page: CSP `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'`. Two rows, right-aligned: row 1 the chip slot (about 90 × 22 px at 1080p, shifted left by `--fps-gap: 20vw` to sit left of the game's frame counter), row 2 the line. Every size in `vw` / `vh` of the coach window, so 1080p, 1440p and Retina scale alike. No animation but a 150 ms opacity fade; nothing is painted while both are empty. Text set with `textContent` only.

- [ ] **Step 1: Write the failing tests.**
  - `lineOf` / `chipOf`: a valid payload passes; a 200-character text is cut to 64; `ms: 0`, `ms: 1e9`, a number as text, `null`, an array are refused; text with U+202E comes out without it; `trend: "sideways"` is refused.
  - View (happy-dom): `a line shows then clears after its ms` (fake timers, 4000); `a second line replaces the first, never two`; `"<img src=x onerror=alert(1)>" is shown as text`: `root.querySelector("img") === null`; `the chip is hidden until a value arrives, and hidden again on null`; `trend up adds ▲, down ▼, flat nothing`.
  - Window (fake `BrowserWindow` recording calls): `focusable` is false and `show` false in the options; `setIgnoreMouseEvents` is called with exactly `[true]` and never with `false`; `show()` calls `showInactive` and never `show` or `focus`; `place` sets the bounds of `coachBounds`; `line` and `chip` send only what `lineOf` / `chipOf` accept; `nothing is sent after destroy`.
- [ ] **Step 2: Run** the three files. Expected: FAIL. **Step 3: Implement.** **Step 4: Run** them, `npm run build`, then the full suite. Expected: PASS, `dist/ui/coach.html` and `dist/ui/coach.js` exist.
- [ ] **Step 5: Commit** `feat(ui): add the click-through coach window with its line and its chip slot`

### Task 14 [opus]: wiring, tray, warning, fullscreen notice, e2e

**Files:**
- Create: `app/electron/coach/windowMode.ts`, `app/electron/coachWiring.ts`, `app/e2e/coach.test.ts`
- Modify: `app/electron/main.ts` (construction, category fan-out, `buildTray`, `ipcMain.on("coach-ended")`, prepared phrases, quit, fake hooks)
- Test: `app/electron/tests/coachWiring.test.ts`, `app/electron/tests/coachWindowMode.test.ts`

**Interfaces:**
- Consumes: everything above: `Watcher`, `createWatcher` (T5); `createLiveClient`, `RIOT_ROOT_CA_PEM` (T1); `createEngine`, `LINE_MS` (T8); the five defs (T9 to T11); `CoachSettings`, `effective`, `COACH_AVAILABLE`, `nudge`, `shouldShow`, `DEFAULT_POSITION`, the four savers (T6); `CoachWindowPort`, `ChipView` (T13); `coachSpeak`, `coachSpeechDone`, `announce` (T12); `COACH_PHRASES` (T7).
- Produces:
```ts
// electron/coach/windowMode.ts
export const GAME_CFG = "/Applications/League of Legends.app/Contents/LoL/Config/game.cfg";
export function windowModeOf(cfg: string | null): "exclusive" | "other" | null;   // WindowMode=0 → exclusive; 1 or 2 → other; else null
export function readWindowMode(read?: (path: string) => string | null): "exclusive" | "other" | null;  // at most 64 KB, never throws
// electron/coachWiring.ts
export interface Coach {
  onCategory(c: Category): void;
  setHidden(on: boolean): void; active(): boolean;
  settingsChanged(): void;                              // reads the settings again: polling, window, position
  chip(v: ChipView | null): void;                       // plan 22; ignored unless effective(settings, "pourcentage")
  subscribe(l: (e: CoachEvent) => void): () => void;    // plans 22 and 24
  dispose(): void;
}
export function makeCoach(d: { settings(): CoachSettings; watcher: Watcher; engine: Engine; window(): CoachWindowPort;
  speak(jp: string): void; announce(line: Line): void; windowMode(): "exclusive" | "other" | null; now(): number }): Coach;
export function coachMenuItem(now: CoachSettings, act: { setActif(on: boolean): void; setFunction(f: CoachFunction, on: boolean): void;
  setPersonnel(on: boolean): void; move(dir: "up" | "down" | "left" | "right" | "reset"): void }): MenuItemConstructorOptions;
export function makePersonalGate(o: { show(): Promise<number>; save(on: boolean): void }): (on: boolean) => Promise<boolean>;
```

Decisions:
- `makeCoach` subscribes to the watcher. `start`: the window is placed, shown when `shouldShow`, and `windowMode()` is read once. Each event goes to `engine.handle`; a returned line is **always** given to `speak(line.jp)` and given to `window().line({ text: line.fr, ms: LINE_MS })` when the coach is shown. `end`: line and chip cleared, window hidden; if the mode read at `start` was `exclusive`, `announce(coach.notice.fullscreen)` **once per launch**, after the game (during it nothing could be read). `onCategory` and `setHidden` re-apply `shouldShow`. Turning the coach off mid-game hides the window and stops the polling at the next tick.
- TLS failure reported by the watcher: `announce(coach.notice.tls)` once; the code is logged, never the peer's names.
- Personal level: turning it **on** goes through `makePersonalGate`: `dialog.showMessageBox` (`dialog.coach.personal.*`, buttons « Laisser éteint » index 0, default and cancel; « Activer à mes risques » index 1). Only the answer 1 calls `saveCoachPersonnel(true)`; a closed dialog, a rejection or a failed save leave it off. Turning it off shows nothing.
- Tray item `tray.coach` after `modeMenuItems`: « Activé » checkbox; one checkbox per function of `COACH_AVAILABLE` (disabled while the coach is off); `tray.coach.personal` checkbox (disabled while off); `tray.coach.position` submenu (four moves of `NUDGE`, reset). Turning the coach on also says `{ jp: "了。", fr: t("coach.enabled") }` through `orch.announce`.
- `main.ts`: the settings are kept in a session copy refreshed by `settingsChanged()`; `enabled: (f) => effective(copy, f)`; `plan: () => null` (plan 23); the category fan-out is `(c) => { orch.setCategory(c); coach.onCategory(c); }` for the real watcher and for `__sageFakeFront`; `coachPlay` sends `coach-play` to the overlay and `coach-ended` is accepted from the overlay's `webContents` only; `COACH_PHRASES` join the prepared phrases when the coach is on at launch.
- Fake mode: the client's port and CA come from `SAGE_COACH_PORT` and `SAGE_COACH_CA_FILE`, **read only when `SAGE_FAKE=1`**; without them no watcher exists. The warning's answer is `SAGE_COACH_WARN === "accept" ? 1 : 0`. `globalThis.__sageCoach = { lines: string[]; phase(): SessionPhase; setPersonnel(on: boolean): Promise<boolean> }` exists in fake mode only.
- **To confirm on the user's Mac (T17):** the path of `game.cfg` and the meaning of `WindowMode`. It is the user's own settings file, read to explain a blank screen; it is not game data. If it cannot be confirmed, `windowMode` stays `null` and the notice is never said (the README and `coach.enabled` already say « sans bordure »).

- [ ] **Step 1: Write the failing tests.**
  - `windowModeOf`: `"[General]\nWindowMode=0\n"` → `exclusive`; `=1`, `=2` → `other`; missing key, `null`, `WindowMode=9`, 1 MB of text → `null`; `readWindowMode` with a reader that throws → `null`.
  - Wiring (fakes for every port): `a line is shown for 4000 ms and spoken once`; `hidden by voice: spoken, not shown`; `front "autre" during a game hides the window, "jeu" shows it again`; `no game: the window is never created`; `end clears the line and the chip and hides the window`; `chip is ignored while the personal level is off` (the window never receives a non-null chip), `and shown once effective("pourcentage")`; `exclusive at start: the notice is announced once, after end, and not after a second game`; `other or null: never`; `a TLS failure is announced once`; `turning the coach off mid-game hides the window`.
  - Gate: `answer 1 saves and returns true`; `answer 0, a rejected dialog, a throwing save: false and the level stays off`; `turning off never opens the dialog`.
  - Menu: `coach off: the function and personal items are disabled`; `only COACH_AVAILABLE functions are listed` (no `pourcentage`, no `plan`); `checked states follow the settings`.
- [ ] **Step 2: Run** both files. Expected: FAIL. **Step 3: Implement** (`graphify explain "buildTray"` first). **Step 4: Run** them and the full suite. Expected: PASS.
- [ ] **Step 5: Write `app/e2e/coach.test.ts`** (hidden, `fakeEnv`, a `scripted` Rift game served by `startFakeLive`, front set with `__sageFakeFront("jeu")`):
  - `coach off by default: the local API is never called`: after 7 s, `fake.hits === 0` and no `coach.html` window exists.
  - `a Baron reminder is shown then cleared`: settings `coach.actif: true`; game at 18:50, then `setTime` to 19:01 → `__sageCoach.lines` holds one line matching `/^Baron 0:5\d$/`, the `coach.html` page's `#ligne` has the same text and `#pastille` is hidden; 5 s later `#ligne` is empty.
  - `an ARAM game shows nothing`: same script with `gameMode: "ARAM"` → no line, `__sageCoach.phase() === "idle"`.
  - `a hostile Riot ID never reaches a window`: the active player is named `<img src=x onerror=1>`; the reminder still shows, and no window's HTML contains `onerror`.
  - `the personal level needs the warning`: `__sageCoach.setPersonnel(true)` without `SAGE_COACH_WARN` → false and the settings file has no `personnel: true`; with `SAGE_COACH_WARN=accept` → true, `personnel` and `personnelAverti` both true.
- [ ] **Step 6: Run** `cd app && npm run build && RUN_E2E=1 npx vitest run e2e/coach.test.ts e2e/contexte.test.ts e2e/smoke.test.ts`. Expected: PASS, no window on screen.
- [ ] **Step 7: Commit** `feat(electron): wire the League coach, its tray menu and the personal-use warning`

## Lot E: documents and closing

### Task 15 [haiku]: documents

**Files:**
- Modify: `docs/PRIVACY.md`, `docs/PRIVACY.fr.md`, `README.md`, `README.fr.md`, `docs/ameliorations.md`

- [ ] **Step 1: PRIVACY (en and fr, same content).** In §2 a subsection « League of Legends coach (optional) », in §3 one line. Facts to state: off by default; reads only Riot's local Live Client Data API on `127.0.0.1:2999`, verified with Riot's root certificate; never the game's memory, never the screen; game data stays in memory on the Mac and is not stored; nothing is sent to Riot, to the provider (Claude or Codex) or anywhere else by this version; player names are never shown, spoken or logged; recordings exist only when the user runs the recorder, stay in `data/coach/enregistrements/` (ignored by git, readable by the user only) and hold the players' names until anonymised; the « personal use » level is off and warns before turning on. Plans 23 and 24 will add their own lines (Riot web API with the user's key, the brain for the plan and the report).
- [ ] **Step 2: README (en and fr).** A short subsection in §5: how to turn the coach on (menu ◇ ▸ Coach League), League in borderless or windowed mode, what it says (objectives that weigh, facts against the lane opponent, item choices, checks at 10 and 20 minutes), « Grand Sage, cache » / « montre », the position moves, and the two commands `npm run coach:record` and `npm run coach:anonymise`. One sentence on the rule of conduct: it does what the other League helpers do and drops a function as soon as Riot forbids it.
- [ ] **Step 3: `docs/ameliorations.md`.** Section « Coach League (plan 21, à reprendre) » with unchecked lines: only the primary screen is used; the position moves but does not scale with the game's HUD scale; a reminder whose last minute had begun when the Sage joined the game is not said; a coach phrase and a Sage phrase starting together can overlap for about two seconds; a `settings.json` changed by hand is read at the next launch; the recorder is a terminal command, not a menu entry; every « to confirm » of T1, T3, T9 and T14 until T17 is done.
- [ ] **Step 4: Run** `cd app && npm test`. Expected: PASS (document tests, if any, included).
- [ ] **Step 5: Commit** `docs(skills): document the League coach, its privacy and its limits`

### Task 16 [opus]: final review of the branch

- [ ] **Step 1: Read the whole diff of `feat/coach-lol` against `main`** with the spec open, and check, with file and line for each finding: the five Review Focus lines each have a passing test; no path lets API text reach `innerHTML`, a log, the voice or the brain unvalidated; the only network call is `LIVE_HOST:LIVE_PORT` and no fake-mode variable is read outside `SAGE_FAKE=1`; no TLS loosening anywhere; no field or message about enemy spells, ultimates, positions or MMR; no order in any text; coach off means zero request and zero window; the personal level cannot turn on without the dialog; the coach window cannot take focus or a click; `orchestrator.ts` gained only what T12 lists.
- [ ] **Step 2: Re-read the four rule sources named in the spec's « Contraintes »** (Riot general policies, the League docs' Game Integrity section, Riot Support's memory-access article, Overwolf's League compliance guide) and confirm no function of this plan is forbidden; a source that cannot be reached is reported to the user, not assumed.
- [ ] **Step 3: Fix what is found**, one commit per fix (`fix(<scope>): …`), each with its test.
- [ ] **Step 4: Run** `cd app && npm test && npm run typecheck && npm run build && RUN_E2E=1 npx vitest run e2e/coach.test.ts`. Expected: PASS.
- [ ] **Step 5: After the merge:** `cd app && npm run package`, reinstall, `graphify update .`, delete the branch.

### Task 17 [sonnet]: confirm against the first real recordings (human gate)

Runs once the user has recorded two or three real games with `npm run coach:record` (T2) and taken one screenshot of a game in borderless mode with the coach on.

**Files:**
- Create: `app/core/tests/fixtures/coach/*.jsonl.gz` (anonymised excerpts, at most 400 KB each)
- Modify: only the lines marked « to confirm »: `app/core/coach/liveData.ts`, `app/core/coach/objectives.ts` (`TIMERS`), `app/core/coach/placement.ts` (`DEFAULT_POSITION`, `BLOCK`), `app/electron/coach/windowMode.ts`, `app/electron/coach/liveClient.ts` (only if the recording showed a `tls` answer), the six `coach.choice.*` texts
- Test: `app/core/tests/coachRecordings.test.ts`

- [ ] **Step 1: TLS.** Read the header's `peer` and any `tls` line of the raw recordings. If verification failed, report the code and the peer to the user **before** changing anything; the only allowed fix keeps the chain check against Riot's root.
- [ ] **Step 2: Anonymise and commit excerpts:** `npm run coach:anonymise -- <raw> core/tests/fixtures/coach/<name>.jsonl.gz --every 10`. The raw files never leave `data/`.
- [ ] **Step 3: Write `coachRecordings.test.ts`:** for every fixture, `no sample parses as invalid` and `dropped` is 0 (or the unknown event names are listed and added to `LiveEvent`); `the session sees exactly one start and one end`; replaying it through the engine with every function on gives `never two lines within 4.5 s`, `no line over LINE_MAX`, `no line containing "Joueur"`, `no order word` (the regex of T7).
- [ ] **Step 4: Settle each « to confirm »** (T1, T3, T9, T14) from the recordings and the screenshot; change the constant and its test together; tick the matching line of `docs/ameliorations.md`.
- [ ] **Step 5: Run** the full suite and the e2e. Expected: PASS.
- [ ] **Step 6: Commit** `test(skills): pin the coach on real anonymised recordings`

---

## Rulings on points the spec leaves open

- **Manual mute and video beat the coach's voice.** The spec lets coach messages past the *automatic* in-game mute; « tais-toi » is the user's explicit choice, so the line still shows but nothing is spoken. The same holds while the Sage is listening to a command.
- **The recorder is a terminal command**, not a menu switch: it is usable right after T2, before any window exists, and adds no code to the app.
- **The fullscreen notice is said after the game**, once per launch: during an exclusive-fullscreen game nothing can be read, and the Japanese voice carries no meaning.
- **Message n° 7** is read as « the enemy team's damage, weighted by item value, becomes clearly magic or clearly physical »; the champions do not change during a game, their weight does.
- **Message n° 6** uses fixed caps told once per side and per game, to keep messages rare.
- **Static champion classes** come from Riot's Data Dragon at authoring time and are committed, like the model weights of plan 22; at run time the app reads only the three allowed sources.
- **The personal level needs `personnelAverti`** as well as `personnel`, so no edit of `settings.json` can turn it on without the warning.
