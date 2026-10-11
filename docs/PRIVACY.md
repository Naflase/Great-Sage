# Privacy and data protection

This document describes what the Grand Sage keeps, where, for how long, and what leaves your Mac. It describes the behaviour of the code in this repository. French version: [PRIVACY.fr.md](PRIVACY.fr.md).

## 1. Scope and summary

The Grand Sage is a local macOS application with an optional VS Code extension. There is no project server: the author receives nothing.

- Everything the Sage learns stays on your Mac.
- Nothing is sent to the project author.
- There are no analytics and no telemetry.
- The only outgoing traffic is listed in section 3.

## 2. Data inventory

| File | What it holds | Purpose | Where stored | Retention | Encrypted at rest? |
|---|---|---|---|---|---|
| `memoire.json` | per-project summary, lessons, habits | the Sage remembers your work | `data/` | lessons: the 50 most recent by default (limit tied to earned bonuses); until « Forget everything » | encrypted (AES-256-GCM) |
| `journal.json` | requested tasks, outcomes, remarks | history and the Sage's remarks | `data/` | 2,000 most recent entries | encrypted (AES-256-GCM) |
| `travail.json` | beats (time, project, relative path, language, git branch, write or not, editor), dependency names if the option is on | work time, languages, frameworks | `data/` | detailed beats: 14 days (at most 30,000), then reduced to per-day totals (languages, projects, frameworks) kept with no time limit | encrypted (AES-256-GCM) |
| `suggestions.json` | the Sage's suggestions | offer and follow them | `data/` | 100 most recent suggestions | encrypted (AES-256-GCM) |
| `identite.json` | your first name, whether the Sage may say it, and its katakana pronunciation if you gave one | address you by name when it starts listening (« Nom reçu » skill, at most once every 5 minutes) | the app's user data folder (`userData`), outside the project; file mode 0600 | until deleted or changed | encrypted (AES-256-GCM) |
| `croissance.json` | points, rank, skills, preferences, growth journal | the Sage's progression | `data/` | growth journal: 500 entries | not encrypted |
| `onboarding.json` | whether first launch is done, skills awarded | do not replay the intro | `data/` | until deleted | not encrypted |
| `settings.json` | settings (voice, confirmation, animations, interface language…) | configure the app | project root | until changed | not encrypted |
| `battements.json` | local port and access token for beats | the VS Code extension finds the Sage | `~/Library/Application Support/Grand Sage/`, mode 0600 | regenerated when needed | not encrypted (holds a token, not your data) |
| `memoire.gsm` (backup repository) | encrypted copy of the `data/*.json` files | optional backup | private GitHub repository you provide | a single commit, rewritten at each backup (24 h); no history kept | encrypted (AES-256-GCM) |

Notes:

- `data/` is ignored by git. Your name is neither in `data/` nor in the backup (`identite.json` and `onboarding.json` are excluded from backups).
- An unreadable file is set aside (suffix `.corrompu-<date>`), not deleted.
- Encryption at rest covers exactly `memoire.json`, `journal.json`, `travail.json`, `suggestions.json` and `identite.json` (AES-256-GCM, file mode 0600). Files written in clear text by an older version are encrypted at the next start: each one is encrypted to a temporary file, read back and checked against the original before replacing it; if the check fails the original is left untouched. The migration leaves no clear-text copy behind; clear-text copies made BEFORE it stay in clear text (see « Known limits », section 5). A clear-text file that is not valid JSON is left as it is and set aside as before.
- A file that cannot be decrypted (wrong key, modified file) is never set aside, overwritten or emptied: the Sage starts with that part empty, says so, and writes nothing to it until the next start.
- The backup bundle holds the decrypted JSON, encrypted as a whole by the separate backup key; on restore, the protected files are encrypted again with the data key of the Mac they are restored on.
- Beats never record file contents, only names and relative paths.

## 3. What leaves your machine, and to whom

| Destination | What | When |
|---|---|---|
| Anthropic, through Claude Code | your requests and the context a task needs (memory excerpts, project names, files the task reads) | on every request; governed by your login and Anthropic's terms |
| Private GitHub repository you configure | an encrypted backup (`memoire.gsm`) | only if you enable it; at most once every 24 h |
| Hugging Face | model downloads (Whisper, base RVC) | on first use |
| VOICEVOX | voice engine download | when the engine is installed |

What does not leave: the voice and speech recognition run locally; the voice service listens only on `127.0.0.1:8765`; beats arrive only on `127.0.0.1`. Your name is not sent to Claude.

## 4. Your rights (GDPR) and where to exercise them

| Right | How |
|---|---|
| Access and portability (art. 15, 20) | « Exporter mes données » (ring menu or tray): one JSON file written in a folder you choose, only after you confirm. The file holds your data in clear text (memory, journal, work time, suggestions, name, progression, settings without keys or tokens): protect it or delete it when you no longer need it. A file that cannot be decrypted is listed as unreadable instead of being exported. |
| Erasure (art. 17) | « Tout oublier » in the Memory window forgets the memory and the learned preferences (points and skills already earned stay). If `memoire.json` or `journal.json` is locked (it cannot be decrypted with the key at hand), the Sage says so: nothing is erased from that file on disk until it is opened again with the right key. Complete erasure is manual: delete the data folders (`data/`, `~/Library/Application Support/Grand Sage/`) and the backup repository on GitHub. |
| Rectification (art. 16) | the name is editable; memory items can be forgotten one by one. |
| Restriction and objection (art. 18, 21) | turn off heartbeats per project; pause observation; uninstall the extension. |
| Withdraw consent (art. 7) | per-project consent for heartbeats, withdrawable at any time (command « allow or refuse observation of this project »). |

These rights matter mostly where someone else is the controller. On your own Mac you already control your files.

## 5. Security measures

- Encryption at rest of the five files listed in section 2. The 32-byte data key is held in the macOS Keychain (item « Grand Sage — données »). A copy wrapped by a recovery phrase (scrypt, AES-256-GCM) sits in `cle-secours.json` in the app's user data folder; the phrase is shown once, at first start, and the Sage itself never stores or logs it (see « Known limits » for the clipboard). If `cle-secours.json` disappears, or a phrase was never confirmed (« J'ai noté la phrase »), a NEW phrase is created and shown; the old one no longer works, and the dialog says so.
- Lost Keychain item (new Mac, reinstall), or a Keychain holding a key that opens none of the data present (data copied from another Mac): the Sage asks for the recovery phrase in a dedicated window (5 tries, then a 30 s wait), puts the right key back into the Keychain and restarts. Closing that window quits without touching any data. A Keychain key that does not open the data is never wrapped into `cle-secours.json`. The Sage never creates a new key while encrypted files exist, including the copies set aside (`*.corrompu-*`, `avant-restauration-*/`).
- Encrypted backups (AES-256-GCM, key in the Keychain); GitHub only sees an unreadable file; a wrong key or a modified file is rejected on read.
- Strict IPC checks: payloads validated (type, length, control characters removed).
- Sensitive-file filters: git-ignored files, secrets and protected files are excluded from beats.
- Beats carry names only (project, relative path, language, dependencies), never file contents.
- The token file is mode 0600 and the port listens only on `127.0.0.1`.

### Known limits

- Clear-text copies older than encryption: files set aside (`*.corrompu-*`) and `data/avant-restauration-*/` folders made by an earlier version stay in clear text; delete them by hand when you no longer need them. The same goes for Time Machine snapshots (or any other backup of `data/`) taken before the migration.
- Clipboard: the « Copier » button of the recovery phrase dialog puts the phrase on the clipboard; the Sage clears it after 2 minutes, but a clipboard history manager may keep a copy.
- Key on a command line: to store the key in the Keychain, the Sage runs the macOS `security` tool with the key as an argument. For the few milliseconds of that call (key creation or recovery), a program run by the same user can see it in the process list (`ps`). This is outside the threat model (such a program can reach the Keychain anyway), but it is noted here.

## 6. Legal notes

This is not legal advice. These are plain-language pointers.

- Personal use: the GDPR household exemption (art. 2(2)(c)) generally applies to purely personal or household use.
- If you deploy it for other people or an organisation, you may become a controller (art. 4, 24), with a record of processing (art. 30), security measures (art. 32) and, for systematic monitoring of employees, a DPIA (art. 35).
- VS Code extensions that observe activity: do not use them to monitor employees without a legal basis, prior information and, depending on the country, consultation of staff representatives.
- Other regimes (UK GDPR, CCPA/CPRA, LGPD, PIPEDA, APPI) are broadly aligned on notice, access and deletion; details vary.
- Voice cloning: use only voices you have the right to use (personality and image rights, the person's consent). If synthetic audio is published, article 50 of the EU AI Act requires disclosing it.
- Children: the Sage is not designed for children, and there is no account or age check.

## 7. Reporting a problem

Use the repository's issue tracker. Do not post personal data, tokens or backup contents there. There is no personal contact e-mail.
