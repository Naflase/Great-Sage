[English](CONTRIBUTING.md) · **Français**

# Contribuer

## Mise en place

```
cd app
npm ci
npm run typecheck
npx vitest run
```

Les tests du service voix se lancent avec `pytest voice/tests` (les tests d'intégration sont exclus par défaut). Voir [README.fr.md](README.fr.md) pour l'organisation du projet et le lancement de l'application.

## Commits

Utilise `<type>(<scope>): <description>`.

- Types : `feat`, `fix`, `refactor`, `test`, `docs`, `ci`
- Scopes : `voice`, `brain`, `orchestrator`, `ui`, `skills`, `memory`, `heartbeat`, `extension`, `electron`, `security`
- Description : en anglais, à l'impératif, sans point final
- Un changement logique par commit

## Tests

Chaque changement de comportement vient avec ses tests, et `npm run typecheck` et `npx vitest run` doivent passer. Les tests de bout en bout sont optionnels (`RUN_E2E`) et ne tournent pas en CI.

## Textes et langues

Tout texte affiché ou prononcé va dans les dictionnaires de langue (`app/core/locales/`, français et anglais) ; ne l'écris pas en dur dans le code.

## Ne jamais commiter

- Le dossier `data/` ou toute donnée personnelle
- Des clés d'API, des jetons ou des phrases de secours
- Des voix ou des modèles : ils ne sont pas fournis avec le dépôt
