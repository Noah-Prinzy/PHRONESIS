import asyncio

from phronesis.voice import tts
from phronesis.voice.voices import DEFAULT, VOICES, voice


def test_unknown_voices_are_the_default() -> None:
    assert voice(None) == VOICES[DEFAULT]
    assert voice("nobody") == VOICES[DEFAULT]
    assert voice("Chilemba") == "en-KE-ChilembaNeural"


def test_voices_chosen_before_the_lineup_changed_still_work() -> None:
    assert voice("achird") == VOICES["ryan"]
    assert voice("zubenelgenubi") == VOICES["elimu"]


def test_speaks_in_the_chosen_voice(monkeypatch) -> None:
    used: list[str] = []

    class FakeCommunicate:
        def __init__(self, text: str, name: str) -> None:
            used.append(name)

        async def stream(self):
            yield {"type": "audio", "data": b"mp3"}

    monkeypatch.setattr(tts.edge_tts, "Communicate", FakeCommunicate)
    audio, kind = asyncio.run(tts.synthesize("Hello.", "abeo"))
    assert (audio, kind, used) == (b"mp3", "audio/mpeg", ["en-NG-AbeoNeural"])
