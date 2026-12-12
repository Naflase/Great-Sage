# Great Sage — heartbeats (VS Code extension)

```sh
npm install && npm run package
code --install-extension grand-sage-battements-0.2.0.vsix
cursor --install-extension grand-sage-battements-0.2.0.vsix
codium --install-extension grand-sage-battements-0.2.0.vsix
```

The extension follows VS Code's display language (English or French) through `package.nls*.json` and `l10n/`.

## Open project (`/projet`)

On startup, when the window regains focus and when the folder changes, the extension sends `POST /projet` with `{ project, editor }`: the path of the open folder and the editor's name, nothing else (no content). This applies to any open project, even without per-project consent, but nothing is sent while globally paused; at most once per 10 s per folder. The Sage uses it to pick your project back up (tasks, `TODO`, commits), read-only and locally. To exclude a project: `rituels.projetsExclus` in `settings.json`. Details: [PRIVACY.md](../../docs/PRIVACY.md).

## Learn mode

To get an explanation, open a source file of an allowed project, then either click **▶ Explain with the Sage** above a block, right-click in the code and choose the same entry, or click **◇ Great Sage** in the status bar and choose « Explain this code ». The panel opens at once beside the code, says the Sage is at work (often 20 to 30 seconds, can be cancelled), then shows the explanation; if there is none it says why and what to do.

**Files explained.** A closed list, checked by the extension and again by the app: JavaScript, TypeScript (and React), Python, Java, C, C++, C#, Go, Rust, PHP, Ruby, Swift, Kotlin, Dart, shell (`.sh`, `.bash`, `.zsh`), PowerShell, SQL, HTML, CSS, SCSS, Vue, Svelte, Terraform / HCL, Dockerfile. The file name and the editor's language must agree (one exception: a `.tf` file opened as plain text, when no Terraform extension is installed). Everything else is refused, because such files often hold secrets: `.tfvars`, Terraform state, `.env*`, JSON, YAML, TOML, INI, properties, XML, plist, notebooks, logs, CSV, Markdown, plain text. Protected, git-ignored, generated and very big files (over 2 MB) are refused too, as is any file of an untrusted workspace.

**Secrets.** At most 25 lines leave the editor, and every line that looks secret is replaced whole (« masked line »). A secret that nothing names (`x = "…"`) cannot be recognised: keep secrets out of the code.

**The scene.** Beside the code, emblems joined by threads show what it does and move with each step (inputs, data, actions, conditions, loops, resources, results). Claude only describes it with a closed vocabulary; the extension checks that description and draws everything itself. Without a valid description, a plain scene shows the order of the steps and says so.

**Links.** They follow the editor's symbols (functions, classes, Terraform resources, SQL statements…), or the top-level blocks of the text when the editor has none. There are none in « direct » or « not for this project » mode, nor until the Sage has answered once.

**Status bar.** A click opens a menu: explain, allow or refuse the project, pause or resume. « My roadmap » and « What I know » appear once the Sage has shown them in this window (say « Great Sage, my roadmap » or « what I know »). The bar also says when the Sage is not running.

The Sage talks to the extension through the authenticated local routes `/apprendre/attente`, `/apprendre/evenement`, `/apprendre/expliquer`, `/apprendre/feuille` and `/apprendre/verifier`. Commands: `grandSage.menu`, `grandSage.explain`.

Settings live in `settings.json`, under `apprentissage`: `auto` (default `true`), `niveau` (default `debutant`), `fichiersFeuille` (explicitly allowed patterns, empty by default) and `testsAuto` (projects allowed to run tests without asking again, empty by default). The pause of the extension stops everything, explanations included. Allowed tests run in VS Code's visible terminal.

---

# Français

```sh
npm install && npm run package
code --install-extension grand-sage-battements-0.2.0.vsix
cursor --install-extension grand-sage-battements-0.2.0.vsix
codium --install-extension grand-sage-battements-0.2.0.vsix
```

## Projet ouvert (`/projet`)

Au démarrage, au retour du focus de la fenêtre et au changement de dossier, l'extension envoie `POST /projet` avec `{ project, editor }` : le chemin du dossier ouvert et le nom de l'éditeur, rien d'autre (aucun contenu). Cela vaut pour tout projet ouvert, même sans consentement par projet, mais rien n'est envoyé pendant la pause globale ; au plus une fois par 10 s par dossier. Le Sage s'en sert pour reprendre ton projet (tâches, `TODO`, commits), en lecture seule et en local. Pour exclure un projet : `rituels.projetsExclus` dans `settings.json`. Détails : [PRIVACY.md](../../docs/PRIVACY.md).


## Mode apprentissage

Pour obtenir une explication, ouvre un fichier source d’un projet autorisé, puis clique sur **▶ Expliquer avec le Sage** au-dessus d’un bloc, ou fais un clic droit dans le code et choisis la même entrée, ou clique sur **◇ Grand Sage** dans la barre d’état puis « Expliquer ce code ». Le panneau s’ouvre tout de suite à côté du code, dit que le Sage travaille (souvent 20 à 30 secondes, annulable), puis montre l’explication ; s’il n’y en a pas, il dit pourquoi et quoi faire.

**Fichiers expliqués.** Une liste fermée, vérifiée par l’extension puis de nouveau par l’application : JavaScript, TypeScript (et React), Python, Java, C, C++, C#, Go, Rust, PHP, Ruby, Swift, Kotlin, Dart, shell (`.sh`, `.bash`, `.zsh`), PowerShell, SQL, HTML, CSS, SCSS, Vue, Svelte, Terraform / HCL, Dockerfile. Le nom du fichier et le langage de l’éditeur doivent concorder (une seule exception : un fichier `.tf` ouvert en texte brut, quand aucune extension Terraform n’est installée). Tout le reste est refusé, car ces fichiers contiennent souvent des secrets : `.tfvars`, état Terraform, `.env*`, JSON, YAML, TOML, INI, properties, XML, plist, notebooks, journaux, CSV, Markdown, texte brut. Les fichiers protégés, ignorés par git, générés ou très gros (plus de 2 Mo) sont refusés aussi, comme tout fichier d’un espace de travail non approuvé.

**Secrets.** Au plus 25 lignes quittent l’éditeur, et chaque ligne qui ressemble à un secret est remplacée en entier (« ligne masquée »). Un secret que rien ne nomme (`x = "…"`) ne peut pas être reconnu : ne laisse pas de secrets dans le code.

**La scène.** À côté du code, des emblèmes reliés par des fils montrent ce qu’il fait et bougent avec chaque étape (entrées, données, actions, conditions, boucles, ressources, résultats). Claude la décrit seulement, avec un vocabulaire fermé ; l’extension vérifie cette description et dessine tout elle-même. Sans description valable, une scène simple montre l’ordre des étapes et le dit.

**Liens.** Ils suivent les symboles de l’éditeur (fonctions, classes, ressources Terraform, requêtes SQL…), ou les blocs de premier niveau du texte quand l’éditeur n’en a pas. Il n’y en a pas en mode « direct » ou « pas pour ce projet », ni avant la première réponse du Sage.

**Barre d’état.** Un clic ouvre un menu : expliquer, autoriser ou refuser le projet, mettre en pause ou reprendre. « Ma feuille de route » et « Ce que je sais » y apparaissent une fois que le Sage les a montrées dans cette fenêtre (dis « Grand Sage, ma feuille de route » ou « ce que je sais »). La barre dit aussi quand le Sage est injoignable.

Le Sage échange avec l’extension par les routes locales authentifiées `/apprendre/attente`, `/apprendre/evenement`, `/apprendre/expliquer`, `/apprendre/feuille` et `/apprendre/verifier`. Commandes : `grandSage.menu`, `grandSage.explain`.

Les réglages sont dans `settings.json`, sous `apprentissage` : `auto` (défaut `true`), `niveau` (défaut `debutant`), `fichiersFeuille` (motifs explicitement autorisés, vide par défaut) et `testsAuto` (projets autorisés à lancer les tests sans redemander, vide par défaut). La pause de l’extension arrête tout, explications comprises. Les tests autorisés s’exécutent dans le terminal visible de VS Code.
