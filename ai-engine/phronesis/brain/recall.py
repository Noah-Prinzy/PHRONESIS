"""Looking things up for him before he answers. A symptom or a "why" question should be
answered from the reference articles, but a model often skips the search tool and answers from
memory (the answer eval showed 5 searches in 16 symptom questions). So the search is done here,
for those questions, and the best passages go into his prompt; the tool stays for follow-ups.
"""

import re

from phronesis import db
from phronesis.config import settings
from phronesis.knowledge import search

# What a symptom or a how/why question sounds like.
SYMPTOM = re.compile(
    r"\b(why|how (does|do|come|often|long)|noise|sound|squeal|grind|click|knock|rattle|clunk|tick|hiss|"
    r"whin|vibrat|shak|smell|smoke|leak|light|warning|overheat|stall|misfir|rough|slip|jerk|"
    r"pull|hesitat|won'?t|doesn'?t|not (start|work|cold|turning)|flat|dead|heavy|hard to|weak|"
    r"loose|bounc|fault|problem|wrong|broken|keeps?|suddenly|failing|worn)",
    re.IGNORECASE,
)
# Exact lookups (prices, specs, fuel figures) have their own tools; articles would only add noise.
LOOKUP = re.compile(r"\b(price|cost|how much|cheap|fuel consumption|km ?/ ?l|specs?|horsepower|top speed)\b", re.IGNORECASE)
# Questions about Phronesis himself (on stage): his own brief answers those, not car articles.
ABOUT_HIM = re.compile(
    r"\b(you|your|yourself|phronesis)\b.*\b(work|built|made|stack|code|languages?|model|brain|think|hear|"
    r"listen|speak|voice|remember|memory|pipelines?|engine|rag|embed|search|learn|trained|who)",
    re.IGNORECASE,
)
# ...unless it's about someone's own car ("can you tell me why my engine knocks").
THEIRS = re.compile(r"\b(my|our|mine)\b", re.IGNORECASE)
MIN_WORDS = 4
HOW_MANY = 3
SHOWN = 700


def about_himself(text: str) -> bool:
    return bool(ABOUT_HIM.search(text)) and not THEIRS.search(text)


def worth_searching(text: str) -> bool:
    return len(text.split()) >= MIN_WORDS and bool(SYMPTOM.search(text)) and not LOOKUP.search(text)


async def passages_for(text: str, timing: dict[str, float] | None = None) -> str | None:
    """The best article passages for what the person just said, as a block for his prompt, or
    None if it isn't that kind of question or nothing was found."""
    if not worth_searching(text):
        return None
    try:
        found = await search.lookup(
            await db.pool(), text, limit=HOW_MANY, timing=timing, graph_facts=settings.graph_in_prompt, brief=True
        )
    except Exception as err:  # noqa: BLE001 - no database or embedder must never stop a reply
        print(f"recall: skipped, {err}")
        return None
    if not found.get("found"):
        return None
    block = "\n".join(f"- {p['from']}: {p['text'][:SHOWN]}" for p in found["passages"])
    if found.get("linked_facts"):
        # Not in order of likelihood: listed first, a cause was taken as the likeliest.
        block += (
            f"\nYour knowledge graph links \"{found.get('symptom', 'this')}\" to these possible causes, "
            "each stated by a passage, not in order of likelihood. Which one fits their exact symptom, "
            "the passages above decide; use these for what fixes it and what happens if it's left:\n"
        ) + "\n".join(f"- {f}" for f in found["linked_facts"])
    return block
