"""His voice: Microsoft's neural voices through edge-tts. Free, natural and quick to
start, but an unofficial route to the service, so which voice is a setting and the
rest of the engine never depends on where the audio comes from."""

import edge_tts
import edge_tts.communicate
from edge_tts.constants import TRUSTED_CLIENT_TOKEN

from phronesis.voice.voices import voice

# Since 10 October 2026 the old host (speech.platform.bing.com) refuses every voice with a
# 403; Edge itself now speaks through api.msedgeservices.com, which takes the same token.
# Drop this once edge-tts ships the fix (rany2/edge-tts#490, #491).
edge_tts.communicate.WSS_URL = (
    "wss://api.msedgeservices.com/tts/cognitiveservices/websocket/v1"
    f"?Ocp-Apim-Subscription-Key={TRUSTED_CLIENT_TOKEN}"
)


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
