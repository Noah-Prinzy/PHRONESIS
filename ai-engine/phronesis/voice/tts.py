"""His voice: the text spoken as MP3, in the voice they chose (phronesis/voice/voices.py),
by Mistral's Voxtral or Microsoft's neural voices, each the other's backup. The rest of the
engine never depends on where the audio comes from."""

import base64
import logging

import edge_tts
import edge_tts.communicate
import httpx
from edge_tts.constants import TRUSTED_CLIENT_TOKEN

from phronesis.config import settings
from phronesis.voice.voices import VOICES, Voice, voice_id

log = logging.getLogger("uvicorn.error")

# Since 10 October 2026 the old host (speech.platform.bing.com) refuses every voice with a
# 403; Edge itself now speaks through api.msedgeservices.com, which takes the same token.
# Drop this once edge-tts ships the fix (rany2/edge-tts#490, #491).
edge_tts.communicate.WSS_URL = (
    "wss://api.msedgeservices.com/tts/cognitiveservices/websocket/v1"
    f"?Ocp-Apim-Subscription-Key={TRUSTED_CLIENT_TOKEN}"
)
VOXTRAL = "https://api.mistral.ai/v1/audio/speech"


class VoiceError(Exception):
    """The voice service returned no audio."""


async def _edge(text: str, name: str) -> bytes:
    audio = bytearray()
    try:
        async for chunk in edge_tts.Communicate(text, name).stream():
            if chunk["type"] == "audio":
                audio += chunk["data"]
    except Exception as err:
        raise VoiceError(f"edge-tts: {err}") from err
    if not audio:
        raise VoiceError("edge-tts: no audio came back")
    return bytes(audio)


async def _voxtral(text: str, name: str) -> bytes:
    if not settings.mistral_api_key:
        raise VoiceError("Voxtral: no MISTRAL_API_KEY is set")
    body = {"model": settings.voice_model, "input": text, "voice_id": name, "response_format": "mp3"}
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(30, connect=5)) as client:
            res = await client.post(
                VOXTRAL, json=body, headers={"Authorization": f"Bearer {settings.mistral_api_key}"}
            )
    except httpx.HTTPError as err:
        raise VoiceError(f"Voxtral unreachable: {err}") from err
    if res.status_code != 200:
        raise VoiceError(f"Voxtral answered {res.status_code}: {res.text[:200]}")
    audio = base64.b64decode(res.json().get("audio_data") or "")
    if not audio:
        raise VoiceError("Voxtral: no audio came back")
    return audio


async def _say(text: str, v: Voice) -> bytes:
    return await (_voxtral if v.service == "voxtral" else _edge)(text, v.name)


async def synthesize(text: str, chosen: str | None = None) -> tuple[bytes, str]:
    """The spoken text as MP3, in the chosen voice (or its backup), and its media type."""
    first = voice_id(chosen)
    try:
        return await _say(text, VOICES[first]), "audio/mpeg"
    except VoiceError as err:
        backup = VOICES[first].backup
        log.warning("voice %s failed, speaking as %s: %s", first, backup, str(err)[:160])
        return await _say(text, VOICES[backup]), "audio/mpeg"
