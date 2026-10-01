"""The voices he can speak in, as people choose them in onboarding or Account:
Microsoft's neural voices (through edge-tts), free and quick to start."""

DEFAULT = "ryan"

# id -> the Microsoft voice
VOICES: dict[str, str] = {
    "ryan": "en-GB-RyanNeural",
    "thomas": "en-GB-ThomasNeural",
    "chilemba": "en-KE-ChilembaNeural",
    "elimu": "en-TZ-ElimuNeural",
    "abeo": "en-NG-AbeoNeural",
    "luke": "en-ZA-LukeNeural",
}

# Voices people may have chosen before the lineup changed, and the closest one now.
FORMER = {
    "achird": "ryan",
    "algieba": "thomas",
    "umbriel": "chilemba",
    "charon": "elimu",
    "zubenelgenubi": "elimu",
}


def voice(voice_id: str | None) -> str:
    """The Microsoft voice for an id; anything unknown is the default."""
    key = (voice_id or "").lower()
    return VOICES.get(FORMER.get(key, key), VOICES[DEFAULT])
