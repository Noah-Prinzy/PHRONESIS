"""The voices he can speak in, as people choose them in onboarding or Account.

Most are Gemini voices, told how to sound (their accent and manner) in a short
instruction before each line. Each has a Microsoft (edge-tts) voice to fall back
on: while Gemini's allowance is used up (the free tier gives 10 clips a day), or
if it fails, he still speaks, in the closest voice there is.
"""

from dataclasses import dataclass

DEFAULT = "achird"


@dataclass(frozen=True)
class Voice:
    # Gemini's prebuilt voice and how to say the line; None for a Microsoft-only voice.
    gemini: str | None
    style: str
    # The Microsoft voice: the voice itself when there's no Gemini one, else the fallback.
    edge: str


VOICES: dict[str, Voice] = {
    "achird": Voice("Achird", "Say this with a slight British accent, friendly and relaxed:", "en-GB-RyanNeural"),
    "algieba": Voice("Algieba", "Say this in a British accent, smooth and warm:", "en-GB-ThomasNeural"),
    "charon": Voice("Charon", "Say this in a Ugandan English accent, calm and warm:", "en-TZ-ElimuNeural"),
    "umbriel": Voice("Umbriel", "Say this in a Kenyan English accent, easy-going and warm:", "en-KE-ChilembaNeural"),
    "chilemba": Voice(None, "", "en-KE-ChilembaNeural"),
    "zubenelgenubi": Voice(
        "Zubenelgenubi", "Say this in a Tanzanian English accent, casual and warm:", "en-TZ-ElimuNeural"
    ),
}


def voice(voice_id: str | None) -> Voice:
    """A voice by its id; anything unknown is the default."""
    return VOICES.get((voice_id or "").lower(), VOICES[DEFAULT])
