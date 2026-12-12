import json
import os
import signal
import socket
import subprocess
import sys
import time

import pytest

from voice.config import ROOT


def _free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def test_sigterm_stops_service_cleanly(tmp_path):
    """Review I-3: the app stops the service with SIGTERM; cleanup must still run."""
    settings = tmp_path / "settings.json"
    settings.write_text(json.dumps({"voice_service": {
        "voicevox_url": "http://127.0.0.1:9", "voicevox_engine": str(tmp_path / "absent"),
        "cache_dir": str(tmp_path / "cache"), "port": _free_port()}}))
    proc = subprocess.Popen([sys.executable, "-m", "voice", "--no-listen", "--settings", str(settings)],
                            cwd=ROOT, stderr=subprocess.PIPE, text=True)
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        line = proc.stderr.readline()
        if "prêt" in line:
            break
    proc.send_signal(signal.SIGTERM)
    assert proc.wait(timeout=10) == 0


ENGINE = """#!{python}
import http.server, os, sys, time
open({pid_file!r}, "w").write(str(os.getpid()))
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        self.send_response(200); self.end_headers()
    def do_POST(self):
        open({busy_file!r}, "w").close()
        time.sleep(60)
http.server.ThreadingHTTPServer(("127.0.0.1", int(sys.argv[-1])), H).serve_forever()
"""


class Service:
    """`python -m voice` with a fake VOICEVOX engine that it starts itself."""

    def __init__(self, tmp_path, port=None):
        self.port, engine_port = port or _free_port(), _free_port()
        self.pid_file, self.busy_file = tmp_path / "engine.pid", tmp_path / "busy"
        run = tmp_path / "run"
        run.write_text(ENGINE.format(python=sys.executable, pid_file=str(self.pid_file), busy_file=str(self.busy_file)))
        run.chmod(0o755)
        settings = tmp_path / "settings.json"
        settings.write_text(json.dumps({"voice_service": {
            "voicevox_url": f"http://127.0.0.1:{engine_port}", "voicevox_engine": str(run),
            "cache_dir": str(tmp_path / "cache"), "port": self.port}}))
        self.command = [sys.executable, "-m", "voice", "--no-listen", "--settings", str(settings)]

    def listening(self):
        with socket.socket() as s:
            return s.connect_ex(("127.0.0.1", self.port)) == 0

    def engine_alive(self):
        return _alive(int(self.pid_file.read_text()))


def _alive(pid):
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False


def _until(condition, seconds=20):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if condition():
            return True
        time.sleep(0.05)
    return False


@pytest.fixture
def cleanup():
    """Whatever a failing test leaves behind is ended (only processes these tests started)."""
    kills = []
    yield kills.append
    for kill in kills:
        try:
            kill()
        except (OSError, ValueError):
            pass


# The app in miniature: it starts the service with a pipe on its stdin, then is killed without any chance to clean up.
APP = """
import json, os, subprocess, sys, time
p = subprocess.Popen(json.loads(sys.argv[1]), stdin=subprocess.PIPE, env={**os.environ, "SAGE_STOP_WITH_PARENT": "1"})
print(p.pid, flush=True)
time.sleep(60)
"""


@pytest.mark.parametrize("moment", ["engine starting", "idle", "speaking"])
def test_the_service_and_its_engine_end_when_the_app_is_killed(tmp_path, cleanup, moment):
    service = Service(tmp_path)
    app = subprocess.Popen([sys.executable, "-c", APP, json.dumps(service.command)], cwd=ROOT, stdout=subprocess.PIPE, text=True)
    cleanup(app.kill)
    pid = int(app.stdout.readline())
    cleanup(lambda: os.kill(pid, signal.SIGKILL))
    cleanup(lambda: os.kill(int(service.pid_file.read_text()), signal.SIGKILL))
    assert _until(lambda: service.pid_file.exists() and service.pid_file.read_text())
    if moment != "engine starting":
        assert _until(service.listening)
    if moment == "speaking":
        _ask_to_speak(service.port)
        assert _until(service.busy_file.exists)
    assert _alive(pid) and service.engine_alive()
    app.kill()
    app.wait()
    assert _until(lambda: not _alive(pid) and not service.engine_alive(), seconds=8)


def _ask_to_speak(port):
    from websockets.sync.client import connect
    ws = connect(f"ws://127.0.0.1:{port}")
    ws.recv()
    ws.send(json.dumps({"type": "speak", "id": "a", "text": "\u544a\u3002"}))
    return ws


def test_started_by_hand_it_does_not_depend_on_its_stdin(tmp_path, cleanup):
    service = Service(tmp_path)
    proc = subprocess.Popen(service.command, cwd=ROOT, stdin=subprocess.DEVNULL)  # at its end at once, as under nohup
    cleanup(proc.terminate)
    assert _until(service.listening)
    time.sleep(0.5)
    assert proc.poll() is None
    proc.send_signal(signal.SIGTERM)
    assert proc.wait(timeout=10) == 0 and not service.engine_alive()


def test_sigterm_during_a_phrase_stops_the_engine_at_once_and_for_good(tmp_path, cleanup):
    """The app kills the service after 8 s: the engine must be gone before, and the phrase being made must not start it again."""
    service = Service(tmp_path)
    proc = subprocess.Popen(service.command, cwd=ROOT)
    cleanup(proc.kill)
    cleanup(lambda: os.kill(int(service.pid_file.read_text()), signal.SIGKILL))
    assert _until(service.listening)
    ws = _ask_to_speak(service.port)
    assert _until(service.busy_file.exists)
    first = service.pid_file.read_text()
    proc.send_signal(signal.SIGTERM)
    assert proc.wait(timeout=7) == 0
    assert service.pid_file.read_text() == first and not service.engine_alive()
    ws.close_socket()


def test_a_taken_port_is_left_alone_and_said_clearly(tmp_path, monkeypatch, capsys):
    """A leftover service may hold the port: nothing proves it is ours, so it is never killed, and nothing else is started."""
    import voice.__main__ as main
    monkeypatch.setattr(main, "PORT_WAIT_S", 0.3)
    before = signal.getsignal(signal.SIGTERM)
    with socket.socket() as other:
        other.bind(("127.0.0.1", 0))
        other.listen()
        service = Service(tmp_path, port=other.getsockname()[1])
        try:
            assert main.main(service.command[3:]) == 3
        finally:
            signal.signal(signal.SIGTERM, before)
    assert f"port {service.port} déjà pris" in capsys.readouterr().err
    assert not service.pid_file.exists()


def test_a_port_being_released_is_waited_for(tmp_path, cleanup):
    """The app restarted quickly: the previous service is still ending."""
    other = socket.socket()
    other.bind(("127.0.0.1", 0))
    other.listen()
    service = Service(tmp_path, port=other.getsockname()[1])
    proc = subprocess.Popen(service.command, cwd=ROOT)
    cleanup(proc.terminate)
    time.sleep(1.5)
    assert proc.poll() is None and not service.pid_file.exists()
    other.close()
    assert _until(lambda: service.pid_file.exists() and service.listening())
    proc.send_signal(signal.SIGTERM)
    assert proc.wait(timeout=10) == 0
