"""The one place that talks to the language model.

Every provider here speaks the OpenAI-style chat-completions API, so changing
provider or model is a setting, not a code change.
"""

import json
from collections.abc import AsyncIterator

import httpx

from phronesis.settings import settings

PROVIDERS = {
    "openrouter": "https://openrouter.ai/api/v1",
}


class ModelError(Exception):
    """The model could not be reached or refused the request."""


class ModelBusy(ModelError):
    """The model is rate-limited right now; the same request may work a moment later."""


async def stream_reply(messages: list[dict[str, str]], model: str) -> AsyncIterator[str]:
    """Yield the reply as it is generated, one text fragment at a time."""
    if not settings.model_api_key:
        raise ModelError("No MODEL_API_KEY is set")
    base = PROVIDERS.get(settings.model_provider)
    if base is None:
        raise ModelError(f"Unknown MODEL_PROVIDER {settings.model_provider!r}")

    headers = {"Authorization": f"Bearer {settings.model_api_key}", "X-Title": "Phronesis"}
    body = {"model": model, "messages": messages, "stream": True}
    timeout = httpx.Timeout(60, connect=10)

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
                return
            chunk = json.loads(data)
            if "error" in chunk:
                raise ModelError(f"{model}: {chunk['error']}")
            choices = chunk.get("choices") or []
            delta = choices[0].get("delta", {}).get("content") if choices else None
            if delta:
                yield delta
