import numpy as np

from voice.config import ListenSettings
from voice.listen import Listener, Segmenter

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
