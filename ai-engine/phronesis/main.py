import json
from collections.abc import AsyncIterator
from typing import Literal
from urllib.parse import unquote

from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel, Field

from phronesis.conversation.chat import reply
from phronesis.conversation.model import ModelError
from phronesis.settings import settings
from phronesis.voice.stt import HearingError, transcribe
from phronesis.voice.tts import VoiceError, synthesize

app = FastAPI(title="Phronesis AI engine")


@app.get("/health")
def health() -> dict[str, str | bool]:
    # The engine is the only service that talks to the model; report whether one is configured.
    return {"status": "ok", "model_configured": bool(settings.model_name and settings.model_api_key)}


class Turn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=4000)


class ChatRequest(BaseModel):
    messages: list[Turn] = Field(min_length=1, max_length=60)
    name: str | None = Field(default=None, max_length=60)


def sse(payload: dict[str, str] | str) -> str:
    return f"data: {payload if isinstance(payload, str) else json.dumps(payload)}\n\n"


@app.post("/chat")
async def chat(req: ChatRequest) -> StreamingResponse:
    """Stream his reply as server-sent events: {"delta": ...} fragments, then [DONE].

    A failure arrives as {"error": ...} instead of [DONE], so the client can tell
    an interrupted reply from a finished one.
    """
    history = [turn.model_dump() for turn in req.messages]

    async def events() -> AsyncIterator[str]:
        try:
            async for fragment in reply(history, req.name):
                yield sse({"delta": fragment})
        except ModelError as err:
            yield sse({"error": str(err)})
            return
        yield sse("[DONE]")

    return StreamingResponse(events(), media_type="text/event-stream")


class SpeakRequest(BaseModel):
    text: str = Field(min_length=1, max_length=1000)


@app.post("/speak")
async def speak(req: SpeakRequest) -> Response:
    try:
        audio = await synthesize(req.text)
    except VoiceError as err:
        raise HTTPException(502, str(err)) from err
    return Response(audio, media_type="audio/mpeg")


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
