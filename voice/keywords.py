import re
import unicodedata
from dataclasses import dataclass
from typing import Literal, Sequence

# "Grand Sage" / "Great Sage" and common Whisper mis-hearings ("Gran Sage", "Bon Sage" with whisper-large-v3-turbo);
# the command keeps the user's original wording.
_WAKE = re.compile(r"\b(?:gr(?:and|an|ant|eat)s?|bons?)[\s,\-]*sages?\b", re.IGNORECASE)
_STOP = re.compile(r"^(?:stop|cancel|arrete(?: toi)?|halte)\b")
# Any negation or hesitation counts as a refusal: "ne valide pas" must never read as "valide".
_NO = re.compile(r"\b(?:no|nope|cancel|non|annule|annuler|refuse|pas|ne|n|jamais|attends|attend|stop|arrete|not|don t|do not|doesn t|never|wait|hold on|hang on|negative)\b")
_YES = re.compile(r"\b(?:yes|yeah|oui|vas y|ok|okay|d accord|confirme|fais le|go|valide)\b")
# « oui pour tout », « tout accepter », « accepte tout », « oui à tout »: yes for the rest of the task.
_ALL = re.compile(r"^all$|\b(?:yes to all|allow all|(?:oui|ok|d accord) (?:pour|a) tout|tout accepter|accepte tout|accepter tout)\b")

ModeWord = Literal["mute", "unmute", "learn", "direct"]
_MODES: dict[ModeWord, re.Pattern] = {
    "mute": re.compile(r"^(?:mode muet|passe en mode muet|tais toi|mute|mute mode)$"),
    "unmute": re.compile(r"^(?:tu peux parler|mode voix|unmute|speak|you can speak)$"),
    "learn": re.compile(r"^(?:apprends moi|apprend moi|mode apprendre|teach me|learning mode)$"),
    "direct": re.compile(r"^(?:mode direct|direct mode)$"),
}


@dataclass
class Heard:
    text: str
    wake: bool
    command: str
    stop: bool
    confirm: str | None
    mode: str | None = None


def _normalized_chars(text: str):
    # Same rule as app/core/quick.ts: lowercase + NFKD, remove U+0300–036F,
    # retain letters/numbers, replace punctuation with spaces. Keep source offsets.
    for end, original in enumerate(text, 1):
        for c in unicodedata.normalize("NFKD", original.lower()):
            if not "\u0300" <= c <= "\u036f":
                yield (c if c.isalnum() else " "), end


def normalize(text: str) -> str:
    """Shared app/voice wake-variant rule; collapse and trim spaces."""
    return " ".join("".join(c for c, _ in _normalized_chars(text)).split())


def parse_mode(text: str) -> str | None:
    normalized = normalize(text)
    for mode, pattern in _MODES.items():
        if pattern.fullmatch(normalized):
            return mode
    return None


def parse_confirmation(text: str) -> str | None:
    n = normalize(text)
    if _NO.search(n):  # "no" wins: refusing is the safe reading of a mixed answer
        return "no"
    if _ALL.search(n):
        return "all"
    if _YES.search(n):
        return "yes"
    return None


def _variant_pattern(variant: str) -> re.Pattern | None:
    words = normalize(variant).split()
    if not words or sum(len(w) for w in words) < 3:
        return None
    return re.compile(r"^\s*" + r"\s*".join(map(re.escape, words)) + r"\b", re.IGNORECASE)


def classify(text: str, variants: Sequence[str] = ()) -> Heard:
    chars = list(_normalized_chars(text))
    normalized = "".join(c for c, _ in chars)
    command_end = 0
    match = None
    for p in [_WAKE, *filter(None, map(_variant_pattern, variants))]:
        match = p.search(normalized)
        if match:
            command_end = chars[match.end() - 1][1]
            # Consume only the original wake separators, not normalized command punctuation.
            while command_end < len(text) and "\u0300" <= text[command_end] <= "\u036f":
                command_end += 1
            separators = re.match(r"[\s,.:;!?\-]*", text[command_end:])
            command_end += separators.end()
            break
    wake = match is not None
    command = text[command_end:].strip() if match else ""
    stop = wake and bool(_STOP.match(normalize(command)))
    mode = parse_mode(command) if wake else parse_mode(text)
    return Heard(text=text, wake=wake, command=command, stop=stop, confirm=parse_confirmation(text), mode=mode)
