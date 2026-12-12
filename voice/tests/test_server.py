import asyncio
import json
import threading
import time

from websockets.asyncio.client import connect

from voice.keywords import Heard
from voice.server import VoiceServer
from voice.rvc import RvcConverter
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


class MessageSocket:
    """Exercise the handler without opening a network socket."""
    def __init__(self, messages):
        self.messages = messages
        self.sent = []

    async def send(self, raw):
        self.sent.append(json.loads(raw))

    def __aiter__(self):
        return self.messages()


async def test_rescan_refreshes_ready_from_model_folder_without_socket(tmp_path):
    model = tmp_path / "sage.pth"
    rvc = RvcConverter(tmp_path)
    state = {"voicevox": False, "listening": True}
    server = VoiceServer(FakeSpeaker(), tmp_path,
                         status=lambda: {**state, "rvc": rvc.available()})

    async def messages():
        model.write_bytes(b"fake model")
        state.update(voicevox=True, listening=False)
        yield '{"type":"rescan"}'
        model.unlink()
        yield '{"type":"rescan"}'

    ws = MessageSocket(messages)
    await server.handler(ws)
    assert ws.sent == [
        {"type": "ready", "voicevox": False, "rvc": False, "listening": True},
        {"type": "ready", "voicevox": True, "rvc": True, "listening": False},
        {"type": "ready", "voicevox": True, "rvc": False, "listening": False},
    ]


async def test_model_watcher_announces_file_changes_without_rescan(tmp_path):
    model = tmp_path / "sage.pth"
    rvc = RvcConverter(tmp_path)
    state = {"voicevox": True, "listening": False}
    server = VoiceServer(FakeSpeaker(), tmp_path, status=lambda: {**state, "rvc": rvc.available()},
                         model_signature=rvc.signature)
    received = asyncio.Event()

    class Client:
        sent = []

        async def send(self, raw):
            self.sent.append(json.loads(raw))
            received.set()

    client = Client()
    server.clients.add(client)
    watcher = asyncio.create_task(server.watch_model_changes(interval=0.01))
    try:
        await asyncio.sleep(0.02)
        model.write_bytes(b"model")
        await asyncio.wait_for(received.wait(), timeout=1)
        assert client.sent == [{"type": "ready", "voicevox": True, "rvc": True, "listening": False}]
        received.clear()
        index = tmp_path / "sage.index"
        index.write_bytes(b"index")
        await asyncio.wait_for(received.wait(), timeout=1)
        assert client.sent[-1] == {"type": "ready", "voicevox": True, "rvc": True, "listening": False}
        received.clear()
        model.write_bytes(b"edited model")
        await asyncio.wait_for(received.wait(), timeout=1)
        assert client.sent[-1] == {"type": "ready", "voicevox": True, "rvc": True, "listening": False}
        received.clear()
        model.unlink()
        await asyncio.wait_for(received.wait(), timeout=1)
        assert client.sent[-1] == {"type": "ready", "voicevox": True, "rvc": False, "listening": False}
        index.unlink()
    finally:
        watcher.cancel()
        try:
            await watcher
        except asyncio.CancelledError:
            pass


async def test_rescan_keeps_invalid_and_unknown_errors_without_socket(tmp_path):
    async def messages():
        yield 'invalid json'
        yield '{"type":"unknown","id":"x"}'

    ws = MessageSocket(messages)
    await VoiceServer(FakeSpeaker(), tmp_path).handler(ws)
    assert ws.sent[1:] == [
        {"type": "error", "id": None, "message": "message JSON invalide"},
        {"type": "error", "id": "x", "message": "type inconnu: unknown"},
    ]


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
                       "stop": False, "confirm": None, "mode": None}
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


class CountingSpeaker(FakeSpeaker):
    """Counts syntheses per text; its signature stands for the voice settings + RVC model."""

    def __init__(self, sig="v1", warnings=None, degraded=False):
        super().__init__()
        self.sig, self.warn, self.degraded, self.texts = sig, warnings or [], degraded, []

    def signature(self):
        return self.sig

    def speak(self, text, out):
        self.texts.append(text)
        r = super().speak(text, out)
        return SpeakResult(path=r.path, duration=r.duration, voice="voicevox+rvc", warnings=list(self.warn),
                           degraded=self.degraded)


async def prepare(ws, texts):
    await ws.send(json.dumps({"type": "prepare", "texts": texts}))
    msg = await recv(ws)
    assert msg == {"type": "prepared", "count": len(texts)}


async def speak(ws, id_, text):
    await ws.send(json.dumps({"type": "speak", "id": id_, "text": text}))
    return await recv(ws)


async def test_prepared_phrase_is_spoken_from_cache_without_new_synthesis(tmp_path):
    speaker = CountingSpeaker()
    _, ws_server, url = await started(tmp_path, speaker=speaker)
    async with connect(url) as ws:
        await recv(ws)
        await prepare(ws, ["了。解析を開始します。", "問。もう一度お願いします。"])
        assert speaker.texts == ["了。解析を開始します。", "問。もう一度お願いします。"]
        a = await speak(ws, "s1", "了。解析を開始します。")
        b = await speak(ws, "s2", "了。解析を開始します。")
        assert speaker.texts == ["了。解析を開始します。", "問。もう一度お願いします。"]  # no new synthesis
        assert a["type"] == b["type"] == "spoken" and a["path"] == b["path"] and a["voice"] == "voicevox+rvc"
        assert "/phrases/" in a["path"] and a["duration"] == 0.5
    ws_server.close()


async def test_unprepared_text_is_synthesized_each_time(tmp_path):
    speaker = CountingSpeaker()
    _, ws_server, url = await started(tmp_path, speaker=speaker)
    async with connect(url) as ws:
        await recv(ws)
        await speak(ws, "s1", "告。三件です。")
        await speak(ws, "s2", "告。三件です。")
    assert speaker.texts == ["告。三件です。", "告。三件です。"]
    ws_server.close()


async def test_preparing_again_skips_ready_phrases_and_drops_stale_ones(tmp_path):
    speaker = CountingSpeaker()
    _, ws_server, url = await started(tmp_path, speaker=speaker)
    async with connect(url) as ws:
        await recv(ws)
        await prepare(ws, ["一。", "二。"])
        await prepare(ws, ["一。"])
        assert speaker.texts == ["一。", "二。"]
        assert len(list((tmp_path / "phrases").glob("*.wav"))) == 1
    ws_server.close()


async def test_a_new_voice_prepares_the_phrases_again(tmp_path):
    speaker = CountingSpeaker(sig="v1")
    _, ws_server, url = await started(tmp_path, speaker=speaker)
    async with connect(url) as ws:
        await recv(ws)
        await prepare(ws, ["一。"])
        speaker.sig = "v2"  # other RVC model or voice settings
        msg = await speak(ws, "s1", "一。")
        assert speaker.texts == ["一。", "一。"] and "/phrases/" not in msg["path"]
        await prepare(ws, ["一。"])
        assert speaker.texts == ["一。", "一。", "一。"]
    ws_server.close()


async def test_a_degraded_voice_is_never_kept_as_a_prepared_phrase(tmp_path):
    speaker = CountingSpeaker(warnings=["rvc: échec"], degraded=True)
    _, ws_server, url = await started(tmp_path, speaker=speaker)
    async with connect(url) as ws:
        await recv(ws)
        await prepare(ws, ["一。"])
        await speak(ws, "s1", "一。")
    assert speaker.texts == ["一。", "一。"]
    ws_server.close()


async def test_prepare_ignores_malformed_texts(tmp_path):
    speaker = CountingSpeaker()
    _, ws_server, url = await started(tmp_path, speaker=speaker)
    async with connect(url) as ws:
        await recv(ws)
        await ws.send(json.dumps({"type": "prepare", "texts": ["一。", 3, "", None]}))
        assert (await recv(ws)) == {"type": "prepared", "count": 1}
    assert speaker.texts == ["一。"]
    ws_server.close()


async def test_when_everything_is_already_prepared_the_voice_is_still_warmed_up(tmp_path):
    # the RVC model loads on first use: without this, the first real phrase after a restart waits for it
    speaker = CountingSpeaker()
    _, ws_server, url = await started(tmp_path, speaker=speaker)
    async with connect(url) as ws:
        await recv(ws)
        await prepare(ws, ["一。"])
    ws_server.close()
    speaker2 = CountingSpeaker()
    _, ws_server2, url2 = await started(tmp_path, speaker=speaker2)  # restart: phrases still on disk
    async with connect(url2) as ws:
        await recv(ws)
        await prepare(ws, ["一。"])
    assert len(speaker2.texts) == 1  # one warm-up synthesis, discarded
    assert len(list((tmp_path / "phrases").glob("*.wav"))) == 1
    ws_server2.close()


async def started_world(tmp_path, sage, world):
    server = VoiceServer(sage, tmp_path, world=world, status=lambda: {"voicevox": True, "rvc": False, "listening": True})
    ws_server = await server.start("127.0.0.1", 0)
    return server, ws_server, f"ws://127.0.0.1:{ws_server.sockets[0].getsockname()[1]}"


async def test_world_voice_uses_its_own_speaker(tmp_path):
    sage, world = CountingSpeaker("sage"), CountingSpeaker("world")
    _, ws_server, url = await started_world(tmp_path, sage, world)
    async with connect(url) as ws:
        await recv(ws)
        await ws.send(json.dumps({"type": "speak", "id": "a", "text": "了。", "voice": "world"}))
        assert (await recv(ws))["type"] == "spoken"
        await speak(ws, "b", "告。")
    assert world.texts == ["了。"] and sage.texts == ["告。"]
    ws_server.close()


async def test_world_voice_falls_back_to_the_sage(tmp_path):
    sage = CountingSpeaker("sage")
    _, ws_server, url = await started(tmp_path, speaker=sage)
    async with connect(url) as ws:
        await recv(ws)
        await ws.send(json.dumps({"type": "speak", "id": "a", "text": "了。", "voice": "world"}))
        assert (await recv(ws))["type"] == "spoken"
    assert sage.texts == ["了。"]
    ws_server.close()


async def test_prepared_world_phrases_are_kept_apart(tmp_path):
    sage, world = CountingSpeaker("sage"), CountingSpeaker("world")
    server, ws_server, url = await started_world(tmp_path, sage, world)
    async with connect(url) as ws:
        await recv(ws)
        await ws.send(json.dumps({"type": "prepare", "texts": ["告。"], "world": ["了。"]}))
        assert (await recv(ws)) == {"type": "prepared", "count": 2}
    assert "了。" in world.texts and "告。" in sage.texts and "了。" not in sage.texts
    assert server._prepared("了。", "world") is not None and server._prepared("了。") is None
    ws_server.close()


async def test_world_phrases_do_not_count_as_the_sage_warm_up(tmp_path):
    sage, world = CountingSpeaker("sage"), CountingSpeaker("world")
    server, ws_server, url = await started_world(tmp_path, sage, world)
    async with connect(url) as ws:
        await recv(ws)
        await ws.send(json.dumps({"type": "prepare", "texts": [], "world": ["了。"]}))
        await recv(ws)
    assert server._warm is False
    ws_server.close()


class FeelSpeaker(CountingSpeaker):
    """A speaker whose signature follows its speed and intonation, like the real one."""

    def __init__(self):
        super().__init__()
        self.speed, self.intonation = 0.95, 0.8

    def set_feel(self, speed=None, intonation=None):
        self.speed = self.speed if speed is None else speed
        self.intonation = self.intonation if intonation is None else intonation
        self.sig = f"{self.speed}/{self.intonation}"


async def settings(ws, **values):
    await ws.send(json.dumps({"type": "settings", **values}))
    return await recv(ws)


async def test_settings_message_changes_the_voice_live_and_prepares_the_phrases_again(tmp_path):
    sage, world = FeelSpeaker(), FeelSpeaker()
    sage.sig = world.sig = "0.95/0.8"
    _, ws_server, url = await started_world(tmp_path, sage, world)
    async with connect(url) as ws:
        await recv(ws)
        await prepare(ws, ["一。"])
        assert await settings(ws, speed=1.1, intonation=1.0) == {"type": "settings", "speed": 1.1, "intonation": 1.0}
        assert await recv(ws) == {"type": "prepared", "count": 1}  # redone with the new voice, at once
        assert (sage.speed, sage.intonation, world.speed) == (1.1, 1.0, 1.1)
        assert sage.texts == ["一。", "一。"]
        msg = await speak(ws, "s1", "一。")
        assert "/phrases/" in msg["path"] and sage.texts == ["一。", "一。"]  # served from the new cache
        assert len(list((tmp_path / "phrases").glob("*.wav"))) == 1  # the old one is gone
    ws_server.close()


async def test_settings_message_rejects_out_of_range_or_non_numeric_values_and_applies_nothing(tmp_path):
    sage = FeelSpeaker()
    _, ws_server, url = await started(tmp_path, speaker=sage)
    async with connect(url) as ws:
        await recv(ws)
        for bad in ({"speed": 1.6}, {"speed": 0.4}, {"intonation": 2.1}, {"intonation": -0.1}, {"speed": "1"},
                    {"speed": True}, {"speed": 1.0, "intonation": 5}, {}):
            reply = await settings(ws, **bad)
            assert reply["type"] == "error", bad
        assert (sage.speed, sage.intonation) == (0.95, 0.8)
        assert await settings(ws, speed=0.5) == {"type": "settings", "speed": 0.5}
        assert await settings(ws, intonation=0) == {"type": "settings", "intonation": 0.0}
    ws_server.close()


async def test_settings_language_applies_live_without_changing_voice_or_cache(tmp_path):
    from voice.config import ListenSettings
    from voice.listen import Listener
    listener = Listener(ListenSettings(), lambda heard: None)
    sage = FeelSpeaker()
    server = VoiceServer(sage, tmp_path, listener=listener)
    async def messages():
        if False:
            yield ""
    ws = MessageSocket(messages)
    await server._settings(ws, {"type": "settings", "language": "en"})
    assert listener.transcriber.language == "en"
    assert ws.sent[-1] == {"type": "settings", "language": "en"}
    for invalid in ("auto", "de", None, True, ["en"]):
        await server._settings(ws, {"type": "settings", "language": invalid, "speed": 1.1})
        assert ws.sent[-1]["type"] == "error"
        assert listener.transcriber.language == "en" and sage.speed == 0.95
    await server._settings(ws, {"type": "settings", "language": "fr", "speed": 1.1})
    assert ws.sent[-1] == {"type": "settings", "language": "fr", "speed": 1.1}
    assert listener.transcriber.language == "fr" and sage.speed == 1.1


# --- latency: preparation never delays speech, and is done once ---

class GatedSpeaker(CountingSpeaker):
    """Each synthesis waits for a permit: the order of the work is decided by the test, not by timing."""

    def __init__(self, **kw):
        super().__init__(**kw)
        self.gate = threading.Semaphore(0)

    def speak(self, text, out):
        self.texts.append(text)
        assert self.gate.acquire(timeout=5)
        return SpeakResult(path=make_wav(out, 0.1), duration=0.1, voice="voicevox", warnings=list(self.warn))


async def until(condition):
    for _ in range(500):
        if condition():
            return
        await asyncio.sleep(0.01)
    raise AssertionError("condition jamais remplie")


async def test_many_prepare_requests_leave_one_list_in_progress(tmp_path):
    speaker = GatedSpeaker()
    _, ws_server, url = await started(tmp_path, speaker=speaker)
    texts = [f"{i}。" for i in range(4)]
    async with connect(url) as ws:
        await recv(ws)
        for _ in range(5):  # the app answers every status change with a whole list
            await ws.send(json.dumps({"type": "prepare", "texts": texts}))
        for _ in range(50):
            speaker.gate.release()
        assert (await recv(ws)) == {"type": "prepared", "count": 4}
        await ws.send('{"type":"ping"}')
        assert (await recv(ws)) == {"type": "pong"}  # the four replaced requests are gone, not waiting their turn
    assert sorted(speaker.texts) == sorted(texts)
    ws_server.close()


async def test_a_real_phrase_goes_before_every_pending_preparation(tmp_path):
    speaker = GatedSpeaker(warnings=["rvc: aucun modèle"])
    _, ws_server, url = await started(tmp_path, speaker=speaker)
    async with connect(url) as ws:
        await recv(ws)
        for _ in range(3):
            await ws.send(json.dumps({"type": "prepare", "texts": ["一。", "二。", "三。"]}))
        await until(lambda: speaker.texts == ["一。"])
        await ws.send(json.dumps({"type": "speak", "id": "a", "text": "本。"}))
        await ws.send(json.dumps({"type": "speak", "id": "b", "text": "番。"}))
        await ws.send('{"type":"ping"}')
        assert (await recv(ws)) == {"type": "pong"}  # both requests are known to the service
        for _ in range(50):
            speaker.gate.release()
        assert [(await recv(ws))["id"], (await recv(ws))["id"]] == ["a", "b"]
        assert speaker.texts[:3] == ["一。", "本。", "番。"]
        assert (await recv(ws))["type"] == "prepared"
    ws_server.close()


async def test_a_phrase_asked_while_it_is_being_prepared_is_not_made_twice(tmp_path):
    speaker = GatedSpeaker()
    _, ws_server, url = await started(tmp_path, speaker=speaker)
    async with connect(url) as ws:
        await recv(ws)
        await ws.send(json.dumps({"type": "prepare", "texts": ["一。"]}))
        await until(lambda: speaker.texts == ["一。"])
        await ws.send(json.dumps({"type": "speak", "id": "a", "text": "一。"}))
        for _ in range(5):
            speaker.gate.release()
        got = [await recv(ws), await recv(ws)]
        assert "/phrases/" in next(m for m in got if m["type"] == "spoken")["path"]
    assert speaker.texts == ["一。"]
    ws_server.close()


async def test_a_failed_speak_lets_the_preparation_go_on(tmp_path):
    speaker = CountingSpeaker()
    _, ws_server, url = await started(tmp_path, speaker=speaker)
    async with connect(url) as ws:
        await recv(ws)
        assert (await speak(ws, "a", " "))["type"] == "error"
        await prepare(ws, ["一。"])
    ws_server.close()


async def test_without_an_rvc_model_the_phrases_are_kept_until_a_model_appears(tmp_path):
    """The public build has no model: a warning that will not go away by itself must not empty the cache."""
    from voice.config import VoiceSettings
    from voice.speak import Speaker
    from voice.tests.test_speak import FakeClient
    models = tmp_path / "models"
    models.mkdir()
    client = FakeClient(tmp_path)
    rvc = RvcConverter(models)
    _, ws_server, url = await started(tmp_path / "cache", speaker=Speaker(VoiceSettings(), client, rvc=rvc))
    async with connect(url) as ws:
        await recv(ws)
        await prepare(ws, ["一。"])
        msg = await speak(ws, "a", "一。")
        assert client.texts == ["一。"] and "/phrases/" in msg["path"]
        assert any("aucun modèle" in w for w in msg["warnings"])  # a cached phrase still says what it lacks
        (models / "sage.pth").write_bytes(b"model")
        rvc.convert = lambda src, dst: dst.write_bytes(src.read_bytes())
        await prepare(ws, ["一。"])
        msg = await speak(ws, "b", "一。")
        assert client.texts == ["一。", "一。"] and msg["voice"] == "voicevox+rvc" and msg["warnings"] == []
    ws_server.close()


async def test_a_phrase_made_while_the_voice_changed_is_not_kept(tmp_path):
    """Its name would say the old voice, its sound may be the new one (or a plain voice under the model's name)."""
    class Changing(CountingSpeaker):
        def speak(self, text, out):
            result = super().speak(text, out)
            self.sig = "v2"
            return result

    server, ws_server, url = await started(tmp_path, speaker=Changing(sig="v1"))
    async with connect(url) as ws:
        await recv(ws)
        await prepare(ws, ["一。"])
        server.speaker.sig = "v1"
        assert server._prepared("一。") is None
    ws_server.close()


async def test_a_folder_left_by_a_killed_service_does_not_stop_the_preparation(tmp_path):
    (tmp_path / "phrases" / "tmp-dead.parts").mkdir(parents=True)
    (tmp_path / "phrases" / "tmp-dead.parts" / "base.wav").write_bytes(b"x")
    _, ws_server, url = await started(tmp_path, speaker=CountingSpeaker())
    async with connect(url) as ws:
        await recv(ws)
        await prepare(ws, ["一。"])
    assert [p.suffix for p in sorted((tmp_path / "phrases").iterdir())] == [".json", ".wav"]
    ws_server.close()


async def test_the_service_prepares_again_by_itself_only_for_a_new_model_or_a_voice_back(tmp_path):
    speaker = CountingSpeaker(sig="v1")
    state = {"voicevox": True, "rvc": True, "listening": True}
    server = VoiceServer(speaker, tmp_path, status=lambda: dict(state), model_signature=lambda: speaker.sig)
    ws_server = await server.start("127.0.0.1", 0)
    watcher = asyncio.create_task(server.watch_model_changes(interval=0.01))
    async with connect(f"ws://127.0.0.1:{ws_server.sockets[0].getsockname()[1]}") as ws:
        await recv(ws)
        await prepare(ws, ["一。"])
        state["listening"] = False  # the Sage speaks: told to the app, nothing to prepare
        assert (await recv(ws))["listening"] is False
        state["voicevox"] = False
        assert (await recv(ws))["voicevox"] is False
        await ws.send('{"type":"ping"}')
        assert (await recv(ws)) == {"type": "pong"}
        state["voicevox"] = True  # phrases that failed while it was down are tried again
        assert [(await recv(ws))["type"], (await recv(ws))["type"]] == ["ready", "prepared"]
        assert speaker.texts == ["一。"]
        speaker.sig = "v2"
        assert [(await recv(ws))["type"], (await recv(ws))["type"]] == ["ready", "prepared"]
        assert speaker.texts == ["一。", "一。"]
    watcher.cancel()
    ws_server.close()


# --- a long phrase, sent in parts ---

PARTS = ["解。解析が完了しました。", "対象のファイルは四十二件で、すべて確認しました。", "危険要素を二件検出しましたので、修正案を用意します。"]


class PartSpeaker(CountingSpeaker):
    """Accepts `before` and `after` like the real one, and records how the parts follow each other."""

    def __init__(self, fail_on=None):
        super().__init__()
        self.fail_on, self.links = fail_on, []

    def speak(self, text, out, before=None, after=None):
        if text == self.fail_on:
            raise SpeakError("boom")
        self.links.append((before and before.read_text(), bool(after)))
        if after:
            after.write_text(text)
        return super().speak(text, out)


async def ask_parts(ws, id_, text):
    await ws.send(json.dumps({"type": "speak", "id": id_, "text": text, "parts": True}))


async def test_a_long_phrase_is_sent_part_by_part_to_an_app_that_asks_for_it(tmp_path):
    speaker = PartSpeaker()
    _, ws_server, url = await started(tmp_path, speaker=speaker)
    async with connect(url) as ws:
        await recv(ws)
        await ask_parts(ws, "a", "".join(PARTS))
        got = [await recv(ws) for _ in range(3)]
        assert [(m["type"], m["id"], m["more"]) for m in got] == [("spoken", "a", True), ("part", "a", True), ("part", "a", False)]
        assert len({m["path"] for m in got}) == 3 and all(m["duration"] == 0.5 for m in got)
        assert speaker.texts == PARTS
        assert speaker.links == [(None, True), (PARTS[0], True), (PARTS[1], False)]
        assert not [p for p in tmp_path.iterdir() if p.name.startswith("tail-")]  # nothing left behind
        msg = await speak(ws, "b", "".join(PARTS))  # an app that does not ask gets one file, as before
        assert msg["type"] == "spoken" and "more" not in msg and speaker.texts[-1] == "".join(PARTS)
        await ask_parts(ws, "c", "了。")
        msg = await recv(ws)
        assert msg["type"] == "spoken" and not msg.get("more")
    ws_server.close()


async def test_a_part_that_fails_ends_the_phrase(tmp_path):
    _, ws_server, url = await started(tmp_path, speaker=PartSpeaker(fail_on=PARTS[1]))
    async with connect(url) as ws:
        await recv(ws)
        await ask_parts(ws, "a", "".join(PARTS))
        assert (await recv(ws))["more"] is True
        assert await recv(ws) == {"type": "part", "id": "a", "path": None, "duration": 0, "more": False}
        await ws.send('{"type":"ping"}')
        assert (await recv(ws)) == {"type": "pong"}
    ws_server.close()


async def test_a_newer_phrase_does_not_wait_for_the_parts_of_the_older_one(tmp_path):
    speaker = PartSpeaker()
    gate = threading.Semaphore(0)
    made = speaker.speak

    def gated(text, out, **kw):
        assert gate.acquire(timeout=5)
        return made(text, out, **kw)

    speaker.speak = gated
    _, ws_server, url = await started(tmp_path, speaker=speaker)
    async with connect(url) as ws:
        await recv(ws)
        await ask_parts(ws, "a", "".join(PARTS))
        gate.release()
        assert (await recv(ws))["id"] == "a"
        await ws.send(json.dumps({"type": "speak", "id": "b", "text": "新。"}))  # the Sage was cut and says something else
        await ws.send('{"type":"ping"}')
        assert (await recv(ws)) == {"type": "pong"}
        for _ in range(5):
            gate.release()
        rest = [await recv(ws) for _ in range(3)]
        assert speaker.texts == [PARTS[0], PARTS[1], "新。"]  # the part being made ends, the next one is never made
        assert [m for m in rest if m["id"] == "a"][-1] == {"type": "part", "id": "a", "path": None, "duration": 0, "more": False}
        assert [m["type"] for m in rest if m["id"] == "b"] == ["spoken"]
    ws_server.close()
