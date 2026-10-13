import pytest

from phronesis.conversation.model import ModelError, Thoughtless, provider_of
from phronesis.settings import settings


def run(pieces: list[str]) -> str:
    f = Thoughtless()
    return "".join(f(p) for p in pieces) + f.flush()


def test_plain_words_pass_through() -> None:
    assert run(["Hello ", "there."]) == "Hello there."


def test_reasoning_is_dropped_even_split_across_pieces() -> None:
    assert run(["<thou", "ght>planning the reply</tho", "ught>Hi Noah."]) == "Hi Noah."


def test_stray_closing_tag_is_dropped() -> None:
    # Google flags the reasoning itself, so only its closing tag reaches the words.
    assert run(["</thought>", "The pads are worn."]) == "The pads are worn."


def test_a_lone_angle_bracket_at_the_end_is_kept() -> None:
    assert run(["less than <"]) == "less than <"


def test_provider_prefix(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "model_provider", "openrouter")
    assert provider_of("google:gemma-4-26b-a4b-it")[::2] == ("google", "gemma-4-26b-a4b-it")
    assert provider_of("google/gemma-4-31b-it")[::2] == ("openrouter", "google/gemma-4-31b-it")
    assert provider_of("qwen/qwen3.8-27b:free")[::2] == ("openrouter", "qwen/qwen3.8-27b:free")
    with pytest.raises(ModelError):
        monkeypatch.setattr(settings, "model_provider", "nowhere")
        provider_of("some-model")
