import json
import signal
import socket
import subprocess
import sys
import time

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
