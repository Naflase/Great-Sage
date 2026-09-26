import asyncio
import json
import threading
import time

from websockets.asyncio.client import connect

from voice.keywords import Heard
from voice.server import VoiceServer
from voice.speak import SpeakError, SpeakResult
from voice.tests.conftest import make_wav


class FakeSpeaker:
    def __init__(self, delay=0.0):
        self.delay, self.spans = delay, []

    def speak(self, text, out):
        if not text.strip():
            raise SpeakError("texte vide")
        start = time.monotonic()
        time.sleep(self.delay)
        make_wav(out, 0.5)
        self.spans.append((start, time.monotonic()))
        return SpeakResult(path=out, duration=0.5, voice="voicevox", warnings=[])


class FakeListener:
    def __init__(self):
        self.paused = False

    def pause(self):
        self.paused = True

    def resume(self):
        self.paused = False


async def started(tmp_path, speaker=None, listener=None):
    server = VoiceServer(speaker or FakeSpeaker(), tmp_path, listener=listener,
                         status=lambda: {"voicevox": True, "rvc": False, "listening": True})
    ws_server = await server.start("127.0.0.1", 0)
    port = ws_server.sockets[0].getsockname()[1]
    return server, ws_server, f"ws://127.0.0.1:{port}"


async def recv(ws):
    return json.loads(await asyncio.wait_for(ws.recv(), timeout=5))


async def test_ready_then_speak(tmp_path):
    _, ws_server, url = await started(tmp_path)
    async with connect(url) as ws:
        assert (await recv(ws)) == {"type": "ready", "voicevox": True, "rvc": False, "listening": True}
        await ws.send(json.dumps({"type": "speak", "id": "a1", "text": "了。"}))
        msg = await recv(ws)
        assert msg["type"] == "spoken" and msg["id"] == "a1" and msg["duration"] == 0.5
        name = msg["path"].rsplit("/", 1)[-1]
        assert name.startswith("a1-") and name.endswith(".wav")
    ws_server.close()


async def test_speak_empty_text_returns_error(tmp_path):
    _, ws_server, url = await started(tmp_path)
    async with connect(url) as ws:
        await recv(ws)
        await ws.send(json.dumps({"type": "speak", "id": "e1", "text": "  "}))
        msg = await recv(ws)
        assert msg == {"type": "error", "id": "e1", "message": "texte vide"}
        await ws.send(json.dumps({"type": "ping"}))
        assert (await recv(ws)) == {"type": "pong"}
    ws_server.close()


async def test_unsafe_id_is_sanitized(tmp_path):
    _, ws_server, url = await started(tmp_path)
    async with connect(url) as ws:
        await recv(ws)
        await ws.send(json.dumps({"type": "speak", "id": "../../etc/x", "text": "了。"}))
        msg = await recv(ws)
        assert msg["type"] == "spoken"
        assert msg["path"].startswith(str(tmp_path)) and ".." not in msg["path"]
    ws_server.close()


async def test_invalid_json_returns_error(tmp_path):
    _, ws_server, url = await started(tmp_path)
    async with connect(url) as ws:
        await recv(ws)
        await ws.send("{not json")
        msg = await recv(ws)
        assert msg["type"] == "error" and msg["id"] is None
    ws_server.close()


async def test_concurrent_speaks_are_serialized(tmp_path):
    speaker = FakeSpeaker(delay=0.2)
    _, ws_server, url = await started(tmp_path, speaker=speaker)
    async with connect(url) as ws:
        await recv(ws)
        await ws.send(json.dumps({"type": "speak", "id": "s1", "text": "一。"}))
        await ws.send(json.dumps({"type": "speak", "id": "s2", "text": "二。"}))
        ids = [(await recv(ws))["id"], (await recv(ws))["id"]]
    assert ids == ["s1", "s2"]
    (a_start, a_end), (b_start, _) = speaker.spans
    assert b_start >= a_end
    ws_server.close()


async def test_listen_toggle_pauses_listener(tmp_path):
    listener = FakeListener()
    _, ws_server, url = await started(tmp_path, listener=listener)
    async with connect(url) as ws:
        await recv(ws)
        await ws.send(json.dumps({"type": "listen", "enabled": False}))
        await ws.send(json.dumps({"type": "ping"}))
        await recv(ws)
        assert listener.paused is True
        await ws.send(json.dumps({"type": "listen", "enabled": True}))
        await ws.send(json.dumps({"type": "ping"}))
        await recv(ws)
        assert listener.paused is False
    ws_server.close()


async def test_heard_from_listener_thread_is_broadcast(tmp_path):
    server, ws_server, url = await started(tmp_path)
    async with connect(url) as ws:
        await recv(ws)
        heard = Heard(text="Grand Sage, analyse", wake=True, command="analyse", stop=False, confirm=None)
        threading.Thread(target=server.on_heard, args=(heard,)).start()
        msg = await recv(ws)
        assert msg == {"type": "heard", "text": "Grand Sage, analyse", "wake": True, "command": "analyse",
                       "stop": False, "confirm": None}
    ws_server.close()


async def test_same_id_twice_gets_distinct_files(tmp_path):
    """Review I-4: a reused id must not overwrite audio the app may still be playing."""
    _, ws_server, url = await started(tmp_path)
    async with connect(url) as ws:
        await recv(ws)
        await ws.send(json.dumps({"type": "speak", "id": "dup", "text": "一。"}))
        first = (await recv(ws))["path"]
        await ws.send(json.dumps({"type": "speak", "id": "dup", "text": "二。"}))
        second = (await recv(ws))["path"]
    assert first != second
    ws_server.close()


async def test_speech_cache_is_pruned(tmp_path):
    """Review I-4: the WAV cache must not grow forever."""
    server = VoiceServer(FakeSpeaker(), tmp_path, keep=3)
    ws_server = await server.start("127.0.0.1", 0)
    url = f"ws://127.0.0.1:{ws_server.sockets[0].getsockname()[1]}"
    async with connect(url) as ws:
        await recv(ws)
        for i in range(5):
            await ws.send(json.dumps({"type": "speak", "id": f"p{i}", "text": "了。"}))
            last = (await recv(ws))["path"]
    wavs = list(tmp_path.glob("*.wav"))
    assert len(wavs) == 3 and any(str(w) == last for w in wavs)
    ws_server.close()
