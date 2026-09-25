"""His voice. Microsoft's neural voices through edge-tts: free and natural, but an
unofficial route to the service, so the voice is a setting and the rest of the
engine never depends on where the audio comes from."""

import edge_tts

from phronesis.settings import settings


class VoiceError(Exception):
    """The voice service returned no audio."""


async def synthesize(text: str) -> bytes:
    """Return the spoken text as MP3."""
    audio = bytearray()
    async for chunk in edge_tts.Communicate(text, settings.voice_name).stream():
        if chunk["type"] == "audio":
            audio += chunk["data"]
    if not audio:
        raise VoiceError("No audio came back")
    return bytes(audio)
