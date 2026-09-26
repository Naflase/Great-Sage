# Service voix du Grand Sage

Serveur local (WebSocket `ws://127.0.0.1:8765`) qui fait parler le Sage
(texte japonais → VOICEVOX → RVC → effet « voix intérieure » → WAV) et qui
écoute le micro (détection de voix → Whisper → « Grand Sage » / stop / oui-non).

## Protocole

| Sens | Message |
|---|---|
| client → service | `{"type":"speak","id":"<id>","text":"<japonais>"}` |
| client → service | `{"type":"listen","enabled":true\|false}` — couper le micro pendant que le Sage parle |
| client → service | `{"type":"ping"}` |
| service → client | `{"type":"ready","voicevox":bool,"rvc":bool,"listening":bool}` à la connexion |
| service → client | `{"type":"spoken","id","path","duration","voice","warnings":[...]}` |
| service → client | `{"type":"heard","text","wake","command","stop","confirm"}` à chaque phrase entendue |
| service → client | `{"type":"error","id":"<id ou null>","message":"<français>"}` |
| service → client | `{"type":"pong"}` |

Le service ne décide rien : il signale ce qu'il entend. C'est l'application qui
interprète `heard` selon son état (réveil, commande après un « Grand Sage » seul,
réponse de confirmation). L'application joue elle-même le WAV (`path`) pour
synchroniser l'animation, et envoie `listen:false` pendant la lecture.

`voice` vaut `voicevox+rvc`, `voicevox` (pas de modèle RVC ou échec RVC) ou
`kyoko` (VOICEVOX indisponible) ; `warnings` explique chaque repli.

## Lancer

    runtime/rvc-venv/bin/python -m voice             # service complet (micro + voix)
    runtime/rvc-venv/bin/python -m voice --no-listen # voix seulement
    runtime/rvc-venv/bin/python -m voice --say "告。成功しました。"

## Tests

    runtime/rvc-venv/bin/python -m pytest                    # rapides (faux composants)
    KMP_DUPLICATE_LIB_OK=TRUE OMP_NUM_THREADS=1 \
      runtime/rvc-venv/bin/python -m pytest -m integration   # vrais VOICEVOX / RVC / Whisper
