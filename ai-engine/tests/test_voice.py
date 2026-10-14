import asyncio
from typing import ClassVar

import pytest

from phronesis.voice import stt, tts
from phronesis.voice.voices import DEFAULT, VOICES, voice, voice_id


def test_unknown_voices_are_the_default() -> None:
    assert voice(None) == VOICES[DEFAULT]
    assert voice("nobody") == VOICES[DEFAULT]
    assert voice("Chilemba").name == "en-KE-ChilembaNeural"


def test_voices_chosen_before_the_lineup_changed_still_work() -> None:
    assert voice_id("achird") == "ryan"
    assert voice_id("zubenelgenubi") == "elimu"


def test_every_backup_is_on_the_other_service() -> None:
    for vid, v in VOICES.items():
        assert v.backup in VOICES, vid
        assert VOICES[v.backup].service != v.service, vid


class FakeEdge:
    used: ClassVar[list[str]] = []
    fails = False

    def __init__(self, text: str, name: str) -> None:
        FakeEdge.used.append(name)

    async def stream(self):
        if FakeEdge.fails:
            raise ConnectionError("429")
        yield {"type": "audio", "data": b"edge-mp3"}


@pytest.fixture
def services(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """Edge and Voxtral faked; returns the Voxtral voices asked for."""
    FakeEdge.used, FakeEdge.fails = [], False
    asked: list[str] = []

    async def voxtral(text: str, name: str) -> bytes:
        asked.append(name)
        if name == "broken":
            raise tts.VoiceError("Voxtral answered 500")
        return b"voxtral-mp3"

    monkeypatch.setattr(tts.edge_tts, "Communicate", FakeEdge)
    monkeypatch.setattr(tts, "_voxtral", voxtral)
    return asked


def test_speaks_in_the_chosen_voice(services: list[str]) -> None:
    assert asyncio.run(tts.synthesize("Hello.", "abeo")) == (b"edge-mp3", "audio/mpeg")
    assert FakeEdge.used == ["en-NG-AbeoNeural"]
    assert asyncio.run(tts.synthesize("Hello.", None)) == (b"voxtral-mp3", "audio/mpeg")
    assert services == ["gb_oliver_neutral"]


def test_a_failing_service_hands_over_to_the_backup(services: list[str]) -> None:
    FakeEdge.fails = True
    assert asyncio.run(tts.synthesize("Hello.", "chilemba"))[0] == b"voxtral-mp3"
    assert services == ["gb_oliver_neutral"]


def test_hearing_tries_voxtral_then_gemini(monkeypatch: pytest.MonkeyPatch) -> None:
    async def voxtral_down(audio: bytes, audio_format: str, mime: str) -> str:
        raise stt.HearingError("Voxtral answered 503")

    async def gemini(audio: bytes, mime: str, draft: str | None) -> str:
        return f"gemini heard ({draft})"

    monkeypatch.setattr(stt, "_gemini", gemini)
    monkeypatch.setattr(stt, "_voxtral", voxtral_down)
    assert asyncio.run(stt.transcribe(b"opus", "webm", "my premier")) == "gemini heard (my premier)"


def test_voxtral_listens_for_single_words_only() -> None:
    assert stt.BIAS and len(stt.BIAS) <= 100
    assert all(" " not in w and "," not in w for w in stt.BIAS)
    assert {"Ntinda", "Premio", "Phronesis"} <= set(stt.BIAS)
