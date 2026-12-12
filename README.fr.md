[English](README.md) · **Français**

# Grand Sage

Grand Sage (« Great Sage » en anglais) est un assistant vocal pour macOS. Dis « Grand Sage », puis ta demande. Il confie le travail à Claude Code ou à Codex, puis répond avec une voix japonaise, des sous-titres et un orbe animé. C'est un projet de fan non officiel, sans lien avec l'œuvre qui inspire le personnage.

Ce qu'il fait :

- Il se réveille à son nom (« Grand Sage » ou « Great Sage »), ou prend une demande tapée quand tu cliques sur l'orbe.
- Il exécute ta demande avec Claude Code (par défaut) ou Codex, et te demande avant d'agir (tu choisis à quelle fréquence).
- Il parle avec une voix que tu fournis toi-même : ce dépôt ne contient **aucune voix**.
- Il gagne des compétences au fil du travail et garde une mémoire locale et chiffrée de tes habitudes.
- Il compte ton temps de code grâce à une extension VS Code facultative.
- Il propose un coach League of Legends facultatif, désactivé par défaut.

> **État du projet.** Projet personnel à un stade précoce, conçu d'abord en français. L'interface existe en français et en anglais américain ; la voix parlée reste japonaise. Un fournisseur d'IA locale arrive bientôt ; aujourd'hui, tu choisis Claude ou Codex.

## Prérequis

- macOS sur Apple Silicon.
- Node.js et npm (développé avec Node 25).
- Python 3.10 avec `uv`, et `ffmpeg` dans le PATH.
- Claude Code installé et connecté, ou la CLI Codex d'OpenAI connectée.
- Un moteur VOICEVOX que tu télécharges toi-même. Un modèle de voix RVC est facultatif.

## Démarrage rapide

Toutes les commandes partent de la racine du dépôt.

```sh
cd app && npm ci && cd ..
uv venv --python 3.10 runtime/rvc-venv      # à vérifier : pas scripté dans le dépôt
VIRTUAL_ENV=$PWD/runtime/rvc-venv uv pip install -r voice/requirements.txt
```

Décompresse le moteur VOICEVOX pour macOS pour que `runtime/voicevox_engine/run` existe. La page [Configurer la voix](https://github.com/Naflase/Great-Sage/wiki/Voice-setup-fr) détaille chaque étape.

Puis lance :

```sh
cd app
npm run app         # compile et lance depuis les sources
npm run app:fake    # démo sans voix ni cerveau réels
npm run package     # installe « Grand Sage.app » dans /Applications
```

Autorise le micro quand macOS le demande. Le premier lancement vérifie ta voix et te laisse choisir le fournisseur.

## Télécharger le .dmg (facultatif)

Au lieu de `npm run package`, tu peux prendre l'app toute faite : télécharge `Great-Sage-<version>-arm64.dmg` depuis la page [Releases](https://github.com/Naflase/Great-Sage/releases) du dépôt (ou construis-la toi-même avec `npm run package:public` dans `app/`), ouvre-la et glisse **Grand Sage** dans **Applications**.

Il te faut quand même :

- **Claude Code** installé et connecté (`claude auth login`), ou **Codex** : l'app ne contient pas Claude Code et utilise celui de ton Mac.
- **Un clone de ce dépôt**, préparé pour la voix comme dans le démarrage rapide ci-dessus. Au premier lancement, l'app te demande ce dossier une fois.

L'app **n'est pas signée** avec un identifiant Apple Developer : macOS bloque la première ouverture. Fais un clic droit sur l'app, puis **Ouvrir**, ou lance :

```sh
xattr -dr com.apple.quarantine "/Applications/Grand Sage.app"
```

Chaque release automatisée est construite depuis un tag `v<version de l'app>`, après réussite de la CI. Elle contient `SHA256SUMS.txt` et une attestation de provenance GitHub Actions ; télécharge le fichier de sommes et le DMG pour les vérifier :

```sh
shasum -a 256 -c SHA256SUMS.txt
gh attestation verify Great-Sage-*.dmg \
  --repo Naflase/Great-Sage \
  --signer-workflow Naflase/Great-Sage/.github/workflows/release.yml
```

L'attestation établit la provenance, mais ne remplace ni la signature Apple Developer ID ni la notarisation.

## Premiers mots

| Dis | Ce qui se passe |
|---|---|
| « Grand Sage », puis ta demande | Le Sage l'exécute. |
| « oui », « non », « oui pour tout » | Répond à une confirmation. |
| « Grand Sage, stop » | Arrête la tâche. Échap marche aussi. |
| « Grand Sage, menu » | Ouvre le menu en anneau : croissance, mémoire, langue, fournisseur… |
| « Grand Sage, utilise Codex » / « utilise Claude » | Change de fournisseur. |

`Ctrl/Cmd+Maj+Espace` réveille le Sage sans parler. Les mots français et anglais marchent tous les deux, quelle que soit la langue de l'interface.

## En savoir plus

Le [wiki](https://github.com/Naflase/Great-Sage/wiki/Accueil-fr) contient le détail :

- [Installation](https://github.com/Naflase/Great-Sage/wiki/Installation-fr)
- [Configurer la voix](https://github.com/Naflase/Great-Sage/wiki/Voice-setup-fr) : VOICEVOX, RVC, Whisper, dépannage
- [Premier lancement et commandes](https://github.com/Naflase/Great-Sage/wiki/First-launch-and-commands-fr) : toutes les commandes vocales et le menu en anneau
- [Compétences et croissance](https://github.com/Naflase/Great-Sage/wiki/Skills-and-growth-fr)
- [Confiance et routines](https://github.com/Naflase/Great-Sage/wiki/Trust-and-routines-fr)
- [Mode apprentissage](https://github.com/Naflase/Great-Sage/wiki/Learn-mode-fr)
- [Fournisseurs : Claude ou Codex](https://github.com/Naflase/Great-Sage/wiki/Providers-fr)
- [Extension VS Code et agents IA](https://github.com/Naflase/Great-Sage/wiki/VS-Code-extension-fr)
- [Coach League of Legends](https://github.com/Naflase/Great-Sage/wiki/League-of-Legends-coach-fr)
- [Confidentialité et sécurité](https://github.com/Naflase/Great-Sage/wiki/Privacy-and-security-fr)
- [Développement](https://github.com/Naflase/Great-Sage/wiki/Development-fr)
- [FAQ et dépannage](https://github.com/Naflase/Great-Sage/wiki/FAQ-and-troubleshooting-fr)

## Confidentialité

Mémoire, croissance, journal et temps de travail restent sur ton Mac, dans `data/`. Il n'y a ni serveur ni télémétrie. Ce qui quitte ton Mac : tes demandes vers le fournisseur choisi (Anthropic via Claude Code, ou OpenAI via Codex) et des téléchargements ponctuels de modèles. Le Sage vérifie chaque action de Claude avant de la lancer et demande pour celles qui sont dangereuses, mais ce n'est pas un bac à sable : les scripts de ton projet peuvent tout faire, et une recherche dans le projet peut lire son `.env`. Résumé : [Confidentialité et sécurité](https://github.com/Naflase/Great-Sage/wiki/Privacy-and-security-fr). Détail complet : [docs/PRIVACY.fr.md](docs/PRIVACY.fr.md).

## Contribuer et sécurité

- [CONTRIBUTING.fr.md](CONTRIBUTING.fr.md) : installation, tests, et commits sous la forme `type(scope): description`.
- [SECURITY.fr.md](SECURITY.fr.md) : signale une vulnérabilité en privé depuis l'onglet **Security** du dépôt.

## Licence et avertissement

**MIT** : voir [LICENSE](LICENSE). La licence MIT ne couvre que le code source original de ce projet ; elle n'accorde aucun droit sur une marque, une illustration, une voix, un modèle ou des données tierces.

Grand Sage est un **projet de fan non officiel et non commercial**. Il **n'est ni affilié, ni soutenu, ni approuvé** par les ayants droit de l'œuvre qui inspire le personnage.

- **Le dépôt ne contient aucune voix, aucun modèle de voix et aucun audio tiers.** Chaque utilisateur fournit les siens et respecte les conditions des outils et des voix qu'il choisit.
- Toute référence à une œuvre tierce sert uniquement à décrire le personnage et l'idée du projet.
- Si vous êtes ayant droit et que ce projet pose problème, ouvrez une issue : elle sera traitée rapidement.

La mention légale que Riot Games demande aux produits qui utilisent ses jeux et son API (en anglais, telle quelle) :

> Grand Sage isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.

*Fourni « tel quel », sans garantie d'aucune sorte. Cet avertissement ne constitue pas un avis juridique.*
