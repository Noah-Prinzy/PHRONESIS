"""One streamed turn of one model: his words as they're written, then any tools he wants run.
Which model, and what happens when it fails, is phronesis.llm.chain's business."""

import json
import re
import secrets
import string
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any, Literal

import httpx

from phronesis.config import settings
from phronesis.llm.providers import UnknownProvider, resolve


class ModelError(Exception):
    """The model could not be reached or refused the request."""


class ModelBusy(ModelError):
    """The model is rate-limited right now; the same request may work a moment later."""


@dataclass
class ToolCall:
    id: str
    name: str
    arguments: str
    # What the provider attached to the call and wants back with it next round
    # (Google's thought signature).
    extra: dict[str, Any] | None = field(default=None)


# What a turn of the model yields: words as they come, then any tools it wants run.
Event = tuple[Literal["text"], str] | tuple[Literal["tools"], list[ToolCall]]


class Thoughtless:
    """Drops Gemma's <thought>…</thought> reasoning from the words as they stream, tags
    split across pieces included. Google flags most of it, but not all: the closing tag
    arrives as ordinary words."""

    OPEN, CLOSE = "<thought>", "</thought>"

    def __init__(self) -> None:
        self.inside = False
        self.held = ""

    @staticmethod
    def _partial(text: str, tag: str) -> int:
        """How much of the end of text could be the start of tag ("<thou")."""
        return max((n for n in range(1, len(tag)) if text.endswith(tag[:n])), default=0)

    def __call__(self, text: str) -> str:
        text, self.held, out = self.held + text, "", ""
        while True:
            if self.inside:
                at = text.find(self.CLOSE)
                if at == -1:
                    self.held = text[len(text) - self._partial(text, self.CLOSE) :]
                    return out
                text, self.inside = text[at + len(self.CLOSE) :], False
                continue
            opens, closes = text.find(self.OPEN), text.find(self.CLOSE)
            if opens == -1 and closes == -1:
                keep = max(self._partial(text, self.OPEN), self._partial(text, self.CLOSE))
                self.held = text[len(text) - keep :]
                return out + text[: len(text) - keep]
            # A stray closing tag (its opening was flagged and skipped) is dropped too.
            at = min(i for i in (opens, closes) if i != -1)
            out += text[:at]
            if at == opens:
                text, self.inside = text[at + len(self.OPEN) :], True
            else:
                text = text[at + len(self.CLOSE) :]

    def flush(self) -> str:
        """What was held back as a possible tag, once the reply has ended."""
        held, self.held = ("" if self.inside else self.held), ""
        return held


# Mistral only takes tool-call ids of nine letters and digits, and a conversation can pass
# from one provider to another between rounds, so every call gets an id of that shape.
CALL_ID = re.compile(r"^[A-Za-z0-9]{9}$")
ALPHABET = string.ascii_letters + string.digits


def call_id(given: str) -> str:
    return given if CALL_ID.match(given) else "".join(secrets.choice(ALPHABET) for _ in range(9))


def _words(content: Any) -> str:
    """The text of a delta's content: a string, or (Mistral's reasoning models) a list of
    parts, of which only the "text" ones are his to say."""
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "".join(p.get("text", "") for p in content if isinstance(p, dict) and p.get("type") == "text")
    return ""


async def stream_turn(
    messages: list[dict[str, Any]], model: str, tools: list[dict] | None = None
) -> AsyncIterator[Event]:
    """Yield ("text", fragment) as the reply is written, and at the end ("tools", calls)
    if the model asked for tools to be run."""
    try:
        provider, name = resolve(model)
    except UnknownProvider as err:
        raise ModelError(str(err)) from err
    if not provider.key:
        raise ModelError(f"No API key is set for {provider.name}")

    headers = {"Authorization": f"Bearer {provider.key}", "X-Title": "Phronesis"}
    body: dict[str, Any] = {
        "model": name,
        "messages": messages,
        "stream": True,
        "max_tokens": settings.model_max_tokens,
    }
    if provider.name == "openrouter":
        # Models that reason keep it out of the reply; the app only ever gets what he says.
        body["reasoning"] = {"exclude": True}
    if tools:
        body["tools"] = tools
    timeout = httpx.Timeout(60, connect=10)
    # Tool calls arrive in pieces, by index: the name first, the arguments bit by bit.
    calls: dict[int, dict[str, Any]] = {}
    unthought = Thoughtless()

    url = f"{provider.url}/chat/completions"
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
            # Google marks its reasoning; none of it is his to say.
            thought = (delta.get("extra_content") or {}).get("google", {}).get("thought")
            if not thought and (words := unthought(_words(delta.get("content")))):
                yield ("text", words)
            for part in delta.get("tool_calls") or []:
                call = calls.setdefault(
                    part.get("index", 0), {"id": "", "name": "", "arguments": "", "extra": None}
                )
                call["id"] = part.get("id") or call["id"]
                call["extra"] = part.get("extra_content") or call["extra"]
                fn = part.get("function") or {}
                call["name"] += fn.get("name") or ""
                call["arguments"] += fn.get("arguments") or ""
    if words := unthought.flush():
        yield ("text", words)
    if calls:
        yield (
            "tools",
            [
                ToolCall(call_id(c["id"]), c["name"], c["arguments"], c["extra"])
                for _, c in sorted(calls.items())
            ],
        )
