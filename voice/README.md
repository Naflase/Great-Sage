# Service voix du Grand Sage

Serveur local (WebSocket `ws://127.0.0.1:8765`) qui fait parler le Sage
(texte japonais → VOICEVOX → RVC → effet « voix intérieure » → WAV) et qui
écoute le micro (détection de voix → Whisper → « Grand Sage » / stop / oui-non).

## Protocole

| Sens | Message |
|---|---|
| client → service | `{"type":"speak","id":"<id>","text":"<japonais>"}` ; avec `"parts":true`, une phrase longue peut arriver en plusieurs sons |
| client → service | `{"type":"listen","enabled":true\|false}` — couper le micro pendant que le Sage parle |
| client → service | `{"type":"prepare","texts":["<japonais>", …]}` — phrases fixes à préparer d'avance, à demander une fois par connexion (une par une ; un `speak` passe avant elles et attend au plus la phrase en cours). Une nouvelle demande remplace celle en cours |
| client → service | `{"type":"settings","speed":0.95,"intonation":0.8}` — change la vitesse (0,5 à 1,5) et/ou l'intonation (0 à 2) à chaud, sans redémarrer ; une valeur hors bornes ou non numérique est refusée en entier (`error`), rien n'est appliqué |
| client → service | `{"type":"ping"}` |
| client → service | `{"type":"rescan"}` — relire le dossier du modèle RVC et renvoyer l'état courant (rechargement paresseux à la prochaine synthèse) |
| service → client | `{"type":"ready","voicevox":bool,"rvc":bool,"listening":bool}` à la connexion, après `rescan` et quand le dossier/modèle change |
| service → client | `{"type":"spoken","id","path","duration","voice","warnings":[...]}` |
| service → client | `{"type":"part","id","path","duration","more"}` — la suite d'un `spoken` qui portait `"more":true`, à jouer à la fin du son précédent ; `more:false` termine la phrase ; `path` vaut `null` si la suite n'a pas pu être faite (échec, ou phrase remplacée par un `speak` plus récent) |
| service → client | `{"type":"heard","text","wake","command","stop","confirm","mode"}` à chaque phrase entendue ; `mode` vaut `"mute"`, `"unmute"`, `"learn"`, `"direct"` ou `null` |
| service → client | `{"type":"error","id":"<id ou null>","message":"<français>"}` |
| service → client | `{"type":"prepared","count":n}` quand les phrases de la dernière demande sont prêtes |
| service → client | `{"type":"settings","speed"?,"intonation"?}` valeurs appliquées ; les phrases préparées sont alors refaites avec la nouvelle voix |
| service → client | `{"type":"pong"}` |

Le service ne décide rien : il signale ce qu'il entend. C'est l'application qui
interprète `heard` selon son état (réveil, commande après un « Grand Sage » seul,
réponse de confirmation). L'application joue elle-même le WAV (`path`) pour
synchroniser l'animation, et envoie `listen:false` pendant la lecture.

Un mot de mode ne compte que s'il forme toute la commande (après le mot d'éveil,
ou toute la phrase en écoute) : « apprends-moi la récursion » reste une demande
normale. « tais-toi » (ou « mode muet ») active le mode muet (`mode: "mute"`) sans
arrêter la tâche en cours ; « stop », « arrête » et « halte » restent l'arrêt.

Une phrase préparée est prononcée sans nouvelle synthèse (`runtime/cache/speech/phrases/`). Elle est refaite
automatiquement par le service si les réglages de voix ou le modèle RVC changent, ou quand VOICEVOX revient. Sans
aucun modèle RVC, la phrase est gardée telle quelle et refaite dès qu'un modèle apparaît ; une voix dégradée par un
échec (Kyoko, erreur RVC) n'est jamais gardée.

Une phrase de plusieurs phrases japonaises demandée avec `parts` est découpée en groupes de phrases entières : le premier
son part après environ une seconde au lieu d'attendre toute la synthèse. L'écho de l'effet continue d'une partie sur la
suivante ; la voix, l'effet et les réglages RVC sont les mêmes que pour un seul son.

`voice` vaut `voicevox+rvc`, `voicevox` (pas de modèle RVC ou échec RVC) ou
`kyoko` (VOICEVOX indisponible) ; `warnings` explique chaque repli.

Le dossier de modèles est `voices/rvc/` en développement. Dans l'application empaquetée,
il se trouve dans le dossier utilisateur de l'application (`userData/voices/rvc/`), accessible
par le bouton « Ouvrir le dossier » ; tant que ce dossier ne contient aucun modèle, celui du projet
(`voices/rvc/`) est utilisé. Un `voice_service.rvc_dir` existant dans `settings.json` reste prioritaire et
est alors le seul lu ; `SAGE_RVC_DIR` fournit le dossier par défaut quand aucun réglage n'est défini.
Le service surveille les changements de modèle et signale automatiquement son état ; « Rafraîchir »
reste disponible pour relancer la détection manuellement.

## Lancer

    runtime/rvc-venv/bin/python -m voice             # service complet (micro + voix)
    runtime/rvc-venv/bin/python -m voice --no-listen # voix seulement
    runtime/rvc-venv/bin/python -m voice --say "告。成功しました。"

L'application lance le service avec `SAGE_STOP_WITH_PARENT=1` et un tube sur son entrée standard, où elle n'écrit rien :
quand ce tube se ferme (application quittée, tuée ou plantée, sur macOS comme sur Windows), le service s'arrête avec son
moteur VOICEVOX. Lancé à la main, sans cette variable, il ne regarde pas son entrée standard.

Si le port est déjà pris, le service attend 10 s (un précédent service qui se termine), puis s'arrête avec le code 3 et
un message sur la sortie d'erreur. Il n'arrête jamais le programme qui tient le port.

## Tests

    runtime/rvc-venv/bin/python -m pytest                    # rapides (faux composants)
    KMP_DUPLICATE_LIB_OK=TRUE OMP_NUM_THREADS=1 \
      runtime/rvc-venv/bin/python -m pytest -m integration   # vrais VOICEVOX / RVC / Whisper
