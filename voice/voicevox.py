import json
import subprocess
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path


class VoicevoxError(RuntimeError):
    pass


class VoicevoxClient:
    def __init__(self, base_url: str, speaker: int, speed: float, intonation: float, timeout: float = 60.0):
        self.base_url = base_url.rstrip("/")
        self.speaker = speaker
        self.speed = speed
        self.intonation = intonation
        self.timeout = timeout

    def is_alive(self) -> bool:
        try:
            with urllib.request.urlopen(f"{self.base_url}/version", timeout=2) as r:
                return r.status == 200
        except (urllib.error.URLError, OSError):
            return False

    def _post(self, path: str, body: bytes | None = None) -> bytes:
        headers = {"Content-Type": "application/json"} if body is not None else {}
        req = urllib.request.Request(f"{self.base_url}{path}", data=body, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as r:
                return r.read()
        except (urllib.error.URLError, OSError) as e:
            raise VoicevoxError(f"VOICEVOX injoignable ({path.split('?')[0]}): {e}") from e

    def synthesize(self, text: str) -> bytes:
        q = urllib.parse.quote(text)
        query = json.loads(self._post(f"/audio_query?speaker={self.speaker}&text={q}"))
        query["speedScale"] = self.speed
        query["intonationScale"] = self.intonation
        return self._post(f"/synthesis?speaker={self.speaker}", json.dumps(query).encode())


class VoicevoxEngine:
    """Starts the local engine (runtime/voicevox_engine/run) when it is not already up."""

    def __init__(self, run_path: str, client: VoicevoxClient, start_timeout: float = 60.0):
        self.run_path = run_path
        self.client = client
        self.start_timeout = start_timeout
        self.process: subprocess.Popen | None = None
        self._closed = False
        self._lock = threading.Lock()  # close() comes from another thread than a start

    def ensure_running(self) -> bool:
        if self.client.is_alive():
            return True
        if not Path(self.run_path).exists():
            return False
        port = urllib.parse.urlparse(self.client.base_url).port or 50021
        with self._lock:
            if self._closed:
                return False
            self.process = subprocess.Popen(
                [self.run_path, "--host", "127.0.0.1", "--port", str(port)],
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            )
        deadline = time.monotonic() + self.start_timeout
        while time.monotonic() < deadline:
            if self.client.is_alive():
                return True
            if self.process.poll() is not None:
                return False
            time.sleep(0.5)
        self.stop()  # never leave a half-started engine holding the port
        return False

    def close(self) -> None:
        """The service is ending: the engine stops and is not started again by a phrase still being made."""
        with self._lock:
            self._closed = True
        self.stop()

    def stop(self, timeout: float = 5.0) -> None:
        if self.process and self.process.poll() is None:
            self.process.terminate()
            try:
                self.process.wait(timeout=timeout)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait()
