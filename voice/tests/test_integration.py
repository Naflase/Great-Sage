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


def test_real_noise_and_silence_never_wake():
    """A vocabulary hint made of example sentences made Whisper hallucinate them on silence."""
    rng = np.random.default_rng(0)
    t = Transcriber(ListenSettings().model, "fr")
    for audio in (np.zeros(16000 * 2, dtype=np.float32),
                  (rng.standard_normal(16000 * 2) * 0.01).astype(np.float32),
                  (rng.standard_normal(16000 * 3) * 0.05).astype(np.float32)):
        text = t.transcribe(audio)
        assert not classify(text).wake, text
