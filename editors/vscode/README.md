# Great Sage — heartbeats (VS Code extension)

```sh
npm install && npm run package
code --install-extension grand-sage-battements-0.1.0.vsix
cursor --install-extension grand-sage-battements-0.1.0.vsix
codium --install-extension grand-sage-battements-0.1.0.vsix
```

The extension follows VS Code's display language (English or French) through `package.nls*.json` and `l10n/`.

## Open project (`/projet`)

On startup, when the window regains focus and when the folder changes, the extension sends `POST /projet` with `{ project, editor }`: the path of the open folder and the editor's name, nothing else (no content). This applies to any open project, even without per-project consent, but nothing is sent while globally paused; at most once per 10 s per folder. The Sage uses it to pick your project back up (tasks, `TODO`, commits), read-only and locally. To exclude a project: `rituels.projetsExclus` in `settings.json`. Details: [PRIVACY.md](../../docs/PRIVACY.md).

## Learn mode

The Sage talks to the extension through the authenticated local routes `/apprendre/attente`, `/apprendre/evenement`, `/apprendre/expliquer`, `/apprendre/feuille` and `/apprendre/verifier`. The extension supplies the bounded excerpt from the editor. In the JavaScript/TypeScript context menu, **▶ Explain with the Sage** opens the animated panel; `grandSage.explain` explains the current symbol and `grandSage.explainAt` explains the function under the cursor.

Settings live in `settings.json`, under `apprentissage`: `auto` (default `true`), `niveau` (default `debutant`), `fichiersFeuille` (explicitly allowed patterns, empty by default) and `testsAuto` (projects allowed to run tests without asking again, empty by default). Pause blocks automatic proposals and step checks; explicit explain commands stay available. Allowed tests run in VS Code's visible terminal.

---

# Français

```sh
npm install && npm run package
code --install-extension grand-sage-battements-0.1.0.vsix
cursor --install-extension grand-sage-battements-0.1.0.vsix
codium --install-extension grand-sage-battements-0.1.0.vsix
```

## Projet ouvert (`/projet`)

Au démarrage, au retour du focus de la fenêtre et au changement de dossier, l'extension envoie `POST /projet` avec `{ project, editor }` : le chemin du dossier ouvert et le nom de l'éditeur, rien d'autre (aucun contenu). Cela vaut pour tout projet ouvert, même sans consentement par projet, mais rien n'est envoyé pendant la pause globale ; au plus une fois par 10 s par dossier. Le Sage s'en sert pour reprendre ton projet (tâches, `TODO`, commits), en lecture seule et en local. Pour exclure un projet : `rituels.projetsExclus` dans `settings.json`. Détails : [PRIVACY.md](../../docs/PRIVACY.md).


## Mode apprentissage

Le Sage échange avec l’extension par les routes locales authentifiées `/apprendre/attente`, `/apprendre/evenement`, `/apprendre/expliquer`, `/apprendre/feuille` et `/apprendre/verifier`. L’extension fournit l’extrait borné depuis l’éditeur. Dans le menu contextuel JavaScript/TypeScript, **▶ Expliquer avec le Sage** ouvre le panneau animé ; `grandSage.explain` explique le symbole courant et `grandSage.explainAt` explique la fonction sous le curseur.

Les réglages sont dans `settings.json`, sous `apprentissage` : `auto` (défaut `true`), `niveau` (défaut `debutant`), `fichiersFeuille` (motifs explicitement autorisés, vide par défaut) et `testsAuto` (projets autorisés à lancer les tests sans redemander, vide par défaut). La pause bloque les propositions automatiques et les vérifications d’étape ; les commandes explicites d’explication restent disponibles. Les tests autorisés s’exécutent dans le terminal visible de VS Code.
