import asyncio
import json
from collections.abc import AsyncIterator
from datetime import datetime
from typing import Any

from phronesis import tools
from phronesis.conversation import model as llm
from phronesis.conversation import recall, summary
from phronesis.conversation.persona import system_prompt
from phronesis.conversation.speech import SpeechGate
from phronesis.settings import settings
from phronesis.tools.garages import KAMPALA

BUSY_RETRY_SECONDS = 1.5
# He may act a few times in one reply (remember the car, then show his finding), but not forever.
MAX_TOOL_ROUNDS = 4


async def _one_round(messages: list[dict[str, Any]]) -> AsyncIterator[llm.Event]:
    """One pass of the model, falling back to the next model only if it fails before saying anything.

    Once text has gone out, a failure is raised instead: restarting on another
    model would make him say the start of his reply twice. A busy model
    (rate-limited) gets one more try after a short pause first, because free
    models are often busy for only a moment.
    """
    models = [settings.model_name, *settings.fallback_models]
    last_error: Exception | None = None
    for model in models:
        for attempt in range(2):
            started = False
            try:
                async for event in llm.stream_turn(messages, model, tools.SCHEMAS):
                    started = True
                    yield event
                return
            except llm.ModelBusy as err:
                if started:
                    raise
                # The main model's failure is the one worth reporting, not the last backup's.
                last_error = last_error or err
                if attempt == 0:
                    await asyncio.sleep(BUSY_RETRY_SECONDS)
            except llm.ModelError as err:
                if started:
                    raise
                last_error = last_error or err
                break
    raise last_error or llm.ModelError("No model is configured")


class Unbracketed:
    """Drops anything in square or curly brackets from his words as they stream. Notes on
    what he showed or booked live in square brackets in the conversation, and models
    sometimes copy them, or leak a scrap of a tool call ("}"), into what they say. Nothing
    he says aloud ever needs brackets, nor markdown's asterisks and hashes."""

    def __init__(self) -> None:
        self.depth = 0

    def __call__(self, fragment: str) -> str:
        out = []
        for ch in fragment:
            if ch in "*#`":
                continue
            if ch in "[{":
                self.depth += 1
            elif ch in "]}":
                self.depth = max(0, self.depth - 1)
            elif not self.depth:
                out.append(ch)
        return "".join(out)


async def reply(
    history: list[dict[str, str]], name: str | None, user_id: str | None = None, mode: str = "app"
) -> AsyncIterator[dict[str, Any]]:
    """Stream Phronesis' reply as events: {"delta": words}, {"card": what to draw}, and
    {"memo": a note to keep in the conversation, for the model's later turns}."""
    now = datetime.now(KAMPALA)
    car_id, car = await tools.load_car(user_id)
    ctx = tools.Context(user_id=user_id, now=now, car=car, car_id=car_id)
    asked = history[-1]["content"] if history and history[-1]["role"] == "user" else ""
    about_him = mode == "stage" and recall.about_himself(asked)
    articles = None if about_him else await recall.passages_for(asked)
    messages: list[dict[str, Any]] = [
        {
            "role": "system",
            "content": system_prompt(
                name,
                car,
                now,
                # On stage, his private conversations with Noah stay private.
                None if mode == "stage" else await summary.memories(user_id),
                articles,
                stage=mode == "stage",
            ),
        },
        *history,
    ]

    spoken = Unbracketed()
    gate = SpeechGate()  # only words meant for the person are said
    for _ in range(MAX_TOOL_ROUNDS):
        said = ""
        calls: list[llm.ToolCall] = []
        async for kind, value in _one_round(messages):
            if kind == "text":
                said += value
                if words := gate.feed(spoken(value)):
                    yield {"delta": words}
            else:
                calls = value
        if not calls:
            if words := gate.flush():
                yield {"delta": words}
            return
        if words := gate.drop():
            yield {"delta": words}
        messages.append(
            {
                "role": "assistant",
                "content": said or None,
                "tool_calls": [
                    {
                        "id": c.id,
                        "type": "function",
                        "function": {"name": c.name, "arguments": c.arguments},
                        # Google wants its thought signature back with the call.
                        **({"extra_content": c.extra} if c.extra else {}),
                    }
                    for c in calls
                ],
            }
        )
        for call in calls:
            outcome = await tools.run(call.name, call.arguments, ctx)
            if outcome.card:
                yield {"card": outcome.card}
            if outcome.memo:
                yield {"memo": outcome.memo}
            messages.append(
                {
                    "role": "tool",
                    "tool_call_id": call.id,
                    "content": json.dumps(outcome.result, default=str),
                }
            )
