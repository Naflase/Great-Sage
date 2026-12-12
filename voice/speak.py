import json
import re
import shutil
import subprocess
from dataclasses import asdict, dataclass, field, replace
from pathlib import Path
from typing import Callable

from voice.audio import AudioError, apply_effect, concat_wavs, cut_tail, wav_duration
from voice.config import VoiceSettings
from voice.rvc import RvcError
from voice.voicevox import VoicevoxError

_SENTENCE_END = re.compile(r"(?<=[。！？!?])")
# A phrase is sent in parts of whole sentences. Each must last longer than the next one takes to make (about 0.15 s per
# second of sound plus 0.8 s): the first is short to be heard soon (some 2 s of sound), the next ones longer (some 3 s).
FIRST_PART_CHARS = 10
NEXT_PART_CHARS = 20
ECHO_S = 1.0  # more than the effect's longest echo (0.69 s)


class SpeakError(RuntimeError):
    pass


@dataclass
class SpeakResult:
    path: Path
    duration: float
    voice: str
    warnings: list[str] = field(default_factory=list)
    degraded: bool = False  # a step failed this time: the same phrase may sound better at the next try


def split_sentences(text: str, max_len: int = 120) -> list[str]:
    """Split Japanese text after 。！？ so VOICEVOX never gets one huge request."""
    out: list[str] = []
    for part in (p.strip() for p in _SENTENCE_END.split(text)):
        while len(part) > max_len:
            cut = part.rfind("、", 0, max_len)
            cut = cut + 1 if cut > 0 else max_len
            out.append(part[:cut])
            part = part[cut:].strip()
        if part:
            out.append(part)
    return out


def split_parts(text: str) -> list[str]:
    """Group the sentences into parts played one after the other; their whole is the text."""
    parts = [""]
    for sentence in _SENTENCE_END.split(text):
        if len(parts[-1]) >= (FIRST_PART_CHARS if len(parts) == 1 else NEXT_PART_CHARS):
            parts.append("")
        parts[-1] += sentence
    if len(parts) > 1 and len(parts[-1]) < FIRST_PART_CHARS:  # a word or two: not worth a part
        last = parts.pop()
        parts[-1] += last
    return parts


def say_kyoko(text: str, dst: Path) -> None:
    """Last-resort voice: macOS built-in Japanese voice."""
    aiff = dst.with_suffix(".aiff")
    try:
        subprocess.run(["say", "-v", "Kyoko", "-r", "170", "-o", str(aiff), text], check=True, capture_output=True)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(aiff), "-ar", "48000", "-ac", "1", str(dst)],
                       check=True, capture_output=True)
    except (subprocess.CalledProcessError, OSError) as e:
        raise SpeakError(f"voix de secours Kyoko indisponible: {e}") from e
    finally:
        aiff.unlink(missing_ok=True)


class Speaker:
    def __init__(self, voice: VoiceSettings, client, engine=None, rvc=None,
                 kyoko: Callable[[str, Path], None] = say_kyoko):
        self.voice, self.client, self.engine, self.rvc, self.kyoko = voice, client, engine, rvc, kyoko

    def set_feel(self, speed: float | None = None, intonation: float | None = None) -> None:
        """Speed and intonation take effect on the next synthesis (and change the signature)."""
        changes = {k: v for k, v in (("speed", speed), ("intonation", intonation)) if v is not None}
        self.voice = replace(self.voice, **changes)
        for key, value in changes.items():
            setattr(self.client, key, value)

    def signature(self) -> str:
        """Everything that changes how a phrase sounds: voice settings and the RVC model."""
        rvc = ""
        if self.voice.use_rvc and self.rvc is not None and hasattr(self.rvc, "signature"):
            rvc = self.rvc.signature()
        return json.dumps({"voice": asdict(self.voice), "rvc": rvc}, sort_keys=True)

    def _voicevox_to(self, text: str, dst: Path, work: Path) -> None:
        parts = []
        for i, sentence in enumerate(split_sentences(text)):
            p = work / f"part{i}.wav"
            p.write_bytes(self.client.synthesize(sentence))
            parts.append(p)
        concat_wavs(parts, dst)

    def speak(self, text: str, out: Path, before: Path | None = None, after: Path | None = None) -> SpeakResult:
        """One part of a longer phrase: `before` is the end of the part before, `after` is where to leave the end of this one."""
        text = text.strip()
        if not text:
            raise SpeakError("texte vide")
        work = out.parent / f"{out.stem}.parts"
        work.mkdir(parents=True, exist_ok=True)
        warnings: list[str] = []
        degraded = False
        try:
            base = work / "base.wav"
            voice = "voicevox"
            try:
                try:
                    self._voicevox_to(text, base, work)
                except VoicevoxError:
                    if not (self.engine and self.engine.ensure_running()):
                        raise
                    self._voicevox_to(text, base, work)
            except (VoicevoxError, AudioError) as e:
                warnings.append(f"voicevox: {e}")
                self.kyoko(text, base)
                voice, degraded = "kyoko", True

            stage = base
            if voice == "voicevox" and self.voice.use_rvc and self.rvc is not None:
                if not self.rvc.available():
                    warnings.append("rvc: aucun modèle dans voices/rvc, voix VOICEVOX utilisée")
                else:
                    try:
                        self.rvc.convert(base, work / "rvc.wav")
                        stage, voice = work / "rvc.wav", "voicevox+rvc"
                    except RvcError as e:
                        warnings.append(f"rvc: {e}")
                        degraded = True

            try:
                if after is not None:
                    cut_tail(stage, after, ECHO_S)
                skip = 0.0
                if before is not None:
                    try:
                        concat_wavs([before, stage], work / "joined.wav")
                        stage, skip = work / "joined.wav", wav_duration(before)
                    except AudioError:  # another format (RVC failed for one of the two): only the echo is lost
                        pass
                apply_effect(stage, out, self.voice.effect, skip=skip, ends=after is None)
            except AudioError as e:
                raise SpeakError(f"effet audio impossible: {e}") from e
            return SpeakResult(path=out, duration=wav_duration(out), voice=voice, warnings=warnings, degraded=degraded)
        finally:
            shutil.rmtree(work, ignore_errors=True)
