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

## Animation rules

A new or changed animation must keep the look and respect these limits (checked by `app/ui/tests/animationRules.test.ts`, always on):

- No `steps(1)` / `step-end` timing, and no infinite animation with a period under 333 ms.
- Prefer sequences in `app/ui/motion.ts` to `animation-delay`; the legacy delays are listed in the test with a reason, and each lot that removes one deletes its entry.
- At most 3 strong changes per second on any 25 % zone of the screen, and no 25 % zone above luminance 0.8. The flash meter (`app/e2e/flash/`, opt-in) measures it in a headless browser: `RUN_FLASH=1 npx vitest run e2e/flashMeter.test.ts` from `app/`.

## Texts and languages

Every displayed or spoken text goes into the language dictionaries (`app/core/locales/`, French and English); do not hard-code it.

## Never commit

- The `data/` folder or any personal data
- API keys, tokens, or recovery phrases
- Voices or models: they are not shipped with the repository
