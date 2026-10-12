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

## Règles d'animation

Une animation nouvelle ou modifiée garde le même rendu et respecte ces limites (vérifiées par `app/ui/tests/animationRules.test.ts`, toujours actif) :

- Pas de timing `steps(1)` / `step-end`, et pas d'animation infinie avec une période sous 333 ms.
- Préférer les séquences de `app/ui/motion.ts` à `animation-delay` ; les délais hérités sont listés dans le test avec une raison, et chaque lot qui en retire un supprime son entrée.
- Au plus 3 changements forts par seconde sur toute zone de 25 % de l'écran, et aucune zone de 25 % au-dessus de 0,8 de luminance. Le mesureur de flashs (`app/e2e/flash/`, optionnel) le mesure dans un navigateur sans fenêtre : `RUN_FLASH=1 npx vitest run e2e/flashMeter.test.ts` depuis `app/`.

## Textes et langues

Tout texte affiché ou prononcé va dans les dictionnaires de langue (`app/core/locales/`, français et anglais) ; ne l'écris pas en dur dans le code.

## Ne jamais commiter

- Le dossier `data/` ou toute donnée personnelle
- Des clés d'API, des jetons ou des phrases de secours
- Des voix ou des modèles : ils ne sont pas fournis avec le dépôt
