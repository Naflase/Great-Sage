import numpy as np
import pytest

from voice.config import ListenSettings
from voice.listen import Listener, Segmenter, text_from_result

FRAME = 512  # 32 ms at 16 kHz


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


class FlakyTranscriber:
    def __init__(self):
        self.calls = 0

    def transcribe(self, audio):
        self.calls += 1
        if self.calls == 1:
            raise RuntimeError("mlx exploded")
        return "Grand Sage, analyse"


def test_worker_survives_transcriber_exception():
    """Review I-1: one failing transcription must not kill listening forever."""
    heard = []
    listener = Listener(ListenSettings(silence_ms=320), heard.append, vad=FakeVad(), transcriber=FlakyTranscriber())
    for p in [0.9] * 20 + [0.0] * 10 + [0.9] * 20 + [0.0] * 10:
        listener._handle(np.full(FRAME, p, dtype=np.float32))
    assert listener.last_error == "mlx exploded"
    assert len(heard) == 1 and heard[0].wake


def audio_block(value=0.9):
    return np.full((FRAME, 1), value, dtype=np.float32)


def test_frames_captured_while_paused_are_dropped():
    """Review I-2: the Sage's own voice must not be queued while listening is off."""
    listener, _ = make_listener("x")
    listener.pause()
    listener._on_audio(audio_block(), FRAME, None, None)
    assert listener._frames.qsize() == 0


def test_resume_drains_backlog():
    listener, _ = make_listener("x")
    for _ in range(3):
        listener._on_audio(audio_block(), FRAME, None, None)
    listener.pause()
    listener.resume()
    assert listener._frames.qsize() == 0


def test_frame_queue_is_bounded():
    listener, _ = make_listener("x")
    for _ in range(1000):
        listener._on_audio(audio_block(), FRAME, None, None)
    assert listener._frames.qsize() <= 160


@pytest.mark.parametrize("text", ["Grand Sage, Raphael, Claude Code.", "Raphael.", "Claude Code"])
def test_hint_echo_is_discarded(text):
    """Review I-5: Whisper regurgitating its vocabulary hint is not the user speaking."""
    listener, heard = make_listener(text)
    run(listener, [0.9] * 20 + [0.0] * 10)
    assert heard == []


def test_bare_wake_word_is_not_treated_as_echo():
    listener, heard = make_listener("Grand Sage.")
    run(listener, [0.9] * 20 + [0.0] * 10)
    assert len(heard) == 1 and heard[0].wake and heard[0].command == ""


def test_text_from_result_drops_non_speech_segments():
    result = {"text": "Grand Sage merci", "segments": [
        {"text": " Grand Sage", "no_speech_prob": 0.1, "avg_logprob": -0.3},
        {"text": " merci", "no_speech_prob": 0.9, "avg_logprob": -1.5},
    ]}
    assert text_from_result(result) == "Grand Sage"


def test_text_from_result_without_segments():
    assert text_from_result({"text": "  oui "}) == "oui"


def test_debug_dir_records_each_utterance_and_raw_transcript(tmp_path):
    """Diagnosing real-mic misses needs the exact audio and the unfiltered Whisper output."""
    import json
    import wave

    heard = []
    listener = Listener(ListenSettings(silence_ms=320), heard.append, vad=FakeVad(),
                        transcriber=FakeTranscriber("Analyse ce projet."), debug_dir=tmp_path)
    run(listener, [0.9] * 20 + [0.0] * 10)
    wavs = sorted(tmp_path.glob("*.wav"))
    assert len(wavs) == 1
    with wave.open(str(wavs[0])) as w:
        assert w.getframerate() == 16000 and w.getnframes() > 0
    log = [json.loads(line) for line in (tmp_path / "heard.jsonl").read_text().splitlines()]
    assert log[0]["file"] == wavs[0].name and log[0]["text"] == "Analyse ce projet." and log[0]["wake"] is False
