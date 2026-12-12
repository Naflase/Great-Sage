**English** · [Français](README.fr.md)

# Grand Sage

Grand Sage ("Great Sage" in English) is a voice assistant for macOS. Say "Great Sage", then your request. It hands the work to Claude Code or Codex, then answers with a Japanese voice, subtitles and an animated orb. It is an unofficial fan project, not affiliated with the work that inspires the character.

What it does:

- Wakes on its name ("Great Sage" or "Grand Sage"), or takes a typed request when you click the orb.
- Runs your request with Claude Code (the default) or Codex, and asks you before it acts (you choose how often).
- Speaks with a voice you supply yourself: this repository ships **no voice**.
- Gains skills as you work and keeps a local, encrypted memory of your habits.
- Counts your coding time through an optional VS Code extension.
- Offers an optional League of Legends coach, off by default.

> **Status.** Early personal project, French-first. The interface is in French and American English; the spoken voice stays Japanese. A local AI provider is coming soon; today you choose Claude or Codex.

## Requirements

- macOS on Apple Silicon.
- Node.js and npm (developed with Node 25).
- Python 3.10 with `uv`, and `ffmpeg` in the PATH.
- Claude Code installed and signed in, or OpenAI's Codex CLI signed in.
- A VOICEVOX engine you download yourself. An RVC voice model is optional.

## Windows (experimental)

Windows releases include a per-user installer (`Great-Sage-<version>-Setup.exe`) that creates Start menu and optional desktop shortcuts. It is not Authenticode-signed, so Windows SmartScreen may show a warning. This remains an experimental desktop build, not full Windows feature parity: the voice runtime, automatic foreground-app context, app launching and sandboxed automatic improvements still depend on macOS services. Use macOS for a complete experience.

## Quick start

All commands start from the repository root.

```sh
cd app && npm ci && cd ..
uv venv --python 3.10 runtime/rvc-venv      # to be verified: not scripted in the repository
VIRTUAL_ENV=$PWD/runtime/rvc-venv uv pip install -r voice/requirements.txt
```

Unpack the VOICEVOX engine for macOS so that `runtime/voicevox_engine/run` exists. The [Voice setup](https://github.com/Naflase/Great-Sage/wiki/Voice-setup) page explains each step.

Then launch:

```sh
cd app
npm run app         # build and run from source
npm run app:fake    # demo without a real voice or brain
npm run package     # install "Grand Sage.app" in /Applications
```

Allow the microphone when macOS asks. The first launch checks your voice and lets you choose the provider.

## Download the .dmg (optional)

Instead of `npm run package`, you can use the ready-made app: download `Great-Sage-<version>-arm64.dmg` from the repository's [Releases](https://github.com/Naflase/Great-Sage/releases) page (or build it yourself with `npm run package:public` in `app/`), open it and drag **Grand Sage** into **Applications**.

You still need:

- **Claude Code** installed and signed in (`claude auth login`), or **Codex**: the app does not ship Claude Code and uses the one on your Mac.
- **A clone of this repository**, set up for the voice as in the quick start above. At first launch, the app asks for that folder once.

The app is **not signed** with an Apple Developer ID, so macOS blocks the first opening. Right-click the app, then choose **Open**, or run:

```sh
xattr -dr com.apple.quarantine "/Applications/Grand Sage.app"
```

Each automated release is built from a `v<app version>` tag after CI passes. The release includes `SHA256SUMS.txt` and a GitHub Actions build-provenance attestation; download both the checksum file and DMG to verify them:

```sh
shasum -a 256 -c SHA256SUMS.txt
gh attestation verify Great-Sage-*.dmg \
  --repo Naflase/Great-Sage \
  --signer-workflow Naflase/Great-Sage/.github/workflows/release.yml
```

The attestation establishes provenance, not Apple Developer ID signing or notarization.

## First words

| Say | What happens |
|---|---|
| "Great Sage", then your request | The Sage runs it. |
| "yes", "no", "yes to all" | Answers a confirmation. |
| "Great Sage, stop" | Stops the task. Esc works too. |
| "Great Sage, menu" | Opens the ring menu: growth, memory, language, provider… |
| "Great Sage, use Codex" / "use Claude" | Switches the provider. |

`Ctrl/Cmd+Shift+Space` wakes the Sage without speaking. French and English words both work, whatever the interface language.

## Learn more

The [wiki](https://github.com/Naflase/Great-Sage/wiki) holds the details:

- [Installation](https://github.com/Naflase/Great-Sage/wiki/Installation)
- [Voice setup](https://github.com/Naflase/Great-Sage/wiki/Voice-setup): VOICEVOX, RVC, Whisper, troubleshooting
- [First launch and commands](https://github.com/Naflase/Great-Sage/wiki/First-launch-and-commands): every spoken command and the ring menu
- [Skills and growth](https://github.com/Naflase/Great-Sage/wiki/Skills-and-growth)
- [Trust and routines](https://github.com/Naflase/Great-Sage/wiki/Trust-and-routines)
- [Learn mode](https://github.com/Naflase/Great-Sage/wiki/Learn-mode)
- [Providers: Claude or Codex](https://github.com/Naflase/Great-Sage/wiki/Providers)
- [VS Code extension and AI agents](https://github.com/Naflase/Great-Sage/wiki/VS-Code-extension)
- [League of Legends coach](https://github.com/Naflase/Great-Sage/wiki/League-of-Legends-coach)
- [Privacy and security](https://github.com/Naflase/Great-Sage/wiki/Privacy-and-security)
- [Development](https://github.com/Naflase/Great-Sage/wiki/Development)
- [FAQ and troubleshooting](https://github.com/Naflase/Great-Sage/wiki/FAQ-and-troubleshooting)

## Privacy

Memory, growth, journal and work time stay on your Mac, in `data/`. There is no server and no telemetry. What leaves your Mac is your requests to the provider you chose (Anthropic through Claude Code, or OpenAI through Codex) and one-off model downloads. The Sage checks each action of Claude before it runs and asks for the dangerous ones, but this is not a sandbox: scripts of your project may do anything, and a search in the project may read its `.env`. Summary: [Privacy and security](https://github.com/Naflase/Great-Sage/wiki/Privacy-and-security). Full details: [docs/PRIVACY.md](docs/PRIVACY.md).

## Contributing and security

- [CONTRIBUTING.md](CONTRIBUTING.md): setup, tests, and commits in the form `type(scope): description`.
- [SECURITY.md](SECURITY.md): report a vulnerability privately from the repository's **Security** tab.

## License and disclaimer

**MIT**: see [LICENSE](LICENSE). The MIT license covers this project's original source code only; it grants no rights to any third-party trademark, artwork, voice, model or data.

Grand Sage is an **unofficial, non-commercial fan project**. It is **not affiliated with, endorsed, sponsored, or approved by** the owners of the work that inspires the character.

- **The repository ships no voice, no voice model and no third-party audio.** Each user supplies their own and must respect the terms of the tools and voices they choose.
- Any reference to a third-party work is made solely to describe the character and the idea of the project.
- If you are a rights holder with a concern about this project, please open an issue and it will be handled promptly.

Riot Games' legal notice for products that use its games and its API:

> Grand Sage isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.

*Provided "as is", without warranty of any kind. This notice is not legal advice.*
