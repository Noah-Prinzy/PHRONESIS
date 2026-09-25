import asyncio
from collections.abc import AsyncIterator

from phronesis.conversation import model as llm
from phronesis.conversation.persona import system_prompt
from phronesis.settings import settings

BUSY_RETRY_SECONDS = 1.5


async def reply(history: list[dict[str, str]], name: str | None) -> AsyncIterator[str]:
    """Stream Phronesis' reply to the conversation so far.

    Falls back to the next model only if the current one fails before saying
    anything. Once text has gone out, a failure is raised instead: restarting
    on another model would make him say the start of his reply twice.

    A busy model (rate-limited) gets one more try after a short pause first,
    because free models are often busy for only a moment.
    """
    messages = [{"role": "system", "content": system_prompt(name)}, *history]
    models = [settings.model_name, *settings.fallback_models]
    last_error: Exception | None = None

    for model in models:
        for attempt in range(2):
            started = False
            try:
                async for fragment in llm.stream_reply(messages, model):
                    started = True
                    yield fragment
                return
            except llm.ModelBusy as err:
                if started:
                    raise
                last_error = err
                if attempt == 0:
                    await asyncio.sleep(BUSY_RETRY_SECONDS)
            except llm.ModelError as err:
                if started:
                    raise
                last_error = err
                break

    raise last_error or llm.ModelError("No model is configured")
