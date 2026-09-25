import json
from collections.abc import AsyncIterator
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel, Field

from phronesis.conversation.chat import reply
from phronesis.conversation.model import ModelError
from phronesis.settings import settings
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
