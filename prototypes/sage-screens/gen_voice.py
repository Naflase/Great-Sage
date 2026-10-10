"""Génère l'audio du prototype depuis les textes assets/voice/*.txt avec la voix de l'utilisateur.

Pour chaque <nom>.txt : kyoko_<nom>.wav (voix système macOS) et rvc_<nom>.wav (VOICEVOX + modèle RVC).
Idempotent (--force pour refaire). Ne fait JAMAIS échouer un aperçu ou un rendu : sort toujours en 0.
"""
from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
VOICE_DIR = HERE / "assets" / "voice"
README_HINT = "voir README, section 4 (Voix)"


def targets(voice_dir: Path) -> list[tuple[str, str, Path, Path]]:
    """(layer, name, text file, wav destination) for every .txt, kyoko first then rvc."""
    texts = sorted(voice_dir.glob("*.txt"))
    return [(layer, t.stem, t, voice_dir / f"{layer}_{t.stem}.wav") for layer in ("kyoko", "rvc") for t in texts]


def make_kyoko(text: str, dst: Path) -> None:
    from voice.speak import say_kyoko
    say_kyoko(text, dst)


def make_rvc(text: str, dst: Path) -> None:
    from dataclasses import replace
    from pathlib import Path as P

    from voice.config import load_settings
    from voice.rvc import RvcConverter
    from voice.speak import Speaker
    from voice.voicevox import VoicevoxClient, VoicevoxEngine

    s = load_settings()
    v = replace(s.voice, use_rvc=True)
    client = VoicevoxClient(s.voicevox_url, v.speaker, v.speed, v.intonation)
    engine = VoicevoxEngine(s.voicevox_engine, client)
    if not engine.ensure_running():
        raise RuntimeError("VOICEVOX indisponible")
    rvc = RvcConverter(P(s.rvc_dir), pitch=v.pitch)
    if not rvc.available():
        raise RuntimeError("aucun modèle RVC dans voices/rvc")
    result = Speaker(v, client, engine=engine, rvc=rvc).speak(text, dst)
    if result.voice != "voicevox+rvc":
        dst.unlink(missing_ok=True)
        raise RuntimeError("; ".join(result.warnings) or "conversion RVC non appliquée")


MAKERS = {"kyoko": make_kyoko, "rvc": make_rvc}
SKIP_HELP = {
    "kyoko": "voix Kyoko ignorée (macOS avec `say` et ffmpeg requis)",
    "rvc": "voix RVC ignorée (VOICEVOX et un modèle .pth dans voices/rvc requis)",
}


def generate(voice_dir: Path = VOICE_DIR, force: bool = False, makers=None, log=print) -> dict:
    """Run every layer; returns {"done": [...], "kept": [...], "skipped": [layer, ...]}."""
    makers = makers or MAKERS
    out = {"done": [], "kept": [], "skipped": []}
    dead: set[str] = set()
    for layer, _name, txt, dst in targets(voice_dir):
        if layer in dead:
            continue
        if dst.exists() and not force:
            out["kept"].append(dst.name)
            continue
        text = txt.read_text(encoding="utf-8").strip()
        if not text:
            continue
        try:
            makers[layer](text, dst)
            out["done"].append(dst.name)
        except Exception as e:  # any failure of one layer must not break the preview
            dst.unlink(missing_ok=True)
            dead.add(layer)
            out["skipped"].append(layer)
            log(f"[gen_voice] {SKIP_HELP[layer]} ({e}) : {README_HINT}")
    return out


def _relaunch_in_venv(argv: list[str]) -> None:
    py = ROOT / "runtime" / "rvc-venv" / "bin" / "python"
    if py.exists() and Path(sys.prefix).resolve() != (ROOT / "runtime" / "rvc-venv").resolve() \
            and not os.environ.get("GEN_VOICE_RELAUNCHED"):
        os.environ["GEN_VOICE_RELAUNCHED"] = "1"
        os.execv(str(py), [str(py), str(Path(__file__).resolve()), *argv])


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    parser = argparse.ArgumentParser(description="Génère l'audio du prototype depuis votre voix")
    parser.add_argument("--force", action="store_true", help="refaire les fichiers existants")
    args = parser.parse_args(argv)
    try:
        _relaunch_in_venv(argv)
        sys.path.insert(0, str(ROOT))
        from voice.env import apply_env_fixes
        apply_env_fixes()
        res = generate(force=args.force)
        print(f"[gen_voice] {len(res['done'])} généré(s), {len(res['kept'])} déjà présent(s)")
    except Exception as e:  # never fail the caller
        print(f"[gen_voice] génération audio ignorée ({e}) : {README_HINT}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
