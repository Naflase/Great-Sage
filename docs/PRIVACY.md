# Privacy and data protection

This document describes what the Grand Sage keeps, where, for how long, and what leaves your Mac. It describes the behaviour of the code in this repository. French version: [PRIVACY.fr.md](PRIVACY.fr.md).

## 1. Scope and summary

The Grand Sage is a local macOS application with an optional VS Code extension. There is no project server: the author receives nothing.

- The Sage's stored learning data stays on your Mac. When you choose Codex, your request, the Sage instructions that go with it (your remembered preferences, the tone, memory excerpts (current project, lessons, habits, skills, languages)) and the files it reads in your project folder (it cannot read your home folder or other personal files) are sent to OpenAI; see section 3.
- Nothing is sent to the project author.
- There are no analytics and no telemetry.
- The only outgoing traffic is listed in section 3.

## 2. Data inventory

| File | What it holds | Purpose | Where stored | Retention | Encrypted at rest? |
|---|---|---|---|---|---|
| `memoire.json` | per-project summary, lessons, habits | the Sage remembers your work | `data/` | lessons: the 50 most recent by default (limit tied to earned bonuses); until « Forget everything » | encrypted (AES-256-GCM) |
| `journal.json` | requested tasks, outcomes, remarks | history and the Sage's remarks | `data/` | 2,000 most recent entries | encrypted (AES-256-GCM) |
| `travail.json` | beats (time, project, relative path, language, git branch, write or not, editor), the actor (`acteur: "agent"` for an AI agent; absent for you), dependency names if the option is on | work time, languages, frameworks | `data/` | detailed beats: 14 days (at most 30,000), then reduced to per-day totals (languages, projects, frameworks, and agent seconds: `agents` per tool, `agentsLangages` per language and tool) kept with no time limit | encrypted (AES-256-GCM) |
| `suggestions.json` | the Sage's suggestions, and the hostnames of the https sites you open (skill « Guide suprême ») | offer and follow them, suggest shortcuts | `data/` | 100 most recent suggestions; observed hosts: 200 at most, 14 days | encrypted (AES-256-GCM) |
| `identite.json` | your first name, whether the Sage may say it, and its katakana pronunciation if you gave one | address you by name when it starts listening (« Nom reçu » skill, at most once every 5 minutes) | the app's user data folder (`userData`), outside the project; file mode 0600 | until deleted or changed | encrypted (AES-256-GCM) |
| `apprentissage.json` | per-project learning roadmap, topic identifiers/states/dates, and `lireTout` consent | keep learning progress and file-reading choice | `data/`; file mode 0600 | until erased; exported and backed up | encrypted (AES-256-GCM) |
| `explications.json` | cached explanations | avoid repeating requests | `data/`; file mode 0600 | cache limits; erased with learning data; exported and backed up | encrypted (AES-256-GCM) |
| `progression.json` | learned topics: notions seen, last seen, and difficulty (written only in learning mode, for your own tasks) | the Sage's learning | `data/`; file mode 0600 | same as memory: until « Forget everything »; exported, and included in backups | encrypted (AES-256-GCM) |
| `rituels.json` | morning and evening rituals: preferences (weather, news, evening), city, news topics, tasks you dictated, tasks struck, ritual timestamps, your last 5 greetings | greet you, resume a project, keep your task list | `data/`; file mode 0600 | until changed or « Forget everything »; exported, and included in backups | encrypted (AES-256-GCM) |
| `croissance.json` | points, rank, skills, preferences, growth journal | the Sage's progression | `data/` | growth journal: 500 entries | not encrypted |
| `onboarding.json` | whether first launch is done, skills awarded | do not replay the intro | `data/` | until deleted | not encrypted |
| `settings.json` | settings (voice, confirmation, animations, interface language…) | configure the app | project root | until changed | not encrypted |
| `battements.json` | local port and access token for beats | the VS Code extension finds the Sage | `~/Library/Application Support/Grand Sage/`, mode 0600 | regenerated when needed | not encrypted (holds a token, not your data) |
| `agents.json` | fingerprint of the hook files the Sage wrote, per agent, original-file state and backup fingerprint | restore the verified original on « Disconnect », otherwise remove only our entries | `~/Library/Application Support/Grand Sage/`, mode 0600 | agent entry removed on disconnect; file retained | not encrypted (metadata) |
| `agents-recents.json` | last file (project, relative path, language, timestamp) per agent session, the session id hashed | credit the time until the end of an agent turn | `~/Library/Application Support/Grand Sage/`, mode 0600 | 15 minutes for use; purged on the next write, at most 20 entries; may remain on disk without another write | not encrypted |
| `agents-backups/{claude,codex}.grand-sage-backup` | original hook settings copy; may include secrets and personal data | verified restoration | `~/Library/Application Support/Grand Sage/agents-backups/`, folder 0700, files 0600; outside dotfiles | written to a temp file and put in place only once the hook write is certain (an aborted connection never deletes an older copy); an existing copy is replaced only when the Sage recorded it itself and it is intact, never from a file that already holds our hooks; deleted after restoration, otherwise manual cleanup | not encrypted |
| `memoire.gsm` (backup repository) | encrypted copy of the `data/*.json` files | optional backup | private GitHub repository you provide | a single commit, rewritten at each backup (24 h); no history kept | encrypted (AES-256-GCM) |

Notes:

- `data/` is ignored by git. Your name is neither in `data/` nor in the backup (`identite.json` and `onboarding.json` are excluded from backups).
- An unreadable file is set aside (suffix `.corrompu-<date>`), not deleted.
- Encryption at rest covers exactly `memoire.json`, `journal.json`, `travail.json`, `suggestions.json`, `identite.json`, `progression.json` and `rituels.json` (AES-256-GCM, file mode 0600). Files written in clear text by an older version are encrypted at the next start: each one is encrypted to a temporary file, read back and checked against the original before replacing it; if the check fails the original is left untouched. The migration leaves no clear-text copy behind; clear-text copies made BEFORE it stay in clear text (see « Known limits », section 5). A clear-text file that is not valid JSON is left as it is and set aside as before.
- A file that cannot be decrypted (wrong key, modified file) is never set aside, overwritten or emptied: the Sage starts with that part empty, says so, and writes nothing to it until the next start.
- The backup bundle holds the decrypted JSON, encrypted as a whole by the separate backup key; on restore, the protected files are encrypted again with the data key of the Mac they are restored on.
- Beats never record file contents, only names and relative paths.

### AI agents (optional)

- Hooks: « Connect an agent » in the ring menu adds `PostToolUse` (file edits) and `Stop` to `~/.claude/settings.json` (Claude Code) or `~/.codex/hooks.json` (Codex, not `config.toml`), after showing the exact diff. The `.grand-sage-backup` copies live in the private `agents-backups` folder above. « Disconnect » removes only our entries, or restores the verified original when the file has not changed. It also revokes ingestion: the command sends nothing once our hooks are gone from the agent's file (even from a session started before), and the app drops that agent's beats within about 3 seconds. Our entries pointing to another app path show « to refresh »; choosing it rewrites them. Symlinked files, invalid JSON and non-ASCII app paths are refused without writing; the menu offers manual entries.
- `grand-sage-beat` parses hook JSON for event, tool, touched paths, project folder (the closest folder with `.git`, never your home folder) and optional session. No source file is opened; prompts and tool outputs are not inspected. For Codex, the received patch text is scanned for path headers; its body is neither kept nor sent. At most one request goes to `127.0.0.1`, with no screen output or logging. The session id is hashed for `agents-recents.json`.
- File watching (fallback): off by default, turned on per project from the menu, only for projects already known from beats. It sees names, never contents; a change less than 60 s after an agent hook in the same project counts for that agent, otherwise for you. Watcher beats do not extend that window. `.git`, `node_modules`, build folders, protected, secret-looking and order-looking paths are filtered; one beat per file per 10 s, 30 per minute per project.
- Consent is per agent for all its projects; pause (`app.agents.pause`) drops incoming agent beats and watcher beats without removing hooks, and the command reads it too: while paused it sends and records nothing (no `agents-recents.json` write). Projects are never your home folder, a folder above it, nor under `~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.config`, `~/Library`, `~/.claude`, `~/.codex` (one rule for hooks and watching); links are resolved, the file's own included. Watching is a per-project opt-in list (`app.agents.surveillance`, empty by default). See [agents.md](agents.md).

### Learning mode (optional)

When you ask the Sage to explain code, Claude receives only the project name and the explained extract, bounded to 10–25 lines. It never receives a whole file or project. Sensitive or git-ignored files are refused, and lines that look like secrets are masked. For a roadmap, there is no fixed file list: a file is read only when you list it in `apprentissage.fichiersFeuille`, or when the Sage asks and you answer Yes, Yes to all, or No. “Yes to all” applies only to that project; the encrypted `apprentissage.json` stores `lireTout`. Revoke it from the learning menu or say “ask before reading my files”. Sensitive files remain refused even with this consent.

`apprentissage.json` and `explications.json` are encrypted, included in export and backups, and erasable with learning data. Project tests run only after your confirmation, or automatically for projects in `apprentissage.testsAuto`; runs are visible in the editor terminal. Logs contain no code or paths.

### Activity context (optional)

- Every 2 seconds the Sage reads which application is in front, in memory only. Only the current category is kept, in memory, with no history recorded: `video`, `jeu` (game), `code` or `autre` (other).
- The application name and the window title are untrusted. They are checked, used only in memory, and never written to disk, logged, sent, or passed through IPC. The Sage's own window does not change the category.
- Browser tab titles are read only for Safari, Google Chrome, Brave Browser, Arc and Microsoft Edge, with a fixed script per browser. macOS asks once for the Automation permission, which is optional: a refusal, or an error, counts the browser as `autre`, and the question is never asked again. Firefox and other browsers count as `autre`. Steam games are recognised by their package path under `/steamapps/common/`.
- Learned topics and their difficulty (learning mode, for your own tasks only) are kept in `progression.json`: encrypted (AES-256-GCM), included in « Exporter mes données » and in backups, and erased by « Tout oublier ».
- Rituals (`rituels.json`) are likewise encrypted, exported, included in backups and erased by « Tout oublier ».

### Rituals and open project (optional)

- Habits are observed (hours of activity); only the rituals and their habit questions use them. Rituals live in `rituels.json` (see section 2): city, topics, preferences, dictated tasks, strikes, timestamps and your last 5 greetings.
- Morning web search: only after you said yes to the weather or the news. The search call is a separate Claude call, allowed only the WebSearch tool, and it receives only the city and the topics (plus the date). Never a path, a project name, a task, code or a commit. The greeting itself is written by another call that has no tools.
- Open project signal: the VS Code extension sends `POST /projet` with the folder path and the editor name, nothing else, on activation, when the window regains focus and when the folder changes, at most once per 10 s per folder. It does so for every open project, even one without per-project consent (a deliberate choice), but never while the global pause is on.
- Local reading of the open project: whatever the project, the Sage reads `TODO.md` / `TASKS.md` / `todo.md` / `tasks.md` (64 KiB at most, no symlink pointing outside the project), `TODO` comments through `git grep`, the number of changed files (`git status`) and the subjects of recent commits. All of it stays on your Mac, and nothing is written to the project. Git runs hardened: no fsmonitor, no hooks, no lazy fetch, no signature programs, no submodules; the status is skipped when the repository's own configuration defines a filter. To exclude a project, list it in `rituels.projetsExclus` in `settings.json`.
- The optional debug voice log records ritual task, city and topic phrases only as `[ritual:<kind>]`.
- Scheduled routines (skill « Maître du temps »): each one (days, time, your reformulated command, whether it may edit) is confirmed before saving and kept in `rituels.json`, encrypted like the rest. Routines run in Analysis mode by default; even when editing is allowed, you are asked at every run. A missed slot is not caught up.
- Observed sites (skill « Guide suprême »): to suggest shortcuts, the Sage keeps in `suggestions.json` the hostname of the https sites you open, with the times of opening, for 14 days, on your Mac only, up to 200 hosts. No path, query, page title or content is kept. Nothing is collected unless the skill is owned.
- What Claude may do in a task: each of its calls is checked before it runs, whatever the confirmation level. The app's private file `data/onboarding.json` is refused when a file tool or a command names it, or a link to it. Outside the project, reading and writing with a file tool always ask.
- « Automatic » confirmation, and « yes to all » for the rest of a task (Claude only): edits inside the project, ordinary commands, web access and long tasks go on without a question. The Sage still asks before a command it recognises as dangerous (deletion, irreversible git, publishing, system rights, downloaded scripts…), before writing a sensitive file, and when a command names a sensitive file (`.env`, `.git`, keys…) or a path outside the project. « Risky actions » asks for all of that too.
- Accepted limits: these rules read the text of a command and are not a sandbox. A script or a program of the project may do anything, including reading other files and using the network. `grep -r` inside the project may read `.env`, and `data/onboarding.json` in the Sage's own project. Claude's file reading tool opens a `.env` file of the project without a question. What Claude reads is sent to Anthropic.
- Trust switches (free web search, page reading without confirmation, subagents): off by default, they only skip the confirmation for Claude. Dangerous commands, sensitive files, paths outside the project and the app's private files stay asked or refused. Page reading skips the question only for an https page of a public host (never http, localhost, an IP address, a one-word name, a local-network name such as .local, .lan or .internal, or a local file). An Agent call with any parameter beyond its description, prompt, type, model, effort and background flag (isolation included) is still asked, and every subagent runs in the foreground, inside its task. They do not apply to Codex.
- Self-improvement lines (skill « Auto-évolution »): a line you accept is written in plain text to `docs/ameliorations.md` in the Sage's own repository and committed there at once (on `main`, that file only). Only the Sage's own logged errors are proposed, never your task commands. It is not pushed on its own: it leaves your Mac only when you publish (« Publier » after an improvement) or push that repository yourself.

### League of Legends coach (optional)

- Off by default. Nothing is read until you turn it on.
- During a game it reads Riot's local Live Client Data API, on `127.0.0.1:2999`, and checks it with Riot's root certificate; from the League client it then reads only the game's phase, every few seconds, to see the game end (and, with the post-game report on, the end-of-game stats, as below). It never reads the game's memory and never looks at the screen. Before a game it reads the League client, as described below.
- At each game start it also reads League's own settings file `game.cfg` (in the League app, 64 KiB at most), only to find its window mode and explain a blank coach in exclusive fullscreen. Nothing else in that file is kept, and it is never written.
- Game data stays in memory on your Mac. It is not stored, except the points to work on of the post-game report (below).
- The live win percentage and its post-game curve are computed on your Mac by a small model shipped with the Sage, from the same local API. The app downloads no game and trains nothing. The curve stays in memory.
- The model is trained by the maintainer, outside the app, on public ranked games from Riot's match API. Its file holds numbers only, no player. Until that training is done, the Sage ships placeholder numbers that the app refuses, so no percentage is shown.
- While the coach and one of its pre-game functions or « Post-game report » are on and a game or the League client is in front, the coach reads the League client's phase on your Mac, at `127.0.0.1`, every few seconds; during champion select and at the loading screen it reads more, as below. It finds the client through its lockfile in the League app folder, and checks it with Riot's root certificate. The lockfile's password is used only to connect: it is never logged or stored. It never reads the game's memory, never injects anything and never analyses a screen capture.
- From the client it reads your position, the champions shown in the select, the queue and map of the game, the client's lists of champions, items and runes; only after « oui », your rune pages and how many you own. It does not read your account's lookup key (puuid) or your region: they served only the player profiles, which are withdrawn (below). In champion select it reads no other player's name and no summoner spell.
- The only thing it writes to the client is one rune page, named « Grand Sage », and only after you say « oui » (spoken, or typed in the Sage's own input field) while the rune offer is on the card. It writes the page offered at that moment, into the one page the Sage owns, and never deletes a page. The id of that page is kept in `coach-runes.json` in the Sage's data folder. With a full rune book it writes nothing and says so.
- The players' profiles at the loading screen are withdrawn from the public app: Riot's rules say « You may not maintain a public product with a development API key », and the profiles need a development key that each user pastes in. Nothing in the app asks for a Riot key, reads one, or sends anything to Riot's web API. The code stays in the repository, and the profiles come back only with a product registered with Riot and a production key. A key that an earlier build stored in the macOS Keychain stays there until you delete it (menu bar menu ◇ ▸ League coach ▸ Riot key ▸ Delete the key, or Keychain Access); the app never reads it.
- The content of the pre-game plan comes from a table the maintainer builds from public ranked games and ships with the Sage. The table shipped today is empty: champion select shows no plan, offers no rune page and says nothing yet; its card can only show the points to work on (below), without a phrase. Nothing is invented.
- The first percentage at the loading screen belongs to the « Live win percentage » switch of the personal-use level, and needs a trained model. The placeholder numbers shipped today are refused by the installed app, so it shows none.
- Nothing about the League client has been checked on a real League client yet. Those facts come from public documentation and are marked « to confirm » in the code.
- The coach sends nothing to Claude or Codex, or anywhere else: it makes no request to Riot's web API.
- Player names are never shown, spoken or logged.
- Recordings exist only when you run the recorder yourself (`npm run coach:record`). They stay in `data/coach/enregistrements/`, which git ignores and only you can read. They hold the players' names until you anonymise them.
- The client recorder (`npm run coach:record-lcu`) keeps what the client answered, identities included, in `data/coach/enregistrements/`, until you run `npm run coach:anonymise-lcu`. Git ignores that folder.
- The « personal use » level is off. Turning it on shows a warning first.
- Post-game report (« Post-game report », on with the coach, off from the menu): after a game of at least five minutes, the coach shows a short report computed on your Mac from what it already read during the game (your own figures from the local API, the items it saw you hold, the win-percentage curve if a trained model exists). On the client's end-of-game screen it makes one more read of the League client, the end-of-game stats, only while the report has a use for them: a Summoner's Rift game followed, or an open report still without them (never after an ARAM, Arena or TFT game, nor once the report has them). They are asked for about every three seconds while the client answers that they are not ready, one set per game end. Of them it keeps, in memory only, your champion and the game's length (to match them to the game), your damage to champions and your team's total. No name and no other player's id is read from them. The report stays in memory and is gone at the next champion select, at a game start, when the client returns to the lobby or matchmaking or closes, after five minutes, or when you turn the coach or the report off. Hidden by voice, it stays until one of these, and "show" brings it back. No AI writes it, and nothing about it goes to Claude or Codex.
- The points to work on are kept in `coach-lessons.json` in the Sage's data folder: for each champion (its key), the day of the game and up to three kinds of point (deaths, farming, vision, kill participation). No number, no name, no game and no result are written. At most 40 champions are kept; an entry older than 60 days is ignored at once and removed at the next write. A kind of point a game could not judge (farming without a target or as support, early deaths not seen, vision in a game under 15 minutes, kill participation under ten team kills) keeps the champion's stored point of that kind. The file is readable by you only (mode 0600), is not part of the data export and is never sent anywhere. The points come back on the champion-select card for the same champion. Turning « Post-game report » off stops the end-of-game read and the use of that file. Deleting the file forgets the points, also while the Sage runs: they are neither shown again nor written back. A file that is there but cannot be read is not written until the Sage's next launch; one that is not in this format, not a plain file or over 8 KiB is replaced at the next write.

## 3. What leaves your machine, and to whom

| Destination | What | When |
|---|---|---|
| Anthropic, through Claude Code | your requests and the context a task needs (memory excerpts, project names, files the task reads) | on every request; governed by your login and Anthropic's terms |
| OpenAI, through Codex | your request; the Sage instructions added to it: your remembered preferences, the tone, memory excerpts (current project, lessons, habits, skills, languages), the date and time; the contents of the files Codex reads in the project folder; and, sent by Codex itself, your Codex instructions (`~/.codex/AGENTS.md`, a project `AGENTS.md`) | on every Codex analysis request; governed by your OpenAI login and terms |
| Anthropic, web search tool | the city and the news topics (and the date), nothing else | once, in the morning, only after you said yes to weather or news |
| Private GitHub repository you configure | an encrypted backup (`memoire.gsm`) | only if you enable it; at most once every 24 h |
| Claude, Codex or anyone else | nothing from the League coach | never |
| Hugging Face | model downloads (Whisper, base RVC) | on first use |
| VOICEVOX | voice engine download | when the engine is installed |

What does not leave: the voice and speech recognition run locally; the voice service listens only on `127.0.0.1:8765`; beats arrive only on `127.0.0.1`. Your name is not sent to Claude.

### Provider (Claude or Codex)

You choose the provider on the first-launch screen, from the « Provider » menu item, or by voice (« use Claude » / « use Codex »). Existing installations see the screen once. Your choice is stored without encryption in `settings.json` → `brain.provider`; it is a preference, not personal data. The values are `claude` (the default) or `codex`. `local` is reserved for a future release and cannot be selected.

With Codex, your request and the contents of every file it reads are sent to OpenAI, together with the Sage instructions placed before the request: your remembered preferences, the tone the Sage uses with you, memory excerpts (current project, lessons, habits, skills, languages) (the same context Claude receives), and the date and time. Codex is started with an allow-listed environment: none of the Sage's API keys, tokens or credentials are passed to it.

Codex runs every command it generates inside its own macOS sandbox, under a permission profile the Sage sets for each task (`codexProfile.ts`). The profile gets a new random name every time, so no Codex settings file can widen it. Those commands can read the project folder and the parts of macOS that every account can read: system programs and libraries, `/Applications`, `/Library/Preferences`, `/private/etc`, `/private/var/db`. They cannot read your home folder, other accounts in `/Users`, `/Volumes`, the shared temporary folders `/private/tmp` and `/private/var/tmp`, or the Sage's temporary folder. They have no network access. In tests they could not create a file in any of the places tried: the project, the home folder, the temporary folders and system folders. The Sage never passes Codex's own `-s read-only` option: with Codex 0.166 it replaces this profile and makes the whole disk readable again. For Sage tasks, a long list of Codex features is switched off: plugins, apps, MCP servers, hooks, image viewing, the browser, computer use, web search, sub-agents, goals, memories and `notify`. Approval requests are off (`approval_policy="never"`), and `.rules` files are ignored. Codex is started from its absolute path; a `codex` or `node` placed in the project is never used.

Before every Codex task, the Sage runs a local check, with no network and no model:

- It resolves `codex` from the absolute `PATH` entries only.
- Just before Codex starts, it checks that every Codex feature still switched on is on a list the Sage knows, and that the MCP servers are off. A settings change in the fraction of a second between this check and the start is not seen.
- It runs a probe under that exact profile, from the project folder. The probe uses empty canary files that the Sage creates and removes afterwards. It checks that the project folder can be listed. It checks that none of these can be read: a canary in your home folder, in `/private/tmp`, in `/private/var/tmp`, in the Sage's temporary folder and in your user cache folder; the home folder listing; the Sage's private data. It checks that no file can be created in those same folders or in the project, and that the network is down.
- During this check, empty files named `.sage-codex-canary-…` / `sage-codex-canary-…` are created for a moment in your home folder, `/private/tmp`, `/private/var/tmp`, the Sage's temporary folder and your user cache folder, then deleted. Files named `sage-codex-probe-…` exist only if the sandbox failed to block them, the project included. If the Sage is force-killed during the check (not when you quit it), one may stay behind.

If anything fails, Codex is not started and the task fails with a message suggesting you update Codex or switch to Claude. A project folder that would expose protected places is refused with its own message: one that contains your home folder, a temporary folder or the cache folder (`/`, `/private`, `/private/var`, the home folder itself…). So is one whose path contains `"`, `\`, `*`, `?`, `[`, `]`, `{` or `}`, because Codex 0.166 would write such a path into its sandbox rules without escaping it. Codex is started in the real path that was checked: a symbolic link changed afterwards has no effect.

What the sandbox does not cover:

- The macOS areas listed above remain readable. The probe checks only the locations named above, not every folder on the disk.
- Everything inside the project folder can be read and sent to OpenAI, including secrets kept there (`.env` files, keys, tokens). Only the Sage's private data is hidden from Codex: its whole `data/` folder when the project is the Sage itself, and `data/onboarding.json` with its copies in any project. The rest of the Sage's Claude policy does not apply to Codex: the `privateFiles` checks on commands, `protectedRoots` and confirmations.
- Codex itself, as opposed to the commands it runs, reads its own folder `~/.codex` (or `$CODEX_HOME`): your ChatGPT session, its settings, your global instructions `~/.codex/AGENTS.md` and the skills installed there. Codex sends those instructions to OpenAI with each task, as it does an `AGENTS.md` found in the project. Its settings files can still change things the sandbox does not cover. That includes a project's `.codex/config.toml` if you marked that project as trusted in Codex. They can choose the model provider or server address (`model_provider`, `model_providers`, base URLs), so your request and the files read could go to another server. They can turn on telemetry (`otel`). They can name a `model_instructions_file`, which Codex itself reads, outside the sandbox, and sends as instructions. The Sage does not pin these, so as not to break setups that use another provider.
- These guarantees were verified with Codex 0.166.0. The Sage checks them again before every task. A later Codex version could still change what its profile allows in a way this check does not detect.

In this release, Codex provides read-only analysis only and does not make changes. Tasks that improve the Sage itself (the workdir) still use Claude. Learning mode does not save « notions » when Codex answers. Codex tasks have no maximum duration; only « Stop » ends one. « Stop » interrupts Codex, which ends the commands it started; two seconds later, Codex and the commands the Sage found running under it are killed. Quitting the Sage kills them at once, and stops the sandbox check if one is running (its files are removed). A command that detaches itself on purpose (a daemon that leaves Codex's process tree) may escape these kills; it stays under the same sandbox (no write, no network). Codex sessions cannot be resumed. If Codex is not installed or signed in when you make a request, the task fails with a message suggesting you switch back to Claude. If the Sage cannot verify Codex's sandbox, Codex is not started.

## 4. Your rights (GDPR) and where to exercise them

| Right | How |
|---|---|
| Access and portability (art. 15, 20) | « Exporter mes données » (ring menu or tray): one JSON file written in a folder you choose, only after you confirm. The file holds your data in clear text (memory, journal, work time, suggestions, name, progression, settings without keys or tokens): protect it or delete it when you no longer need it. A file that cannot be decrypted is listed as unreadable instead of being exported. |
| Erasure (art. 17) | « Tout oublier » in the Memory window forgets the memory and the learned preferences (points and skills already earned stay). If `memoire.json` or `journal.json` is locked (it cannot be decrypted with the key at hand), the Sage says so: nothing is erased from that file on disk until it is opened again with the right key. Complete erasure is manual: delete the data folders (`data/`, `~/Library/Application Support/Grand Sage/`) and the backup repository on GitHub. |
| Rectification (art. 16) | the name is editable; memory items can be forgotten one by one. |
| Restriction and objection (art. 18, 21) | turn off heartbeats per project; pause observation; uninstall the extension; disconnect an agent or pause all agents (ring menu « Agents »); turn file watching off per project. |
| Withdraw consent (art. 7) | per-project consent for heartbeats, withdrawable at any time (command « allow or refuse observation of this project »). |

These rights matter mostly where someone else is the controller. On your own Mac you already control your files.

## 5. Security measures

- Encryption at rest of the seven files listed in section 2. The 32-byte data key is held in the macOS Keychain (item « Grand Sage — données »). A copy wrapped by a recovery phrase (scrypt, AES-256-GCM) sits in `cle-secours.json` in the app's user data folder; the phrase is shown once, at first start, and the Sage itself never stores or logs it (see « Known limits » for the clipboard). If `cle-secours.json` disappears, or a phrase was never confirmed (« J'ai noté la phrase »), a NEW phrase is created and shown; the old one no longer works, and the dialog says so.
- Lost Keychain item (new Mac, reinstall), or a Keychain holding a key that opens none of the data present (data copied from another Mac): the Sage asks for the recovery phrase in a dedicated window (5 tries, then a 30 s wait), puts the right key back into the Keychain and restarts. Closing that window quits without touching any data. A Keychain key that does not open the data is never wrapped into `cle-secours.json`. The Sage never creates a new key while encrypted files exist, including the copies set aside (`*.corrompu-*`, `avant-restauration-*/`).
- Encrypted backups (AES-256-GCM, key in the Keychain); GitHub only sees an unreadable file; a wrong key or a modified file is rejected on read.
- Strict IPC checks: payloads validated (type, length, control characters removed).
- Sensitive-file filters: git-ignored files (`git check-ignore`, run without a shell, 800 ms at most; when git cannot answer, the file is excluded too), secrets and protected files are excluded from beats, from agent hooks and from file watching alike.
- Beats carry names only (project, relative path, language, dependencies), never file contents.
- The token file is mode 0600 and the port listens only on `127.0.0.1`.

### Known limits

- An agent hook can be removed or changed by hand, or by the agent itself; the Sage only knows what reaches it.
- File watching does not know who wrote a file; the 60-second rule is an approximation.
- An agent’s time approximates working time: only gaps strictly less than 15 minutes are credited to the beat opening the interval, counted once even when you and an agent work at the same moment.
- Agent hooks apply to every project the agent works in: consent is per agent, not per project (the VS Code extension’s per-project consent is not visible to the app).

- Clear-text copies older than encryption: files set aside (`*.corrompu-*`) and `data/avant-restauration-*/` folders made by an earlier version stay in clear text; delete them by hand when you no longer need them. The same goes for Time Machine snapshots (or any other backup of `data/`) taken before the migration.
- Clipboard: the « Copier » button of the recovery phrase dialog puts the phrase on the clipboard; the Sage clears it after 2 minutes, but a clipboard history manager may keep a copy.
- Key on a command line: to store the key in the Keychain, the Sage runs the macOS `security` tool with the key as an argument. For the few milliseconds of that call (key creation or recovery), a program run by the same user can see it in the process list (`ps`). This is outside the threat model (such a program can reach the Keychain anyway), but it is noted here.

## 6. Legal notes

This is not legal advice. These are plain-language pointers.

- Personal use: the GDPR household exemption (art. 2(2)(c)) generally applies to purely personal or household use.
- If you deploy it for other people or an organisation, you may become a controller (art. 4, 24), with a record of processing (art. 30), security measures (art. 32) and, for systematic monitoring of employees, a DPIA (art. 35).
- VS Code extensions that observe activity: do not use them to monitor employees without a legal basis, prior information and, depending on the country, consultation of staff representatives.
- Other regimes (UK GDPR, CCPA/CPRA, LGPD, PIPEDA, APPI) are broadly aligned on notice, access and deletion; details vary.
- Voice cloning: use only voices you have the right to use (personality and image rights, the person's consent). If synthetic audio is published, article 50 of the EU AI Act requires disclosing it.
- Children: the Sage is not designed for children, and there is no account or age check.

## 7. Reporting a problem

Use the repository's issue tracker. Do not post personal data, tokens or backup contents there. There is no personal contact e-mail.
