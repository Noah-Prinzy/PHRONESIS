import json
from collections.abc import AsyncIterator

import pytest
from fastapi.testclient import TestClient

from phronesis.conversation import model as llm
from phronesis.main import app
from phronesis.settings import settings


@pytest.fixture(autouse=True)
def two_models(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "model_name", "main")
    monkeypatch.setattr(settings, "fallback_models", ["backup"])


def fake_models(behaviour: dict[str, list[str] | Exception | tuple[list[str], Exception]]):
    """Each model either yields fragments, fails at once, or yields then fails."""

    async def stream(messages: list[dict[str, str]], model: str) -> AsyncIterator[str]:
        b = behaviour[model]
        if isinstance(b, Exception):
            raise b
        fragments, err = (b, None) if isinstance(b, list) else b
        for f in fragments:
            yield f
        if err:
            raise err

    return stream


def events(monkeypatch: pytest.MonkeyPatch, behaviour) -> list[object]:
    monkeypatch.setattr(llm, "stream_reply", fake_models(behaviour))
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
    assert got == [{"delta": "Hello"}, {"delta": " Noah."}, "[DONE]"]


def test_falls_back_when_the_main_model_fails_before_speaking(monkeypatch: pytest.MonkeyPatch) -> None:
    got = events(monkeypatch, {"main": llm.ModelError("busy"), "backup": ["From the backup."]})
    assert got == [{"delta": "From the backup."}, "[DONE]"]


def test_never_restarts_a_reply_that_has_begun(monkeypatch: pytest.MonkeyPatch) -> None:
    got = events(
        monkeypatch,
        {"main": (["That squeal is"], llm.ModelError("dropped")), "backup": ["SHOULD NOT APPEAR"]},
    )
    assert got[0] == {"delta": "That squeal is"}
    assert "error" in got[1]
    assert len(got) == 2


def test_reports_an_error_when_every_model_fails(monkeypatch: pytest.MonkeyPatch) -> None:
    got = events(monkeypatch, {"main": llm.ModelError("a"), "backup": llm.ModelError("b")})
    assert len(got) == 1 and "error" in got[0]


def test_rejects_an_empty_conversation() -> None:
    assert TestClient(app).post("/chat", json={"messages": []}).status_code == 422


def test_retries_a_busy_model_once_before_falling_back(monkeypatch: pytest.MonkeyPatch) -> None:
    from phronesis.conversation import chat

    monkeypatch.setattr(chat, "BUSY_RETRY_SECONDS", 0)
    calls: list[str] = []

    async def stream(messages: list[dict[str, str]], model: str) -> AsyncIterator[str]:
        calls.append(model)
        if len(calls) == 1:
            raise llm.ModelBusy("429")
        yield "Second try worked."

    monkeypatch.setattr(llm, "stream_reply", stream)
    res = TestClient(app).post("/chat", json={"messages": [{"role": "user", "content": "Hi"}]})
    assert calls == ["main", "main"]
    assert '"delta": "Second try worked."' in res.text
