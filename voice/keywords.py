import re
import unicodedata
from dataclasses import dataclass
from typing import Sequence

# "Grand Sage" and common Whisper mis-hearings ("Gran Sage", "Bon Sage" with whisper-large-v3-turbo);
# the command keeps the user's original wording.
_WAKE = re.compile(r"\b(?:gr(?:and|an|ant)s?|bons?)[\s,\-]*sages?\b[\s,.:;!?\-]*", re.IGNORECASE)
_STOP = re.compile(r"^(?:stop|arrete(?: toi)?|halte|tais toi)\b")
# Any negation or hesitation counts as a refusal: "ne valide pas" must never read as "valide".
_NO = re.compile(r"\b(?:non|annule|annuler|refuse|pas|ne|n|jamais|attends|attend|stop|arrete)\b")
_YES = re.compile(r"\b(?:oui|vas y|ok|okay|d accord|confirme|fais le|go|valide)\b")
# « oui pour tout », « tout accepter », « accepte tout », « oui à tout »: yes for the rest of the task.
_ALL = re.compile(r"\b(?:(?:oui|ok|d accord) (?:pour|a) tout|tout accepter|accepte tout|accepter tout)\b")


@dataclass
class Heard:
    text: str
    wake: bool
    command: str
    stop: bool
    confirm: str | None


def normalize(text: str) -> str:
    """Lowercase, strip accents, turn punctuation (incl. hyphens/apostrophes) into single spaces."""
    t = unicodedata.normalize("NFKD", text.lower())
    t = "".join(c for c in t if not unicodedata.combining(c))
    t = re.sub(r"[^\w\s]|_", " ", t)
    return re.sub(r"\s+", " ", t).strip()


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
    return re.compile(r"^[\s,.:;!?\-]*" + r"[\s,\-]*".join(map(re.escape, words)) + r"\b[\s,.:;!?\-]*", re.IGNORECASE)


def classify(text: str, variants: Sequence[str] = ()) -> Heard:
    match = _WAKE.search(text)
    if match is None:
        for p in filter(None, map(_variant_pattern, variants)):
            match = p.search(text)
            if match:
                break
    wake = match is not None
    command = text[match.end():].strip() if match else ""
    stop = wake and bool(_STOP.match(normalize(command)))
    return Heard(text=text, wake=wake, command=command, stop=stop, confirm=parse_confirmation(text))
