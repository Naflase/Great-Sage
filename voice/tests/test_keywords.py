import json
from dataclasses import asdict
from pathlib import Path

import pytest

from voice.keywords import classify, parse_confirmation, parse_mode


PHRASES = json.loads((Path(__file__).parent / "mode_phrases.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("case", PHRASES, ids=lambda c: c["text"])
def test_parse_mode_shared_phrases(case):
    assert parse_mode(case["text"]) == case["mode"]


def test_mode_after_wake_word():
    h = classify("Grand Sage, tais-toi !")
    assert (h.wake, h.mode, h.stop) == (True, "mute", False)


def test_mode_without_wake_word_reads_the_whole_text():
    assert classify("mode direct").mode == "direct"


def test_mode_requires_the_whole_command():
    assert classify("Grand Sage, apprends-moi la récursion").mode is None


def test_tais_toi_is_no_longer_stop():
    assert classify("Grand Sage, tais-toi").stop is False


def test_heard_message_carries_mode():
    assert asdict(classify("Great Sage, unmute"))["mode"] == "unmute"


@pytest.mark.parametrize("text,command", [
    ("Grand Sage, analyse ce projet.", "analyse ce projet."),
    ("grand-sage corrige les tests", "corrige les tests"),
    ("Gran Sage : explique-moi ce fichier", "explique-moi ce fichier"),
    ("GRAND SAGE", ""),
    ("Euh, grand sage, crée un script d'export", "crée un script d'export"),
    # whisper-large-v3-turbo systematically hears "Grand Sage" as "Bon Sage"
    ("Bon Sage, corrige les tests qui échouent.", "corrige les tests qui échouent."),
    ("Bon sage.", ""),
])
def test_wake_variants(text, command):
    h = classify(text)
    assert h.wake is True
    assert h.command == command


@pytest.mark.parametrize("text", ["c'est très sage", "un grand sac", "le sage grand", "un bon sac", "bon stage", ""])
def test_not_wake(text):
    h = classify(text)
    assert h.wake is False and h.command == ""


@pytest.mark.parametrize("text", ["Grand Sage, stop", "grand sage arrête", "Grand Sage, arrête-toi !"])
def test_stop(text):
    assert classify(text).stop is True


def test_stop_requires_wake_word():
    assert classify("stop").stop is False


def test_command_containing_stop_word_later_is_not_stop():
    assert classify("Grand Sage, analyse le bouton stop").stop is False


@pytest.mark.parametrize("text,answer", [
    ("Oui", "yes"), ("vas-y", "yes"), ("OK, fais-le", "yes"), ("d'accord", "yes"), ("je confirme", "yes"),
    ("Non", "no"), ("annule", "no"), ("non merci", "no"), ("oui... non, annule", "no"),
    ("peut-être", None), ("", None),
])
def test_parse_confirmation(text, answer):
    assert parse_confirmation(text) == answer
    assert classify(text).confirm == answer


@pytest.mark.parametrize("text", [
    "Ne valide pas.", "Ne confirme surtout pas", "Je ne suis pas d'accord", "Pas d'accord",
    "n'y va pas", "ok stop", "Attends", "jamais",
])
def test_negated_or_hesitant_answers_are_no(text):
    """A refusal must never authorize an action (review finding C-1)."""
    assert parse_confirmation(text) == "no"


def test_learned_variants_wake_the_sage():
    h = classify("De Vansage, lance YouTube", variants=["de vansage"])
    assert h.wake is True and h.command == "lance YouTube"
    assert classify("de van sage lance les tests", variants=["de vansage"]).wake is False  # exact words only
    assert classify("De Vansage", variants=["de vansage"]).command == ""


def test_too_short_variants_are_ignored():
    assert classify("le chat", variants=["le", " "]).wake is False


def test_learned_variants_only_wake_at_the_start():
    assert classify("il a dit de vansage lance YouTube", variants=["de vansage"]).wake is False
    assert classify("  De Vansage lance YouTube", variants=["de vansage"]).command == "lance YouTube"


@pytest.mark.parametrize("text,answer", [
    ("oui pour tout", "all"), ("Tout accepter", "all"), ("accepte tout", "all"), ("oui à tout", "all"),
    ("non pas tout", "no"), ("oui", "yes"),
])
def test_accept_everything(text, answer):
    assert parse_confirmation(text) == answer


@pytest.mark.parametrize("variant,expected", [
    ("dé vansage", "de vansage"), ("Dé-Vansage", "de vansage"),
    ("DEVANSAGE", "devansage"), ("  Dé -- Vansage  ", "de vansage"),
    ("De\u0301 Vansage", "de vansage"),
    ("Gréat-Sâge", "great sage"), ("Gre\u0301at Sage", "great sage"),
])
def test_shared_app_variant_samples(variant, expected):
    from voice.keywords import normalize
    assert normalize(variant) == expected
    heard = classify(f"{variant}, crée ÉTÉ — déjà !", variants=[expected])
    assert heard.wake is True
    assert heard.command == "crée ÉTÉ — déjà !"
    assert classify(f"{expected}, crée ÉTÉ — déjà !", variants=[variant]).wake is True


@pytest.mark.parametrize("command", ["/tmp/fichier", "« Bonjour »", "crée ÉTÉ — déjà !"])
def test_accented_variant_preserves_leading_command_punctuation(command):
    assert classify(f"dé vansage, {command}", variants=["de vansage"]).command == command


def test_variant_ending_in_decomposed_accent_has_no_command():
    heard = classify("de vansage\u0301", variants=["de vansage"])
    assert heard.wake is True
    assert heard.command == ""


@pytest.mark.parametrize("text,answer", [
    ("yes", "yes"), ("yeah", "yes"), ("ok", "yes"), ("no", "no"), ("nope", "no"),
    ("all", "all"), ("yes to all", "all"), ("allow all", "all"),
    ("yes but no", "no"), ("allow all nope", "no"), ("cancel", "no"),
])
def test_english_confirmations(text, answer):
    assert classify(text).confirm == answer


@pytest.mark.parametrize("word", ["menu", "options", "confirmations", "memory", "improvement", "self-improve",
    "reload", "update", "growth", "progress", "intro", "replay intro", "theme", "voice", "language", "export"])
def test_english_menu_commands(word):
    heard = classify(f"Great Sage, {word}")
    assert heard.wake and heard.command == word


@pytest.mark.parametrize("wake", ["Great Sage", "GREAT-SAGE", "Gréat Sâge", "Gre\u0301at Sage", "GreatSage", "Grand Sâge"])
def test_english_and_accented_builtin_wake(wake):
    heard = classify(f"{wake}, « Export »")
    assert heard.wake and heard.command == "« Export »"


def test_english_cancel_requires_wake():
    assert classify("Great Sage, cancel").stop
    assert not classify("cancel").stop
    assert not classify("Great Sage, analyse cancel button").stop


def test_english_refusals_never_read_as_accept_all():

    for spoken in ["Yes, but not all", "Don't allow all", "Yeah don't", "wait", "never"]:
        assert parse_confirmation(spoken) == "no", spoken
    assert parse_confirmation("All right") != "all"
    assert parse_confirmation("yes to all") == "all"
    assert parse_confirmation("all") == "all"


@pytest.mark.parametrize("text,answer", [
    ("yes but not all", "no"), ("don't allow all", "no"),
    ("wait", "no"), ("never", "no"),
    ("yes to all", "all"), ("all", "all"),
    ("ne valide pas", "no"), ("oui pour tout", "all"),
])
def test_confirmation_language_regressions(text, answer):
    assert parse_confirmation(text) == answer
    assert classify(text).confirm == answer


@pytest.mark.parametrize("wake", ["Great Sage", "Grand Sage", "Gran Sage", "Bon Sage"])
def test_builtin_wake_language_regressions(wake):
    heard = classify(f"{wake}, run the tests")
    assert heard.wake is True
    assert heard.command == "run the tests"
