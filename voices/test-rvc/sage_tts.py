"""Prototype voice chain: VOICEVOX (base) -> RVC (voices/rvc model) -> inner-voice effect.

Usage: python sage_tts.py OUT_DIR name1=text1 name2=text2 ...
Run from the project root with the rvc-venv interpreter and
KMP_DUPLICATE_LIB_OK=TRUE OMP_NUM_THREADS=1 (faiss/torch OpenMP clash on macOS).
"""
import glob
import json
import subprocess
import sys
import urllib.parse
import urllib.request
from pathlib import Path

import torch
from fairseq.data.dictionary import Dictionary

torch.serialization.add_safe_globals([Dictionary])  # needed to load hubert_base.pt on torch >= 2.6
from rvc_python.infer import RVCInference  # noqa: E402
from scipy.io import wavfile  # noqa: E402

VOICEVOX = "http://127.0.0.1:50021"
SPEAKER = 30  # No.7 アナウンス
EFFECT = "highpass=f=120,aecho=0.8:0.6:45|90:0.35|0.2,aecho=0.8:0.5:600:0.12,volume=14dB,alimiter=limit=0.8"


def voicevox(text: str, out: Path) -> None:
    q = urllib.parse.quote(text)
    with urllib.request.urlopen(urllib.request.Request(f"{VOICEVOX}/audio_query?speaker={SPEAKER}&text={q}", method="POST")) as r:
        query = json.load(r)
    query["speedScale"] = 0.95
    query["intonationScale"] = 0.8
    req = urllib.request.Request(f"{VOICEVOX}/synthesis?speaker={SPEAKER}", data=json.dumps(query).encode(),
                                 headers={"Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(req) as r:
        out.write_bytes(r.read())


def main() -> None:
    out_dir = Path(sys.argv[1])
    out_dir.mkdir(parents=True, exist_ok=True)
    pth = glob.glob("voices/rvc/*.pth")[0]
    idx = (glob.glob("voices/rvc/*.index") or [""])[0]
    rvc = RVCInference(device="mps:0")
    rvc.load_model(pth, version="v2", index_path=idx)
    for arg in sys.argv[2:]:
        name, text = arg.split("=", 1)
        base, conv, final = out_dir / f"{name}_base.wav", out_dir / f"{name}_rvc.wav", out_dir / f"{name}.wav"
        voicevox(text, base)
        wav = rvc.vc.vc_single(sid=0, input_audio_path=str(base), f0_up_key=0, f0_method="rmvpe", file_index=idx,
                               index_rate=0.6, filter_radius=3, resample_sr=0, rms_mix_rate=0.25, protect=0.33,
                               f0_file="", file_index2="")
        if isinstance(wav, tuple):
            raise RuntimeError(wav[0])
        wavfile.write(conv, rvc.vc.tgt_sr, wav)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(conv), "-af", EFFECT, "-ar", "48000", str(final)], check=True)
        base.unlink()
        conv.unlink()
        print("ok", final)


if __name__ == "__main__":
    main()
