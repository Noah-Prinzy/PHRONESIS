"""Looking and listening: what Phronesis notices in a photo, a video or a sound
you show him.

The chat model only reads text, so what you show him is first described here,
by a model that can see and hear, in the words a mechanic would note down. That
description travels with your turn, and he answers as someone who has looked.
"""

from typing import Literal

from phronesis.config import settings
from phronesis.senses.gemini import GeminiError, first_answer

Kind = Literal["photo", "video", "sound"]

MIME_TYPES: dict[Kind, dict[str, str]] = {
    "photo": {"jpeg": "image/jpeg", "png": "image/png", "webp": "image/webp", "heic": "image/heic"},
    "video": {"mp4": "video/mp4", "webm": "video/webm", "mov": "video/quicktime"},
    "sound": {
        "webm": "audio/webm",
        "ogg": "audio/ogg",
        "mp4": "audio/mp4",
        "mp3": "audio/mpeg",
        "wav": "audio/wav",
        "m4a": "audio/mp4",
        "aac": "audio/aac",
    },
}

COMMON = """You are the eyes and ears of Phronesis, a car assistant in Uganda (mostly Japanese \
used imports: Premio, Allion, Harrier, Noah, Wish...). A driver has shown you this. \
Note down, for the mechanic who will answer them, only what is actually there, plainly, \
in at most 100 words, no lists or markdown. Describe; leave diagnosing to the mechanic, \
and be modest about causes: a short clip or one photo rarely proves one. \
If it isn't about a car, or you can't make it out, say so in one sentence."""

LOOK: dict[Kind, str] = {
    "photo": "It is a photo. Say what part of the car it shows, then anything wrong or unusual: "
    "leaks and their colour, wear, damage, corrosion, warning lights and their symbols, "
    "readings on gauges, text on labels or parts.",
    "video": "It is a short video. Say what it shows and what happens over time, and what can be "
    "heard: engine sounds, knocks, squeals, smoke, shaking, warning lights.",
    "sound": "It is a sound recording, made near the car. Describe the sound as a mechanic would: "
    "knock, tick, squeal, grind, whine, rattle, hiss, clunk; its rhythm, whether it follows "
    "engine speed, and when it seems to happen. Ignore talking and background noise.",
}


class ObserveError(Exception):
    """What was shown could not be looked at."""


async def observe(media: bytes, kind: Kind, media_format: str, context: str | None = None) -> str:
    """What he notices in `media`. `context` is what the driver said about it, if anything yet."""
    mime = MIME_TYPES[kind].get(media_format)
    if mime is None:
        raise ObserveError(f"Unsupported {kind} format {media_format!r}")
    prompt = f"{COMMON}\n{LOOK[kind]}"
    if context:
        prompt += f"\nWhat the driver said about it: {context}"
    try:
        _, seen = await first_answer(settings.observing_models, prompt, media, mime, timeout=40)
    except GeminiError as err:
        raise ObserveError(str(err)) from err
    return seen
