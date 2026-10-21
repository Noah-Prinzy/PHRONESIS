"""One reply from Phronesis: his instructions, the model's words as they stream, and the
tools he uses along the way."""

import asyncio
import json
import time
from collections.abc import AsyncIterator
from datetime import datetime
from typing import Any

from phronesis import llm, tools
from phronesis.brain import memory, recall, their_car
from phronesis.brain.persona import system_prompt
from phronesis.brain.speech import SpeechGate
from phronesis.llm import chain
from phronesis.tools.garages import KAMPALA

# He may act a few times in one reply (remember the car, then show his finding), but not forever.
MAX_TOOL_ROUNDS = 4
# A model now and then ends a reply without a spoken word (about 1 in 60 in the evals): asked
# again once, rather than leaving the person with silence.
SILENT_RETRIES = 1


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


def _same(named: dict[str, Any], car: dict[str, Any] | None) -> bool:
    """Whether the car they named is the one already saved (a year they didn't say isn't news)."""
    return bool(car) and str(car["model"]).lower() == named["model"].lower() and (
        "year" not in named or car.get("year") == named["year"]
    )


async def reply(
    history: list[dict[str, str]], name: str | None, user_id: str | None = None, mode: str = "app"
) -> AsyncIterator[dict[str, Any]]:
    """Stream Phronesis' reply as events: {"delta": words}, {"card": what to draw},
    {"memo": a note to keep in the conversation, for the model's later turns}, and once
    {"timing": seconds each step took before he spoke}, for the server to report."""
    started = time.perf_counter()
    timing: dict[str, float] = {}

    async def timed(step: str, work: Any) -> Any:
        t = time.perf_counter()
        try:
            return await work
        finally:
            timing[step] = round(time.perf_counter() - t, 2)

    async def nothing() -> None:
        return None

    now = datetime.now(KAMPALA)
    asked = history[-1]["content"] if history and history[-1]["role"] == "user" else ""
    about_him = mode == "stage" and recall.about_himself(asked)
    stage = mode == "stage"
    # Everything he needs before speaking, fetched at once: their car, the car they just named,
    # the articles for a symptom question, and (not on stage) their earlier conversations.
    (car_id, car), named, articles, memories = await asyncio.gather(
        timed("car", tools.load_car(user_id)),
        timed("their_car", their_car.their_car(asked) if mode == "app" and user_id else nothing()),
        timed("search", nothing() if about_him else recall.passages_for(asked, timing)),
        timed("memories", nothing() if stage else memory.memories(user_id)),
    )
    ctx = tools.Context(user_id=user_id, now=now, car=car, car_id=car_id)
    # Their car, saved as soon as they name it (not on stage: the audience's cars aren't Noah's).
    if named and not _same(named, car):
        outcome = await tools.run("remember_car", json.dumps(named), ctx)
        car = ctx.car
        if outcome.card:
            yield {"card": outcome.card}
        if outcome.memo:
            yield {"memo": outcome.memo}
    timing["prepared"] = round(time.perf_counter() - started, 2)
    messages: list[dict[str, Any]] = [
        {
            "role": "system",
            "content": system_prompt(
                name,
                car,
                now,
                # On stage, his private conversations with Noah stay private.
                memories,
                articles,
                stage=mode == "stage",
            ),
        },
        *history,
    ]

    def say(words: str) -> list[dict[str, Any]]:
        """His words as events, the first time with how long he took to start."""
        if "first_words" in timing:
            return [{"delta": words}]
        timing["first_words"] = round(time.perf_counter() - started, 2)
        return [{"timing": timing}, {"delta": words}]

    spoken = Unbracketed()
    gate = SpeechGate()  # only words meant for the person are said
    spoke = False
    retries = SILENT_RETRIES
    for _ in range(MAX_TOOL_ROUNDS + SILENT_RETRIES):
        said = ""
        calls: list[llm.ToolCall] = []
        async for kind, value in chain.turn(messages, tools.SCHEMAS):
            if "first_token" not in timing:
                timing["first_token"] = round(time.perf_counter() - started, 2)
            if kind == "text":
                said += value
                if words := gate.feed(spoken(value)):
                    spoke = True
                    for event in say(words):
                        yield event
            else:
                calls = value
        if not calls:
            if words := gate.flush():
                spoke = True
                for event in say(words):
                    yield event
            if spoke or not retries:
                return
            retries -= 1
            print(f"turn: nothing said, asking again (the model wrote {said[:200]!r})")
            continue
        if words := gate.drop():
            spoke = True
            for event in say(words):
                yield event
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
