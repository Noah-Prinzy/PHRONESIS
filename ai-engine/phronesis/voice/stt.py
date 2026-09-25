"""Hearing you: turning a recording of what you said into words.

The phone's or browser's own recognizer shows your words live while you talk,
but it often mishears Ugandan English and car talk. When you finish, the
recording comes here and a model that listens to the audio itself writes the
transcript, told who is talking and what about. Its words replace the live guess.

It goes straight to Google's Gemini API with a Google AI Studio key (free tier;
the OpenAI-style routes only take WAV or MP3, Google's own takes the apps'
Opus recordings as they are). Several models are asked at once and the first
answer wins, because any one of them can be slow when it is busy.
"""

import asyncio
import base64
import time

import httpx

from phronesis.settings import settings

GEMINI = "https://generativelanguage.googleapis.com/v1beta/models"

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

INSTRUCTIONS = f"""Transcribe this recording exactly: the words the speaker says, nothing else.
The speaker is a driver in Uganda talking to Phronesis, a car assistant, usually in \
Ugandan English, sometimes mixing in Luganda words (keep those as spoken).
Words that may come up: {VOCABULARY}.
Write numbers as digits. No quotes, labels, notes or descriptions of sounds.
If nothing is said, answer with nothing at all."""


async def ask(client: httpx.AsyncClient, model: str, body: dict) -> str:
    res = await client.post(
        f"{GEMINI}/{model}:generateContent",
        json=body,
        headers={"x-goog-api-key": settings.google_ai_api_key},
    )
    if res.status_code != 200:
        raise HearingError(f"{model} answered {res.status_code}: {res.text[:200]}")
    candidates = res.json().get("candidates") or []
    parts = candidates[0].get("content", {}).get("parts", []) if candidates else []
    return " ".join("".join(p.get("text", "") for p in parts).split())


async def transcribe(audio: bytes, audio_format: str, draft: str | None = None) -> str:
    """The words in `audio` (webm, ogg, mp4, mp3, wav...). `draft` is the live recognizer's guess."""
    if not settings.google_ai_api_key:
        raise HearingError("No GOOGLE_AI_API_KEY is set")
    mime = MIME_TYPES.get(audio_format)
    if mime is None:
        raise HearingError(f"Unsupported audio format {audio_format!r}")

    prompt = INSTRUCTIONS
    if draft:
        prompt += (
            f"\nA quick live recognizer heard: {draft}\n"
            "It often mishears names and car words (brake, not break). Trust the audio over it."
        )
    body = {
        "contents": [
            {
                "parts": [
                    {"text": prompt},
                    {"inline_data": {"mime_type": mime, "data": base64.b64encode(audio).decode()}},
                ]
            }
        ],
        "generationConfig": {"temperature": 0},
    }

    started = time.perf_counter()
    failures: list[str] = []
    async with httpx.AsyncClient(timeout=httpx.Timeout(20, connect=5)) as client:
        pending = {asyncio.create_task(ask(client, m, body)): m for m in settings.hearing_models}
        try:
            while pending:
                done, _ = await asyncio.wait(pending, return_when=asyncio.FIRST_COMPLETED)
                for task in done:
                    model = pending.pop(task)
                    try:
                        text = task.result()
                    except (HearingError, httpx.HTTPError) as err:
                        failures.append(str(err) or f"{model} unreachable")
                        continue
                    print(f"Heard by {model} in {time.perf_counter() - started:.1f}s: {text!r}")
                    return text
        finally:
            for task in pending:
                task.cancel()
    raise HearingError("; ".join(failures))
