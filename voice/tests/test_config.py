import json
import pytest

from voice.config import ROOT, load_settings


def test_defaults_when_file_missing(tmp_path, monkeypatch):
    monkeypatch.delenv("SAGE_RVC_DIR", raising=False)
    s = load_settings(tmp_path / "absent.json")
    assert s.voicevox_url == "http://127.0.0.1:50021"
    assert s.host == "127.0.0.1" and s.port == 8765
    assert s.voice.speaker == 30 and s.voice.speed == 0.95 and s.voice.intonation == 0.8
    assert s.voice.effect == 1.0 and s.voice.use_rvc is True and s.voice.pitch == 0
    assert s.listen.language == "fr"
    assert s.rvc_dir == str(ROOT / "voices/rvc") and s.rvc_fallback_dir == ""


def test_user_rvc_directory_is_used_only_when_not_configured(tmp_path, monkeypatch):
    user_dir = tmp_path / "user-data" / "voices" / "rvc"
    monkeypatch.setenv("SAGE_RVC_DIR", str(user_dir))
    absent = load_settings(tmp_path / "absent.json")
    assert absent.rvc_dir == str(user_dir)
    assert absent.rvc_fallback_dir == str(ROOT / "voices/rvc")  # where the model was before the app was packaged

    settings = tmp_path / "settings.json"
    settings.write_text(json.dumps({"voice_service": {"port": 1}}), encoding="utf-8")
    unset = load_settings(settings)
    assert (unset.rvc_dir, unset.rvc_fallback_dir) == (str(user_dir), str(ROOT / "voices/rvc"))

    settings.write_text(json.dumps({"voice_service": {"rvc_dir": "legacy-models"}}), encoding="utf-8")
    configured = load_settings(settings)
    assert configured.rvc_dir == "legacy-models" and configured.rvc_fallback_dir == ""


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


def test_default_whisper_model_is_large_turbo(tmp_path):
    """whisper-small mis-transcribed real French commands ("Adalice, au coucher" for "analyse ce projet")."""
    assert load_settings(tmp_path / "absent.json").listen.model == "mlx-community/whisper-large-v3-turbo"


def test_wake_variants_are_read(tmp_path):
    p = tmp_path / "settings.json"
    p.write_text('{"voice_service": {"listen": {"wake_variants": ["de vansage"]}}}', encoding="utf-8")
    assert load_settings(p).listen.wake_variants == ["de vansage"]
    assert load_settings(tmp_path / "absent.json").listen.wake_variants == []


def test_world_speaker(tmp_path):
    p = tmp_path / "settings.json"
    p.write_text('{"voice_service": {"world_speaker": 8}}')
    assert load_settings(p).world_speaker == 8
    p.write_text('{"voice_service": {}}')
    assert load_settings(p).world_speaker == 14


@pytest.mark.parametrize("value", [None, "de vansage", 7, {}, ["de vansage", 3], [""], [" \t"]])
def test_invalid_wake_variants_fall_back_with_warning(tmp_path, caplog, value):
    p = tmp_path / "config.json"
    p.write_text(json.dumps({"voice_service": {"listen": {"wake_variants": value}}}))
    assert load_settings(p).listen.wake_variants == []
    assert any(r.levelname == "WARNING" and "wake_variants" in r.message for r in caplog.records)
