# Plan 1 — Service voix du Grand Sage — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un service Python local qui fait parler le Grand Sage (texte japonais → VOICEVOX → RVC → effet « voix intérieure » → WAV) et qui écoute le micro (détection de voix → Whisper → « Grand Sage » / commande / stop / oui-non), exposé en WebSocket sur `127.0.0.1:8765`.

**Architecture:** Package `voice/` exécuté avec l'interpréteur `runtime/rvc-venv` (Python 3.10, déjà installé avec RVC). Chaque responsabilité est dans son module (config, mots-clés, audio, VOICEVOX, RVC, synthèse, écoute, serveur). Les composants lourds (VOICEVOX, RVC, micro, Whisper) sont injectés, pour que la logique se teste avec des faux ; des tests `integration` vérifient les vrais composants.

**Tech Stack:** Python 3.10 · rvc-python 0.1.5 · torch 2.14.0 · VOICEVOX engine 0.25.2 (HTTP local) · mlx-whisper 0.4.3 · silero-vad 6.2.3 · sounddevice 0.5.6 · websockets 16.1.1 · ffmpeg 9 · pytest 9.1.1 + pytest-asyncio 1.4.0

**Spec:** `docs/superpowers/specs/2026-09-26-grand-sage-design.md` (§4 Architecture, §6 Voix, §7 Erreurs, §8 Tests)

**Plans suivants :** Plan 2 — Cerveau (Agent SDK, modes, confirmation, résumé) ; Plan 3 — Application Electron (interface, machine à états). Ils consomment le protocole WebSocket défini à la Task 8.

## Global Constraints

- Interpréteur : `runtime/rvc-venv/bin/python` (Python 3.10.19). Toutes les commandes s'exécutent depuis la racine du dépôt `/Users/naflase/Desktop/assistance-great-sage`.
- Avant tout import de torch/faiss : `KMP_DUPLICATE_LIB_OK=TRUE` et `OMP_NUM_THREADS=1` (conflit OpenMP faiss/torch — plantage code 139 sinon).
- Avant de charger RVC : `torch.serialization.add_safe_globals([fairseq.data.dictionary.Dictionary])` (sinon `hubert_base.pt` est refusé par torch ≥ 2.6). Ne jamais passer `weights_only=False` globalement.
- Versions figées : `scipy==1.14.1` (1.15.3 ne se charge pas sur ce macOS), `setuptools<81` (pkg_resources pour pyworld).
- VOICEVOX : `http://127.0.0.1:50021`, moteur `runtime/voicevox_engine/run`, voix par défaut `speaker=30` (No.7 アナウンス), `speedScale 0.95`, `intonationScale 0.8`.
- RVC : modèle = premier `*.pth` de `voices/rvc/` (+ premier `*.index` s'il existe), `f0_method="rmvpe"`, `index_rate=0.6`, `filter_radius=3`, `rms_mix_rate=0.25`, `protect=0.33`, `version="v2"`.
- Effet « voix intérieure » à intensité 1.0 : `highpass=f=120,aecho=0.8:0.6:45|90:0.350|0.200,aecho=0.8:0.5:600:0.120,volume=14dB,alimiter=limit=0.8`, sortie 48 kHz mono.
- Réseau : le serveur n'écoute que sur `127.0.0.1`. Rien n'est envoyé hors de la machine.
- Messages destinés à l'utilisateur en français.

## Review Focus

- **Texte long à prononcer** (résumé de plusieurs phrases, > 120 caractères) → la synthèse découpe par phrase et produit un seul WAV complet, sans troncature ni délai d'attente. Test : Task 6 `test_long_text_is_split_and_concatenated`.
- **Texte vide ou seulement des espaces** → erreur claire `SpeakError`, le serveur répond `{"type":"error"}` et continue. Tests : Task 6 `test_empty_text_raises`, Task 8 `test_speak_empty_text_returns_error`.
- **Variantes de transcription du mot-clé** (« Grand-Sage », « gran sage », majuscules, ponctuation) détectées, mais « c'est sage » ou « un grand sac » ignorés. Test : Task 2 `test_wake_variants` / `test_not_wake`.
- **Le Sage qui s'entend lui-même** pendant qu'il parle → quand l'écoute est désactivée (`listen: false`), aucune phrase n'est émise. Tests : Task 7 `test_paused_listener_emits_nothing`, Task 8 `test_listen_toggle_pauses_listener`.
- **Deux demandes de parole simultanées** → traitées l'une après l'autre, jamais en parallèle (fichiers et GPU partagés). Test : Task 8 `test_concurrent_speaks_are_serialized`.

---

## File Structure

```
voice/
├── __init__.py
├── __main__.py        point d'entrée : python -m voice [--no-listen] [--say TEXTE]
├── env.py             correctifs d'environnement (OpenMP, safe_globals)
├── config.py          chargement de settings.json → Settings
├── keywords.py        « Grand Sage » / stop / oui-non → Heard
├── audio.py           filtre d'effet, application ffmpeg, concaténation, durée
├── voicevox.py        client HTTP VOICEVOX + démarrage du moteur
├── rvc.py             recherche du modèle + conversion RVC
├── speak.py           chaîne complète + replis (Kyoko) → SpeakResult
├── listen.py          Segmenter (VAD) + Transcriber (Whisper) + Listener (micro)
├── server.py          serveur WebSocket + protocole
├── README.md          protocole WebSocket (consommé par les plans 2 et 3)
├── requirements.txt
└── tests/
    ├── conftest.py    make_wav() + fixtures
    ├── test_config.py
    ├── test_keywords.py
    ├── test_audio.py
    ├── test_voicevox.py
    ├── test_rvc.py
    ├── test_speak.py
    ├── test_listen.py
    ├── test_server.py
    └── test_integration.py   (marqueur integration : vrais VOICEVOX / RVC / Whisper)
pytest.ini
settings.json          (section voice_service)
```

---

### Task 1: Squelette, dépendances, configuration

**Files:**
- Create: `voice/__init__.py`, `voice/env.py`, `voice/config.py`, `voice/requirements.txt`, `voice/tests/__init__.py`, `voice/tests/conftest.py`, `voice/tests/test_config.py`, `pytest.ini`, `settings.json`

**Interfaces:**
- Produces: `apply_env_fixes() -> None`, `allow_hubert_checkpoint() -> None` (voice.env) ; `Settings`, `VoiceSettings`, `ListenSettings`, `load_settings(path: Path | None = None) -> Settings`, `ROOT: Path` (voice.config) ; `make_wav(path: Path, seconds: float, rate: int = 24000, freq: float = 440.0) -> Path` (voice/tests/conftest.py)

- [ ] **Step 1: Installer les dépendances d'écoute et de test**

Create `voice/requirements.txt`:

```
# already present in runtime/rvc-venv (installed during prototyping)
rvc-python==0.1.5
scipy==1.14.1
setuptools<81
# listening + server + tests
mlx-whisper==0.4.3
silero-vad==6.2.3
sounddevice==0.5.6
websockets==16.1.1
pytest==9.1.1
pytest-asyncio==1.4.0
```

Run: `VIRTUAL_ENV=$PWD/runtime/rvc-venv uv pip install -r voice/requirements.txt`
Expected: installation sans rétrogradation de torch / numpy / scipy. Vérifier : `runtime/rvc-venv/bin/python -c "import scipy.sparse.linalg, mlx_whisper, silero_vad, sounddevice, websockets; print('ok')"` → `ok`.

- [ ] **Step 2: Configurer pytest**

Create `pytest.ini`:

```ini
[pytest]
testpaths = voice/tests
pythonpath = .
asyncio_mode = auto
markers =
    integration: uses real VOICEVOX / RVC / Whisper / ffmpeg voices (slow)
addopts = -m "not integration"
filterwarnings =
    ignore::DeprecationWarning
    ignore::FutureWarning
    ignore::UserWarning
```

Create `voice/__init__.py` and `voice/tests/__init__.py` (vides).

Create `voice/tests/conftest.py`:

```python
import wave
from pathlib import Path

import numpy as np


def make_wav(path: Path, seconds: float, rate: int = 24000, freq: float = 440.0) -> Path:
    """Write a mono 16-bit sine WAV (stand-in for synthesized speech)."""
    t = np.arange(int(seconds * rate)) / rate
    samples = (0.3 * np.sin(2 * np.pi * freq * t) * 32767).astype(np.int16)
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(samples.tobytes())
    return path
```

- [ ] **Step 3: Écrire le test de configuration (qui échoue)**

Create `voice/tests/test_config.py`:

```python
import json

from voice.config import ROOT, load_settings


def test_defaults_when_file_missing(tmp_path):
    s = load_settings(tmp_path / "absent.json")
    assert s.voicevox_url == "http://127.0.0.1:50021"
    assert s.host == "127.0.0.1" and s.port == 8765
    assert s.voice.speaker == 30 and s.voice.speed == 0.95 and s.voice.intonation == 0.8
    assert s.voice.effect == 1.0 and s.voice.use_rvc is True and s.voice.pitch == 0
    assert s.listen.language == "fr"
    assert s.rvc_dir == str(ROOT / "voices/rvc")


def test_file_overrides_and_ignores_unknown_keys(tmp_path):
    p = tmp_path / "settings.json"
    p.write_text(json.dumps({
        "confirmation": "risque",
        "voice_service": {
            "port": 9000,
            "unknown": 1,
            "voice": {"speaker": 14, "pitch": -2, "bogus": True},
            "listen": {"silence_ms": 900},
        },
    }), encoding="utf-8")
    s = load_settings(p)
    assert s.port == 9000
    assert s.voice.speaker == 14 and s.voice.pitch == -2 and s.voice.speed == 0.95
    assert s.listen.silence_ms == 900 and s.listen.language == "fr"
    assert not hasattr(s, "unknown")
```

- [ ] **Step 4: Lancer le test pour vérifier qu'il échoue**

Run: `runtime/rvc-venv/bin/python -m pytest voice/tests/test_config.py -v`
Expected: FAIL — `ModuleNotFoundError: No module named 'voice.config'`

- [ ] **Step 5: Implémenter env.py et config.py**

Create `voice/env.py`:

```python
"""Process-level fixes that must run before torch / faiss are imported (spec §6)."""
import os


def apply_env_fixes() -> None:
    # faiss and torch each ship an OpenMP runtime; loading both segfaults (exit 139) on macOS.
    os.environ.setdefault("KMP_DUPLICATE_LIB_OK", "TRUE")
    os.environ.setdefault("OMP_NUM_THREADS", "1")


def allow_hubert_checkpoint() -> None:
    # torch >= 2.6 loads with weights_only=True; hubert_base.pt pickles a fairseq Dictionary.
    import torch
    from fairseq.data.dictionary import Dictionary

    torch.serialization.add_safe_globals([Dictionary])
```

Create `voice/config.py`:

```python
import json
from dataclasses import dataclass, field, fields, replace
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


@dataclass
class VoiceSettings:
    speaker: int = 30
    speed: float = 0.95
    intonation: float = 0.8
    pitch: int = 0
    effect: float = 1.0
    use_rvc: bool = True


@dataclass
class ListenSettings:
    model: str = "mlx-community/whisper-small-mlx"
    language: str = "fr"
    silence_ms: int = 700
    threshold: float = 0.5


@dataclass
class Settings:
    voicevox_url: str = "http://127.0.0.1:50021"
    voicevox_engine: str = str(ROOT / "runtime/voicevox_engine/run")
    rvc_dir: str = str(ROOT / "voices/rvc")
    cache_dir: str = str(ROOT / "runtime/cache/speech")
    host: str = "127.0.0.1"
    port: int = 8765
    voice: VoiceSettings = field(default_factory=VoiceSettings)
    listen: ListenSettings = field(default_factory=ListenSettings)


def _merge(obj, values: dict):
    known = {f.name for f in fields(obj)}
    return replace(obj, **{k: v for k, v in values.items() if k in known})


def load_settings(path: Path | None = None) -> Settings:
    """Read the `voice_service` section of settings.json; unknown keys are ignored."""
    path = path or ROOT / "settings.json"
    settings = Settings()
    if not path.exists():
        return settings
    section = json.loads(path.read_text(encoding="utf-8")).get("voice_service", {})
    nested = {"voice": VoiceSettings, "listen": ListenSettings}
    flat = {k: v for k, v in section.items() if k not in nested}
    settings = _merge(settings, flat)
    for key in nested:
        if key in section:
            settings = replace(settings, **{key: _merge(getattr(settings, key), section[key])})
    return settings
```

Create `settings.json`:

```json
{
  "voice_service": {
    "voice": { "speaker": 30, "speed": 0.95, "intonation": 0.8, "pitch": 0, "effect": 1.0, "use_rvc": true },
    "listen": { "model": "mlx-community/whisper-small-mlx", "language": "fr", "silence_ms": 700, "threshold": 0.5 }
  }
}
```

- [ ] **Step 6: Lancer le test pour vérifier qu'il passe**

Run: `runtime/rvc-venv/bin/python -m pytest voice/tests/test_config.py -v`
Expected: 2 passed

- [ ] **Step 7: Commit**

```bash
git add pytest.ini settings.json voice/
git commit -m "feat(voice): scaffold voice service package and settings loader"
```

---

### Task 2: Mots-clés (réveil, stop, oui/non)

**Files:**
- Create: `voice/keywords.py`
- Test: `voice/tests/test_keywords.py`

**Interfaces:**
- Produces: `Heard` (dataclass : `text: str`, `wake: bool`, `command: str`, `stop: bool`, `confirm: str | None` — `"yes"`/`"no"`/`None`), `classify(text: str) -> Heard`, `normalize(text: str) -> str`, `parse_confirmation(text: str) -> str | None`

- [ ] **Step 1: Écrire les tests (qui échouent)**

Create `voice/tests/test_keywords.py`:

```python
import pytest

from voice.keywords import classify, parse_confirmation


@pytest.mark.parametrize("text,command", [
    ("Grand Sage, analyse ce projet.", "analyse ce projet."),
    ("grand-sage corrige les tests", "corrige les tests"),
    ("Gran Sage : explique-moi ce fichier", "explique-moi ce fichier"),
    ("GRAND SAGE", ""),
    ("Euh, grand sage, crée un script d'export", "crée un script d'export"),
])
def test_wake_variants(text, command):
    h = classify(text)
    assert h.wake is True
    assert h.command == command


@pytest.mark.parametrize("text", ["c'est très sage", "un grand sac", "le sage grand", ""])
def test_not_wake(text):
    h = classify(text)
    assert h.wake is False and h.command == ""


@pytest.mark.parametrize("text", ["Grand Sage, stop", "grand sage arrête", "Grand Sage, arrête-toi !"])
def test_stop(text):
    assert classify(text).stop is True


def test_stop_requires_wake_word():
    assert classify("stop").stop is False


def test_command_containing_stop_word_later_is_not_stop():
    assert classify("Grand Sage, analyse le bouton stop").stop is False


@pytest.mark.parametrize("text,answer", [
    ("Oui", "yes"), ("vas-y", "yes"), ("OK, fais-le", "yes"), ("d'accord", "yes"), ("je confirme", "yes"),
    ("Non", "no"), ("annule", "no"), ("non merci", "no"), ("oui... non, annule", "no"),
    ("peut-être", None), ("", None),
])
def test_parse_confirmation(text, answer):
    assert parse_confirmation(text) == answer
    assert classify(text).confirm == answer
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `runtime/rvc-venv/bin/python -m pytest voice/tests/test_keywords.py -v`
Expected: FAIL — `ModuleNotFoundError: No module named 'voice.keywords'`

- [ ] **Step 3: Implémenter keywords.py**

Create `voice/keywords.py`:

```python
import re
import unicodedata
from dataclasses import dataclass

# "Grand Sage" and common Whisper mis-hearings; the command keeps the user's original wording.
_WAKE = re.compile(r"\bgr(?:and|an|ant)s?[\s,\-]*sages?\b[\s,.:;!?\-]*", re.IGNORECASE)
_STOP = re.compile(r"^(?:stop|arrete(?: toi)?|halte|tais toi)\b")
_NO = re.compile(r"\b(?:non|annule|annuler|pas question|refuse)\b")
_YES = re.compile(r"\b(?:oui|vas y|ok|okay|d accord|confirme|fais le|go|valide)\b")


@dataclass
class Heard:
    text: str
    wake: bool
    command: str
    stop: bool
    confirm: str | None


def normalize(text: str) -> str:
    """Lowercase, strip accents, turn punctuation (incl. hyphens/apostrophes) into single spaces."""
    t = unicodedata.normalize("NFKD", text.lower())
    t = "".join(c for c in t if not unicodedata.combining(c))
    t = re.sub(r"[^\w\s]|_", " ", t)
    return re.sub(r"\s+", " ", t).strip()


def parse_confirmation(text: str) -> str | None:
    n = normalize(text)
    if _NO.search(n):  # "no" wins: refusing is the safe reading of a mixed answer
        return "no"
    if _YES.search(n):
        return "yes"
    return None


def classify(text: str) -> Heard:
    match = _WAKE.search(text)
    wake = match is not None
    command = text[match.end():].strip() if match else ""
    stop = wake and bool(_STOP.match(normalize(command)))
    return Heard(text=text, wake=wake, command=command, stop=stop, confirm=parse_confirmation(text))
```

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `runtime/rvc-venv/bin/python -m pytest voice/tests/test_keywords.py -v`
Expected: tous passent (25 cas)

- [ ] **Step 5: Commit**

```bash
git add voice/keywords.py voice/tests/test_keywords.py
git commit -m "feat(voice): detect wake word, stop and yes/no answers"
```

---

### Task 3: Utilitaires audio (effet, concaténation, durée)

**Files:**
- Create: `voice/audio.py`
- Test: `voice/tests/test_audio.py`

**Interfaces:**
- Consumes: `make_wav` (conftest)
- Produces: `build_filter(intensity: float) -> str`, `apply_effect(src: Path, dst: Path, intensity: float) -> None`, `concat_wavs(parts: list[Path], dst: Path) -> None`, `wav_duration(path: Path) -> float`, `AudioError(RuntimeError)`

- [ ] **Step 1: Écrire les tests (qui échouent)**

Create `voice/tests/test_audio.py`:

```python
import wave

import pytest

from voice.audio import AudioError, apply_effect, build_filter, concat_wavs, wav_duration
from voice.tests.conftest import make_wav


def test_filter_full_intensity_matches_validated_prototype():
    assert build_filter(1.0) == (
        "highpass=f=120,aecho=0.8:0.6:45|90:0.350|0.200,"
        "aecho=0.8:0.5:600:0.120,volume=14dB,alimiter=limit=0.8"
    )


def test_filter_zero_intensity_has_no_echo():
    f = build_filter(0.0)
    assert "aecho" not in f and "volume" not in f and f.startswith("highpass")


def test_filter_clamps_out_of_range():
    assert build_filter(3.0) == build_filter(1.0)
    assert build_filter(-1.0) == build_filter(0.0)


def test_apply_effect_outputs_48k_mono(tmp_path):
    src = make_wav(tmp_path / "in.wav", 1.0)
    dst = tmp_path / "out.wav"
    apply_effect(src, dst, 1.0)
    with wave.open(str(dst)) as w:
        assert w.getframerate() == 48000 and w.getnchannels() == 1
    assert wav_duration(dst) >= 0.99


def test_concat_wavs_sums_durations(tmp_path):
    a = make_wav(tmp_path / "a.wav", 0.5)
    b = make_wav(tmp_path / "b.wav", 0.7)
    out = tmp_path / "ab.wav"
    concat_wavs([a, b], out)
    assert wav_duration(out) == pytest.approx(1.2, abs=0.02)


def test_concat_single_part(tmp_path):
    a = make_wav(tmp_path / "a.wav", 0.5)
    out = tmp_path / "single.wav"
    concat_wavs([a], out)
    assert wav_duration(out) == pytest.approx(0.5, abs=0.02)


def test_apply_effect_bad_input_raises(tmp_path):
    bad = tmp_path / "bad.wav"
    bad.write_bytes(b"not audio")
    with pytest.raises(AudioError):
        apply_effect(bad, tmp_path / "x.wav", 1.0)
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `runtime/rvc-venv/bin/python -m pytest voice/tests/test_audio.py -v`
Expected: FAIL — `ModuleNotFoundError: No module named 'voice.audio'`

- [ ] **Step 3: Implémenter audio.py**

Create `voice/audio.py`:

```python
import subprocess
import wave
from pathlib import Path


class AudioError(RuntimeError):
    pass


def build_filter(intensity: float) -> str:
    """ffmpeg filter for the "inner voice" effect; 1.0 reproduces the validated prototype."""
    e = max(0.0, min(1.0, intensity))
    if e == 0.0:
        return "highpass=f=120,alimiter=limit=0.8"
    return (
        f"highpass=f=120,aecho=0.8:0.6:45|90:{0.35 * e:.3f}|{0.2 * e:.3f},"
        f"aecho=0.8:0.5:600:{0.12 * e:.3f},volume=14dB,alimiter=limit=0.8"
    )


def _ffmpeg(args: list[str]) -> None:
    proc = subprocess.run(["ffmpeg", "-v", "error", "-y", *args], capture_output=True, text=True)
    if proc.returncode != 0:
        raise AudioError(proc.stderr.strip() or f"ffmpeg exited with {proc.returncode}")


def apply_effect(src: Path, dst: Path, intensity: float) -> None:
    _ffmpeg(["-i", str(src), "-af", build_filter(intensity), "-ar", "48000", "-ac", "1", str(dst)])


def concat_wavs(parts: list[Path], dst: Path) -> None:
    inputs = [arg for p in parts for arg in ("-i", str(p))]
    graph = "".join(f"[{i}:a]" for i in range(len(parts))) + f"concat=n={len(parts)}:v=0:a=1"
    _ffmpeg([*inputs, "-filter_complex", graph, "-ac", "1", str(dst)])


def wav_duration(path: Path) -> float:
    with wave.open(str(path)) as w:
        return w.getnframes() / float(w.getframerate())
```

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `runtime/rvc-venv/bin/python -m pytest voice/tests/test_audio.py -v`
Expected: 7 passed

- [ ] **Step 5: Commit**

```bash
git add voice/audio.py voice/tests/test_audio.py
git commit -m "feat(voice): inner-voice effect, wav concat and duration helpers"
```

---

### Task 4: Client et moteur VOICEVOX

**Files:**
- Create: `voice/voicevox.py`
- Test: `voice/tests/test_voicevox.py`

**Interfaces:**
- Consumes: `VoiceSettings` (Task 1)
- Produces: `VoicevoxError(RuntimeError)`, `VoicevoxClient(base_url: str, speaker: int, speed: float, intonation: float, timeout: float = 60.0)` avec `.is_alive() -> bool` et `.synthesize(text: str) -> bytes` ; `VoicevoxEngine(run_path: str, client: VoicevoxClient, start_timeout: float = 60.0)` avec `.ensure_running() -> bool` et `.stop() -> None`

- [ ] **Step 1: Écrire les tests (qui échouent)**

Create `voice/tests/test_voicevox.py`:

```python
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from voice.voicevox import VoicevoxClient, VoicevoxEngine, VoicevoxError


class FakeVoicevox(BaseHTTPRequestHandler):
    calls: list = []

    def log_message(self, *args):
        pass

    def _reply(self, code, body, ctype="application/json"):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/version":
            self._reply(200, b'"0.25.2"')
        else:
            self._reply(404, b"")

    def do_POST(self):
        length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(length) if length else b""
        FakeVoicevox.calls.append((self.path, body))
        if self.path.startswith("/audio_query"):
            self._reply(200, json.dumps({"speedScale": 1.0, "intonationScale": 1.0, "accent_phrases": []}).encode())
        elif self.path.startswith("/synthesis"):
            self._reply(200, b"RIFF0000WAVEfake", "audio/wav")
        else:
            self._reply(422, b'{"detail":"bad"}')


@pytest.fixture
def fake_server():
    FakeVoicevox.calls = []
    server = ThreadingHTTPServer(("127.0.0.1", 0), FakeVoicevox)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_address[1]}"
    server.shutdown()


def test_is_alive(fake_server):
    assert VoicevoxClient(fake_server, 30, 0.95, 0.8).is_alive() is True


def test_is_alive_false_when_down():
    assert VoicevoxClient("http://127.0.0.1:9", 30, 0.95, 0.8).is_alive() is False


def test_synthesize_applies_speaker_speed_intonation(fake_server):
    audio = VoicevoxClient(fake_server, 14, 0.95, 0.8).synthesize("了。解析を開始します。")
    assert audio.startswith(b"RIFF")
    (q_path, _), (s_path, s_body) = FakeVoicevox.calls
    assert q_path.startswith("/audio_query?speaker=14&text=")
    assert s_path == "/synthesis?speaker=14"
    query = json.loads(s_body)
    assert query["speedScale"] == 0.95 and query["intonationScale"] == 0.8


def test_synthesize_raises_when_down():
    with pytest.raises(VoicevoxError):
        VoicevoxClient("http://127.0.0.1:9", 30, 0.95, 0.8, timeout=1).synthesize("告。")


def test_engine_already_running_does_not_start_process(fake_server):
    engine = VoicevoxEngine("/does/not/exist", VoicevoxClient(fake_server, 30, 0.95, 0.8))
    assert engine.ensure_running() is True
    assert engine.process is None


def test_engine_missing_binary_returns_false():
    engine = VoicevoxEngine("/does/not/exist", VoicevoxClient("http://127.0.0.1:9", 30, 0.95, 0.8), start_timeout=1)
    assert engine.ensure_running() is False
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `runtime/rvc-venv/bin/python -m pytest voice/tests/test_voicevox.py -v`
Expected: FAIL — `ModuleNotFoundError: No module named 'voice.voicevox'`

- [ ] **Step 3: Implémenter voicevox.py**

Create `voice/voicevox.py`:

```python
import json
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path


class VoicevoxError(RuntimeError):
    pass


class VoicevoxClient:
    def __init__(self, base_url: str, speaker: int, speed: float, intonation: float, timeout: float = 60.0):
        self.base_url = base_url.rstrip("/")
        self.speaker = speaker
        self.speed = speed
        self.intonation = intonation
        self.timeout = timeout

    def is_alive(self) -> bool:
        try:
            with urllib.request.urlopen(f"{self.base_url}/version", timeout=2) as r:
                return r.status == 200
        except (urllib.error.URLError, OSError):
            return False

    def _post(self, path: str, body: bytes | None = None) -> bytes:
        headers = {"Content-Type": "application/json"} if body is not None else {}
        req = urllib.request.Request(f"{self.base_url}{path}", data=body, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as r:
                return r.read()
        except (urllib.error.URLError, OSError) as e:
            raise VoicevoxError(f"VOICEVOX injoignable ({path.split('?')[0]}): {e}") from e

    def synthesize(self, text: str) -> bytes:
        q = urllib.parse.quote(text)
        query = json.loads(self._post(f"/audio_query?speaker={self.speaker}&text={q}"))
        query["speedScale"] = self.speed
        query["intonationScale"] = self.intonation
        return self._post(f"/synthesis?speaker={self.speaker}", json.dumps(query).encode())


class VoicevoxEngine:
    """Starts the local engine (runtime/voicevox_engine/run) when it is not already up."""

    def __init__(self, run_path: str, client: VoicevoxClient, start_timeout: float = 60.0):
        self.run_path = run_path
        self.client = client
        self.start_timeout = start_timeout
        self.process: subprocess.Popen | None = None

    def ensure_running(self) -> bool:
        if self.client.is_alive():
            return True
        if not Path(self.run_path).exists():
            return False
        port = urllib.parse.urlparse(self.client.base_url).port or 50021
        self.process = subprocess.Popen(
            [self.run_path, "--host", "127.0.0.1", "--port", str(port)],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        deadline = time.monotonic() + self.start_timeout
        while time.monotonic() < deadline:
            if self.client.is_alive():
                return True
            if self.process.poll() is not None:
                return False
            time.sleep(0.5)
        return False

    def stop(self) -> None:
        if self.process and self.process.poll() is None:
            self.process.terminate()
            self.process.wait(timeout=10)
```

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `runtime/rvc-venv/bin/python -m pytest voice/tests/test_voicevox.py -v`
Expected: 6 passed

- [ ] **Step 5: Commit**

```bash
git add voice/voicevox.py voice/tests/test_voicevox.py
git commit -m "feat(voice): VOICEVOX client and engine launcher"
```

---

### Task 5: Conversion RVC

**Files:**
- Create: `voice/rvc.py`
- Test: `voice/tests/test_rvc.py`

**Interfaces:**
- Consumes: `allow_hubert_checkpoint()` (Task 1)
- Produces: `RvcError(RuntimeError)`, `find_model(model_dir: Path) -> tuple[Path, Path | None] | None`, `RvcConverter(model_dir: Path, pitch: int = 0, device: str = "mps:0")` avec `.available() -> bool` et `.convert(src: Path, dst: Path) -> None`

- [ ] **Step 1: Écrire les tests (qui échouent)**

Create `voice/tests/test_rvc.py`:

```python
import pytest

from voice.rvc import RvcConverter, RvcError, find_model


def test_find_model_none_when_empty(tmp_path):
    (tmp_path / "LISEZMOI.txt").write_text("x")
    assert find_model(tmp_path) is None


def test_find_model_without_index(tmp_path):
    (tmp_path / "voice.pth").write_bytes(b"x")
    assert find_model(tmp_path) == (tmp_path / "voice.pth", None)


def test_find_model_with_index_and_spaces_in_names(tmp_path):
    pth = tmp_path / "videoplayback (vocal)_checkpoint_150e.pth"
    idx = tmp_path / "videoplayback (vocal).index"
    pth.write_bytes(b"x")
    idx.write_bytes(b"x")
    assert find_model(tmp_path) == (pth, idx)


def test_find_model_missing_dir(tmp_path):
    assert find_model(tmp_path / "nope") is None


def test_convert_without_model_raises(tmp_path):
    conv = RvcConverter(tmp_path)
    assert conv.available() is False
    with pytest.raises(RvcError, match="aucun modèle"):
        conv.convert(tmp_path / "in.wav", tmp_path / "out.wav")
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `runtime/rvc-venv/bin/python -m pytest voice/tests/test_rvc.py -v`
Expected: FAIL — `ModuleNotFoundError: No module named 'voice.rvc'`

- [ ] **Step 3: Implémenter rvc.py**

Create `voice/rvc.py`:

```python
from pathlib import Path

from voice.env import allow_hubert_checkpoint


class RvcError(RuntimeError):
    pass


def find_model(model_dir: Path) -> tuple[Path, Path | None] | None:
    if not model_dir.is_dir():
        return None
    pths = sorted(model_dir.glob("*.pth"))
    if not pths:
        return None
    indexes = sorted(model_dir.glob("*.index"))
    return pths[0], (indexes[0] if indexes else None)


class RvcConverter:
    """Loads the user's RVC model lazily; reloads it when the files in the folder change."""

    def __init__(self, model_dir: Path, pitch: int = 0, device: str = "mps:0"):
        self.model_dir = model_dir
        self.pitch = pitch
        self.device = device
        self._rvc = None
        self._loaded_key: tuple | None = None

    def available(self) -> bool:
        return find_model(self.model_dir) is not None

    def _load(self, pth: Path, index: Path | None):
        key = (pth, pth.stat().st_mtime, index)
        if self._rvc is not None and self._loaded_key == key:
            return self._rvc
        allow_hubert_checkpoint()
        from rvc_python.infer import RVCInference

        rvc = RVCInference(device=self.device)
        rvc.load_model(str(pth), version="v2", index_path=str(index) if index else "")
        self._rvc, self._loaded_key = rvc, key
        return rvc

    def convert(self, src: Path, dst: Path) -> None:
        found = find_model(self.model_dir)
        if found is None:
            raise RvcError(f"aucun modèle .pth dans {self.model_dir}")
        pth, index = found
        rvc = self._load(pth, index)
        wav = rvc.vc.vc_single(
            sid=0, input_audio_path=str(src), f0_up_key=self.pitch, f0_method="rmvpe",
            file_index=str(index) if index else "", index_rate=0.6, filter_radius=3,
            resample_sr=0, rms_mix_rate=0.25, protect=0.33, f0_file="", file_index2="",
        )
        if isinstance(wav, tuple):  # rvc-python reports failures as (traceback_text, (None, None))
            raise RvcError(str(wav[0])[-500:])
        from scipy.io import wavfile

        wavfile.write(str(dst), rvc.vc.tgt_sr, wav)
```

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `runtime/rvc-venv/bin/python -m pytest voice/tests/test_rvc.py -v`
Expected: 5 passed

- [ ] **Step 5: Commit**

```bash
git add voice/rvc.py voice/tests/test_rvc.py
git commit -m "feat(voice): lazy RVC converter using the model in voices/rvc"
```

---

### Task 6: Synthèse complète avec replis

**Files:**
- Create: `voice/speak.py`
- Test: `voice/tests/test_speak.py`

**Interfaces:**
- Consumes: `VoiceSettings` (T1), `apply_effect`, `concat_wavs`, `wav_duration`, `AudioError` (T3), `VoicevoxClient`, `VoicevoxEngine`, `VoicevoxError` (T4), `RvcConverter`, `RvcError` (T5)
- Produces: `SpeakResult` (dataclass : `path: Path`, `duration: float`, `voice: str` ∈ `{"voicevox+rvc", "voicevox", "kyoko"}`, `warnings: list[str]`), `SpeakError(RuntimeError)`, `split_sentences(text: str, max_len: int = 120) -> list[str]`, `say_kyoko(text: str, dst: Path) -> None`, `Speaker(voice: VoiceSettings, client, engine=None, rvc=None, kyoko=say_kyoko)` avec `.speak(text: str, out: Path) -> SpeakResult`

- [ ] **Step 1: Écrire les tests (qui échouent)**

Create `voice/tests/test_speak.py`:

```python
import shutil

import pytest

from voice.config import VoiceSettings
from voice.rvc import RvcError
from voice.speak import SpeakError, Speaker, split_sentences
from voice.tests.conftest import make_wav
from voice.voicevox import VoicevoxError


class FakeClient:
    def __init__(self, tmp_path, alive=True, seconds=0.4):
        self.tmp_path, self.alive, self.seconds, self.texts = tmp_path, alive, seconds, []

    def synthesize(self, text):
        if not self.alive:
            raise VoicevoxError("down")
        self.texts.append(text)
        return make_wav(self.tmp_path / f"vv{len(self.texts)}.wav", self.seconds).read_bytes()


class FakeEngine:
    def __init__(self, client, can_start):
        self.client, self.can_start, self.calls = client, can_start, 0

    def ensure_running(self):
        self.calls += 1
        if self.can_start:
            self.client.alive = True
        return self.can_start


class FakeRvc:
    def __init__(self, available=True, fail=False):
        self._available, self.fail, self.calls = available, fail, 0

    def available(self):
        return self._available

    def convert(self, src, dst):
        self.calls += 1
        if self.fail:
            raise RvcError("boom")
        shutil.copy(src, dst)


def fake_kyoko(tmp_path):
    def _kyoko(text, dst):
        make_wav(dst, 0.6)
    return _kyoko


def test_split_sentences_keeps_punctuation():
    assert split_sentences("告。成功しました。失敗は？") == ["告。", "成功しました。", "失敗は？"]


def test_split_sentences_cuts_long_sentence_at_comma():
    text = "あ" * 100 + "、" + "い" * 100 + "。"
    parts = split_sentences(text, max_len=120)
    assert parts == ["あ" * 100 + "、", "い" * 100 + "。"]


def test_full_chain_uses_rvc(tmp_path):
    client, rvc = FakeClient(tmp_path), FakeRvc()
    res = Speaker(VoiceSettings(), client, rvc=rvc).speak("了。解析を開始します。", tmp_path / "out.wav")
    assert res.voice == "voicevox+rvc" and res.warnings == []
    assert res.path.exists() and res.duration >= 0.79
    assert rvc.calls == 1
    assert not (tmp_path / "out.parts").exists()


def test_long_text_is_split_and_concatenated(tmp_path):
    client = FakeClient(tmp_path, seconds=0.3)
    text = "告。解析が完了しました。ファイル四十二件を確認。危険要素を二件、検出しました。"
    res = Speaker(VoiceSettings(use_rvc=False), client).speak(text, tmp_path / "out.wav")
    assert len(client.texts) == 4
    assert res.duration >= 1.19


def test_rvc_disabled_in_settings(tmp_path):
    rvc = FakeRvc()
    res = Speaker(VoiceSettings(use_rvc=False), FakeClient(tmp_path), rvc=rvc).speak("告。", tmp_path / "o.wav")
    assert res.voice == "voicevox" and rvc.calls == 0


def test_rvc_missing_model_warns(tmp_path):
    res = Speaker(VoiceSettings(), FakeClient(tmp_path), rvc=FakeRvc(available=False)).speak("告。", tmp_path / "o.wav")
    assert res.voice == "voicevox"
    assert any("aucun modèle" in w for w in res.warnings)


def test_rvc_failure_falls_back_to_voicevox(tmp_path):
    res = Speaker(VoiceSettings(), FakeClient(tmp_path), rvc=FakeRvc(fail=True)).speak("告。", tmp_path / "o.wav")
    assert res.voice == "voicevox"
    assert any(w.startswith("rvc:") for w in res.warnings)


def test_voicevox_down_engine_restarts(tmp_path):
    client = FakeClient(tmp_path, alive=False)
    engine = FakeEngine(client, can_start=True)
    res = Speaker(VoiceSettings(use_rvc=False), client, engine=engine).speak("告。", tmp_path / "o.wav")
    assert res.voice == "voicevox" and engine.calls == 1


def test_voicevox_unrecoverable_falls_back_to_kyoko(tmp_path):
    client = FakeClient(tmp_path, alive=False)
    engine = FakeEngine(client, can_start=False)
    rvc = FakeRvc()
    res = Speaker(VoiceSettings(), client, engine=engine, rvc=rvc, kyoko=fake_kyoko(tmp_path)).speak(
        "告。", tmp_path / "o.wav")
    assert res.voice == "kyoko" and rvc.calls == 0
    assert any(w.startswith("voicevox:") for w in res.warnings)


def test_empty_text_raises(tmp_path):
    with pytest.raises(SpeakError):
        Speaker(VoiceSettings(), FakeClient(tmp_path)).speak("   ", tmp_path / "o.wav")
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `runtime/rvc-venv/bin/python -m pytest voice/tests/test_speak.py -v`
Expected: FAIL — `ModuleNotFoundError: No module named 'voice.speak'`

- [ ] **Step 3: Implémenter speak.py**

Create `voice/speak.py`:

```python
import re
import shutil
import subprocess
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

from voice.audio import AudioError, apply_effect, concat_wavs, wav_duration
from voice.config import VoiceSettings
from voice.rvc import RvcError
from voice.voicevox import VoicevoxError

_SENTENCE_END = re.compile(r"(?<=[。！？!?])")


class SpeakError(RuntimeError):
    pass


@dataclass
class SpeakResult:
    path: Path
    duration: float
    voice: str
    warnings: list[str] = field(default_factory=list)


def split_sentences(text: str, max_len: int = 120) -> list[str]:
    """Split Japanese text after 。！？ so VOICEVOX never gets one huge request."""
    out: list[str] = []
    for part in (p.strip() for p in _SENTENCE_END.split(text)):
        while len(part) > max_len:
            cut = part.rfind("、", 0, max_len)
            cut = cut + 1 if cut > 0 else max_len
            out.append(part[:cut])
            part = part[cut:].strip()
        if part:
            out.append(part)
    return out


def say_kyoko(text: str, dst: Path) -> None:
    """Last-resort voice: macOS built-in Japanese voice."""
    aiff = dst.with_suffix(".aiff")
    try:
        subprocess.run(["say", "-v", "Kyoko", "-r", "170", "-o", str(aiff), text], check=True, capture_output=True)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(aiff), "-ar", "48000", "-ac", "1", str(dst)],
                       check=True, capture_output=True)
    except (subprocess.CalledProcessError, OSError) as e:
        raise SpeakError(f"voix de secours Kyoko indisponible: {e}") from e
    finally:
        aiff.unlink(missing_ok=True)


class Speaker:
    def __init__(self, voice: VoiceSettings, client, engine=None, rvc=None,
                 kyoko: Callable[[str, Path], None] = say_kyoko):
        self.voice, self.client, self.engine, self.rvc, self.kyoko = voice, client, engine, rvc, kyoko

    def _voicevox_to(self, text: str, dst: Path, work: Path) -> None:
        parts = []
        for i, sentence in enumerate(split_sentences(text)):
            p = work / f"part{i}.wav"
            p.write_bytes(self.client.synthesize(sentence))
            parts.append(p)
        concat_wavs(parts, dst)

    def speak(self, text: str, out: Path) -> SpeakResult:
        text = text.strip()
        if not text:
            raise SpeakError("texte vide")
        work = out.parent / f"{out.stem}.parts"
        work.mkdir(parents=True, exist_ok=True)
        warnings: list[str] = []
        try:
            base = work / "base.wav"
            voice = "voicevox"
            try:
                try:
                    self._voicevox_to(text, base, work)
                except VoicevoxError:
                    if not (self.engine and self.engine.ensure_running()):
                        raise
                    self._voicevox_to(text, base, work)
            except (VoicevoxError, AudioError) as e:
                warnings.append(f"voicevox: {e}")
                self.kyoko(text, base)
                voice = "kyoko"

            stage = base
            if voice == "voicevox" and self.voice.use_rvc and self.rvc is not None:
                if not self.rvc.available():
                    warnings.append("rvc: aucun modèle dans voices/rvc, voix VOICEVOX utilisée")
                else:
                    try:
                        self.rvc.convert(base, work / "rvc.wav")
                        stage, voice = work / "rvc.wav", "voicevox+rvc"
                    except RvcError as e:
                        warnings.append(f"rvc: {e}")

            try:
                apply_effect(stage, out, self.voice.effect)
            except AudioError as e:
                raise SpeakError(f"effet audio impossible: {e}") from e
            return SpeakResult(path=out, duration=wav_duration(out), voice=voice, warnings=warnings)
        finally:
            shutil.rmtree(work, ignore_errors=True)
```

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `runtime/rvc-venv/bin/python -m pytest voice/tests/test_speak.py -v`
Expected: 10 passed

- [ ] **Step 5: Commit**

```bash
git add voice/speak.py voice/tests/test_speak.py
git commit -m "feat(voice): full speech chain with VOICEVOX restart, RVC and Kyoko fallbacks"
```

---

### Task 7: Écoute (détection de voix + transcription)

**Files:**
- Create: `voice/listen.py`
- Test: `voice/tests/test_listen.py`

**Interfaces:**
- Consumes: `ListenSettings` (T1), `Heard`, `classify` (T2)
- Produces: `Segmenter(rate: int = 16000, frame: int = 512, threshold: float = 0.5, silence_ms: int = 700, min_speech_ms: int = 250, max_ms: int = 15000, pre_roll: int = 5)` avec `.push(frame: np.ndarray, prob: float) -> np.ndarray | None` et `.reset()` ; `SileroVad()` appelable `(frame) -> float` ; `Transcriber(model: str, language: str)` avec `.transcribe(audio: np.ndarray) -> str` ; `Listener(settings: ListenSettings, on_heard: Callable[[Heard], None], vad=None, transcriber=None)` avec `.start()`, `.stop()`, `.pause()`, `.resume()`, `.paused: bool`, `.process_frame(frame: np.ndarray) -> None`

- [ ] **Step 1: Écrire les tests (qui échouent)**

Create `voice/tests/test_listen.py`:

```python
import numpy as np

from voice.config import ListenSettings
from voice.listen import Listener, Segmenter

FRAME = 512  # 32 ms at 16 kHz


def frames(n, value=0.1):
    return [np.full(FRAME, value, dtype=np.float32) for _ in range(n)]


def feed(seg, probs):
    out = []
    for p in probs:
        utt = seg.push(np.full(FRAME, p, dtype=np.float32), p)
        if utt is not None:
            out.append(utt)
    return out


def test_segment_emitted_after_silence():
    seg = Segmenter(silence_ms=320)  # 10 frames of silence
    utts = feed(seg, [0.0] * 3 + [0.9] * 20 + [0.0] * 10)
    assert len(utts) == 1
    # pre-roll (up to 5 frames) + 20 speech frames + the trailing silence frames
    assert FRAME * 20 <= len(utts[0]) <= FRAME * 35


def test_too_short_speech_is_discarded():
    seg = Segmenter(silence_ms=320, min_speech_ms=250)  # needs >= 8 speech frames
    assert feed(seg, [0.9] * 3 + [0.0] * 12) == []


def test_max_length_forces_cut():
    seg = Segmenter(max_ms=1000)  # ~31 frames
    utts = feed(seg, [0.9] * 40)
    assert len(utts) == 1


def test_short_pause_does_not_split():
    seg = Segmenter(silence_ms=320)
    utts = feed(seg, [0.9] * 10 + [0.0] * 5 + [0.9] * 10 + [0.0] * 10)
    assert len(utts) == 1


class FakeVad:
    def __call__(self, frame):
        return float(frame[0])  # tests encode the speech probability in the samples


class FakeTranscriber:
    def __init__(self, text):
        self.text, self.calls = text, 0

    def transcribe(self, audio):
        self.calls += 1
        return self.text


def make_listener(text):
    heard = []
    listener = Listener(ListenSettings(silence_ms=320), heard.append, vad=FakeVad(), transcriber=FakeTranscriber(text))
    return listener, heard


def run(listener, probs):
    for p in probs:
        listener.process_frame(np.full(FRAME, p, dtype=np.float32))


def test_listener_emits_classified_utterance():
    listener, heard = make_listener("Grand Sage, analyse ce projet.")
    run(listener, [0.9] * 20 + [0.0] * 10)
    assert len(heard) == 1
    assert heard[0].wake is True and heard[0].command == "analyse ce projet."


def test_blank_transcription_is_ignored():
    listener, heard = make_listener("   ")
    run(listener, [0.9] * 20 + [0.0] * 10)
    assert heard == []


def test_paused_listener_emits_nothing():
    listener, heard = make_listener("Grand Sage, stop")
    listener.pause()
    run(listener, [0.9] * 20 + [0.0] * 10)
    assert heard == [] and listener.transcriber.calls == 0
    listener.resume()
    run(listener, [0.9] * 20 + [0.0] * 10)
    assert len(heard) == 1
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `runtime/rvc-venv/bin/python -m pytest voice/tests/test_listen.py -v`
Expected: FAIL — `ModuleNotFoundError: No module named 'voice.listen'`

- [ ] **Step 3: Implémenter listen.py**

Create `voice/listen.py`:

```python
import queue
import threading
from collections import deque
from typing import Callable

import numpy as np

from voice.config import ListenSettings
from voice.keywords import Heard, classify

RATE = 16000
FRAME = 512  # silero-vad expects 512-sample frames at 16 kHz


class Segmenter:
    """Groups VAD-scored frames into utterances (speech followed by enough silence)."""

    def __init__(self, rate: int = RATE, frame: int = FRAME, threshold: float = 0.5, silence_ms: int = 700,
                 min_speech_ms: int = 250, max_ms: int = 15000, pre_roll: int = 5):
        frame_ms = 1000 * frame / rate
        self.threshold = threshold
        self.silence_frames = max(1, round(silence_ms / frame_ms))
        self.min_speech_frames = max(1, round(min_speech_ms / frame_ms))
        self.max_frames = max(1, round(max_ms / frame_ms))
        self.pre = deque(maxlen=pre_roll)
        self.reset()

    def reset(self) -> None:
        self.active = False
        self.buf: list[np.ndarray] = []
        self.speech = 0
        self.silence = 0
        self.pre.clear()

    def _finish(self) -> np.ndarray | None:
        audio = np.concatenate(self.buf) if self.speech >= self.min_speech_frames else None
        self.reset()
        return audio

    def push(self, frame: np.ndarray, prob: float) -> np.ndarray | None:
        is_speech = prob >= self.threshold
        if not self.active:
            if not is_speech:
                self.pre.append(frame)
                return None
            self.active = True
            self.buf = list(self.pre)
        self.buf.append(frame)
        if is_speech:
            self.speech += 1
            self.silence = 0
        else:
            self.silence += 1
        if self.silence >= self.silence_frames or len(self.buf) >= self.max_frames:
            return self._finish()
        return None


class SileroVad:
    def __init__(self):
        import torch
        from silero_vad import load_silero_vad

        self._torch = torch
        self._model = load_silero_vad()

    def __call__(self, frame: np.ndarray) -> float:
        return float(self._model(self._torch.from_numpy(frame), RATE).item())


class Transcriber:
    def __init__(self, model: str, language: str):
        self.model, self.language = model, language

    def transcribe(self, audio: np.ndarray) -> str:
        import mlx_whisper

        result = mlx_whisper.transcribe(audio.astype(np.float32), path_or_hf_repo=self.model,
                                        language=self.language, condition_on_previous_text=False)
        return str(result.get("text", "")).strip()


class Listener:
    """Microphone → VAD → Whisper → classify → on_heard(Heard). Frames are processed on a worker thread."""

    def __init__(self, settings: ListenSettings, on_heard: Callable[[Heard], None], vad=None, transcriber=None):
        self.on_heard = on_heard
        self.vad = vad
        self.transcriber = transcriber or Transcriber(settings.model, settings.language)
        self.segmenter = Segmenter(threshold=settings.threshold, silence_ms=settings.silence_ms)
        self.paused = False
        self._frames: queue.Queue = queue.Queue()
        self._stream = None
        self._worker: threading.Thread | None = None
        self._running = False

    def pause(self) -> None:
        self.paused = True
        self.segmenter.reset()

    def resume(self) -> None:
        self.segmenter.reset()
        self.paused = False

    def process_frame(self, frame: np.ndarray) -> None:
        if self.paused:
            return
        utterance = self.segmenter.push(frame, self.vad(frame))
        if utterance is None or self.paused:
            return
        text = self.transcriber.transcribe(utterance)
        if text:
            self.on_heard(classify(text))

    def _on_audio(self, indata, frames, time_info, status) -> None:
        self._frames.put(indata[:, 0].copy())

    def _loop(self) -> None:
        while self._running:
            try:
                frame = self._frames.get(timeout=0.2)
            except queue.Empty:
                continue
            self.process_frame(frame)

    def start(self) -> None:
        import sounddevice as sd

        if self.vad is None:
            self.vad = SileroVad()
        self._running = True
        self._worker = threading.Thread(target=self._loop, daemon=True)
        self._worker.start()
        self._stream = sd.InputStream(samplerate=RATE, channels=1, blocksize=FRAME, dtype="float32",
                                      callback=self._on_audio)
        self._stream.start()

    def stop(self) -> None:
        self._running = False
        if self._stream is not None:
            self._stream.stop()
            self._stream.close()
        if self._worker is not None:
            self._worker.join(timeout=2)
```

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `runtime/rvc-venv/bin/python -m pytest voice/tests/test_listen.py -v`
Expected: 7 passed

- [ ] **Step 5: Commit**

```bash
git add voice/listen.py voice/tests/test_listen.py
git commit -m "feat(voice): VAD segmentation, Whisper transcription and microphone listener"
```

---

### Task 8: Serveur WebSocket, protocole et point d'entrée

**Files:**
- Create: `voice/server.py`, `voice/__main__.py`, `voice/README.md`
- Test: `voice/tests/test_server.py`, `voice/tests/test_integration.py`

**Interfaces:**
- Consumes: `Speaker`, `SpeakResult`, `SpeakError` (T6), `Listener` (T7), `Heard` (T2), tout le reste pour `__main__`
- Produces (consommé par les plans 2 et 3) : `VoiceServer(speaker, cache_dir: Path, listener=None, status: Callable[[], dict] | None = None)` avec `async .serve(host: str, port: int)`, `async .start(host, port) -> websockets Server` (tests), `.on_heard(heard: Heard)` (thread-safe) ; le protocole JSON ci-dessous.

**Protocole (voice/README.md) :**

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

Le service ne décide rien : il signale ce qu'il entend. C'est l'application (plan 3) qui interprète `heard` selon son état (réveil, commande après un « Grand Sage » seul, réponse de confirmation). L'application joue elle-même le WAV (`path`) pour synchroniser l'animation, et envoie `listen:false` pendant la lecture.

- [ ] **Step 1: Écrire les tests du serveur (qui échouent)**

Create `voice/tests/test_server.py`:

```python
import asyncio
import json
import threading
import time

from websockets.asyncio.client import connect

from voice.keywords import Heard
from voice.server import VoiceServer
from voice.speak import SpeakError, SpeakResult
from voice.tests.conftest import make_wav


class FakeSpeaker:
    def __init__(self, delay=0.0):
        self.delay, self.spans = delay, []

    def speak(self, text, out):
        if not text.strip():
            raise SpeakError("texte vide")
        start = time.monotonic()
        time.sleep(self.delay)
        make_wav(out, 0.5)
        self.spans.append((start, time.monotonic()))
        return SpeakResult(path=out, duration=0.5, voice="voicevox", warnings=[])


class FakeListener:
    def __init__(self):
        self.paused = False

    def pause(self):
        self.paused = True

    def resume(self):
        self.paused = False


async def started(tmp_path, speaker=None, listener=None):
    server = VoiceServer(speaker or FakeSpeaker(), tmp_path, listener=listener,
                         status=lambda: {"voicevox": True, "rvc": False, "listening": True})
    ws_server = await server.start("127.0.0.1", 0)
    port = ws_server.sockets[0].getsockname()[1]
    return server, ws_server, f"ws://127.0.0.1:{port}"


async def recv(ws):
    return json.loads(await asyncio.wait_for(ws.recv(), timeout=5))


async def test_ready_then_speak(tmp_path):
    _, ws_server, url = await started(tmp_path)
    async with connect(url) as ws:
        assert (await recv(ws)) == {"type": "ready", "voicevox": True, "rvc": False, "listening": True}
        await ws.send(json.dumps({"type": "speak", "id": "a1", "text": "了。"}))
        msg = await recv(ws)
        assert msg["type"] == "spoken" and msg["id"] == "a1" and msg["duration"] == 0.5
        assert msg["path"].endswith("a1.wav")
    ws_server.close()


async def test_speak_empty_text_returns_error(tmp_path):
    _, ws_server, url = await started(tmp_path)
    async with connect(url) as ws:
        await recv(ws)
        await ws.send(json.dumps({"type": "speak", "id": "e1", "text": "  "}))
        msg = await recv(ws)
        assert msg == {"type": "error", "id": "e1", "message": "texte vide"}
        await ws.send(json.dumps({"type": "ping"}))
        assert (await recv(ws)) == {"type": "pong"}
    ws_server.close()


async def test_unsafe_id_is_sanitized(tmp_path):
    _, ws_server, url = await started(tmp_path)
    async with connect(url) as ws:
        await recv(ws)
        await ws.send(json.dumps({"type": "speak", "id": "../../etc/x", "text": "了。"}))
        msg = await recv(ws)
        assert msg["type"] == "spoken"
        assert msg["path"].startswith(str(tmp_path)) and ".." not in msg["path"]
    ws_server.close()


async def test_invalid_json_returns_error(tmp_path):
    _, ws_server, url = await started(tmp_path)
    async with connect(url) as ws:
        await recv(ws)
        await ws.send("{not json")
        msg = await recv(ws)
        assert msg["type"] == "error" and msg["id"] is None
    ws_server.close()


async def test_concurrent_speaks_are_serialized(tmp_path):
    speaker = FakeSpeaker(delay=0.2)
    _, ws_server, url = await started(tmp_path, speaker=speaker)
    async with connect(url) as ws:
        await recv(ws)
        await ws.send(json.dumps({"type": "speak", "id": "s1", "text": "一。"}))
        await ws.send(json.dumps({"type": "speak", "id": "s2", "text": "二。"}))
        ids = [(await recv(ws))["id"], (await recv(ws))["id"]]
    assert ids == ["s1", "s2"]
    (a_start, a_end), (b_start, _) = speaker.spans
    assert b_start >= a_end
    ws_server.close()


async def test_listen_toggle_pauses_listener(tmp_path):
    listener = FakeListener()
    _, ws_server, url = await started(tmp_path, listener=listener)
    async with connect(url) as ws:
        await recv(ws)
        await ws.send(json.dumps({"type": "listen", "enabled": False}))
        await ws.send(json.dumps({"type": "ping"}))
        await recv(ws)
        assert listener.paused is True
        await ws.send(json.dumps({"type": "listen", "enabled": True}))
        await ws.send(json.dumps({"type": "ping"}))
        await recv(ws)
        assert listener.paused is False
    ws_server.close()


async def test_heard_from_listener_thread_is_broadcast(tmp_path):
    server, ws_server, url = await started(tmp_path)
    async with connect(url) as ws:
        await recv(ws)
        heard = Heard(text="Grand Sage, analyse", wake=True, command="analyse", stop=False, confirm=None)
        threading.Thread(target=server.on_heard, args=(heard,)).start()
        msg = await recv(ws)
        assert msg == {"type": "heard", "text": "Grand Sage, analyse", "wake": True, "command": "analyse",
                       "stop": False, "confirm": None}
    ws_server.close()
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `runtime/rvc-venv/bin/python -m pytest voice/tests/test_server.py -v`
Expected: FAIL — `ModuleNotFoundError: No module named 'voice.server'`

- [ ] **Step 3: Implémenter server.py**

Create `voice/server.py`:

```python
import asyncio
import json
import re
import uuid
from dataclasses import asdict
from pathlib import Path
from typing import Callable

from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed

from voice.keywords import Heard
from voice.speak import SpeakError


def _safe_id(raw) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_-]", "", str(raw or ""))[:64]
    return cleaned or uuid.uuid4().hex[:12]


class VoiceServer:
    """WebSocket front of the voice service. Protocol: voice/README.md."""

    def __init__(self, speaker, cache_dir: Path, listener=None, status: Callable[[], dict] | None = None):
        self.speaker = speaker
        self.cache_dir = cache_dir
        self.listener = listener
        self.status = status or (lambda: {"voicevox": False, "rvc": False, "listening": False})
        self.clients: set = set()
        self.loop: asyncio.AbstractEventLoop | None = None
        self._speak_lock = asyncio.Lock()

    async def _send(self, ws, message: dict) -> None:
        try:
            await ws.send(json.dumps(message, ensure_ascii=False))
        except ConnectionClosed:
            pass

    async def _broadcast(self, message: dict) -> None:
        for ws in list(self.clients):
            await self._send(ws, message)

    def on_heard(self, heard: Heard) -> None:
        """Called from the listener thread."""
        if self.loop is not None:
            asyncio.run_coroutine_threadsafe(self._broadcast({"type": "heard", **asdict(heard)}), self.loop)

    async def _speak(self, ws, msg: dict) -> None:
        raw_id = msg.get("id")
        out = self.cache_dir / f"{_safe_id(raw_id)}.wav"
        async with self._speak_lock:
            try:
                result = await asyncio.to_thread(self.speaker.speak, str(msg.get("text", "")), out)
            except SpeakError as e:
                await self._send(ws, {"type": "error", "id": raw_id, "message": str(e)})
                return
            except Exception as e:  # never let one request kill the service
                await self._send(ws, {"type": "error", "id": raw_id, "message": f"erreur de synthèse: {e}"})
                return
        await self._send(ws, {"type": "spoken", "id": raw_id, "path": str(result.path),
                              "duration": result.duration, "voice": result.voice, "warnings": result.warnings})

    async def handler(self, ws) -> None:
        self.clients.add(ws)
        tasks: list[asyncio.Task] = []
        try:
            await self._send(ws, {"type": "ready", **self.status()})
            async for raw in ws:
                try:
                    msg = json.loads(raw)
                except (json.JSONDecodeError, TypeError):
                    await self._send(ws, {"type": "error", "id": None, "message": "message JSON invalide"})
                    continue
                kind = msg.get("type")
                if kind == "speak":
                    tasks.append(asyncio.create_task(self._speak(ws, msg)))
                elif kind == "listen":
                    if self.listener is not None:
                        (self.listener.resume if msg.get("enabled") else self.listener.pause)()
                elif kind == "ping":
                    await self._send(ws, {"type": "pong"})
                else:
                    await self._send(ws, {"type": "error", "id": msg.get("id"), "message": f"type inconnu: {kind}"})
        except ConnectionClosed:
            pass
        finally:
            self.clients.discard(ws)
            for t in tasks:
                if not t.done():
                    await t

    async def start(self, host: str, port: int):
        self.loop = asyncio.get_running_loop()
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        return await serve(self.handler, host, port)

    async def serve(self, host: str, port: int) -> None:
        server = await self.start(host, port)
        await server.serve_forever()
```

Note : les requêtes `speak` d'une même connexion sont lancées en tâches et sérialisées par `_speak_lock` dans l'ordre d'arrivée (asyncio.Lock est FIFO), ce qui garantit l'ordre `s1` puis `s2`.

- [ ] **Step 4: Lancer les tests du serveur pour vérifier qu'ils passent**

Run: `runtime/rvc-venv/bin/python -m pytest voice/tests/test_server.py -v`
Expected: 7 passed

- [ ] **Step 5: Implémenter le point d'entrée**

Create `voice/__main__.py`:

```python
"""python -m voice [--no-listen] [--say TEXTE] [--settings PATH]"""
from voice.env import apply_env_fixes

apply_env_fixes()  # must run before torch / faiss are imported anywhere

import argparse  # noqa: E402
import asyncio  # noqa: E402
import json  # noqa: E402
import subprocess  # noqa: E402
import sys  # noqa: E402
from pathlib import Path  # noqa: E402

from voice.config import load_settings  # noqa: E402
from voice.listen import Listener  # noqa: E402
from voice.rvc import RvcConverter  # noqa: E402
from voice.server import VoiceServer  # noqa: E402
from voice.speak import Speaker  # noqa: E402
from voice.voicevox import VoicevoxClient, VoicevoxEngine  # noqa: E402


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="voice", description="Service voix du Grand Sage")
    parser.add_argument("--no-listen", action="store_true", help="ne pas ouvrir le micro")
    parser.add_argument("--say", metavar="TEXTE", help="prononcer une phrase puis quitter")
    parser.add_argument("--settings", metavar="PATH", help="chemin de settings.json")
    args = parser.parse_args(argv)

    settings = load_settings(Path(args.settings) if args.settings else None)
    v = settings.voice
    client = VoicevoxClient(settings.voicevox_url, v.speaker, v.speed, v.intonation)
    engine = VoicevoxEngine(settings.voicevox_engine, client)
    if not engine.ensure_running():
        print("[voice] VOICEVOX indisponible, la voix de secours Kyoko sera utilisée", file=sys.stderr)
    rvc = RvcConverter(Path(settings.rvc_dir), pitch=v.pitch)
    speaker = Speaker(v, client, engine=engine, rvc=rvc)
    cache = Path(settings.cache_dir)
    cache.mkdir(parents=True, exist_ok=True)

    if args.say:
        result = speaker.speak(args.say, cache / "say.wav")
        print(json.dumps({"path": str(result.path), "duration": result.duration, "voice": result.voice,
                          "warnings": result.warnings}, ensure_ascii=False))
        subprocess.run(["afplay", str(result.path)], check=False)
        return 0

    server = VoiceServer(speaker, cache)
    listener = None
    if not args.no_listen:
        try:
            listener = Listener(settings.listen, server.on_heard)
            listener.start()
        except Exception as e:
            print(f"[voice] micro indisponible, réveil par raccourci uniquement: {e}", file=sys.stderr)
            listener = None
    server.listener = listener
    server.status = lambda: {"voicevox": client.is_alive(), "rvc": rvc.available(),
                             "listening": bool(listener and not listener.paused)}
    print(f"[voice] prêt sur ws://{settings.host}:{settings.port}", file=sys.stderr)
    try:
        asyncio.run(server.serve(settings.host, settings.port))
    except KeyboardInterrupt:
        pass
    finally:
        if listener:
            listener.stop()
        engine.stop()
    return 0


if __name__ == "__main__":
    sys.exit(main())
```

Create `voice/README.md` avec le tableau du protocole ci-dessus, plus :

```markdown
## Lancer

    runtime/rvc-venv/bin/python -m voice             # service complet (micro + voix)
    runtime/rvc-venv/bin/python -m voice --no-listen # voix seulement
    runtime/rvc-venv/bin/python -m voice --say "告。成功しました。"

## Tests

    runtime/rvc-venv/bin/python -m pytest                    # rapides (faux composants)
    runtime/rvc-venv/bin/python -m pytest -m integration     # vrais VOICEVOX / RVC / Whisper
```

- [ ] **Step 6: Écrire les tests d'intégration**

Create `voice/tests/test_integration.py`:

```python
import subprocess
import wave
from pathlib import Path

import numpy as np
import pytest

from voice.config import ListenSettings, VoiceSettings, load_settings
from voice.keywords import classify
from voice.listen import Transcriber
from voice.rvc import RvcConverter
from voice.speak import Speaker
from voice.voicevox import VoicevoxClient, VoicevoxEngine

pytestmark = pytest.mark.integration


@pytest.fixture(scope="module")
def client():
    s = load_settings()
    c = VoicevoxClient(s.voicevox_url, s.voice.speaker, s.voice.speed, s.voice.intonation)
    if not VoicevoxEngine(s.voicevox_engine, c).ensure_running():
        pytest.skip("VOICEVOX indisponible")
    return c


def test_real_voicevox_returns_wav(client):
    assert client.synthesize("了。").startswith(b"RIFF")


def test_real_full_chain(client, tmp_path):
    s = load_settings()
    rvc = RvcConverter(Path(s.rvc_dir))
    res = Speaker(VoiceSettings(), client, rvc=rvc).speak("告。解析が完了しました。", tmp_path / "out.wav")
    assert res.duration > 0.8
    assert res.voice == ("voicevox+rvc" if rvc.available() else "voicevox")


def test_real_transcription_detects_wake_word(tmp_path):
    aiff, wav = tmp_path / "q.aiff", tmp_path / "q.wav"
    subprocess.run(["say", "-v", "Jacques", "-o", str(aiff), "Grand Sage, analyse ce projet."], check=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(aiff), "-ar", "16000", "-ac", "1", str(wav)], check=True)
    with wave.open(str(wav)) as w:
        audio = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
    text = Transcriber(ListenSettings().model, "fr").transcribe(audio)
    heard = classify(text)
    assert heard.wake, text
    assert "analyse" in heard.command.lower(), text
```

- [ ] **Step 7: Lancer toute la suite**

Run: `runtime/rvc-venv/bin/python -m pytest -v`
Expected: tous les tests rapides passent (config 2, keywords 25, audio 7, voicevox 6, rvc 5, speak 10, listen 7, server 7).

Run: `KMP_DUPLICATE_LIB_OK=TRUE OMP_NUM_THREADS=1 runtime/rvc-venv/bin/python -m pytest -m integration -v`
Expected: 3 passed. Le premier lancement télécharge le modèle Whisper small (~480 Mo) : prévoir quelques minutes.

- [ ] **Step 8: Vérification manuelle de bout en bout**

1. `runtime/rvc-venv/bin/python -m voice --say "告。成功しました。"` → la phrase est prononcée avec la voix complète ; la sortie JSON indique `"voice": "voicevox+rvc"` si un modèle est dans `voices/rvc/`.
2. `runtime/rvc-venv/bin/python -m voice` puis, dans un autre terminal : `runtime/rvc-venv/bin/python -c "import asyncio,json;from websockets.asyncio.client import connect
async def m():
    async with connect('ws://127.0.0.1:8765') as ws:
        print(await ws.recv())
        async for x in ws: print(x)
asyncio.run(m())"` → message `ready`, puis dire « Grand Sage, analyse ce projet » au micro → message `heard` avec `"wake": true` et `"command": "analyse ce projet"` (ponctuation éventuelle).

- [ ] **Step 9: Commit**

```bash
git add voice/server.py voice/__main__.py voice/README.md voice/tests/test_server.py voice/tests/test_integration.py
git commit -m "feat(voice): WebSocket server, protocol and entry point"
```
