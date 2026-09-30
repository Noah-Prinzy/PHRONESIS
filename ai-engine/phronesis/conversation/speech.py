"""The last check on his words before they're spoken: only what's meant for the
person gets through.

Models sometimes think out loud in their reply, especially just before using
a tool ("The user asks about prices. I should call car_prices."), and some
wrap reasoning in <think> tags. None of that should ever be heard. Words are
released a sentence at a time; a sentence that reads like a note to himself
is dropped, and whatever is still unfinished when he turns to a tool is too.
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


def is_planning(sentence: str) -> bool:
    s = sentence.strip()
    return any(p.search(s) for p in PLANNING)


class SpeechGate:
    """Feed it his words as they stream; it gives back the sentences fit to say."""

    def __init__(self) -> None:
        self.buffer = ""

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
        return "".join(f"{tidy(s)} " for s in done if s.strip() and not is_planning(s))

    def flush(self) -> str:
        """The end of what he says: the last sentence, if it's fit to say."""
        rest = THINK.sub("", self.buffer).strip()
        self.buffer = ""
        return rest if rest and not is_planning(rest) else ""

    def drop(self) -> str:
        """He's turning to a tool: a finished sentence still goes out, but whatever he was
        half-way through saying was him thinking."""
        rest = THINK.sub("", self.buffer).strip()
        self.buffer = ""
        finished = rest.endswith((".", "!", "?"))
        return f"{rest} " if finished and not is_planning(rest) else ""
