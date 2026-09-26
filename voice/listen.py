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


# Whisper has no prior for the rare phrase "Grand Sage" (heard as "de Vansage"). The hint must be a plain
# word list: example sentences get hallucinated on silence (false wake + command).
WAKE_HINT = "Grand Sage, Raphael, Claude Code."


class Transcriber:
    def __init__(self, model: str, language: str, hint: str = WAKE_HINT):
        self.model, self.language, self.hint = model, language, hint

    def transcribe(self, audio: np.ndarray) -> str:
        import mlx_whisper

        result = mlx_whisper.transcribe(audio.astype(np.float32), path_or_hf_repo=self.model,
                                        language=self.language, condition_on_previous_text=False,
                                        initial_prompt=self.hint)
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
        text = (self.transcriber.transcribe(utterance) or "").strip()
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
