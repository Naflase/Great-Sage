import shutil

import pytest

from voice.config import VoiceSettings
from voice.rvc import RvcError
from voice.audio import wav_duration
from voice.speak import ECHO_S, SpeakError, Speaker, split_parts, split_sentences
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
    assert res.degraded is False  # a stable setup: the same phrase would sound the same next time


def test_rvc_failure_falls_back_to_voicevox(tmp_path):
    res = Speaker(VoiceSettings(), FakeClient(tmp_path), rvc=FakeRvc(fail=True)).speak("告。", tmp_path / "o.wav")
    assert res.voice == "voicevox" and res.degraded is True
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
    assert res.voice == "kyoko" and rvc.calls == 0 and res.degraded is True
    assert any(w.startswith("voicevox:") for w in res.warnings)


def test_empty_text_raises(tmp_path):
    with pytest.raises(SpeakError):
        Speaker(VoiceSettings(), FakeClient(tmp_path)).speak("   ", tmp_path / "o.wav")


def test_signature_changes_with_voice_settings_and_model(tmp_path):
    class Rvc(FakeRvc):
        sig = "model-a"

        def signature(self):
            return self.sig

    rvc = Rvc()
    s = Speaker(VoiceSettings(), FakeClient(tmp_path), rvc=rvc)
    first = s.signature()
    assert first == Speaker(VoiceSettings(), FakeClient(tmp_path), rvc=rvc).signature()
    assert Speaker(VoiceSettings(speed=1.2), FakeClient(tmp_path), rvc=rvc).signature() != first
    rvc.sig = "model-b"
    assert s.signature() != first


def test_rvc_signature_follows_the_model_files(tmp_path):
    from voice.rvc import RvcConverter
    conv = RvcConverter(tmp_path)
    assert conv.signature() == ""
    (tmp_path / "voix.pth").write_bytes(b"a")
    one = conv.signature()
    (tmp_path / "voix.pth").write_bytes(b"ab")
    assert one and conv.signature() != one


def test_set_feel_changes_the_next_synthesis_and_the_signature(tmp_path):
    class Client(FakeClient):
        speed, intonation = 0.95, 0.8

    client = Client(tmp_path)
    speaker = Speaker(VoiceSettings(use_rvc=False), client)
    before = speaker.signature()
    speaker.set_feel(speed=1.1)
    assert (client.speed, client.intonation) == (1.1, 0.8)
    assert speaker.voice.speed == 1.1 and speaker.voice.intonation == 0.8
    assert speaker.signature() != before
    speaker.set_feel(intonation=1.0)
    assert (client.speed, client.intonation) == (1.1, 1.0)


LONG = "解。解析が完了しました。対象のファイルは四十二件です。危険要素を二件、検出しました。一件目は、入力値の検証が不足している関数です。実行しますか？"


def test_split_parts_keeps_the_text_and_starts_short():
    parts = split_parts(LONG)
    assert "".join(parts) == LONG and len(parts) >= 3
    assert parts[0] == "解。解析が完了しました。"  # « 解。 » alone would end before the next part is ready
    assert all(len(p) >= 20 for p in parts[1:])  # 「実行しますか？」 is said with the sentence before
    assert split_parts("告。依存関係を更新しました。テストはすべて成功しています。") == [
        "告。依存関係を更新しました。", "テストはすべて成功しています。"]


def test_split_parts_leaves_a_short_phrase_whole():
    for text in ("了。", "了。解析を開始します。", "告。現在、8時11分です。", ""):
        assert split_parts(text) == [text]


def test_parts_are_effected_over_the_end_of_the_part_before(tmp_path, monkeypatch):
    """Played one after the other they last as long as the phrase made at once: only the last one has the echo's end."""
    speaker = Speaker(VoiceSettings(use_rvc=False), FakeClient(tmp_path, seconds=1.5))
    whole = speaker.speak("一。二。", tmp_path / "whole.wav")
    one = speaker.speak("一。", tmp_path / "one.wav", after=tmp_path / "tail.wav")
    assert one.duration == pytest.approx(1.5, abs=0.001) and wav_duration(tmp_path / "tail.wav") == ECHO_S
    two = speaker.speak("二。", tmp_path / "two.wav", before=tmp_path / "tail.wav")
    assert one.duration + two.duration == pytest.approx(whole.duration, abs=0.001)


def test_a_part_in_another_format_than_the_one_before_is_still_said(tmp_path):
    """RVC failed for one part only: its sample rate is not the same, the echo of the part before is lost, not the part."""
    speaker = Speaker(VoiceSettings(use_rvc=False), FakeClient(tmp_path))
    tail = make_wav(tmp_path / "tail.wav", 1.0, rate=48000)
    assert speaker.speak("二。", tmp_path / "two.wav", before=tail).duration >= 0.4
