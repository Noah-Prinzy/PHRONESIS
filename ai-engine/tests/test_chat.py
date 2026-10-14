import json
from collections.abc import AsyncIterator

import pytest
from fastapi.testclient import TestClient

from phronesis.app import app
from phronesis.config import settings
from phronesis.llm import chain
from phronesis.llm import stream as llm


@pytest.fixture(autouse=True)
def two_models(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "model_name", "main")
    monkeypatch.setattr(settings, "fallback_models", ["backup"])
    # No model rests from one test into the next.
    monkeypatch.setattr(chain, "resting", {})


def fake_models(behaviour: dict[str, list[str] | Exception | tuple[list[str], Exception]]):
    """Each model either yields fragments, fails at once, or yields then fails."""

    async def stream(messages: list[dict], model: str, tools: list | None = None) -> AsyncIterator:
        b = behaviour[model]
        if isinstance(b, Exception):
            raise b
        fragments, err = (b, None) if isinstance(b, list) else b
        for f in fragments:
            yield ("text", f)
        if err:
            raise err

    return stream


def events(monkeypatch: pytest.MonkeyPatch, behaviour) -> list[object]:
    monkeypatch.setattr(llm, "stream_turn", fake_models(behaviour))
    res = TestClient(app).post("/chat", json={"messages": [{"role": "user", "content": "Hi"}]})
    assert res.status_code == 200
    out: list[object] = []
    for line in res.text.splitlines():
        if line.startswith("data: "):
            data = line[len("data: ") :]
            out.append(data if data == "[DONE]" else json.loads(data))
    return out


def test_streams_the_reply(monkeypatch: pytest.MonkeyPatch) -> None:
    got = events(monkeypatch, {"main": ["Hello", " Noah."]})
    # Words go out a sentence at a time, once the speech check has seen the sentence is fit to say.
    assert got == [{"delta": "Hello Noah."}, "[DONE]"]


def test_reports_where_the_time_went_as_a_comment_clients_skip(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(llm, "stream_turn", fake_models({"main": ["One sentence only."]}))
    text = ask()
    timing = next(line for line in text.splitlines() if line.startswith(": timing "))
    assert {"prepared", "first_token", "first_words"} <= set(json.loads(timing[len(": timing ") :]))
    assert text.index(": timing") < text.index('"delta"')


def test_falls_back_when_the_main_model_fails_before_speaking(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    got = events(monkeypatch, {"main": llm.ModelError("busy"), "backup": ["From the backup."]})
    assert got == [{"delta": "From the backup."}, "[DONE]"]


def test_never_restarts_a_reply_that_has_begun(monkeypatch: pytest.MonkeyPatch) -> None:
    got = events(
        monkeypatch,
        {"main": (["That squeal is"], llm.ModelError("dropped")), "backup": ["SHOULD NOT APPEAR"]},
    )
    # The half-sentence never went out, and the backup never started the reply over.
    assert len(got) == 1 and "error" in got[0]


def test_reports_an_error_when_every_model_fails(monkeypatch: pytest.MonkeyPatch) -> None:
    got = events(monkeypatch, {"main": llm.ModelError("a"), "backup": llm.ModelError("b")})
    assert len(got) == 1 and "error" in got[0]


def test_rejects_an_empty_conversation() -> None:
    assert TestClient(app).post("/chat", json={"messages": []}).status_code == 422


def ask(text: str = "Hi") -> str:
    return TestClient(app).post("/chat", json={"messages": [{"role": "user", "content": text}]}).text


def test_a_busy_model_rests_and_the_next_answers_at_once(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(chain, "resting", {})
    calls: list[str] = []

    async def stream(messages: list[dict], model: str, tools: list | None = None) -> AsyncIterator:
        calls.append(model)
        if model == "main":
            raise llm.ModelBusy("429")
        yield ("text", "From the backup.")

    monkeypatch.setattr(llm, "stream_turn", stream)
    assert '"delta": "From the backup."' in ask()
    assert calls == ["main", "backup"]  # no pause and retry of a rate-limited model
    # While it rests, the main model isn't asked at all.
    assert '"delta": "From the backup."' in ask()
    assert calls == ["main", "backup", "backup"]


def test_the_last_model_left_gets_a_second_try(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(chain, "BUSY_RETRY_SECONDS", 0)
    monkeypatch.setattr(chain, "resting", {})
    monkeypatch.setattr(settings, "fallback_models", [])
    calls: list[str] = []

    async def stream(messages: list[dict], model: str, tools: list | None = None) -> AsyncIterator:
        calls.append(model)
        if len(calls) == 1:
            raise llm.ModelBusy("429")
        yield ("text", "Second try worked.")

    monkeypatch.setattr(llm, "stream_turn", stream)
    assert '"delta": "Second try worked."' in ask()
    assert calls == ["main", "main"]


def test_when_every_model_rests_they_are_all_tried(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(chain, "resting", {"main": float("inf"), "backup": float("inf")})
    assert chain.models() == ["main", "backup"]


def test_runs_a_tool_then_carries_on(monkeypatch: pytest.MonkeyPatch) -> None:
    """He shows his finding (a card, and a memo for later turns), then finishes speaking."""
    rounds: list[list[dict]] = []

    async def stream(messages: list[dict], model: str, tools: list | None = None) -> AsyncIterator:
        rounds.append(messages)
        if len(rounds) == 1:
            yield ("text", "It's the gasket.")
            args = (
                '{"title": "Oil leak", "area": "engine", "confidence": 4, "urgency": "this_month"}'
            )
            yield ("tools", [llm.ToolCall("c1", "show_finding", args)])
        else:
            yield ("text", " Shall I find a garage?")

    monkeypatch.setattr(llm, "stream_turn", stream)
    res = TestClient(app).post(
        "/chat", json={"messages": [{"role": "user", "content": "Oil leak"}]}
    )
    got = [json.loads(line[6:]) for line in res.text.splitlines() if line.startswith("data: {")]
    assert got[0] == {"delta": "It's the gasket. "}
    assert got[1]["card"]["type"] == "finding" and got[1]["card"]["title"] == "Oil leak"
    assert got[2]["memo"].startswith("[On screen: your finding — Oil leak")
    assert got[3] == {"delta": "Shall I find a garage?"}
    # The model saw its own tool call and the result before carrying on.
    assert rounds[1][-2]["tool_calls"][0]["function"]["name"] == "show_finding"
    assert rounds[1][-1]["role"] == "tool"


def test_never_says_bracketed_notes_aloud(monkeypatch: pytest.MonkeyPatch) -> None:
    got = events(
        monkeypatch, {"main": ["You're booked. [Booked: kato", "-auto, 10:00]", " See you."]}
    )
    said = "".join(e["delta"] for e in got if isinstance(e, dict) and "delta" in e)
    assert said == "You're booked. See you."


def test_drops_leaked_scraps_of_tool_calls(monkeypatch: pytest.MonkeyPatch) -> None:
    got = events(monkeypatch, {"main": ["Details are on your screen.", "\n}"]})
    said = "".join(e["delta"] for e in got if isinstance(e, dict) and "delta" in e)
    assert said.strip() == "Details are on your screen."


def test_hologram_steps_are_cleaned_for_the_app() -> None:
    from phronesis.tools import hologram_steps

    steps = hologram_steps(
        [
            {
                "focus": "front_brakes",
                "label_title": "Brake pads worn out completely today",
                "tone": "danger",
                "motion": "brakes",
            },
            {"focus": "the moon", "motion": "fly", "speed_kmh": 9000},
            "not a step",
        ]
    )
    assert steps[0] == {
        "focus": "front_brakes",
        "label_title": "Brake pads worn out completely",
        "label_detail": None,
        "tone": "danger",
        "motion": "brakes",
        "speed_kmh": None,
    }
    assert (
        steps[1]["focus"] == "whole"
        and steps[1]["motion"] == "none"
        and steps[1]["speed_kmh"] is None
    )
    assert len(steps) == 2


def test_drops_markdown_he_cannot_say(monkeypatch: pytest.MonkeyPatch) -> None:
    got = events(monkeypatch, {"main": ["Would you like a **garage**?", "****"]})
    said = "".join(e["delta"] for e in got if isinstance(e, dict) and "delta" in e)
    assert said == "Would you like a garage?"


def test_never_says_his_thinking(monkeypatch: pytest.MonkeyPatch) -> None:
    got = events(
        monkeypatch,
        {
            "main": [
                "The user asks why it squeals. ",
                "I should call show_finding first. ",
                "<think>maybe pads</think>",
                "It's your brake pads. ",
                "Shall I find a garage?",
            ]
        },
    )
    said = "".join(e["delta"] for e in got if isinstance(e, dict) and "delta" in e)
    assert said == "It's your brake pads. Shall I find a garage?"
