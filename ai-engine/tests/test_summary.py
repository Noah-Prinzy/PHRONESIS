from phronesis.brain.memory import parse, transcript
from phronesis.brain.persona import system_prompt


def test_reads_the_title_and_summary_even_when_wrapped() -> None:
    text = 'Here you go:\n```json\n{"title": "Squealing brakes · 2010 Premio", "summary": "Worn pads."}\n```'
    assert parse(text) == {"title": "Squealing brakes · 2010 Premio", "summary": "Worn pads."}
    assert parse("no json here") is None
    assert parse('{"summary": "no title"}') is None


def test_the_transcript_names_who_said_what() -> None:
    turns = [{"role": "user", "content": "My brakes squeal."}, {"role": "assistant", "content": "Worn pads."}]
    assert transcript(turns) == "Driver: My brakes squeal.\nPhronesis: Worn pads."


def test_on_stage_he_names_the_models_he_actually_runs_on(monkeypatch) -> None:
    from phronesis.config import settings

    monkeypatch.setattr(settings, "model_provider", "mistral")
    monkeypatch.setattr(settings, "model_name", "mistral-large-2512")
    monkeypatch.setattr(settings, "fallback_models", ["openrouter:google/gemma-4-31b-it"])
    prompt = system_prompt("Noah", stage=True)
    assert "The model you think with is Mistral Large 3 (Mistral's own API), made by Mistral AI" in prompt
    assert "then" not in prompt.split("The model you think with")[1].split(".")[0]
    assert "Gemma 4 31B (OpenRouter) take over" in prompt


def test_he_remembers_earlier_conversations_only_when_there_are_some() -> None:
    assert "earlier conversations" not in system_prompt("Noah")
    prompt = system_prompt("Noah", memories=["30 Sep 2026: They booked Kato Auto for Friday."])
    assert "- 30 Sep 2026: They booked Kato Auto for Friday." in prompt
