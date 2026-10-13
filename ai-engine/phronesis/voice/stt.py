"""Hearing you: turning a recording of what you said into words.

The phone's or browser's own recognizer shows your words live while you talk,
but it often mishears Ugandan English and car talk. When you finish, the
recording comes here and a model that listens to the audio itself writes the
transcript, told who is talking and what about. Its words replace the live guess.
"""

from phronesis.config import settings
from phronesis.senses.gemini import GeminiError, first_answer

MIME_TYPES = {
    "webm": "audio/webm",
    "ogg": "audio/ogg",
    "mp4": "audio/mp4",
    "m4a": "audio/mp4",
    "mp3": "audio/mpeg",
    "wav": "audio/wav",
    "aac": "audio/aac",
    "flac": "audio/flac",
}


class HearingError(Exception):
    """The recording could not be transcribed."""


# Names and words a general recognizer gets wrong, so the model expects them.
VOCABULARY = (
    "Toyota Premio, Allion, Harrier, Noah, Wish, Ipsum, Vitz, Corolla, Fielder, Mark X, "
    "RAV4, Land Cruiser, Prado, Hiace, Subaru Forester, Nissan X-Trail, Honda Fit, Mazda Demio, "
    "Kampala, Entebbe, Jinja, Mukono, Wakiso, Ntinda, Kireka, Nakawa, Kisementi, Katwe, Kawempe, "
    "boda boda, matatu, UGX, shillings, garage, mechanic, fundi, engine, gearbox, clutch, "
    "shock absorbers, brake pads, radiator, alternator, battery, spark plugs, check engine light, "
    "OBD, fault code, Phronesis"
)

INSTRUCTIONS = f"""Transcribe this recording exactly: the words the speaker says, nothing else.
The speaker is a driver in Uganda talking to Phronesis, a car assistant, usually in \
Ugandan English, sometimes mixing in Luganda words (keep those as spoken).
Words that may come up: {VOCABULARY}.
Write numbers as digits. No quotes, labels, notes or descriptions of sounds.
If nothing is said, answer with nothing at all."""


async def transcribe(audio: bytes, audio_format: str, draft: str | None = None) -> str:
    """The words in `audio` (webm, ogg, mp4, mp3, wav...). `draft` is the live recognizer's guess."""
    mime = MIME_TYPES.get(audio_format)
    if mime is None:
        raise HearingError(f"Unsupported audio format {audio_format!r}")
    prompt = INSTRUCTIONS
    if draft:
        prompt += (
            f"\nA quick live recognizer heard: {draft}\n"
            "It often mishears names and car words (brake, not break). Trust the audio over it."
        )
    try:
        _, text = await first_answer(settings.hearing_models, prompt, audio, mime)
    except GeminiError as err:
        raise HearingError(str(err)) from err
    return text
