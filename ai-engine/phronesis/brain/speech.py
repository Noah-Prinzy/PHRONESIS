"""The last check on his words before they're spoken: only what's meant for the
person gets through.

Models sometimes think out loud in their reply, especially just before using
a tool ("The user asks about prices. I should call car_prices."), and some
wrap reasoning in <think> tags. None of that should ever be heard. Words are
released a sentence at a time; a sentence that reads like a note to himself
is dropped, and whatever is still unfinished when he turns to a tool is too.

After a tool, some models start their answer over ("It's likely the spark plugs. When
did you last change them?" twice). A sentence he has already said in this reply, or one
that only extends one he said, isn't said again.
"""

import re

# A note to himself, not something said to the person.
PLANNING = [
    re.compile(p, re.IGNORECASE)
    for p in (
        r"^(so,?\s+|okay,?\s+|ok,?\s+|now,?\s+)?(the\s+)?user(\s+is|'s|\s+has|\s+wants|\s+asks|\s+asked|\s+said|\s+mentioned|\b)",
        r"^(they|he|she)\s+(are|is)\s+asking\b",
        r"^(so,?\s+|okay,?\s+|now,?\s+)?i\s+(should|need to|will|'ll|must|can)\s+(call|use|check|look up|run|invoke|respond|reply|answer|mention the tool|ask the user|tell the user)\b",
        r"^(so,?\s+)?let me\s+(call|use|think|plan|check the tool|run)\b",
        r"^(my\s+)?(plan|thinking|reasoning|analysis|thought|step \d+)\s*:",
        r"\b(car_prices|car_facts|part_knowledge|show_hologram|show_finding|recommend_garage|book_garage|remember_car)\b",
        r"\b(the|this|a)\s+(tool|function)\s+(call|result|output|returned)\b",
        r"\b(respond|reply|answer)(ing)?\s+(to\s+)?the\s+user\b",
    )
]
THINK = re.compile(r"<think>.*?(</think>|$)", re.IGNORECASE | re.DOTALL)
SENTENCE_END = re.compile(r"(?<=[.!?])\s+|\n+")


def tidy(sentence: str) -> str:
    """One space between words, even where something was taken out."""
    return re.sub(r"\s{2,}", " ", sentence.strip())


def _plain(sentence: str) -> str:
    return " ".join(re.sub(r"[^\w\s]", " ", sentence.lower()).split())


# A repeat must share at least this much with what he said, so "Yes." can be said twice.
REPEAT_MIN = 20


def is_planning(sentence: str) -> bool:
    s = sentence.strip()
    return any(p.search(s) for p in PLANNING)


class SpeechGate:
    """Feed it his words as they stream; it gives back the sentences fit to say."""

    def __init__(self) -> None:
        self.buffer = ""
        self.said: list[str] = []

    def _fresh(self, sentence: str) -> bool:
        """Fit to say: not a note to himself, and not something he's already said."""
        if not sentence.strip() or is_planning(sentence):
            return False
        plain = _plain(sentence)
        for before in self.said:
            if plain == before or (
                min(len(plain), len(before)) >= REPEAT_MIN
                and (plain.startswith(before) or before.startswith(plain))
            ):
                return False
        self.said.append(plain)
        return True

    def feed(self, fragment: str) -> str:
        self.buffer += fragment
        # Reasoning in <think> tags: wait until the block closes, then drop it.
        if "<think>" in self.buffer.lower() and "</think>" not in self.buffer.lower():
            return ""
        self.buffer = THINK.sub("", self.buffer)
        parts = SENTENCE_END.split(self.buffer)
        if len(parts) == 1:
            return ""
        *done, self.buffer = parts
        return "".join(f"{tidy(s)} " for s in done if self._fresh(s))

    def flush(self) -> str:
        """The end of what he says: the last sentence, if it's fit to say."""
        rest = THINK.sub("", self.buffer).strip()
        self.buffer = ""
        return rest if self._fresh(rest) else ""

    def drop(self) -> str:
        """He's turning to a tool: a finished sentence still goes out, but whatever he was
        half-way through saying was him thinking."""
        rest = THINK.sub("", self.buffer).strip()
        self.buffer = ""
        finished = rest.endswith((".", "!", "?"))
        return f"{rest} " if finished and self._fresh(rest) else ""
