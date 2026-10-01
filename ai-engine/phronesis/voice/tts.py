"""His voice. Gemini's voices for most (natural, and told how to sound), Microsoft's
neural voices through edge-tts for the rest and as the fallback: free, but an
unofficial route to the service. Which voice is a choice each person makes; the
rest of the engine never depends on where the audio comes from."""

import base64
import io
import logging
import math
import time
import wave
from array import array

import edge_tts
import httpx

from phronesis.settings import settings
from phronesis.voice.voices import Voice, voice

log = logging.getLogger("uvicorn.error")

GEMINI_RATE = 24000  # Gemini returns 16-bit mono PCM at 24 kHz
OUT_RATE = 16000  # sent at 16 kHz: speech stays clear, a third less data
# After Gemini says its allowance is used up, don't ask again for a while.
GEMINI_REST_S = 600
_gemini_resting_until = 0.0


class VoiceError(Exception):
    """The voice service returned no audio."""


async def synthesize(text: str, voice_id: str | None = None) -> tuple[bytes, str]:
    """The spoken text, and its media type: Gemini's voice when it can, else Microsoft's."""
    v = voice(voice_id)
    if v.gemini and settings.google_ai_api_key and time.monotonic() >= _gemini_resting_until:
        try:
            return await _gemini(text, v), "audio/wav"
        except Exception as err:  # noqa: BLE001 - any failure: he still speaks, in the fallback voice
            log.warning("gemini voice failed, using %s: %s", v.edge, err)
    return await _edge(text, v.edge), "audio/mpeg"


async def _edge(text: str, name: str) -> bytes:
    audio = bytearray()
    async for chunk in edge_tts.Communicate(text, name).stream():
        if chunk["type"] == "audio":
            audio += chunk["data"]
    if not audio:
        raise VoiceError("No audio came back")
    return bytes(audio)


async def _gemini(text: str, v: Voice) -> bytes:
    global _gemini_resting_until
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{settings.tts_model}:generateContent"
    body = {
        "contents": [{"parts": [{"text": f"{v.style} {text}"}]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": v.gemini}}},
        },
    }
    async with httpx.AsyncClient(timeout=15) as client:
        res = await client.post(url, params={"key": settings.google_ai_api_key}, json=body)
    if res.status_code == 429:
        _gemini_resting_until = time.monotonic() + GEMINI_REST_S
        raise VoiceError("Gemini's voice allowance is used up for now")
    res.raise_for_status()
    parts = res.json()["candidates"][0]["content"]["parts"]
    data = next(p["inlineData"]["data"] for p in parts if "inlineData" in p)
    pcm = array("h", base64.b64decode(data))
    return to_wav(resample(trim_tail(pcm), GEMINI_RATE, OUT_RATE), OUT_RATE)


def trim_tail(pcm: array, rate: int = GEMINI_RATE) -> array:
    """Gemini ends each clip with a short, full-volume burst. Cut back to the quiet after his
    last word (within the final second), then fade out over 30 ms so nothing clicks."""
    win = max(1, rate // 50)  # 20 ms
    n = len(pcm)
    end = n
    stop = max(0, n - rate)
    a = n - win
    while a > stop:
        chunk = pcm[a : a + win]
        if math.sqrt(sum(s * s for s in chunk) / len(chunk)) < 300:
            end = a + win
            break
        a -= win
    out = pcm[:end]
    fade = min(len(out), int(rate * 0.03))
    for i in range(fade):
        k = len(out) - fade + i
        out[k] = int(out[k] * (1 - i / fade))
    return out


def resample(pcm: array, src: int, dst: int) -> array:
    """Linear resampling, plenty for speech."""
    if src == dst or not pcm:
        return pcm
    n = int(len(pcm) * dst / src)
    step = src / dst
    out = array("h", bytes(2 * n))
    last = len(pcm) - 1
    for i in range(n):
        x = i * step
        j = int(x)
        f = x - j
        a = pcm[j]
        b = pcm[min(j + 1, last)]
        out[i] = int(a + (b - a) * f)
    return out


def to_wav(pcm: array, rate: int) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm.tobytes())
    return buf.getvalue()
