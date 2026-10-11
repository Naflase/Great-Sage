import json
import queue
import sys
import wave
from pathlib import Path
import threading
from collections import deque
from typing import Callable

import numpy as np

from voice.config import ListenSettings
from voice.keywords import Heard, classify, normalize

RATE = 16000
FRAME = 512  # silero-vad expects 512-sample frames at 16 kHz
MAX_QUEUE = 160  # ~5 s of audio; older frames are dropped if the worker falls behind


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
WAKE_HINT = "Grand Sage, Great Sage, Raphael, Claude Code."
_HINT_WORDS = set(normalize(WAKE_HINT).split())
_WAKE_WORDS = {"grand", "great", "sage"}


def is_hint_echo(text: str) -> bool:
    """Whisper sometimes regurgitates its prompt on noise; a bare "Grand Sage" is still a real wake."""
    words = set(normalize(text).split())
    return bool(words) and words <= _HINT_WORDS and bool(words - _WAKE_WORDS)


def text_from_result(result: dict) -> str:
    """Keep only segments Whisper believes contain speech."""
    segments = result.get("segments") or []
    if not segments:
        return str(result.get("text", "")).strip()
    kept = [s for s in segments if not (s.get("no_speech_prob", 0.0) > 0.6 and s.get("avg_logprob", 0.0) < -1.0)]
    return " ".join(str(s.get("text", "")).strip() for s in kept).strip()


class Transcriber:
    def __init__(self, model: str, language: str, hint: str = WAKE_HINT):
        self.model, self.language, self.hint = model, language, hint
        self.last_raw = ""  # unfiltered Whisper text, for --debug-audio

    def transcribe(self, audio: np.ndarray) -> str:
        import mlx_whisper

        result = mlx_whisper.transcribe(audio.astype(np.float32), path_or_hf_repo=self.model,
                                        language=self.language, condition_on_previous_text=False,
                                        initial_prompt=self.hint)
        self.last_raw = str(result.get("text", ""))
        return text_from_result(result)


class Listener:
    """Microphone → VAD → Whisper → classify → on_heard(Heard). Frames are processed on a worker thread."""

    def __init__(self, settings: ListenSettings, on_heard: Callable[[Heard], None], vad=None, transcriber=None,
                 debug_dir: Path | None = None):
        self.on_heard = on_heard
        self.debug_dir = debug_dir
        self._debug_count = 0
        self.vad = vad
        self.transcriber = transcriber or Transcriber(settings.model, settings.language)
        self.segmenter = Segmenter(threshold=settings.threshold, silence_ms=settings.silence_ms)
        self.paused = False
        self.variants = list(getattr(settings, "wake_variants", []))
        self.last_error: str | None = None
        self._frames: queue.Queue = queue.Queue(maxsize=MAX_QUEUE)
        self._lock = threading.Lock()  # guards segmenter state between the worker and pause/resume
        self._stream = None
        self._worker: threading.Thread | None = None
        self._running = False

    def set_language(self, language: str) -> None:
        """Change Whisper's language for subsequent utterances without restarting audio."""
        if language not in ("fr", "en"):
            raise ValueError("language must be fr or en")
        self.transcriber.language = language

    @property
    def alive(self) -> bool:
        return self._worker is not None and self._worker.is_alive()

    def _drain(self) -> None:
        while True:
            try:
                self._frames.get_nowait()
            except queue.Empty:
                return

    def pause(self) -> None:
        with self._lock:
            self.paused = True
            self.segmenter.reset()

    def resume(self) -> None:
        with self._lock:
            self._drain()  # audio captured while the Sage was speaking is not the user's
            self.segmenter.reset()
            self.paused = False

    def process_frame(self, frame: np.ndarray) -> None:
        with self._lock:
            if self.paused:
                return
            utterance = self.segmenter.push(frame, self.vad(frame))
        if utterance is None:
            return
        text = (self.transcriber.transcribe(utterance) or "").strip()
        if self.debug_dir is not None:
            self._record(utterance, text)
        if text and not self.paused and not is_hint_echo(text):
            self.on_heard(classify(text, self.variants))

    def _record(self, utterance: np.ndarray, text: str) -> None:
        self.debug_dir.mkdir(parents=True, exist_ok=True)
        self._debug_count += 1
        name = f"{self._debug_count:04d}.wav"
        with wave.open(str(self.debug_dir / name), "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(RATE)
            w.writeframes((np.clip(utterance, -1, 1) * 32767).astype(np.int16).tobytes())
        heard = classify(text, self.variants)
        entry = {"file": name, "seconds": round(len(utterance) / RATE, 2), "text": text,
                 "raw": getattr(self.transcriber, "last_raw", text), "wake": heard.wake, "command": heard.command,
                 "echo_filtered": bool(text) and is_hint_echo(text)}
        with open(self.debug_dir / "heard.jsonl", "a", encoding="utf-8") as f:
            f.write(json.dumps(entry, ensure_ascii=False) + "\n")

    def _handle(self, frame: np.ndarray) -> None:
        try:
            self.process_frame(frame)
        except Exception as e:  # one bad utterance must not make the Sage deaf
            self.last_error = str(e)
            print(f"[voice] erreur d'écoute: {e}", file=sys.stderr)

    def _on_audio(self, indata, frames, time_info, status) -> None:
        if self.paused:
            return
        frame = indata[:, 0].copy()
        try:
            self._frames.put_nowait(frame)
        except queue.Full:
            try:
                self._frames.get_nowait()
            except queue.Empty:
                pass
            try:
                self._frames.put_nowait(frame)
            except queue.Full:
                pass

    def _loop(self) -> None:
        while self._running:
            try:
                frame = self._frames.get(timeout=0.2)
            except queue.Empty:
                continue
            self._handle(frame)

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
