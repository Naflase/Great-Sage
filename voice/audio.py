import subprocess
import wave
from pathlib import Path


class AudioError(RuntimeError):
    pass


def build_filter(intensity: float) -> str:
    """ffmpeg filter for the "inner voice" effect; 1.0 reproduces the validated prototype."""
    e = max(0.0, min(1.0, intensity))
    if e == 0.0:
        return "highpass=f=120,alimiter=limit=0.8"
    return (
        f"highpass=f=120,aecho=0.8:0.6:45|90:{0.35 * e:.3f}|{0.2 * e:.3f},"
        f"aecho=0.8:0.5:600:{0.12 * e:.3f},volume=14dB,alimiter=limit=0.8"
    )


def _ffmpeg(args: list[str]) -> None:
    proc = subprocess.run(["ffmpeg", "-v", "error", "-y", *args], capture_output=True, text=True)
    if proc.returncode != 0:
        raise AudioError(proc.stderr.strip() or f"ffmpeg exited with {proc.returncode}")


def apply_effect(src: Path, dst: Path, intensity: float) -> None:
    _ffmpeg(["-i", str(src), "-af", build_filter(intensity), "-ar", "48000", "-ac", "1", str(dst)])


def concat_wavs(parts: list[Path], dst: Path) -> None:
    inputs = [arg for p in parts for arg in ("-i", str(p))]
    graph = "".join(f"[{i}:a]" for i in range(len(parts))) + f"concat=n={len(parts)}:v=0:a=1"
    _ffmpeg([*inputs, "-filter_complex", graph, "-ac", "1", str(dst)])


def wav_duration(path: Path) -> float:
    with wave.open(str(path)) as w:
        return w.getnframes() / float(w.getframerate())
