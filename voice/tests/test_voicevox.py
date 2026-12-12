import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from voice.voicevox import VoicevoxClient, VoicevoxEngine, VoicevoxError


class FakeVoicevox(BaseHTTPRequestHandler):
    calls: list = []

    def log_message(self, *args):
        pass

    def _reply(self, code, body, ctype="application/json"):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/version":
            self._reply(200, b'"0.25.2"')
        else:
            self._reply(404, b"")

    def do_POST(self):
        length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(length) if length else b""
        FakeVoicevox.calls.append((self.path, body))
        if self.path.startswith("/audio_query"):
            self._reply(200, json.dumps({"speedScale": 1.0, "intonationScale": 1.0, "accent_phrases": []}).encode())
        elif self.path.startswith("/synthesis"):
            self._reply(200, b"RIFF0000WAVEfake", "audio/wav")
        else:
            self._reply(422, b'{"detail":"bad"}')


@pytest.fixture
def fake_server():
    FakeVoicevox.calls = []
    server = ThreadingHTTPServer(("127.0.0.1", 0), FakeVoicevox)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_address[1]}"
    server.shutdown()


def test_is_alive(fake_server):
    assert VoicevoxClient(fake_server, 30, 0.95, 0.8).is_alive() is True


def test_is_alive_false_when_down():
    assert VoicevoxClient("http://127.0.0.1:9", 30, 0.95, 0.8).is_alive() is False


def test_synthesize_applies_speaker_speed_intonation(fake_server):
    audio = VoicevoxClient(fake_server, 14, 0.95, 0.8).synthesize("了。解析を開始します。")
    assert audio.startswith(b"RIFF")
    (q_path, _), (s_path, s_body) = FakeVoicevox.calls
    assert q_path.startswith("/audio_query?speaker=14&text=")
    assert s_path == "/synthesis?speaker=14"
    query = json.loads(s_body)
    assert query["speedScale"] == 0.95 and query["intonationScale"] == 0.8


def test_synthesize_raises_when_down():
    with pytest.raises(VoicevoxError):
        VoicevoxClient("http://127.0.0.1:9", 30, 0.95, 0.8, timeout=1).synthesize("告。")


def test_engine_already_running_does_not_start_process(fake_server):
    engine = VoicevoxEngine("/does/not/exist", VoicevoxClient(fake_server, 30, 0.95, 0.8))
    assert engine.ensure_running() is True
    assert engine.process is None


def test_engine_missing_binary_returns_false():
    engine = VoicevoxEngine("/does/not/exist", VoicevoxClient("http://127.0.0.1:9", 30, 0.95, 0.8), start_timeout=1)
    assert engine.ensure_running() is False


def _script(tmp_path, body):
    path = tmp_path / "run"
    path.write_text("#!/bin/sh\n" + body + "\n")
    path.chmod(0o755)
    return str(path)


def test_engine_start_timeout_kills_half_started_process(tmp_path):
    """Review I-3: a slow start must not leave an orphan engine behind."""
    engine = VoicevoxEngine(_script(tmp_path, "sleep 30"), VoicevoxClient("http://127.0.0.1:9", 30, 0.95, 0.8),
                            start_timeout=1)
    assert engine.ensure_running() is False
    assert engine.process is not None and engine.process.poll() is not None


def test_stop_kills_engine_that_ignores_sigterm(tmp_path):
    engine = VoicevoxEngine(_script(tmp_path, "trap '' TERM\nwhile true; do sleep 1; done"),
                            VoicevoxClient("http://127.0.0.1:9", 30, 0.95, 0.8))
    import subprocess
    engine.process = subprocess.Popen([engine.run_path])
    engine.stop(timeout=1)
    assert engine.process.poll() is not None


def test_a_closed_engine_is_never_started_again(tmp_path):
    """The service is ending: a phrase still being made finds VOICEVOX gone and asks for it."""
    engine = VoicevoxEngine(_script(tmp_path, "sleep 30"), VoicevoxClient("http://127.0.0.1:9", 30, 0.95, 0.8))
    engine.close()
    assert engine.ensure_running() is False and engine.process is None
