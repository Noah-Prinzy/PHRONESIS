import asyncio
from array import array

from phronesis.voice import tts
from phronesis.voice.voices import DEFAULT, VOICES, voice


def test_unknown_voices_are_the_default() -> None:
    assert voice(None) is VOICES[DEFAULT]
    assert voice("nobody") is VOICES[DEFAULT]
    assert voice("Charon") is VOICES["charon"]


def test_the_burst_at_the_end_is_cut_and_faded() -> None:
    rate = 24000
    speech = array("h", [8000 if i % 2 else -8000 for i in range(rate)])  # a second of "voice"
    pause = array("h", [0] * int(rate * 0.2))
    burst = array("h", [32000 if i % 2 else -32000 for i in range(int(rate * 0.14))])
    out = tts.trim_tail(speech + pause + burst, rate)
    assert len(out) <= len(speech) + len(pause)
    assert max(abs(s) for s in out[-int(rate * 0.1) :]) < 1000


def test_resampling_keeps_the_length_in_time() -> None:
    out = tts.resample(array("h", [0] * 24000), 24000, 16000)
    assert len(out) == 16000


def test_falls_back_to_microsoft_when_gemini_fails(monkeypatch) -> None:
    async def fail(text, v):
        raise RuntimeError("quota")

    async def edge(text, name):
        return b"mp3:" + name.encode()

    monkeypatch.setattr(tts, "_gemini", fail)
    monkeypatch.setattr(tts, "_edge", edge)
    monkeypatch.setattr(tts.settings, "google_ai_api_key", "k")
    audio, kind = asyncio.run(tts.synthesize("Hello.", "achird"))
    assert kind == "audio/mpeg" and audio == b"mp3:en-GB-RyanNeural"


def test_microsoft_only_voices_never_ask_gemini(monkeypatch) -> None:
    async def gemini(text, v):
        raise AssertionError("asked Gemini")

    async def edge(text, name):
        return b"mp3"

    monkeypatch.setattr(tts, "_gemini", gemini)
    monkeypatch.setattr(tts, "_edge", edge)
    monkeypatch.setattr(tts.settings, "google_ai_api_key", "k")
    assert asyncio.run(tts.synthesize("Hello.", "chilemba"))[1] == "audio/mpeg"
