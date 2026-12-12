"""python -m voice [--no-listen] [--say TEXTE] [--settings PATH]"""
from voice.env import apply_env_fixes

apply_env_fixes()  # must run before torch / faiss are imported anywhere

import argparse  # noqa: E402
import asyncio  # noqa: E402
import json  # noqa: E402
from dataclasses import replace  # noqa: E402
import signal  # noqa: E402
import subprocess  # noqa: E402
import sys  # noqa: E402
from pathlib import Path  # noqa: E402

from voice.config import load_settings  # noqa: E402
from voice.listen import Listener  # noqa: E402
from voice.rvc import RvcConverter  # noqa: E402
from voice.server import VoiceServer  # noqa: E402
from voice.speak import Speaker  # noqa: E402
from voice.voicevox import VoicevoxClient, VoicevoxEngine  # noqa: E402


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
    try:  # covers the engine start too: SIGTERM during a 60 s start must not orphan VOICEVOX
        if not engine.ensure_running():
            print("[voice] VOICEVOX indisponible, la voix de secours Kyoko sera utilisée", file=sys.stderr)
        rvc = RvcConverter(Path(settings.rvc_dir), pitch=v.pitch,
                           fallback_dir=Path(settings.rvc_fallback_dir) if settings.rvc_fallback_dir else None)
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
                loop.add_signal_handler(sig, task.cancel)
            print(f"[voice] prêt sur ws://{settings.host}:{settings.port}", file=sys.stderr, flush=True)
            try:
                await task
            except asyncio.CancelledError:
                pass

        asyncio.run(run_until_signal())
    except KeyboardInterrupt:
        pass
    finally:
        if listener:
            listener.stop()
        engine.stop()
    return 0

if __name__ == "__main__":
    sys.exit(main())
