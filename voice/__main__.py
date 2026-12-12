"""python -m voice [--no-listen] [--say TEXTE] [--settings PATH]"""
from voice.env import apply_env_fixes

apply_env_fixes()  # must run before torch / faiss are imported anywhere

import argparse  # noqa: E402
import asyncio  # noqa: E402
import json  # noqa: E402
from dataclasses import replace  # noqa: E402
import os  # noqa: E402
import signal  # noqa: E402
import socket  # noqa: E402
import subprocess  # noqa: E402
import sys  # noqa: E402
import threading  # noqa: E402
import time  # noqa: E402
from pathlib import Path  # noqa: E402
from typing import Callable  # noqa: E402

from voice.config import load_settings  # noqa: E402
from voice.listen import Listener  # noqa: E402
from voice.rvc import RvcConverter  # noqa: E402
from voice.server import VoiceServer  # noqa: E402
from voice.speak import Speaker  # noqa: E402
from voice.voicevox import VoicevoxClient, VoicevoxEngine  # noqa: E402

PORT_WAIT_S = 10.0  # the previous service of an app restarted quickly is still ending (its engine first)


def _stop_with_parent(stop: Callable[[], None]) -> None:
    """
    The app keeps the other end of our stdin open and writes nothing: its end means the app is gone, even killed or crashed
    (the system closes the pipe, on macOS as on Windows). Ends the process at once: the event loop may be busy or not started.
    """
    app = os.dup(0)  # ours alone: ffmpeg and VOICEVOX inherit the null device instead
    null = os.open(os.devnull, os.O_RDONLY)
    os.dup2(null, 0)
    os.close(null)

    def wait() -> None:
        try:
            while os.read(app, 1024):
                pass
        except OSError:
            pass
        try:
            stop()
        finally:
            os._exit(0)

    threading.Thread(target=wait, daemon=True).start()


def _port_free(host: str, port: int, seconds: float) -> bool:
    deadline = time.monotonic() + seconds
    while True:
        with socket.socket() as s:
            if os.name == "posix":  # as asyncio does: elsewhere this option would share a port in use
                s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                s.bind((host, port))
                return True
            except OSError:
                if time.monotonic() >= deadline:
                    return False
        time.sleep(0.2)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="voice", description="Service voix du Grand Sage")
    parser.add_argument("--no-listen", action="store_true", help="ne pas ouvrir le micro")
    parser.add_argument("--say", metavar="TEXTE", help="prononcer une phrase puis quitter")
    parser.add_argument("--settings", metavar="PATH", help="chemin de settings.json")
    parser.add_argument("--debug-audio", metavar="DIR", nargs="?", const="runtime/cache/heard",
                        help="enregistrer chaque phrase découpée + transcription brute (diagnostic)")
    args = parser.parse_args(argv)
    # Until the event loop takes over, SIGTERM exits through the finally blocks (engine cleanup).
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))

    settings = load_settings(Path(args.settings) if args.settings else None)
    v = settings.voice
    client = VoicevoxClient(settings.voicevox_url, v.speaker, v.speed, v.intonation)
    engine = VoicevoxEngine(settings.voicevox_engine, client)
    listener = None
    if os.environ.get("SAGE_STOP_WITH_PARENT") == "1":  # set by the app only: by hand, stdin is a terminal or nothing
        _stop_with_parent(engine.close)
    if not args.say and not _port_free(settings.host, settings.port, PORT_WAIT_S):
        # probably a leftover service, but nothing proves it: it is not killed, and the app goes on with it
        print(f"[voice] port {settings.port} déjà pris par un autre programme (un ancien service voix ?) : ce service s'arrête",
              file=sys.stderr, flush=True)
        return 3
    rvc = RvcConverter(Path(settings.rvc_dir), pitch=v.pitch,
                       fallback_dir=Path(settings.rvc_fallback_dir) if settings.rvc_fallback_dir else None)
    if v.use_rvc:  # several seconds that the first phrase would wait for: done beside the start of VOICEVOX
        threading.Thread(target=rvc.warm_up, daemon=True).start()
    try:  # covers the engine start too: SIGTERM during a 60 s start must not orphan VOICEVOX
        if not engine.ensure_running():
            print("[voice] VOICEVOX indisponible, la voix de secours Kyoko sera utilisée", file=sys.stderr)
        speaker = Speaker(v, client, engine=engine, rvc=rvc)
        # Voix du Monde (spec 4b §4.1): another VOICEVOX speaker, without the RVC conversion
        world_voice = replace(v, speaker=settings.world_speaker, use_rvc=False)
        world = Speaker(world_voice, VoicevoxClient(settings.voicevox_url, world_voice.speaker, world_voice.speed, world_voice.intonation),
                        engine=engine, rvc=None)
        cache = Path(settings.cache_dir)
        cache.mkdir(parents=True, exist_ok=True)

        if args.say:
            result = speaker.speak(args.say, cache / "say.wav")
            print(json.dumps({"path": str(result.path), "duration": result.duration, "voice": result.voice,
                              "warnings": result.warnings}, ensure_ascii=False))
            subprocess.run(["afplay", str(result.path)], check=False)
            return 0

        server = VoiceServer(speaker, cache, world=world, model_signature=rvc.signature)
        if not args.no_listen:
            try:
                debug_dir = Path(args.debug_audio) if args.debug_audio else None
                listener = Listener(settings.listen, server.on_heard, debug_dir=debug_dir)
                listener.start()
            except Exception as e:
                print(f"[voice] micro indisponible, réveil par raccourci uniquement: {e}", file=sys.stderr)
                listener = None
        server.listener = listener
        server.status = lambda: {"voicevox": client.is_alive(), "rvc": rvc.available(),
                                 "listening": bool(listener and listener.alive and not listener.paused)}

        async def run_until_signal() -> None:
            task = asyncio.create_task(server.serve(settings.host, settings.port))
            loop = asyncio.get_running_loop()
            for sig in (signal.SIGTERM, signal.SIGINT):  # the app stops us with SIGTERM
                try:
                    loop.add_signal_handler(sig, task.cancel)
                except NotImplementedError:  # Windows: the app closes our stdin instead, Ctrl+C raises KeyboardInterrupt
                    pass
            print(f"[voice] prêt sur ws://{settings.host}:{settings.port}", file=sys.stderr, flush=True)
            try:
                await task
            except asyncio.CancelledError:
                engine.close()  # now: asyncio.run() still waits for the phrase being made, longer than the app may wait for us

        asyncio.run(run_until_signal())
    except KeyboardInterrupt:
        pass
    finally:
        if listener:
            listener.stop()
        engine.close()
    return 0

if __name__ == "__main__":
    sys.exit(main())
