**English** · [Français](CONTRIBUTING.fr.md)

# Contributing

## Setup

```
cd app
npm ci
npm run typecheck
npx vitest run
```

The voice service tests run with `pytest voice/tests` (integration tests are excluded by default). See [README.md](README.md) for the project layout and how to run the app.

## Commits

Use `<type>(<scope>): <description>`.

- Types: `feat`, `fix`, `refactor`, `test`, `docs`, `ci`
- Scopes: `voice`, `brain`, `orchestrator`, `ui`, `skills`, `memory`, `heartbeat`, `extension`, `electron`, `security`
- Description: English, imperative, no final period
- One logical change per commit

## Tests

Every behavior change comes with tests, and `npm run typecheck` and `npx vitest run` must pass. End-to-end tests are opt-in (`RUN_E2E`) and are not run in CI.

## Texts and languages

Every displayed or spoken text goes into the language dictionaries (`app/core/locales/`, French and English); do not hard-code it.

## Never commit

- The `data/` folder or any personal data
- API keys, tokens, or recovery phrases
- Voices or models: they are not shipped with the repository
