"""Hearing you: turning a recording of what you said into words.

The phone's or browser's own recognizer shows your words live while you talk, but it often
mishears Ugandan English and car talk. When you finish, the recording comes here and a model
that listens to the audio itself writes the transcript; its words replace the live guess.

Voxtral (Mistral) goes first: it answers in about half a second, primed with the names and
car words people use. If it fails, Gemini listens instead, told who is talking and what about,
and given the live guess to check.
"""

import logging
import re
import time

import httpx

from phronesis.config import settings
from phronesis.senses.gemini import GeminiError, first_answer

log = logging.getLogger("uvicorn.error")

MIME_TYPES = {
    "webm": "audio/webm",
    "ogg": "audio/ogg",
    "mp4": "audio/mp4",
    "m4a": "audio/mp4",
    "mp3": "audio/mpeg",
    "wav": "audio/wav",
    "aac": "audio/aac",
    "flac": "audio/flac",
}
VOXTRAL = "https://api.mistral.ai/v1/audio/transcriptions"


class HearingError(Exception):
    """The recording could not be transcribed."""


# Names and words a general recognizer gets wrong, so the model expects them.
VOCABULARY = (
    "Toyota Premio, Allion, Harrier, Noah, Wish, Ipsum, Vitz, Corolla, Fielder, Mark X, "
    "RAV4, Land Cruiser, Prado, Hiace, Subaru Forester, Nissan X-Trail, Honda Fit, Mazda Demio, "
    "Kampala, Entebbe, Jinja, Mukono, Wakiso, Ntinda, Kireka, Nakawa, Kisementi, Katwe, Kawempe, "
    "boda boda, matatu, UGX, shillings, garage, mechanic, fundi, engine, gearbox, clutch, "
    "shock absorbers, brake pads, radiator, alternator, battery, spark plugs, check engine light, "
    "OBD, fault code, Phronesis"
)
# Voxtral takes up to 100 single words to listen for (no spaces in one): the names and the
# less common words; everyday ones like "engine" it hears anyway.
EVERYDAY = {"light", "check", "pads", "fault", "code", "land", "mark", "x", "boda", "shock", "spark"}
BIAS = list(
    dict.fromkeys(
        w for w in re.split(r"[,\s]+", VOCABULARY) if w and w.lower() not in EVERYDAY
    )
)[:100]

INSTRUCTIONS = f"""Transcribe this recording exactly: the words the speaker says, nothing else.
The speaker is a driver in Uganda talking to Phronesis, a car assistant, usually in \
Ugandan English, sometimes mixing in Luganda words (keep those as spoken).
Words that may come up: {VOCABULARY}.
Write numbers as digits. No quotes, labels, notes or descriptions of sounds.
If nothing is said, answer with nothing at all."""


async def _voxtral(audio: bytes, audio_format: str, mime: str) -> str:
    if not (settings.mistral_api_key and settings.voxtral_hearing_model):
        raise HearingError("Voxtral hearing isn't set up")
    data = {"model": settings.voxtral_hearing_model, "language": "en", "context_bias": ",".join(BIAS)}
    started = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(15, connect=5)) as client:
            res = await client.post(
                VOXTRAL,
                data=data,
                files={"file": (f"recording.{audio_format}", audio, mime)},
                headers={"Authorization": f"Bearer {settings.mistral_api_key}"},
            )
    except httpx.HTTPError as err:
        raise HearingError(f"Voxtral unreachable: {err}") from err
    if res.status_code != 200:
        raise HearingError(f"Voxtral answered {res.status_code}: {res.text[:200]}")
    text = " ".join(str(res.json().get("text") or "").split())
    log.info("voxtral heard in %.1fs: %r", time.perf_counter() - started, text[:120])
    return text


async def _gemini(audio: bytes, mime: str, draft: str | None) -> str:
    prompt = INSTRUCTIONS
    if draft:
        prompt += (
            f"\nA quick live recognizer heard: {draft}\n"
            "It often mishears names and car words (brake, not break). Trust the audio over it."
        )
    try:
        _, text = await first_answer(settings.hearing_models, prompt, audio, mime)
    except GeminiError as err:
        raise HearingError(str(err)) from err
    return text


async def transcribe(audio: bytes, audio_format: str, draft: str | None = None) -> str:
    """The words in `audio` (webm, ogg, mp4, mp3, wav...). `draft` is the live recognizer's guess."""
    mime = MIME_TYPES.get(audio_format)
    if mime is None:
        raise HearingError(f"Unsupported audio format {audio_format!r}")
    try:
        return await _voxtral(audio, audio_format, mime)
    except HearingError as err:
        log.warning("hearing: Voxtral failed, asking Gemini: %s", str(err)[:160])
    return await _gemini(audio, mime, draft)
