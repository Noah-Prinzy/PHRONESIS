"""Google's Gemini API, for what the chat model can't do itself: listening to
recordings and looking at photos and videos.

It is called straight, with a Google AI Studio key (free tier): the
OpenAI-style routes only take WAV or MP3, while Google's own takes the apps'
Opus recordings, JPEGs and MP4s as they are. Several models are asked at once
and the first answer wins, because any one of them can be slow when it is busy.
"""

import asyncio
import base64
import time

import httpx

from phronesis.settings import settings

API = "https://generativelanguage.googleapis.com/v1beta/models"


class GeminiError(Exception):
    """No model could answer."""


async def _ask(client: httpx.AsyncClient, model: str, body: dict) -> str:
    res = await client.post(
        f"{API}/{model}:generateContent",
        json=body,
        headers={"x-goog-api-key": settings.google_ai_api_key},
    )
    if res.status_code != 200:
        raise GeminiError(f"{model} answered {res.status_code}: {res.text[:200]}")
    candidates = res.json().get("candidates") or []
    parts = candidates[0].get("content", {}).get("parts", []) if candidates else []
    return " ".join("".join(p.get("text", "") for p in parts).split())


async def first_answer(
    models: list[str], prompt: str, media: bytes, mime: str, timeout: float = 20
) -> tuple[str, str]:
    """Ask every model about `media` at once; return (model, answer) from the first to reply."""
    if not settings.google_ai_api_key:
        raise GeminiError("No GOOGLE_AI_API_KEY is set")
    body = {
        "contents": [
            {
                "parts": [
                    {"text": prompt},
                    {"inline_data": {"mime_type": mime, "data": base64.b64encode(media).decode()}},
                ]
            }
        ],
        "generationConfig": {"temperature": 0},
    }
    started = time.perf_counter()
    failures: list[str] = []
    async with httpx.AsyncClient(timeout=httpx.Timeout(timeout, connect=5)) as client:
        pending = {asyncio.create_task(_ask(client, m, body)): m for m in models}
        try:
            while pending:
                done, _ = await asyncio.wait(pending, return_when=asyncio.FIRST_COMPLETED)
                for task in done:
                    model = pending.pop(task)
                    try:
                        answer = task.result()
                    except (GeminiError, httpx.HTTPError) as err:
                        failures.append(str(err) or f"{model} unreachable")
                        continue
                    print(
                        f"{model} answered in {time.perf_counter() - started:.1f}s: {answer[:120]!r}"
                    )
                    return model, answer
        finally:
            for task in pending:
                task.cancel()
    raise GeminiError("; ".join(failures))
