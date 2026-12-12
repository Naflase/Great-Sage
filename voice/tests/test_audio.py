import wave

import numpy as np
import pytest

from voice.audio import AudioError, apply_effect, build_filter, concat_wavs, cut_tail, wav_duration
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


def _frames(path):
    with wave.open(str(path)) as w:
        return w.getparams()[:3], w.readframes(w.getnframes())


def test_concat_keeps_every_sample_and_starts_no_program(tmp_path, monkeypatch):
    monkeypatch.setattr("voice.audio._ffmpeg", lambda args: pytest.fail("ffmpeg lancé"))
    a, b = make_wav(tmp_path / "a.wav", 0.5), make_wav(tmp_path / "b.wav", 0.7, freq=300)
    concat_wavs([a, b], tmp_path / "ab.wav")
    assert _frames(tmp_path / "ab.wav") == (_frames(a)[0], _frames(a)[1] + _frames(b)[1])


def test_concat_refuses_mixed_formats_and_bad_files(tmp_path):
    a, b = make_wav(tmp_path / "a.wav", 0.5), make_wav(tmp_path / "b.wav", 0.5, rate=48000)
    (tmp_path / "bad.wav").write_bytes(b"not audio")
    for parts in ([a, b], [tmp_path / "bad.wav"]):
        with pytest.raises(AudioError):
            concat_wavs(parts, tmp_path / "out.wav")


def test_effect_made_in_two_parts_is_the_effect_of_the_whole(tmp_path):
    """The echo of the first part goes on over the second, as when both are made together."""
    a, b = make_wav(tmp_path / "a.wav", 1.5, rate=48000), make_wav(tmp_path / "b.wav", 1.0, rate=48000, freq=300)
    concat_wavs([a, b], tmp_path / "ab.wav")
    apply_effect(tmp_path / "ab.wav", tmp_path / "whole.wav", 1.0)
    cut_tail(a, tmp_path / "tail.wav", 1.0)
    apply_effect(a, tmp_path / "one.wav", 1.0, ends=False)
    concat_wavs([tmp_path / "tail.wav", b], tmp_path / "tail+b.wav")
    apply_effect(tmp_path / "tail+b.wav", tmp_path / "two.wav", 1.0, skip=1.0)
    assert wav_duration(tmp_path / "one.wav") == pytest.approx(1.5, abs=0.001)
    whole = np.frombuffer(_frames(tmp_path / "whole.wav")[1], np.int16).astype(int)
    parts = np.frombuffer(_frames(tmp_path / "one.wav")[1] + _frames(tmp_path / "two.wav")[1], np.int16).astype(int)
    assert len(whole) == len(parts)
    assert np.abs(whole - parts).max() <= 40  # about 0.1 % of full scale


def test_apply_effect_bad_input_raises(tmp_path):
    bad = tmp_path / "bad.wav"
    bad.write_bytes(b"not audio")
    with pytest.raises(AudioError):
        apply_effect(bad, tmp_path / "x.wav", 1.0)
