# `codex exec --json` output (codex-cli 0.166, recorded 2026-11-01)

Fixtures: `codex-exec.jsonl` (plain run), `codex-exec-summary.jsonl` (run with `--output-schema`).
Command: `codex exec --json --skip-git-repo-check -s read-only --ephemeral -C /tmp/work [--output-schema schema.json] "<prompt>" < /dev/null`.
Since 2026-11-02 the Sage replaces `-s read-only` with a per-task permission profile (`codexProfile.ts`). The JSONL events are the same (checked with codex-cli 0.166.0).
stdout is strict JSONL (one object per line). stderr only carried `Reading additional input from stdin...` (stdin was /dev/null). Paths, user name and thread ids in the fixtures are neutralised.

## Event types seen (field `type`)

| type | fields | notes |
|---|---|---|
| `thread.started` | `thread_id` | first line; session start (map to BrainEvent `session`) |
| `turn.started` | none | |
| `item.started` | `item` | only for `command_execution` (`status: "in_progress"`, `exit_code: null`, empty `aggregated_output`) |
| `item.completed` | `item` | see item types below |
| `turn.completed` | `usage` `{input_tokens, cached_input_tokens, cache_write_input_tokens, output_tokens, reasoning_output_tokens}` | last line of a success; no result text here |
| `turn.failed` | `error.message` | terminal failure (see Errors) |
| `error` | `message` | top-level error, precedes `turn.failed` |

Item types (`item.type`, every item has `id` like `item_N`):
- `agent_message`: `text`. Both intermediate commentary ("Je vais lister...") and the final answer are `agent_message`.
- `command_execution`: `command` (wrapped as `/bin/zsh -lc '<cmd>'`), `aggregated_output`, `exit_code`, `status` (`in_progress` | `completed` | `failed`). A command with a non-zero exit is `status: "failed"` and does NOT end the turn (`rg --files` exit 1 on an empty dir, then the agent ran `ls -la`).
- `error`: `message`. A non-fatal warning inside the stream, e.g. the first item of both runs: "Configured service tier `priority` is not advertised as supported for model `gpt-6-luna` and will be omitted from requests." The parser must NOT treat `item.completed` with `item.type == "error"` as a terminal failure.

## Final message

There is no dedicated result event. The final answer is the LAST `item.completed` whose `item.type` is `agent_message` (its `text`), followed by `turn.completed`. Process exit code 0.

## `--output-schema`

Works: the last `agent_message.text` is a JSON string (not an object), e.g.
`{"status":"success","jp":"...","fr":"...","chips":[],"apprentissages":{"faits":[],"projet":null,"lecon":null}}`. It needs `JSON.parse` of `text`. It was produced in one turn with no retry.

Gotcha: Codex (OpenAI strict structured output) validates the schema server-side. The app's `SUMMARY_SCHEMA` is rejected as is because `notions: {}` is in `properties` but not in `required` (and it is an empty schema). Rejection, exit code 1:

```
{"type":"error","message":"{\"type\":\"error\",\"error\":{\"message\":\"Invalid schema for response_format 'codex_output_schema': 'schema.required' is required to include every key in properties. Missing 'notions'.\",\"type\":\"invalid_request_error\",\"param\":\"text.format.schema\",\"code\":\"invalid_json_schema\"},\"status\":400}"}
{"type":"turn.failed","error":{"message":"<same JSON string>"}}
```

The recorded success used SUMMARY_SCHEMA minus `notions`. Task 4 must drop `notions` (or make it required and typed) for Codex, and ask for learning-mode notions another way. Note `error.message` is itself a JSON string.

## Errors

- Invalid `-C` directory (`-C /nonexistent-dir-xyz`): nothing on stdout, stderr `Error: No such file or directory (os error 2)`, exit code 1. No model call.
- API-level failure (schema rejected above): stdout `error` then `turn.failed`, exit code 1.
- Usage-limit state was not reproduced (not triggered on purpose); expect `error`/`turn.failed` with a message, exit code 1. Not verified.
- Rule for the mapper: terminal event = `turn.completed` (done) or `turn.failed` (failed); a non-zero exit with no terminal event, or a malformed line, is `failed`; a killed process is `stopped`.

## Login status

- `codex login status`: prints `Logged in using ChatGPT` on STDERR (stdout is empty), exit code 0. Not-logged-in case not tested; assume a non-zero exit.
- `claude auth status` (stdout JSON, exit 0). Keys only: `loggedIn` (bool), `authMethod` ("claude.ai"), `apiProvider` ("firstParty"), `analyticsDisabled`, `projectsDirectory`, `configDirectory`, `email`, `orgId`, `orgName`, `subscriptionType`. Contains account identifiers and local paths: never log it, only read `loggedIn`.
