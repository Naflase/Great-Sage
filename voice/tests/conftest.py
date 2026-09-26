import wave
from pathlib import Path

import numpy as np


def make_wav(path: Path, seconds: float, rate: int = 24000, freq: float = 440.0) -> Path:
    """Write a mono 16-bit sine WAV (stand-in for synthesized speech)."""
    t = np.arange(int(seconds * rate)) / rate
    samples = (0.3 * np.sin(2 * np.pi * freq * t) * 32767).astype(np.int16)
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(samples.tobytes())
    return path
