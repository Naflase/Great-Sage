import asyncio
import json
import re
import uuid
from dataclasses import asdict
from pathlib import Path
from typing import Callable

from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed

from voice.keywords import Heard
from voice.speak import SpeakError


def _safe_id(raw) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_-]", "", str(raw or ""))[:64]
    return cleaned or uuid.uuid4().hex[:12]


class VoiceServer:
    """WebSocket front of the voice service. Protocol: voice/README.md."""

    def __init__(self, speaker, cache_dir: Path, listener=None, status: Callable[[], dict] | None = None,
                 keep: int = 50):
        self.speaker = speaker
        self.cache_dir = cache_dir
        self.keep = keep
        self.listener = listener
        self.status = status or (lambda: {"voicevox": False, "rvc": False, "listening": False})
        self.clients: set = set()
        self.loop: asyncio.AbstractEventLoop | None = None
        self._speak_lock = asyncio.Lock()

    async def _send(self, ws, message: dict) -> None:
        try:
            await ws.send(json.dumps(message, ensure_ascii=False))
        except ConnectionClosed:
            pass

    async def _broadcast(self, message: dict) -> None:
        for ws in list(self.clients):
            await self._send(ws, message)

    def on_heard(self, heard: Heard) -> None:
        """Called from the listener thread."""
        if self.loop is not None:
            asyncio.run_coroutine_threadsafe(self._broadcast({"type": "heard", **asdict(heard)}), self.loop)

    async def _speak(self, ws, msg: dict) -> None:
        raw_id = msg.get("id")
        # unique name: a reused id must not overwrite a file the app may still be playing
        out = self.cache_dir / f"{_safe_id(raw_id)}-{uuid.uuid4().hex[:8]}.wav"
        async with self._speak_lock:
            try:
                result = await asyncio.to_thread(self.speaker.speak, str(msg.get("text", "")), out)
            except SpeakError as e:
                await self._send(ws, {"type": "error", "id": raw_id, "message": str(e)})
                return
            except Exception as e:  # never let one request kill the service
                await self._send(ws, {"type": "error", "id": raw_id, "message": f"erreur de synthèse: {e}"})
                return
            self._prune(keep_path=result.path)
        await self._send(ws, {"type": "spoken", "id": raw_id, "path": str(result.path),
                              "duration": result.duration, "voice": result.voice, "warnings": result.warnings})

    async def handler(self, ws) -> None:
        self.clients.add(ws)
        tasks: list[asyncio.Task] = []
        try:
            await self._send(ws, {"type": "ready", **self.status()})
            async for raw in ws:
                try:
                    msg = json.loads(raw)
                except (json.JSONDecodeError, TypeError):
                    await self._send(ws, {"type": "error", "id": None, "message": "message JSON invalide"})
                    continue
                kind = msg.get("type")
                if kind == "speak":
                    tasks.append(asyncio.create_task(self._speak(ws, msg)))
                elif kind == "listen":
                    if self.listener is not None:
                        (self.listener.resume if msg.get("enabled") else self.listener.pause)()
                elif kind == "ping":
                    await self._send(ws, {"type": "pong"})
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
        await server.serve_forever()
