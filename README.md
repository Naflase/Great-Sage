**English** · [Français](README.fr.md)

# Grand Sage

Grand Sage is a voice assistant for macOS that drives Claude Code. It listens for the wake word "Great Sage" ("Grand Sage" in French; both are always accepted), carries out the request, answers with a voice and an animated screen, gains skills as you work and keeps a learned memory of your habits. A VS Code extension sends it work-time beats, and clicking the orb lets you type a request instead of speaking it.

It is an unofficial fan project, not affiliated with the work that inspires the character.

This repository contains no voice. Everyone must supply their own: follow section 4.

> **Project status.** Early, personal project, French-first. The interface is available in French and American English (the character is called "Great Sage" in English, "Grand Sage" in French); the spoken voice stays Japanese. See "Interface language" in section 5.
>
> **Third-party content.** The repository ships no voice, no model and no third-party audio: you supply your own and must respect each tool's terms. Unofficial fan project, not affiliated with the work that inspires the character.

## 1. Requirements

- macOS on Apple Silicon (the runtime uses `mlx-whisper` and the `mps` GPU).
- A recent Node.js (the project was developed with Node 25) and npm.
- Python 3.10: this is the version of `runtime/rvc-venv` (Python 3.10.19, created with `uv`).
- `ffmpeg` in the PATH (voice effect, Kyoko fallback).
- Claude Code installed and signed in to your account (the brain uses the Claude Agent SDK with your login).
- Microphone permission for the app (macOS asks on first launch).
- Optional: Visual Studio Code (or Cursor, VSCodium) for the beats.

## 2. Installing the app

All commands start from the repository root.

```sh
cd app
npm ci
npm test            # quick check, optional
```

Run the app from source (builds, then opens Electron):

```sh
npm run app
```

Demo variant without a real voice or brain:

```sh
npm run app:fake
```

Install "Grand Sage.app" in `/Applications`:

```sh
npm run package
```

The package contains only the interface and the brain. The voice runtime, `settings.json` and `data/` stay in the project folder.

## 3. Other scripts

`npm run build`, `npm run typecheck`, `npm run brain` (command-line brain).

## 4. The voice, step by step

### 4.a The three voice layers

The Sage speaks Japanese. Three layers exist, tried in this order:

1. VOICEVOX + RVC: the base VOICEVOX voice is converted with your RVC model. Reply `voicevox+rvc`.
2. VOICEVOX alone: if no RVC model is present, if `use_rvc` is `false`, or if the conversion fails. Reply `voicevox`.
3. Kyoko: the built-in Japanese macOS voice (`say -v Kyoko`), used only if VOICEVOX is unavailable. Reply `kyoko`.

The service also tries to restart the VOICEVOX engine once before falling back to Kyoko.

### 4.b Installing the VOICEVOX engine and choosing the voice

The code looks for the engine here: `runtime/voicevox_engine/run` (`voicevox_engine` in `voice/config.py`). It starts it itself on `http://127.0.0.1:50021`. Development used VOICEVOX engine 0.25.2.

1. Download the VOICEVOX engine for macOS (releases page of the official `VOICEVOX/voicevox_engine` repository). Exact archive name: to be verified.
2. Unpack it so that the executable is `runtime/voicevox_engine/run`, next to `engine_internal/`, `model/` and `resources/`.
3. If macOS blocks the binary (unverified developer), allow it in System Settings > Privacy & Security. Unblocking command: to be verified.
4. Choose your speaker in `settings.json`, key `voice_service.voice.speaker`. It is the identifier of a VOICEVOX speaker (integer). The original value is `30`. Everyone picks their own; the list of identifiers is provided by the engine (`GET http://127.0.0.1:50021/speakers` while it is running).
5. Neighbouring settings in the same block: `speed`, `intonation`, `pitch`, `effect` ("inner voice" effect, `1` by default), `use_rvc`.
6. The "world voice" (announcements) uses another speaker, `voice_service.world_speaker` (14 by default), without RVC conversion.

Credit: VOICEVOX voices require displaying "VOICEVOX:<speaker name>". The menu bar menu does this. Read the terms of use of the voice you choose.

### 4.c Providing an RVC model (optional)

1. Obtain an RVC v2 model that you have the right to use.
2. Put a `.pth` file and, preferably, an `.index` file in `voices/rvc/`.
3. One model at a time: the first `.pth` file in alphabetical order is loaded, with the first `.index`.
4. Keep `use_rvc` set to `true` in `settings.json`. The model is reloaded automatically when the files change.
5. On first use, `rvc-python` downloads its base models (`hubert_base.pt`, `rmvpe.pt`, `rmvpe.onnx`) from Hugging Face. A connection is therefore needed once.

Legal reminder: only use a model you have the right to use. Never reproduce the voice of a real person without their consent. The `.pth` and `.index` files are ignored by git and must not be published.

### 4.d Checking which voice is active

The service reply contains the `voice` field:

- `voicevox+rvc`: full voice.
- `voicevox`: base voice, no conversion.
- `kyoko`: macOS fallback, VOICEVOX is unavailable.

The `warnings` array explains each fallback (for example "rvc: aucun modèle dans voices/rvc" (rvc: no model in voices/rvc)). The menu bar menu (Sage icon) contains Debug > Log voix (voice log) to follow what is heard and said.

### 4.e Listening: Whisper and language

In `settings.json`, block `voice_service.listen`:

- `model`: MLX Whisper model, `mlx-community/whisper-large-v3-turbo` by default. It is downloaded from Hugging Face on first use (to be verified: exact cache folder).
- `language`: the language Whisper listens in, `fr` by default. The app changes it live to follow the interface language, so you normally do not set it by hand.
- `silence_ms`: silence that ends a sentence (700).
- `threshold`: voice detection threshold (0.5).
- `wake_variants`: list of mishearings of "Grand Sage" / "Great Sage" to accept (optional).

### 4.f Testing the voice and troubleshooting

Create the Python environment (to be verified: the creation command is not in the repository, only the dependency installation):

```sh
uv venv --python 3.10 runtime/rvc-venv
VIRTUAL_ENV=$PWD/runtime/rvc-venv uv pip install -r voice/requirements.txt
```

Test a sentence (prints the JSON then plays it with `afplay`):

```sh
runtime/rvc-venv/bin/python -m voice --say "告。成功しました。"
```

Run the service alone:

```sh
runtime/rvc-venv/bin/python -m voice             # microphone + voice
runtime/rvc-venv/bin/python -m voice --no-listen # voice only
```

Troubleshooting:

1. Nothing is heard: run `--say`; read `voice` and `warnings` in the output; check the output volume.
2. `voice` is `kyoko`: the engine is missing or does not start. Check that `runtime/voicevox_engine/run` exists and is executable.
3. `voice` is `voicevox` while you expect RVC: check that a `.pth` is in `voices/rvc/`, that `use_rvc` is `true`, and read `warnings`.
4. The Sage does not hear you: allow the microphone for the app (System Settings > Privacy > Microphone). The service writes "micro indisponible" (microphone unavailable) on stderr; the keyboard shortcut remains usable.
5. Crash when loading RVC: the project sets `KMP_DUPLICATE_LIB_OK=TRUE` and `OMP_NUM_THREADS=1`; do not remove them.
6. Another interpreter: the `app.python` key in `settings.json` gives the Python used by the app (`runtime/rvc-venv/bin/python`).

## 5. First launch and basic commands

1. Launch the app (`npm run app` or "Grand Sage.app"). An icon appears in the menu bar.
2. Allow the microphone when macOS asks.
3. Say "Grand Sage" then your request, or "Grand Sage" alone then the request. The shortcut `Ctrl/Cmd+Shift+Space` (`app.hotkey`) also wakes the Sage without speaking.
4. To type: click the orb, write the request, confirm.
5. Confirmations: answer "oui" (yes), "non" (no), or "oui pour tout" (yes to everything; accepts the rest of the task).
6. Stop: say "Grand Sage, stop" (or "arrête" (stop), "halte" (halt)), or press Esc during a task.
7. Menu: "Grand Sage, menu", then "croissance" (growth), "confirmations", "mémoire" (memory), "amélioration" (improvement), "recharge" (reload) or "mets à jour" (update).
8. Named shortcuts: `app.raccourcis` in `settings.json` (name to `https://…` or `app:<Name>`).
9. Confirmation mode: Always ask, Only risky actions, Automatic; chosen in the menu bar menu.
10. Trust page: « Great Sage, menu », then « trust » (see « Trust and routines » below).

### Trust and routines

- **Trust page.** Three switches: free web search, page reading without confirmation, and subagents. Each is off by default, appears only once you own its skill, and can be turned on or off from the menu or by voice, for example « enable free search » or « disable free search ». Dangerous commands, sensitive files, paths outside the project and the app's private files are always asked or refused, whatever the switches. Page reading skips the question only for an https page of a public host (never http, localhost, an IP address, a one-word name or a local-network name such as .local or .lan). An Agent call with any parameter beyond the usual ones (isolation included) is still asked, and subagents run in the foreground, inside their task. The switches apply to Claude only: Codex and the self-improvement tasks ignore them.
- **Scheduled routines** (skill « Maître du temps »). Dictate for example « schedule every Monday at 9am, open my mail », say « list my routines » to hear them, or say « delete the routine 2 » (its number or its command). Each routine is reformulated and confirmed before it is saved. Routines are stored encrypted in `rituels.json` and run in Analysis mode by default; you can allow one to edit (« the routine X may edit »), but the Sage still asks you at every run. A missed slot is not caught up, and routines follow the video and mute rules.
- **Observed sites** (skill « Guide suprême »). To suggest shortcuts, the Sage counts the sites you open: the hostname only, https only, kept 14 days, on your Mac, for at most 200 hosts. Nothing is collected unless the skill is owned.
- **After a task**, depending on the skills owned: an offer for the next step, a « Step k/n » line, a self review (« To check: … »), shorter replies when you are in a hurry, and another approach proposed after a refusal.
- **Improvement proposals.** The Sage can propose a line for the improvements backlog (`docs/ameliorations.md`) and chain up to 5 improvements, each one validated in the Improvement window before it runs.

### Interface language

- Two languages: French and American English. The setting is `app.language` in `settings.json`: `auto` (default: follows the system language, English if the system is English, French otherwise), `fr` or `en`.
- You can choose at first launch, and change it later in the menu (say "Great Sage, menu", then "language"; the page offers automatic, French and English). The choice applies live, including the listening language of Whisper.
- The character is named "Great Sage" in English and "Grand Sage" in French. The wake word accepts both in either language.
- Voice commands (yes / no, stop, menu entries and so on) are understood in French and in English, whichever language is shown, so a wrong choice can always be undone by voice.
- The prompts sent to Claude follow the interface language.
- The Sage's spoken voice stays Japanese in both languages; the subtitles and the interface are translated.

### League of Legends coach (optional)

Riot Games' legal notice for products that use its games and its API:

> Grand Sage isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.

- **Turn it on:** from the Sage's menu ("Great Sage, menu" ▸ League coach ▸ On), from the menu bar menu (◇ ▸ League coach ▸ On), or by saying "Great Sage, turn on the coach" ("turn off the coach" to stop it). Both menus show the same switches: on, each function, and personal use, which still asks the warning first. League must run in borderless or windowed mode.
- **What it says:** the objectives that weigh most, facts about the lane opponent, item choices, and checks at 10 and 20 minutes.
- **Before the game:** during champion select and at the loading screen, the coach reads the League client on your Mac. It never reads the game's memory or the screen. It shows a small card and says one short phrase at each moment, only while the card is in view: hidden by "hide" or behind another app, it says nothing. In champion select the card holds the pre-game plan: its rows (the matchup, the starting items, when the champion is strong or weak, a farming goal, the rune choices) come from the match table described below; a champion trade at the end of the select is followed. At the loading screen it adds the first percentage (see below) and, with a Riot key, the players' profiles. The card leaves when the game clock runs, or after four minutes at the loading screen if the in-game coach has not started by then.
- **Rune import:** while the card offers a rune page, say "Great Sage, yes" (or "yes" while the Sage is already listening), or type "yes" in the Sage's own input field. "import the runes" works the same way. In French the answers are « oui », « ouais » and « importe les runes ». The Sage writes the offered page into the one page it owns, named « Grand Sage ». It never writes to another page and never deletes one. With a full rune book it writes nothing and says so. The switch is "Rune import" in the menu bar menu (◇ ▸ League coach) and in the Sage's menu.
- **Player profiles (loading screen):** they need your own Riot development key. Copy the key (it starts with `RGAPI-`), then choose ◇ ▸ League coach ▸ Riot key ▸ Paste from the clipboard (offered while "Player profiles" is in the menu). Once saved, the key is cleared from the clipboard if the clipboard still holds it. The key is kept in the macOS Keychain and sent only to Riot's servers. **A development key expires every 24 hours:** the profiles stop the next day, until you paste a new key. "Delete the key" removes it. Turning the coach or "Player profiles" off at the loading screen stops the calls to Riot at once, and the profiles keep to ten calls every ten seconds, the limit Riot's API terms set for a development key. A profile shows the player's solo-queue tier and division, their solo-queue win rate with its game count, and their three highest-mastery champions. Players are named by their champion only.
- **First percentage:** the first percentage at the loading screen belongs to the « Live win percentage » switch of the personal-use level. It needs a trained model: the placeholder weights shipped today are refused by the installed app, so it shows none.
- **Match plan:** the plan's rows come from a table the maintainer builds from public ranked games, with `npm run coach:matches` then `npm run coach:builds`. The table shipped today is empty: champion select shows no plan, offers no rune page and says nothing yet; its card can only show the points to work on of the champion you picked (see "After the game"), without a phrase. A plan needs at least one row from the table; the opponent's name alone shows no card. Nothing is invented.
- **After the game:** with « Post-game report » on (it is with the coach), a game of at least five minutes ends with a short report in a small window above the client, which never takes a click or the focus. It holds the points to work on (deaths, farming, vision, kill participation: one to three, from fixed rules, no AI), your farming against the plan's target, the plan's items against the minute you were seen with them, and your vision score, kill participation and, from the client's end-of-game screen, your share of the team's damage. With the trained win-percentage model (not shipped yet) it also draws the win-percentage curve with its tipping points, up to three; a curve with no tipping point is not drawn. The Sage only says its Japanese signal; the content is on screen. Say "Great Sage, hide" to hide it ("show" to bring it back): said while only the report is up, "hide" hides that report alone, and the next champion select and game show as usual. It goes at the next champion select, at the start of a game, when the client goes back to the lobby or closes, or after five minutes. The points to work on are kept per champion (see [docs/PRIVACY.md](docs/PRIVACY.md)) and come back on the champion-select card when you pick the same champion; a card that holds them but no plan shows without a phrase. A kind of point a game could not judge (farming without a target or as support, early deaths not seen, vision in a game under 15 minutes, kill participation under ten team kills) keeps the champion's point of that kind from before. No report for a game quit early, lost from view or under five minutes. The switch is "Post-game report" in both menus.
- **Not checked yet:** nothing has been checked on a real League client or against Riot's live web answers. The client and web facts come from public documentation and are marked "to confirm" in the code.
- **Win percentage (personal use):** the personal-use level (off by default, warning first) adds a chip under the game clock with the live win percentage, and these messages: « 62% ▲ 6 · Baron taken », « Death #3 · 62 → 55% », « 5 vs 3 for 28 s ». There are two switches, listed only while personal use is on: « Live win percentage » (the chip and the two percentage messages) and « Numbers advantage » (the numbers-advantage message). A percentage move caused by your own death is said once, by the death line. The cause named after a percentage move always goes the same way as the move, and a move that could not be said in time is not said later. The percentage is not in the app yet: the model's weights are still placeholders until the maintainer trains it, so the chip and the two percentage messages do not appear. The numbers-advantage message (« 5 vs 3 for 28 s ») works now. The model is computed on your Mac and is trained outside the app on public ranked games; see [docs/PRIVACY.md](docs/PRIVACY.md), section 2. Maintainers retrain with `npm run coach:matches`, then `npm run coach:train`, with a developer key in the `RIOT_API_KEY` environment variable, never in a file.
- **Hide and show:** during a game, in champion select or at the loading screen while the card is up, and while a post-game report is open (shown or hidden), say "Great Sage, hide" or "Great Sage, show" (in French « Grand Sage, cache » / « Grand Sage, montre »). Hidden, the coach shows and says nothing, from one game to the next, until "show". Said while only the post-game report is up, "hide" hides that report alone (see "After the game"). At other times these words are not caught and go to the Sage as an ordinary request.
- **Position:** the coach's position can be moved.
- **Terminal commands:** `npm run coach:record` records a game, `npm run coach:record-lcu` records the League client's answers, and `npm run coach:anonymise` and `npm run coach:anonymise-lcu` anonymise the recordings. Details: [docs/PRIVACY.md](docs/PRIVACY.md), section 2.
- **Rule of conduct:** the coach does what the other League helpers do. As soon as Riot forbids a function, the Sage drops it.

## 6. VS Code extension (beats)

The extension sends the Sage work-time beats, used for growth and language skills.

1. With the app running, build the package:

```sh
cd editors/vscode
npm install && npm run package
```

2. Install it:

```sh
code --install-extension grand-sage-battements-0.1.0.vsix
```

(`cursor` and `codium` work the same way.)

3. On the first file of a project, the extension asks "Autoriser Grand Sage à observer ce projet ?" (Allow Grand Sage to observe this project?). Without "Oui" (Yes), nothing is sent. The choice can be changed with the command "Grand Sage : autoriser ou refuser l'observation de ce projet" (allow or deny observation of this project).
4. "Grand Sage : pause / reprise de l'observation" (pause / resume observation) stops everything.
5. "Grand Sage : lecture des dépendances de ce projet" (reading this project's dependencies) is a separate, per-project option.

What is sent (to `127.0.0.1` only, with a local token): per beat, the time, the project, the relative file path, the language, the git branch, whether it was a write, and the editor. And, if you enable the option, the names of dependencies (`package.json`, `pyproject.toml`, `requirements.txt`, `Cargo.toml`, `go.mod`). Never the contents of files. Files ignored by git, secrets or protected files are excluded.

**AI agents.** Claude Code and Codex can count their work too: ring menu → « Agents » (Claude Code hooks go to `~/.claude/settings.json`, Codex hooks to `~/.codex/hooks.json`). Other agents: see [docs/agents.md](docs/agents.md). Their time is shown as « incl. agents » in the Code tab of Croissance. Git-ignored files send nothing. Pausing the agents sends and records nothing. Disconnecting an agent also stops its beats from being received, even from a session that was already running. A copy of the file is kept in `~/Library/Application Support/Grand Sage/agents-backups/` when the Sage can make one; an existing copy is replaced only when the Sage recorded it itself and it is intact, never from a file that already holds the Sage's hooks.

## 7. Privacy and security

1. Memory, growth, journal and work time stay local, in `data/` (ignored by git).
2. The Sage's only outgoing traffic is your requests to Claude, through your Claude Code login.
3. The voice service listens only on `127.0.0.1:8765`, and beats arrive on a local port protected by a token (file in mode 0600).
4. One-off downloads: Whisper and base RVC models from Hugging Face, on first use.
5. Backup: disabled until you configure it. If you enable it, `data/*.json` is sent encrypted (AES-256-GCM, key in the macOS Keychain) to a private GitHub repository that you provide.
6. Confirmation mode: see 5.9; the Sage asks before acting according to this setting.
7. Never publish your `data/`, your `.pth`/`.index` models or your backup.

Full details (data inventory, retention, GDPR rights): [docs/PRIVACY.md](docs/PRIVACY.md).

## 8. Development

```sh
cd app && npm test && npm run typecheck           # TypeScript (vitest)
runtime/rvc-venv/bin/python -m pytest             # voice service, mocked components
KMP_DUPLICATE_LIB_OK=TRUE OMP_NUM_THREADS=1 \
  runtime/rvc-venv/bin/python -m pytest -m integration   # real VOICEVOX / RVC / Whisper
cd editors/vscode && npm test
```

Plans and specifications are in `docs/` (`docs/superpowers/plans/`, `docs/ameliorations.md`). The service protocol is detailed in `voice/README.md`.

graphify is an optional code-navigation tool (`graphify-out/`): it is not needed to use or build the project.

The prototypes in `prototypes/sage-screens/` ship no audio: `npm run dev`, `check` and `render` generate it first from your own voice setup (`gen_voice.py`; layers that are not available are skipped with a message).

## 9. License & disclaimer

**MIT** — see [LICENSE](LICENSE). The MIT license covers this project's original source code only; it grants no rights to any third-party trademark, artwork, voice, model or data.

Grand Sage is an **unofficial, non-commercial fan project**. It is **not affiliated with, endorsed, sponsored, or approved by** the owners of the work that inspires the character.

- **The repository ships no voice, no voice model and no third-party audio.** Each user supplies their own (see section 4) and must respect the terms of the tools and voices they choose.
- Any reference to a third-party work is made solely to describe the character and the idea of the project.
- If you are a rights holder with a concern about this project, please open an issue and it will be handled promptly.

*Provided "as is", without warranty of any kind. This notice is not legal advice.*
