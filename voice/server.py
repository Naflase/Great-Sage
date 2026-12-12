import asyncio
import hashlib
import json
import re
import shutil
import uuid
from contextlib import asynccontextmanager
from dataclasses import asdict
from pathlib import Path
from typing import Callable

from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed

from voice.keywords import Heard
from voice.speak import SpeakError, split_parts


def _safe_id(raw) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_-]", "", str(raw or ""))[:64]
    return cleaned or uuid.uuid4().hex[:12]


SPEED_RANGE = (0.5, 1.5)
INTONATION_RANGE = (0.0, 2.0)


def _in_range(value, low: float, high: float) -> float | None:
    """A real number inside [low, high] (booleans and NaN are not), else None."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return float(value) if low <= value <= high else None


class VoiceServer:
    """WebSocket front of the voice service. Protocol: voice/README.md."""

    def __init__(self, speaker, cache_dir: Path, listener=None, status: Callable[[], dict] | None = None,
                 keep: int = 50, world=None, model_signature: Callable[[], str] | None = None):
        self.speaker = speaker
        self.world = world
        self.cache_dir = cache_dir
        self.keep = keep
        self.listener = listener
        self.status = status or (lambda: {"voicevox": False, "rvc": False, "listening": False})
        self.model_signature = model_signature
        self.clients: set = set()
        self.loop: asyncio.AbstractEventLoop | None = None
        self._speak_lock = asyncio.Lock()  # one synthesis at a time
        self._speak_turn = 0  # number of the newest real phrase: the unmade parts of an older one are dropped
        self._requests = 0  # real phrases waiting for that lock or holding it
        self._quiet = asyncio.Event()  # set while there is none
        self._quiet.set()
        self._prepare_lock = asyncio.Lock()
        self._prepare_turn = 0  # number of the newest preparation request: an older one stops
        self._redo: asyncio.Task | None = None
        self.phrases_dir = cache_dir / "phrases"
        self._warm = False  # a full synthesis has run: the RVC model is loaded
        self._last_prepare: dict | None = None  # redone when the voice settings change

    async def _send(self, ws, message: dict) -> None:
        try:
            await ws.send(json.dumps(message, ensure_ascii=False))
        except ConnectionClosed:
            pass

    async def _broadcast(self, message: dict) -> None:
        for ws in list(self.clients):
            await self._send(ws, message)

    async def watch_model_changes(self, interval: float = 1.0) -> None:
        """
        Publish fresh readiness when model files or another reported service status changes. The phrases are prepared again
        only when they could come out different: other model files, or VOICEVOX back. `listening` flips at each phrase spoken.
        """
        previous_status = await asyncio.to_thread(self.status)
        previous_signature = await asyncio.to_thread(self.model_signature) if self.model_signature else None
        while True:
            await asyncio.sleep(interval)
            status = await asyncio.to_thread(self.status)
            signature = await asyncio.to_thread(self.model_signature) if self.model_signature else None
            if status != previous_status or signature != previous_signature:
                await self._broadcast({"type": "ready", **status})
                voicevox_back = status.get("voicevox") and not previous_status.get("voicevox")
                if self._last_prepare is not None and (voicevox_back or signature != previous_signature):
                    self._redo = asyncio.create_task(self._prepare(self._last_prepare))
                previous_status, previous_signature = status, signature

    def on_heard(self, heard: Heard) -> None:
        """Called from the listener thread."""
        if self.loop is not None:
            asyncio.run_coroutine_threadsafe(self._broadcast({"type": "heard", **asdict(heard)}), self.loop)

    def _voice(self, name=None):
        """The Voix du Monde has its own speaker; without one, the Sage's voice says it."""
        return self.world if name == "world" and self.world is not None else self.speaker

    def _phrase_path(self, text: str, voice=None) -> Path:
        signature = getattr(self._voice(voice), "signature", lambda: "")()
        key = hashlib.sha256(f"{signature}\n{text}".encode()).hexdigest()[:24]
        return self.phrases_dir / f"{key}.wav"

    def _prepared(self, text: str, voice=None) -> dict | None:
        """A phrase prepared in advance with the current voice: spoken at once, no synthesis."""
        wav = self._phrase_path(text, voice)
        try:
            meta = json.loads(wav.with_suffix(".json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None
        return {"path": str(wav), "duration": meta["duration"], "voice": meta["voice"],
                "warnings": meta.get("warnings", [])} if wav.exists() else None

    async def _settings(self, ws, msg: dict) -> None:
        """Live voice feel and listening language. Nothing is applied unless every given value is valid."""
        values: dict[str, float] = {}
        for key, (low, high) in (("speed", SPEED_RANGE), ("intonation", INTONATION_RANGE)):
            if key not in msg:
                continue
            value = _in_range(msg[key], low, high)
            if value is None:
                await self._send(ws, {"type": "error", "id": None, "message": f"réglage invalide: {key} doit être entre {low} et {high}"})
                return
            values[key] = value
        language = msg.get("language")
        if "language" in msg and language not in ("fr", "en"):
            await self._send(ws, {"type": "error", "id": None, "message": "réglage invalide: language doit être fr ou en"})
            return
        if not values and language is None:
            await self._send(ws, {"type": "error", "id": None, "message": "réglage invalide: vitesse, intonation ou language attendue"})
            return
        if language is not None and self.listener is not None:
            self.listener.set_language(language)
        for voice in (self.speaker, self.world):
            apply = getattr(voice, "set_feel", None)
            if apply is not None and values:
                apply(**values)
        await self._send(ws, {"type": "settings", **values, **({"language": language} if language is not None else {})})
        if values and self._last_prepare is not None:  # the phrases were made with the old voice (their cache key changed)
            await self._prepare(self._last_prepare)

    @asynccontextmanager
    async def _background(self):
        """The synthesis slot for work nobody waits for: never taken while a real phrase wants it."""
        while True:
            await self._quiet.wait()
            async with self._speak_lock:
                if self._quiet.is_set():  # no real phrase came while waiting for the lock
                    yield
                    return

    async def _prepare(self, msg: dict) -> None:
        """One whole list at a time: a newer request makes the older one stop at its next phrase, and skips what is ready."""
        self._last_prepare = msg
        self._prepare_turn += 1
        turn = self._prepare_turn
        async with self._prepare_lock:
            if turn == self._prepare_turn:
                await self._prepare_list(msg, turn)

    async def _prepare_list(self, msg: dict, turn: int) -> None:
        def clean(key):
            return list(dict.fromkeys(t.strip() for t in msg.get(key) or [] if isinstance(t, str) and t.strip()))
        texts = clean("texts")
        jobs = [(t, None) for t in texts] + [(t, "world") for t in clean("world")]
        self.phrases_dir.mkdir(parents=True, exist_ok=True)
        keep: set[Path] = set()
        for text, voice in jobs:
            async with self._background():  # released between phrases: a real request never waits for the whole list
                if turn != self._prepare_turn:
                    return
                wav = self._phrase_path(text, voice)
                keep.add(wav)
                if self._prepared(text, voice):
                    continue
                tmp = self.phrases_dir / f"tmp-{uuid.uuid4().hex[:8]}.wav"
                try:
                    result = await asyncio.to_thread(self._voice(voice).speak, text, tmp)
                except Exception:  # a phrase that cannot be prepared is simply synthesized when needed
                    tmp.unlink(missing_ok=True)
                    continue
                if voice is None:  # only the Sage's own voice loads the RVC model
                    self._warm = True
                # a step failed this time (Kyoko, RVC error), or the voice changed meanwhile: never kept as the phrase
                if result.degraded or self._phrase_path(text, voice) != wav:
                    tmp.unlink(missing_ok=True)
                    continue
                tmp.replace(wav)
                wav.with_suffix(".json").write_text(json.dumps(
                    {"duration": result.duration, "voice": result.voice, "warnings": result.warnings}, ensure_ascii=False), encoding="utf-8")
        if texts and not self._warm:  # all phrases were ready from an earlier run: still load the voice now
            async with self._background():
                tmp = self.phrases_dir / f"warm-{uuid.uuid4().hex[:8]}.wav"
                try:
                    await asyncio.to_thread(self.speaker.speak, texts[0], tmp)
                    self._warm = True
                except Exception:
                    pass
                finally:
                    tmp.unlink(missing_ok=True)
        for old in self.phrases_dir.iterdir():
            if old.is_dir():  # the working folder of a service that was killed
                shutil.rmtree(old, ignore_errors=True)
            elif old.with_suffix(".wav") not in keep:
                old.unlink(missing_ok=True)
        await self._broadcast({"type": "prepared", "count": len(jobs)})

    async def _speak(self, ws, msg: dict) -> None:
        raw_id, voice, text = msg.get("id"), msg.get("voice"), str(msg.get("text", "")).strip()
        self._speak_turn += 1
        turn = self._speak_turn
        ready = self._prepared(text, voice)
        if ready:
            await self._send(ws, {"type": "spoken", "id": raw_id, **ready})
            return
        parts = split_parts(text) if msg.get("parts") is True else [text]
        # unique name: a reused id must not overwrite a file the app may still be playing
        name = f"{_safe_id(raw_id)}-{uuid.uuid4().hex[:8]}"
        tail = self.cache_dir / f"tail-{name}.wav"
        self._requests += 1
        self._quiet.clear()
        try:
            for i, part in enumerate(parts):
                more = i < len(parts) - 1
                links = {"before": tail if i else None, "after": tail if more else None} if len(parts) > 1 else {}
                async with self._speak_lock:  # released between parts: a newer phrase goes first
                    if i and turn != self._speak_turn:  # it replaced this one on the app's side
                        raise SpeakError("phrase remplacée")
                    ready = None if i else self._prepared(text, voice)  # it was the phrase being prepared
                    if ready:
                        await self._send(ws, {"type": "spoken", "id": raw_id, **ready})
                        return
                    result = await asyncio.to_thread(self._voice(voice).speak, part, self.cache_dir / f"{name}-{i}.wav", **links)
                    if voice is None:  # a Voix du Monde phrase does not load the Sage's RVC model
                        self._warm = True
                    self._prune(keep_path=result.path)
                sound = {"id": raw_id, "path": str(result.path), "duration": result.duration}
                if i:
                    await self._send(ws, {"type": "part", **sound, "more": more})
                else:
                    await self._send(ws, {"type": "spoken", **sound, "voice": result.voice, "warnings": result.warnings,
                                          **({"more": True} if more else {})})
        except Exception as e:  # never let one request kill the service
            if i:  # what was already sent is played, and nothing follows
                await self._send(ws, {"type": "part", "id": raw_id, "path": None, "duration": 0, "more": False})
            else:
                await self._send(ws, {"type": "error", "id": raw_id,
                                      "message": str(e) if isinstance(e, SpeakError) else f"erreur de synthèse: {e}"})
        finally:
            tail.unlink(missing_ok=True)
            self._requests -= 1
            if not self._requests:
                self._quiet.set()

    async def handler(self, ws) -> None:
        self.clients.add(ws)
        tasks: list[asyncio.Task] = []
        try:
            await self._send(ws, {"type": "ready", **await asyncio.to_thread(self.status)})
            async for raw in ws:
                try:
                    msg = json.loads(raw)
                except (json.JSONDecodeError, TypeError):
                    await self._send(ws, {"type": "error", "id": None, "message": "message JSON invalide"})
                    continue
                kind = msg.get("type")
                if kind == "speak":
                    tasks.append(asyncio.create_task(self._speak(ws, msg)))
                elif kind == "prepare":
                    tasks.append(asyncio.create_task(self._prepare(msg)))
                elif kind == "settings":
                    tasks.append(asyncio.create_task(self._settings(ws, msg)))
                elif kind == "listen":
                    if self.listener is not None:
                        (self.listener.resume if msg.get("enabled") else self.listener.pause)()
                elif kind == "ping":
                    await self._send(ws, {"type": "pong"})
                elif kind == "rescan":
                    # Status scans the model folder; RvcConverter reloads lazily on synthesis.
                    await self._send(ws, {"type": "ready", **await asyncio.to_thread(self.status)})
                else:
                    await self._send(ws, {"type": "error", "id": msg.get("id"), "message": f"type inconnu: {kind}"})
        except ConnectionClosed:
            pass
        finally:
            self.clients.discard(ws)
            for t in tasks:
                if not t.done():
                    await t

    def _prune(self, keep_path: Path | None = None) -> None:
        wavs = sorted(self.cache_dir.glob("*.wav"), key=lambda p: p.stat().st_mtime, reverse=True)
        for old in [w for w in wavs if w != keep_path][max(0, self.keep - 1):]:
            old.unlink(missing_ok=True)

    async def start(self, host: str, port: int):
        self.loop = asyncio.get_running_loop()
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self._prune()
        return await serve(self.handler, host, port)

    async def serve(self, host: str, port: int) -> None:
        server = await self.start(host, port)
        watcher = asyncio.create_task(self.watch_model_changes())
        try:
            await server.serve_forever()
        finally:
            watcher.cancel()
            try:
                await watcher
            except asyncio.CancelledError:
                pass
