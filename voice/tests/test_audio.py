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
