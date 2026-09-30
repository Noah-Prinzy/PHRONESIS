"""The one place that talks to the language model.

Every provider here speaks the OpenAI-style chat-completions API, so changing
provider or model is a setting, not a code change.
"""

import json
from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Any, Literal

import httpx

from phronesis.settings import settings

PROVIDERS = {
    "openrouter": "https://openrouter.ai/api/v1",
}


class ModelError(Exception):
    """The model could not be reached or refused the request."""


class ModelBusy(ModelError):
    """The model is rate-limited right now; the same request may work a moment later."""


@dataclass
class ToolCall:
    id: str
    name: str
    arguments: str


# What a turn of the model yields: words as they come, then any tools it wants run.
Event = tuple[Literal["text"], str] | tuple[Literal["tools"], list[ToolCall]]


async def stream_turn(
    messages: list[dict[str, Any]], model: str, tools: list[dict] | None = None
) -> AsyncIterator[Event]:
    """Yield ("text", fragment) as the reply is written, and at the end ("tools", calls)
    if the model asked for tools to be run."""
    if not settings.model_api_key:
        raise ModelError("No MODEL_API_KEY is set")
    base = PROVIDERS.get(settings.model_provider)
    if base is None:
        raise ModelError(f"Unknown MODEL_PROVIDER {settings.model_provider!r}")

    headers = {"Authorization": f"Bearer {settings.model_api_key}", "X-Title": "Phronesis"}
    # Models that reason keep it out of the reply; the app only ever gets what he says.
    body: dict[str, Any] = {
        "model": model,
        "messages": messages,
        "stream": True,
        "reasoning": {"exclude": True},
    }
    if tools:
        body["tools"] = tools
    timeout = httpx.Timeout(60, connect=10)
    # Tool calls arrive in pieces, by index: the name first, the arguments bit by bit.
    calls: dict[int, dict[str, str]] = {}

    url = f"{base}/chat/completions"
    async with (
        httpx.AsyncClient(timeout=timeout) as client,
        client.stream("POST", url, json=body, headers=headers) as res,
    ):
        if res.status_code != 200:
            detail = (await res.aread()).decode(errors="replace")[:300]
            error = ModelBusy if res.status_code == 429 else ModelError
            raise error(f"{model} answered {res.status_code}: {detail}")
        async for line in res.aiter_lines():
            # Providers interleave keep-alive comments (": ...") with data lines.
            if not line.startswith("data: "):
                continue
            data = line[len("data: ") :]
            if data == "[DONE]":
                break
            chunk = json.loads(data)
            if "error" in chunk:
                raise ModelError(f"{model}: {chunk['error']}")
            choices = chunk.get("choices") or []
            delta = choices[0].get("delta", {}) if choices else {}
            if delta.get("content"):
                yield ("text", delta["content"])
            for part in delta.get("tool_calls") or []:
                call = calls.setdefault(
                    part.get("index", 0), {"id": "", "name": "", "arguments": ""}
                )
                call["id"] = part.get("id") or call["id"]
                fn = part.get("function") or {}
                call["name"] += fn.get("name") or ""
                call["arguments"] += fn.get("arguments") or ""
    if calls:
        yield (
            "tools",
            [
                ToolCall(c["id"] or f"call_{i}", c["name"], c["arguments"])
                for i, c in sorted(calls.items())
            ],
        )
