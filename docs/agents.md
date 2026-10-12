# Connecting an AI agent to the Grand Sage

The Sage counts coding time from beats. AI agents send theirs through `grand-sage-beat`, a command shipped inside the app.

## Claude Code and Codex

Ring menu → « Agents » → « Claude Code » or « Codex ». The Sage shows the exact change to `~/.claude/settings.json` or `~/.codex/hooks.json`, keeps an original copy, when available, in `~/Library/Application Support/Grand Sage/agents-backups/{claude,codex}.grand-sage-backup` (folder 0700, files 0600; never overwrites an existing backup) and writes the file atomically. New Claude Code sessions use the hook; Codex may ask you to approve it the first time.

## Any other agent

After each file it changes, the agent runs:

```sh
echo '{"cwd": "/Users/you/project", "file_path": "src/app.ts"}' | \
  ELECTRON_RUN_AS_NODE=1 "/Applications/Grand Sage.app/Contents/MacOS/Grand Sage" \
  "/Applications/Grand Sage.app/Contents/Resources/app/dist/bin/grand-sage-beat.cjs" --agent my-agent
```

`--agent`: starts with a lowercase letter, then lowercase letters, digits and `-`, 1 to 20 characters, not `vscode`, `cursor`, `vscodium` or `fichiers`. `file_path`: absolute, or relative to `cwd`. The project is the closest folder with `.git` (never your home folder).

## Local API

`POST http://127.0.0.1:<port>/battement`, headers `Host: 127.0.0.1:<port>`, `Authorization: Bearer <jeton>`, `Content-Type: application/json`; no `Origin` or `Sec-Fetch-Site`. `port` and `jeton` are in `~/Library/Application Support/Grand Sage/battements.json` (mode 0600; port 0 means the Sage is off). Body: `{"battements": [ … ]}`, 1 to 50 beats, 64 KiB at most, 1,200 beats per minute.

| Field | Type | Rule |
|---|---|---|
| `time` | integer | milliseconds since 1970, strictly within the last 14 days, at most 2 minutes ahead |
| `project` | string | absolute folder, no protected or secret-looking segment |
| `file` | string | relative to `project`, no `..`, not a protected file |
| `language` | string | language id (`typescript`, `python`…), normalised to lowercase; `[a-z0-9][a-z0-9+#._-]{0,31}` |
| `branch` | string or null | valid git branch; invalid or sensitive values are normalised to null |
| `isWrite` | boolean | a write (true) or a look (false) |
| `editor` | string | the tool, e.g. `my-agent`; `[a-z][a-z0-9-]{0,19}`; agents cannot use the reserved names above |
| `acteur` | optional | `"agent"` for an AI agent; absent or `"humain"` for a person |

```sh
F="$HOME/Library/Application Support/Grand Sage/battements.json"
PORT=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["port"])' "$F")
JETON=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["jeton"])' "$F")
curl -s "http://127.0.0.1:$PORT/battement" -H "Authorization: Bearer $JETON" -H "Content-Type: application/json" \
  -d "{\"battements\":[{\"time\":$(date +%s)000,\"project\":\"$PWD\",\"file\":\"src/app.ts\",\"language\":\"typescript\",\"branch\":null,\"isWrite\":true,\"editor\":\"my-agent\",\"acteur\":\"agent\"}]}"
```

Answer: `{"recus": n, "refuses": m}` (validated beats, rejected beats). A fully rejected batch still costs one unit of the per-minute rate limit. Any other field is refused. Nothing in a beat is ever sent off your Mac.

## Consent, pause and disconnect

Consent is per agent, for all its projects; the VS Code extension's per-project consent is not visible to the app. The ring menu can pause agents (`app.agents.pause`): incoming agent beats and file-watching beats are dropped, but the hooks remain installed. File watching is off by default (`app.agents.surveillance` is empty); opt in separately for each project already known from beats.

« Disconnect » removes only the Sage's marked entries (`--marque grand-sage`). It restores the original only if the current file matches the Sage's fingerprint and this connection's backup is still valid; if the file did not exist before, it can be removed. A restored backup is deleted; otherwise it remains for manual cleanup. Other hooks and later user edits are preserved. A file changed since the displayed diff is refused. Symlinked files, invalid JSON and unsafe or non-ASCII app paths are refused without writing; the menu offers entries to paste manually.

## What the command observes

`grand-sage-beat.cjs` parses the hook JSON for event, tool, paths, project and optional session id. Claude Code uses `PostToolUse` with `Edit|Write|MultiEdit|NotebookEdit` and `Stop`; Codex uses `PostToolUse` with `apply_patch` and `Stop`, in `hooks.json`, not `config.toml`. For Codex, the received patch text is scanned for added, updated and moved-to path headers (at most 10 files); no source file is opened and prompts and tool outputs are not inspected. Patch bodies are not kept or sent. Only beats go to the local API, at most one request per invocation. A session id is hashed for `agents-recents.json`, which keeps the last project, relative path, language and timestamp to close a turn on `Stop` less than 15 minutes later.

The command accepts at most 1 MiB of stdin, has a 2-second exit timer, fails silently with exit 0, emits nothing on stdout or stderr and logs nothing. Synchronous filesystem calls can outlast that timer; installed hooks also have a 5-second timeout. The token is read only from a private regular file checked with `lstat`, never intentionally through a symlink.

File watching sees names, never contents; it filters `.git`, `node_modules`, build folders, protected, secret-looking and order-looking paths. It allows one beat per file per 10 seconds and 30 per minute per project. A hook beat in the same project less than 60 seconds ago attributes a change to that agent, otherwise to you (`editor: "fichiers"`); watcher beats do not extend that window.

Time is counted once across all actors: only gaps strictly less than 15 minutes are credited, to the beat that opens the interval. The Sage's own SDK tasks use `settingSources: []`, so these user hooks do not apply to them.
