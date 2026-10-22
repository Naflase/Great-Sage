```sh
npm install && npm run package
code --install-extension grand-sage-battements-0.1.0.vsix
cursor --install-extension grand-sage-battements-0.1.0.vsix
codium --install-extension grand-sage-battements-0.1.0.vsix
```

## Projet ouvert (`/projet`)

Au démarrage, au retour du focus de la fenêtre et au changement de dossier, l'extension envoie `POST /projet` avec `{ project, editor }` : le chemin du dossier ouvert et le nom de l'éditeur, rien d'autre (aucun contenu). Cela vaut pour tout projet ouvert, même sans consentement par projet, mais rien n'est envoyé pendant la pause globale ; au plus une fois par 10 s par dossier. Le Sage s'en sert pour reprendre ton projet (tâches, `TODO`, commits), en lecture seule et en local. Pour exclure un projet : `rituels.projetsExclus` dans `settings.json`. Détails : [PRIVACY.md](../../docs/PRIVACY.md).
