import threading
import time

import pytest

from voice.rvc import RvcConverter, RvcError, find_model


def test_find_model_none_when_empty(tmp_path):
    (tmp_path / "LISEZMOI.txt").write_text("x")
    assert find_model(tmp_path) is None


def test_find_model_without_index(tmp_path):
    (tmp_path / "voice.pth").write_bytes(b"x")
    assert find_model(tmp_path) == (tmp_path / "voice.pth", None)


def test_find_model_with_index_and_spaces_in_names(tmp_path):
    pth = tmp_path / "videoplayback (vocal)_checkpoint_150e.pth"
    idx = tmp_path / "videoplayback (vocal).index"
    pth.write_bytes(b"x")
    idx.write_bytes(b"x")
    assert find_model(tmp_path) == (pth, idx)


def test_find_model_missing_dir(tmp_path):
    assert find_model(tmp_path / "nope") is None


def test_convert_without_model_raises(tmp_path):
    conv = RvcConverter(tmp_path)
    assert conv.available() is False
    with pytest.raises(RvcError, match="aucun modèle"):
        conv.convert(tmp_path / "in.wav", tmp_path / "out.wav")


def test_the_project_folder_is_used_while_the_user_folder_has_no_model(tmp_path):
    """An app packaged after the model was put in the project must still speak with it."""
    user, project = tmp_path / "user", tmp_path / "project"
    project.mkdir()
    conv = RvcConverter(user, fallback_dir=project)
    assert conv.available() is False and conv.signature() == ""
    (project / "old.pth").write_bytes(b"a")  # each is found as soon as it is there, without a restart
    assert conv.available() is True and conv.signature().startswith("old.pth:")
    user.mkdir()
    (user / "new.pth").write_bytes(b"b")
    assert conv.signature().startswith("new.pth:")


def test_warm_up_never_overlaps_a_phrase_and_never_fails(tmp_path, monkeypatch):
    """It runs beside the start of VOICEVOX: the first phrase waits for it instead of loading a second copy."""
    running, seen = [], []

    def convert(self, src, dst):
        running.append(src)
        seen.append(len(running))
        time.sleep(0.1)
        running.pop()

    monkeypatch.setattr(RvcConverter, "_convert", convert)
    conv = RvcConverter(tmp_path)
    conv.warm_up()  # no model: nothing to do
    assert seen == []
    (tmp_path / "sage.pth").write_bytes(b"x")
    threads = [threading.Thread(target=conv.warm_up),
               threading.Thread(target=conv.convert, args=(tmp_path / "a.wav", tmp_path / "b.wav"))]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert seen == [1, 1]

    def broken(self, src, dst):
        raise RuntimeError("torch")
    monkeypatch.setattr(RvcConverter, "_convert", broken)
    conv.warm_up()  # the first phrase will report it
