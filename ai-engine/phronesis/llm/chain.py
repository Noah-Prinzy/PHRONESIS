"""The chain of models: the main one, then each fallback in turn (MODEL_NAME, then
FALLBACK_MODELS). A model is skipped only if it fails before saying anything.

Once words have gone out, a failure is raised instead: restarting on another model would
make him say the start of his reply twice. A busy (rate-limited) model gets one more try
after a short pause first, because it's often busy for only a moment.
"""

import asyncio
import logging
from collections.abc import AsyncIterator
from typing import Any

from phronesis.config import settings
from phronesis.llm import stream
from phronesis.llm.stream import Event, ModelBusy, ModelError

log = logging.getLogger("uvicorn.error")
BUSY_RETRY_SECONDS = 1.5


def models() -> list[str]:
    return [m for m in [settings.model_name, *settings.fallback_models] if m]


async def turn(messages: list[dict[str, Any]], tools: list[dict] | None = None) -> AsyncIterator[Event]:
    """One turn of the first model in the chain that answers."""
    first_error: Exception | None = None
    for model in models():
        for attempt in range(2):
            started = False
            try:
                async for event in stream.stream_turn(messages, model, tools):
                    started = True
                    yield event
                if model != settings.model_name:
                    log.info("model %s answered (fallback)", model)
                return
            except ModelBusy as err:
                if started:
                    raise
                # The main model's failure is the one worth reporting, not the last backup's.
                first_error = first_error or err
                log.warning("model %s busy: %s", model, str(err)[:160])
                if attempt == 0:
                    await asyncio.sleep(BUSY_RETRY_SECONDS)
            except ModelError as err:
                if started:
                    raise
                first_error = first_error or err
                log.warning("model %s failed: %s", model, str(err)[:160])
                break
    raise first_error or ModelError("No model is configured")
