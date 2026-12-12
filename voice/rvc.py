import tempfile
import threading
import wave
from pathlib import Path

from voice.env import allow_hubert_checkpoint


class RvcError(RuntimeError):
    pass


def find_model(model_dir: Path) -> tuple[Path, Path | None] | None:
    if not model_dir.is_dir():
        return None
    pths = sorted(model_dir.glob("*.pth"))
    if not pths:
        return None
    indexes = sorted(model_dir.glob("*.index"))
    return pths[0], (indexes[0] if indexes else None)


class RvcConverter:
    """Loads the user's RVC model lazily; reloads it when the files in the folder change."""

    def __init__(self, model_dir: Path, pitch: int = 0, device: str = "mps:0", fallback_dir: Path | None = None):
        self.model_dir = model_dir
        self.fallback_dir = fallback_dir  # searched while model_dir holds no model
        self.pitch = pitch
        self.device = device
        self._rvc = None
        self._loaded_key: tuple | None = None
        self._lock = threading.Lock()  # one conversion at a time: the warm-up has its own thread

    def _find(self) -> tuple[Path, Path | None] | None:
        return find_model(self.model_dir) or (find_model(self.fallback_dir) if self.fallback_dir else None)

    def available(self) -> bool:
        return self._find() is not None

    def signature(self) -> str:
        """Identity of the model files: a new or edited model changes it (prepared phrases are redone)."""
        found = self._find()
        if found is None:
            return ""
        parts = []
        for path in found:
            if path is None:
                continue
            try:
                stat = path.stat()
            except OSError:
                return ""
            parts.append(f"{path.name}:{stat.st_size}:{stat.st_mtime_ns}")
        return "|".join(parts)

    def _load(self, pth: Path, index: Path | None):
        key = tuple((path, path.stat().st_size, path.stat().st_mtime_ns) for path in (pth, index) if path is not None)
        if self._rvc is not None and self._loaded_key == key:
            return self._rvc
        allow_hubert_checkpoint()
        from rvc_python.infer import RVCInference

        rvc = RVCInference(device=self.device)
        rvc.load_model(str(pth), version="v2", index_path=str(index) if index else "")
        self._rvc, self._loaded_key = rvc, key
        return rvc

    def warm_up(self) -> None:
        """Load now what the first phrase would wait for: the pitch and HuBERT models only load at the first conversion."""
        if not self.available():
            return
        try:
            with tempfile.TemporaryDirectory() as folder:
                src = Path(folder) / "silence.wav"
                with wave.open(str(src), "wb") as w:
                    w.setnchannels(1)
                    w.setsampwidth(2)
                    w.setframerate(24000)
                    w.writeframes(bytes(2 * 2 * 24000))  # two seconds
                self.convert(src, Path(folder) / "out.wav")
        except Exception:  # the first phrase meets the same problem and reports it
            pass

    def convert(self, src: Path, dst: Path) -> None:
        with self._lock:
            self._convert(src, dst)

    def _convert(self, src: Path, dst: Path) -> None:
        found = self._find()
        if found is None:
            raise RvcError(f"aucun modèle .pth dans {self.model_dir}")
        pth, index = found
        rvc = self._load(pth, index)
        wav = rvc.vc.vc_single(
            sid=0, input_audio_path=str(src), f0_up_key=self.pitch, f0_method="rmvpe",
            file_index=str(index) if index else "", index_rate=0.6, filter_radius=3,
            resample_sr=0, rms_mix_rate=0.25, protect=0.33, f0_file="", file_index2="",
        )
        if isinstance(wav, tuple):  # rvc-python reports failures as (traceback_text, (None, None))
            raise RvcError(str(wav[0])[-500:])
        from scipy.io import wavfile

        wavfile.write(str(dst), rvc.vc.tgt_sr, wav)
