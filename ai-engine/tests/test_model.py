import pytest

from phronesis.config import settings
from phronesis.llm.providers import UnknownProvider, configured, resolve
from phronesis.llm.stream import Thoughtless, _words, call_id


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
    monkeypatch.setattr(settings, "model_provider", "mistral")

    def where(model: str) -> tuple[str, str]:
        provider, name = resolve(model)
        return provider.name, name

    assert where("mistral-large-2512") == ("mistral", "mistral-large-2512")
    assert where("openrouter:google/gemma-4-31b-it") == ("openrouter", "google/gemma-4-31b-it")
    assert where("google:gemma-4-26b-a4b-it") == ("google", "gemma-4-26b-a4b-it")
    # A colon that isn't a provider stays part of the name.
    monkeypatch.setattr(settings, "model_provider", "openrouter")
    assert where("qwen/qwen3.8-27b:free") == ("openrouter", "qwen/qwen3.8-27b:free")
    monkeypatch.setattr(settings, "model_provider", "nowhere")
    with pytest.raises(UnknownProvider):
        resolve("some-model")


def test_a_model_without_its_key_is_not_configured(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "mistral_api_key", "")
    monkeypatch.setattr(settings, "openrouter_api_key", "sk-or")
    assert not configured("mistral:mistral-large-2512")
    assert configured("openrouter:google/gemma-4-31b-it")
    assert not configured("nowhere:model")


def test_tool_call_ids_suit_every_provider() -> None:
    # Mistral takes only nine letters and digits; other providers' ids are replaced.
    assert call_id("aB3dE6gH9") == "aB3dE6gH9"
    for given in ("call_0", "", "tool_abc-123-xyz"):
        new = call_id(given)
        assert len(new) == 9 and new.isalnum()


def test_only_text_parts_are_said() -> None:
    assert _words("Hi.") == "Hi."
    assert _words([{"type": "thinking", "thinking": "hmm"}, {"type": "text", "text": "Hi."}]) == "Hi."
    assert _words(None) == ""
