import importlib.util
from pathlib import Path

_SPEC = importlib.util.spec_from_file_location(
    "gen_voice", Path(__file__).resolve().parents[2] / "prototypes/sage-screens/gen_voice.py")
gen_voice = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(gen_voice)


def _texts(d: Path):
    (d / "a_ack.txt").write_text("了解", encoding="utf-8")
    (d / "e_res.txt").write_text("完了", encoding="utf-8")


def _maker(calls):
    def make(text, dst):
        calls.append(dst.name)
        dst.write_bytes(b"RIFF")
    return make


def test_file_naming(tmp_path):
    _texts(tmp_path)
    names = [t[3].name for t in gen_voice.targets(tmp_path)]
    assert names == ["kyoko_a_ack.wav", "kyoko_e_res.wav", "rvc_a_ack.wav", "rvc_e_res.wav"]


def test_skip_existing_and_force(tmp_path):
    _texts(tmp_path)
    (tmp_path / "kyoko_a_ack.wav").write_bytes(b"old")
    calls = []
    m = {"kyoko": _maker(calls), "rvc": _maker(calls)}
    res = gen_voice.generate(tmp_path, makers=m, log=lambda *_: None)
    assert "kyoko_a_ack.wav" in res["kept"] and "kyoko_a_ack.wav" not in calls
    assert (tmp_path / "kyoko_a_ack.wav").read_bytes() == b"old"
    gen_voice.generate(tmp_path, force=True, makers=m, log=lambda *_: None)
    assert (tmp_path / "kyoko_a_ack.wav").read_bytes() == b"RIFF"


def test_unavailable_layer_is_skipped_gracefully(tmp_path):
    _texts(tmp_path)
    logs = []

    def boom(text, dst):
        raise RuntimeError("VOICEVOX indisponible")

    res = gen_voice.generate(tmp_path, makers={"kyoko": _maker([]), "rvc": boom}, log=logs.append)
    assert res["skipped"] == ["rvc"]
    assert len(logs) == 1 and "README" in logs[0]
    assert not list(tmp_path.glob("rvc_*.wav"))
    assert len(list(tmp_path.glob("kyoko_*.wav"))) == 2


def test_main_never_fails(monkeypatch):
    monkeypatch.setattr(gen_voice, "_relaunch_in_venv", lambda argv: None)
    monkeypatch.setattr(gen_voice, "generate", lambda **kw: (_ for _ in ()).throw(RuntimeError("x")))
    assert gen_voice.main([]) == 0
