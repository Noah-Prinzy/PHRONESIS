"""The voices he can speak in, as people choose them in onboarding or Account.

Two services: Mistral's Voxtral (an official, paid API: the default, Hugo) and Microsoft's neural
voices through edge-tts (free but unofficial: it broke on 10 October and rate-limits now and
then). Voxtral has no African accents yet, so the Kenyan, Tanzanian, Nigerian and South
African voices are Microsoft's. Each voice has a backup on the other service, so a failure on
one still leaves him a voice.
"""

from dataclasses import dataclass


@dataclass(frozen=True)
class Voice:
    service: str  # "voxtral" or "edge"
    name: str  # the voice as that service knows it
    backup: str  # the id of the voice to use if this one's service fails


DEFAULT = "hugo"

VOICES: dict[str, Voice] = {
    "hugo": Voice("voxtral", "voice_3149", backup="thomas"),
    "oliver": Voice("voxtral", "gb_oliver_neutral", backup="thomas"),
    "paul": Voice("voxtral", "en_paul_confident", backup="ryan"),
    "ryan": Voice("edge", "en-GB-RyanNeural", backup="hugo"),
    "thomas": Voice("edge", "en-GB-ThomasNeural", backup="hugo"),
    "chilemba": Voice("edge", "en-KE-ChilembaNeural", backup="hugo"),
    "elimu": Voice("edge", "en-TZ-ElimuNeural", backup="hugo"),
    "abeo": Voice("edge", "en-NG-AbeoNeural", backup="hugo"),
    "luke": Voice("edge", "en-ZA-LukeNeural", backup="hugo"),
}

# Voices people may have chosen before the lineup changed, and the closest one now.
FORMER = {
    "achird": "ryan",
    "algieba": "thomas",
    "umbriel": "chilemba",
    "charon": "elimu",
    "zubenelgenubi": "elimu",
}


def voice_id(chosen: str | None) -> str:
    """The id of the voice to speak in: theirs, a former one's replacement, or the default."""
    key = (chosen or "").lower()
    key = FORMER.get(key, key)
    return key if key in VOICES else DEFAULT


def voice(chosen: str | None) -> Voice:
    return VOICES[voice_id(chosen)]
