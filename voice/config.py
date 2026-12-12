import json
import logging
import os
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
    model: str = "mlx-community/whisper-large-v3-turbo"
    language: str = "fr"
    silence_ms: int = 700
    threshold: float = 0.5
    wake_variants: list[str] = field(default_factory=list)  # learned mis-hearings of "Grand Sage" (spec 3c §3)


@dataclass
class Settings:
    voicevox_url: str = "http://127.0.0.1:50021"
    voicevox_engine: str = str(ROOT / "runtime/voicevox_engine/run")
    rvc_dir: str = str(ROOT / "voices/rvc")
    rvc_fallback_dir: str = ""  # searched while rvc_dir holds no model
    cache_dir: str = str(ROOT / "runtime/cache/speech")
    host: str = "127.0.0.1"
    port: int = 8765
    world_speaker: int = 14  # Voix du Monde (spec 4b §4.1): another VOICEVOX speaker, no RVC
    voice: VoiceSettings = field(default_factory=VoiceSettings)
    listen: ListenSettings = field(default_factory=ListenSettings)


def _merge(obj, values: dict):
    known = {f.name for f in fields(obj)}
    return replace(obj, **{k: v for k, v in values.items() if k in known})


def load_settings(path: Path | None = None) -> Settings:
    """Read the `voice_service` section of settings.json; unknown keys are ignored."""
    path = path or ROOT / "settings.json"
    settings = Settings()
    if os.environ.get("SAGE_RVC_DIR"):  # packaged app: the user's folder first, then the project's
        settings = replace(settings, rvc_dir=os.environ["SAGE_RVC_DIR"], rvc_fallback_dir=settings.rvc_dir)
    if not path.exists():
        return settings
    section = json.loads(path.read_text(encoding="utf-8")).get("voice_service", {})
    nested = {"voice": VoiceSettings, "listen": ListenSettings}
    flat = {k: v for k, v in section.items() if k not in nested}
    if "rvc_dir" in flat:  # an explicit folder is the only one
        settings.rvc_fallback_dir = ""
    settings = _merge(settings, flat)
    for key in nested:
        if key in section:
            values = dict(section[key])
            if key == "listen" and "wake_variants" in values:
                variants = values["wake_variants"]
                if not isinstance(variants, list) or not all(isinstance(v, str) and v.strip() for v in variants):
                    logging.getLogger(__name__).warning("wake_variants ignoré : une liste de textes non vides est attendue")
                    del values["wake_variants"]
            settings = replace(settings, **{key: _merge(getattr(settings, key), values)})
    return settings
