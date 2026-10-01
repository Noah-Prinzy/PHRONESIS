"""His voice: Microsoft's neural voices through edge-tts. Free, natural and quick to
start, but an unofficial route to the service, so which voice is a setting and the
rest of the engine never depends on where the audio comes from."""

import edge_tts

from phronesis.voice.voices import voice


class VoiceError(Exception):
    """The voice service returned no audio."""


async def synthesize(text: str, voice_id: str | None = None) -> tuple[bytes, str]:
    """The spoken text as MP3, in the chosen voice, and its media type."""
    audio = bytearray()
    async for chunk in edge_tts.Communicate(text, voice(voice_id)).stream():
        if chunk["type"] == "audio":
            audio += chunk["data"]
    if not audio:
        raise VoiceError("No audio came back")
    return bytes(audio), "audio/mpeg"
