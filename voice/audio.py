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


def apply_effect(src: Path, dst: Path, intensity: float, skip: float = 0.0, ends: bool = True) -> None:
    """
    A phrase sent in parts: `skip` drops the first seconds of the result (the end of the part before, there for its echo),
    `ends=False` stops at the end of the source (its echo goes on over the next part).
    """
    graph = build_filter(intensity)
    if skip or not ends:
        graph += f",atrim=start={skip:.6f}" + ("" if ends else f":end={wav_duration(src):.6f}") + ",asetpts=PTS-STARTPTS"
    _ffmpeg(["-i", str(src), "-af", graph, "-ar", "48000", "-ac", "1", str(dst)])


def _read(path: Path) -> tuple[tuple, bytes]:
    try:
        with wave.open(str(path)) as w:
            return w.getparams()[:3], w.readframes(w.getnframes())
    except (wave.Error, EOFError, OSError) as e:
        raise AudioError(f"fichier audio illisible: {e}") from e


def _write(path: Path, form: tuple, frames: bytes) -> None:
    with wave.open(str(path), "wb") as w:
        w.setnchannels(form[0])
        w.setsampwidth(form[1])
        w.setframerate(form[2])
        w.writeframes(frames)


def concat_wavs(parts: list[Path], dst: Path) -> None:
    """Every part comes from the same voice, in the same format: the samples are put end to end, unchanged."""
    read = [_read(p) for p in parts]
    if len({form for form, _ in read}) != 1:
        raise AudioError("formats audio différents")
    _write(dst, read[0][0], b"".join(frames for _, frames in read))


def cut_tail(src: Path, dst: Path, seconds: float) -> None:
    """The last `seconds` of `src` (all of it when it is shorter)."""
    form, frames = _read(src)
    _write(dst, form, frames[-int(seconds * form[2]) * form[0] * form[1]:])


def wav_duration(path: Path) -> float:
    with wave.open(str(path)) as w:
        return w.getnframes() / float(w.getframerate())
