"""The chain of models: the main one, then each fallback in turn (MODEL_NAME, then
FALLBACK_MODELS). A model is skipped only if it fails before saying anything.

Once words have gone out, a failure is raised instead: restarting on another model would
make him say the start of his reply twice.

A busy (rate-limited) model rests for a while: Mistral Large allows only 15 requests a
minute on our plan, so asking it again a moment later fails again and only delays him.
While it rests, the next model in the chain answers straight away. The last model left
still gets one more try after a short pause, since there's nothing else to ask.
"""

import asyncio
import logging
import time
from collections.abc import AsyncIterator
from typing import Any

from phronesis.config import settings
from phronesis.llm import stream
from phronesis.llm.stream import Event, ModelBusy, ModelError

log = logging.getLogger("uvicorn.error")
BUSY_RETRY_SECONDS = 1.5
REST_SECONDS = 30.0
# When each rate-limited model may be asked again (time.monotonic()).
resting: dict[str, float] = {}


def models() -> list[str]:
    """The chain, without the models resting; all of them if every one is resting."""
    chain = [m for m in [settings.model_name, *settings.fallback_models] if m]
    now = time.monotonic()
    return [m for m in chain if resting.get(m, 0) <= now] or chain


async def turn(messages: list[dict[str, Any]], tools: list[dict] | None = None) -> AsyncIterator[Event]:
    """One turn of the first model in the chain that answers."""
    first_error: Exception | None = None
    order = models()
    for i, model in enumerate(order):
        last = i == len(order) - 1
        for attempt in range(2 if last else 1):
            started = False
            try:
                async for event in stream.stream_turn(messages, model, tools):
                    started = True
                    yield event
                resting.pop(model, None)
                if model != settings.model_name:
                    log.info("model %s answered (fallback)", model)
                return
            except ModelBusy as err:
                if started:
                    raise
                # The main model's failure is the one worth reporting, not the last backup's.
                first_error = first_error or err
                resting[model] = time.monotonic() + REST_SECONDS
                log.warning("model %s busy, resting %.0fs: %s", model, REST_SECONDS, str(err)[:160])
                if last and attempt == 0:
                    await asyncio.sleep(BUSY_RETRY_SECONDS)
            except ModelError as err:
                if started:
                    raise
                first_error = first_error or err
                log.warning("model %s failed: %s", model, str(err)[:160])
                break
    raise first_error or ModelError("No model is configured")
