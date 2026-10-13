from urllib.parse import quote

import pytest
from fastapi.testclient import TestClient

from phronesis import app as main
from phronesis.app import app
from phronesis.voice.stt import HearingError

client = TestClient(app)


def test_hears_the_recording_with_the_live_guess_as_a_hint(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = []

    async def fake(audio: bytes, audio_format: str, draft: str | None = None) -> str:
        calls.append((audio, audio_format, draft))
        return "My Premio knocks when I brake"

    monkeypatch.setattr(main, "transcribe", fake)
    res = client.post(
        "/transcribe?format=webm",
        content=b"opus",
        headers={"x-draft": quote("my premier knocks when I break")},
    )
    assert res.status_code == 200
    assert res.json() == {"text": "My Premio knocks when I brake"}
    assert calls == [(b"opus", "webm", "my premier knocks when I break")]


def test_refuses_unknown_formats_and_empty_recordings() -> None:
    assert client.post("/transcribe?format=exe", content=b"x").status_code == 415
    assert client.post("/transcribe?format=webm", content=b"").status_code == 413


def test_a_failure_to_hear_is_a_bad_gateway(monkeypatch: pytest.MonkeyPatch) -> None:
    async def failing(audio: bytes, audio_format: str, draft: str | None = None) -> str:
        raise HearingError("model down")

    monkeypatch.setattr(main, "transcribe", failing)
    assert client.post("/transcribe?format=webm", content=b"opus").status_code == 502


def test_looks_at_what_is_shown(monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake(media: bytes, kind: str, media_format: str, context: str | None = None) -> str:
        return f"{kind} {media_format} {context}"

    monkeypatch.setattr(main, "observe", fake)
    res = client.post(
        "/observe?kind=photo&format=jpeg", content=b"jpg", headers={"x-context": quote("the light")}
    )
    assert res.json() == {"observation": "photo jpeg the light"}


def test_refuses_what_it_cannot_look_at() -> None:
    assert client.post("/observe?kind=photo&format=mp4", content=b"x").status_code == 415
    assert client.post("/observe?kind=smell&format=jpeg", content=b"x").status_code == 415
    assert client.post("/observe?kind=sound&format=webm", content=b"").status_code == 413
