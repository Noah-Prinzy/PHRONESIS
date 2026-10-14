import asyncio
import json
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any, Literal
from urllib.parse import unquote

from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel, Field

from phronesis.brain.memory import summarize
from phronesis.brain.turn import reply
from phronesis.config import settings
from phronesis.knowledge import embeddings
from phronesis.llm.providers import configured
from phronesis.llm.stream import ModelError
from phronesis.senses.observe import MIME_TYPES as SHOWABLE
from phronesis.senses.observe import ObserveError, observe
from phronesis.voice.stt import HearingError, transcribe
from phronesis.voice.tts import VoiceError, synthesize

log = logging.getLogger("uvicorn.error")


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    # Warm the search model in the background: the engine answers /health straight away.
    warming = asyncio.create_task(embeddings.warm())
    yield
    warming.cancel()


app = FastAPI(title="Phronesis AI engine", lifespan=lifespan)


@app.get("/health")
def health() -> dict[str, str | bool]:
    # The engine is the only service that talks to the model; report whether one is configured.
    return {
        "status": "ok",
        "model_configured": configured(settings.model_name),
    }


class Turn(BaseModel):
    role: Literal["user", "assistant"]
    # Your words, plus notes on anything you showed him.
    content: str = Field(min_length=1, max_length=8000)


class ChatRequest(BaseModel):
    messages: list[Turn] = Field(min_length=1, max_length=60)
    name: str | None = Field(default=None, max_length=60)
    # Set by the backend from the signed-in session; the engine is never reached directly.
    user_id: str | None = Field(default=None, max_length=100)
    # "stage": he's co-presenting with Noah in front of an audience (the /demo page).
    mode: Literal["app", "stage"] = "app"


def sse(payload: dict[str, Any] | str) -> str:
    body = payload if isinstance(payload, str) else json.dumps(payload, default=str)
    return f"data: {body}\n\n"


@app.post("/chat")
async def chat(req: ChatRequest) -> StreamingResponse:
    """Stream his reply as server-sent events, then [DONE]: {"delta": words}, {"card": something
    to draw}, {"memo": a note the app keeps in the conversation for his later turns}.

    A failure arrives as {"error": ...} instead of [DONE], so the client can tell
    an interrupted reply from a finished one.
    """
    history = [turn.model_dump() for turn in req.messages]

    async def events() -> AsyncIterator[str]:
        try:
            async for event in reply(history, req.name, req.user_id, req.mode):
                if "timing" in event:
                    # An SSE comment: clients skip it; it shows where the time before his
                    # first words went, on any host, without its logs.
                    yield f": timing {json.dumps(event['timing'])}\n\n"
                    log.info("timing %s", event["timing"])
                    continue
                yield sse(event)
        except ModelError as err:
            yield sse({"error": str(err)})
            return
        yield sse("[DONE]")

    return StreamingResponse(events(), media_type="text/event-stream")


class SpeakRequest(BaseModel):
    text: str = Field(min_length=1, max_length=1000)
    # Which of his voices (phronesis/voice/voices.py); the default if unset or unknown.
    voice: str | None = Field(default=None, max_length=40)


class SummaryRequest(BaseModel):
    turns: list[dict[str, Any]] = Field(min_length=1, max_length=400)


@app.post("/summarize")
async def summarize_conversation(req: SummaryRequest) -> dict[str, str | None]:
    """A title and a one-line summary of a conversation (the backend asks, after saving it)."""
    return await summarize(req.turns) or {"title": None, "summary": None}


@app.post("/speak")
async def speak(req: SpeakRequest) -> Response:
    try:
        audio, media_type = await synthesize(req.text, req.voice)
    except VoiceError as err:
        raise HTTPException(502, str(err)) from err
    return Response(audio, media_type=media_type)


# Recordings the browser and phones make: WebM/Ogg Opus, MP4 (Safari), plus the usual files.
AUDIO_FORMATS = {"webm", "ogg", "mp4", "m4a", "mp3", "wav", "aac", "flac"}
MAX_RECORDING = 2 * 1024 * 1024  # about 10 minutes of speech at the apps' bitrate


@app.post("/transcribe")
async def hear(
    request: Request, format: str = "webm", x_draft: str | None = Header(default=None)
) -> dict[str, str]:
    """What you said, from the recording in the body. X-Draft: the live guess, URL-encoded."""
    if format not in AUDIO_FORMATS:
        raise HTTPException(415, f"Unsupported audio format {format!r}")
    audio = await request.body()
    if not audio or len(audio) > MAX_RECORDING:
        raise HTTPException(413, "The recording is empty or too long")
    draft = unquote(x_draft)[:2000] if x_draft else None
    try:
        return {"text": await transcribe(audio, format, draft)}
    except HearingError as err:
        raise HTTPException(502, str(err)) from err


MAX_SHOWN = 20 * 1024 * 1024  # Gemini takes up to 20 MB inline: about 30 s of phone video


@app.post("/observe")
async def look(
    request: Request, kind: str, format: str, x_context: str | None = Header(default=None)
) -> dict[str, str]:
    """What he notices in a photo, video or sound (the body). X-Context: what you said, URL-encoded."""
    if kind not in SHOWABLE or format not in SHOWABLE[kind]:
        raise HTTPException(415, f"Unsupported {kind} format {format!r}")
    media = await request.body()
    if not media or len(media) > MAX_SHOWN:
        raise HTTPException(413, "Empty, or too large to look at")
    context = unquote(x_context)[:2000] if x_context else None
    try:
        return {"observation": await observe(media, kind, format, context)}  # type: ignore[arg-type]
    except ObserveError as err:
        raise HTTPException(502, str(err)) from err
