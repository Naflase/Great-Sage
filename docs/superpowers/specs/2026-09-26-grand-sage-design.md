# Grand Sage — assistant vocal pour macOS

**Date :** 2026-09-26
**Statut :** conception validée, en attente de relecture du document

## 1. Intention

Un assistant vocal pour Mac, inspiré de l'ambiance du « Grand Sage » de *Tensei Shitara Slime Datta Ken* : une voix intérieure calme et analytique qui répond « 了 » / « 告 » et exécute des tâches. Le travail réel est fait par **Claude Code** (via le Claude Agent SDK) ; le Sage en est la « peau » vocale et visuelle.

**Réussite de la v1 :** dire « Grand Sage, analyse ce projet » ou « Grand Sage, corrige les tests qui échouent », voir l'exécution en direct, entendre un résumé parlé en japonais avec sous-titres français — sans rien envoyer ailleurs que Claude pour le raisonnement.

### Ce que l'utilisateur a dit
- Assistant vocal qui utilise Claude Code pour les tâches, avec un « skin » vocal et visuel.
- Les 3 formes d'affichage selon le moment : orbe (A), scène/annonces (B), panneau d'exécution (C).
- Voix 100 % locale et gratuite ; langue : français + mots-clés japonais, puis test concluant avec voix japonaise.
- Confirmation des actions : modes A (toujours) et B (actions risquées), réglables.
- La voix et le visuel doivent pouvoir évoluer dans le temps.

### Hypothèses / choix par défaut
- Réveil par mot-clé « Grand Sage » + raccourci clavier de secours.
- L'utilisateur parle français ; le Sage parle japonais, sous-titré en français.
- Mode choisi automatiquement par Claude ; en cas de doute → Analyse.

## 2. Périmètre

**v1 :** réveil + transcription ; modes Analyse (lecture seule) et Exécution (avec confirmation) ; 3 formes d'affichage ; chaîne vocale VOICEVOX → RVC → effet ; réglages minimaux.

**Hors v1 (feuille de route) :** Archives (historique), Observation (surveillance de builds/tests), Croissance (compétences acquises, évolution Grand Sage → Raphael avec changement de thème), menu radial complet, amélioration continue de la voix et du noyau visuel.

## 3. Direction visuelle

Référence validée : `prototypes/sage-screens/renders/` (10, 11, 12) et les écrans 01–06.

- **Vocabulaire repris de l'esthétique anime** (motifs génériques, pas de copie) : cadres « viseur » avec cercles de visée, étiquettes blanches JP + sous-titre EN/FR, texte à aberration chromatique pour les résultats, « Failure » répété pour les échecs, emblème circulaire pour les compétences.
- **Le noyau du Sage est un design original** : cristal à facettes, trois anneaux de glyphes inclinés en 3D, halo, rayons, éclats hexagonaux, nébuleuse turquoise / violette / or. Il ne reproduit pas le visuel du personnage de l'anime. Il pulse quand le Sage parle.
- Palette : fonds bleu nuit, turquoise lumineux, accents blanc cassé ; orange pour « modification autorisée ».
- Le noyau doit pouvoir évoluer (luminosité, complexité, thème or pour Raphael).

## 4. Architecture

```
┌──────────────── App Electron (TypeScript) ────────────────┐
│ main   : cycle de vie, fenêtres, machine à états, réglages │
│ brain  : Claude Agent SDK — modes, permissions, résumé     │
│ ui     : orbe (A) · scène du Sage (B) · panneau (C)        │
└──────────────┬─────────────────────────────────────────────┘
               │ WebSocket local (127.0.0.1)
┌──────────────▼──── Service voix (Python) ─────────────────┐
│ listen : VAD + Whisper local (mlx) → mot-clé + transcription│
│ speak  : VOICEVOX → RVC (voices/rvc) → effet → WAV         │
└────────────────────────────────────────────────────────────┘
```

| Module | Responsabilité | Dépend de |
|---|---|---|
| `app/main` | Démarrage, fenêtres transparentes toujours au premier plan, machine à états, lien entre modules | brain, ui, voice (WS) |
| `app/brain` | Classification du mode, session Agent SDK, filtrage des outils, confirmation, résumé `{jp, fr, chips}` | Claude Agent SDK |
| `app/ui` | Rendu HTML/CSS/GSAP des 3 formes, repris des prototypes | événements de main |
| `voice/listen` | Détection de voix, repérage de « Grand Sage » / « stop », transcription française | micro, Whisper local |
| `voice/speak` | Synthèse japonaise, conversion RVC optionnelle, effet « voix intérieure » | VOICEVOX (`runtime/voicevox_engine`), `runtime/rvc-venv` |
| `settings.json` | Dossier de projet, confirmation, voix, raccourci, intensité de l'effet | — |

### Flux d'une demande
Micro → `listen` détecte « Grand Sage » → transcription → `main` passe en RÉFLEXION → `brain` classe le mode et lance l'Agent SDK → chaque outil utilisé est envoyé à `ui` (panneau) → action soumise à confirmation → `speak` pose la question, `listen` capte la réponse → fin → `brain` produit le résumé → `speak` + `ui` annonce.

## 5. Comportement

### États
`VEILLE → ÉCOUTE → RÉFLEXION → TRAVAIL ⇄ CONFIRMATION → ANNONCE → VEILLE` (un seul actif).

| État | Écran | Voix |
|---|---|---|
| Veille | Mini-noyau en coin, respiration lente | — |
| Écoute | Mini-noyau illuminé, onde, transcription affichée | — |
| Réflexion | Scène du Sage (B) | « 了。…を開始します。 » |
| Travail | Notification viseur → panneau (C) avec actions en direct, badge LECTURE SEULE / MODIFICATION AUTORISÉE | — |
| Confirmation | Panneau figé sur l'action, boutons Oui / Non | « 《問》…よろしいですか？ » |
| Annonce | Scène du Sage + résultat (成功 / 解析完了 / Failure) + étiquettes + sous-titres | Résumé japonais |

### Modes
- **Analyse** : outils autorisés `Read`, `Glob`, `Grep` (et équivalents en lecture seule) ; aucune écriture, aucune commande.
- **Exécution** : outils d'écriture et `Bash` autorisés, soumis à la politique de confirmation.
- Classification par Claude à partir de la phrase ; ambiguïté → Analyse.

### Confirmation (`confirmation: "toujours" | "risque"`)
- **toujours** : confirmation avant chaque écriture de fichier ou commande.
- **risque** : confirmation uniquement pour suppression de fichiers, `git push` / `git reset` / réécriture d'historique, installation de paquets, `sudo`, toute écriture hors du dossier de projet.
- Réponse orale (« oui », « vas-y » / « non », « annule ») ou boutons. Pas de réponse en 30 s → annulation.
- Si aucune confirmation n'est possible (micro coupé et panneau fermé) → l'action est refusée.

### Interruption
« Grand Sage, stop » ou Échap : arrêt immédiat de la session, annonce de ce qui a été fait.

## 6. Voix

- **Base** : VOICEVOX 0.25.2 local (`http://127.0.0.1:50021`), voix par défaut No.7 アナウンス (id 30), `speedScale 0.95`, `intonationScale 0.8`. Crédit « VOICEVOX:No.7 » affiché dans les réglages.
- **Conversion** : RVC v2 via `rvc-python` si un `.pth` (+ `.index`) est présent dans `voices/rvc/` ; `f0method rmvpe`, `index_rate 0.6`, `protect 0.33`, hauteur réglable. Le modèle est fourni par l'utilisateur (sa propre voix), qui en assume les droits.
- **Effet « voix intérieure »** : `highpass 120 Hz`, écho court, réverbération légère, gain +14 dB, limiteur.
- **Correctifs d'environnement requis** (validés en test) : `KMP_DUPLICATE_LIB_OK=TRUE`, `OMP_NUM_THREADS=1` (conflit OpenMP faiss/torch), `torch.serialization.add_safe_globals([fairseq Dictionary])` pour `hubert_base.pt`, `scipy==1.14.1`, `setuptools<81`.
- Prototype de référence : `voices/test-rvc/sage_tts.py`.
- **Écoute** : VAD + Whisper local (mlx-whisper, GPU Apple) ; mots-clés « Grand Sage » et « stop ».

## 7. Gestion des erreurs

| Problème | Réaction |
|---|---|
| VOICEVOX ne répond pas | Relance du moteur → repli voix Kyoko (macOS) → sous-titres seuls |
| RVC absent / en erreur | Voix VOICEVOX sans conversion + avertissement |
| Micro indisponible | Raccourci seul, mini-noyau barré |
| Transcription vide | « 《問》もう一度お願いします » |
| Claude Code en échec / non connecté | Écran Failure + explication vocale + détail dans le panneau |
| Tâche > 10 min | Le Sage demande s'il faut continuer |

Aucune erreur silencieuse : chaque échec est annoncé et journalisé.

## 8. Tests

- **Unitaires** : classification du mode, politique de confirmation (liste des actions risquées), machine à états, découpage/synchro des sous-titres.
- **Intégration** : service voix texte → WAV non vide ; `brain` avec un faux Agent SDK → séquence d'événements attendue.
- **Bout en bout** : scénario Analyse sur un projet de démo, captures d'écran automatiques (Playwright + Electron).
- **Manuel** : réveil vocal réel, écoute de la voix.

## 9. Organisation

```
assistance-great-sage/
├── app/            Electron : main/, brain/, ui/
├── voice/          listen.py, speak.py, server.py
├── voices/rvc/     modèle .pth + .index (non versionné)
├── runtime/        VOICEVOX + venv RVC (non versionné)
├── prototypes/     vidéos et compositions de référence
├── docs/           conception, plans
└── settings.json
```

## 10. Évolution prévue

- Voix : réglages de hauteur/effet, autres voix de base, modèle RVC amélioré.
- Visuel : noyau plus lumineux et complexe au fil de la « croissance ».
- Fonctions : Archives, Observation, Croissance, évolution vers Raphael (thème or, Sage plus proactif).
