"""Noticing their car when they mention it. "My 2012 Premio grinds when I brake" should save
the Premio, but models skip remember_car when the same message has a problem to deal with
(the conversation eval: every Mistral model, every time). So the engine saves it before he
answers, when someone names a car as theirs, and he starts the reply already knowing it.
"""

import re
from functools import lru_cache

from phronesis import db

# "my", "our", "I drive / have / own / bought / got (a)": the car that follows is theirs.
OWN = re.compile(r"\b(?:my|our|i (?:drive|have|own|bought|got|use)(?: an?)?)\b", re.IGNORECASE)
# ...unless it's someone else's: "my brother's Harrier".
SOMEONE_ELSE = re.compile(
    r"^\s*(?:friend|brother|sister|dad|father|mum|mom|mother|wife|husband|boss|uncle|aunt|"
    r"neighbou?r|cousin|son|daughter)\b",
    re.IGNORECASE,
)
YEAR = re.compile(r"\b(19[89]\d|20[0-3]\d)\b")
# Model names that are also everyday words ("my wish is...", "my note"): only a car with the
# make or a year beside it.
WORDS = {"wish", "note", "rush", "crown", "march", "swift", "colt", "legacy", "escape", "explorer",
         "ranger", "polo", "golf", "noah", "platz", "porte", "passo", "outback", "patrol", "spacio"}
# How far after "my" the car may be named: "my car is a 2012 Toyota Premio".
WINDOW = 7


@lru_cache(maxsize=1)
def _pattern(models: tuple[tuple[str, str], ...]) -> re.Pattern[str]:
    # Longest names first, so "Land Cruiser Prado" wins over "Land Cruiser".
    names = sorted({m for _, m in models}, key=len, reverse=True)
    return re.compile(r"\b(" + "|".join(re.escape(n) for n in names) + r")\b", re.IGNORECASE)


_models: tuple[tuple[str, str], ...] | None = None


async def known_models() -> tuple[tuple[str, str], ...]:
    """Every (make, model) the car tables know, read once."""
    global _models
    if _models is None:
        pool = await db.pool()
        rows = await pool.fetch("select distinct make, model from car_generation order by 1, 2")
        _models = tuple((r["make"], r["model"]) for r in rows)
    return _models


def find(text: str, models: tuple[tuple[str, str], ...]) -> dict | None:
    """The car they name as theirs, as remember_car takes it, or None."""
    if not models:
        return None
    pattern = _pattern(models)
    make_of = {m.lower(): mk for mk, m in models}
    for own in OWN.finditer(text):
        rest = text[own.end() :]
        if SOMEONE_ELSE.match(rest):
            continue
        window = " ".join(rest.split()[:WINDOW])
        named = pattern.search(window)
        if not named:
            continue
        model = named.group(1)
        make = make_of[model.lower()]
        before = window[: named.start()]
        year = YEAR.search(before)
        if model.lower() in WORDS and not (year or re.search(rf"\b{re.escape(make)}\b", before, re.IGNORECASE)):
            continue
        canonical = next(m for mk, m in models if m.lower() == model.lower())
        return {"make": make, "model": canonical, **({"year": int(year.group(1))} if year else {})}
    return None


async def their_car(text: str) -> dict | None:
    try:
        models = await known_models()
    except Exception as err:  # noqa: BLE001 - no database must never stop a reply
        print(f"their_car: skipped, {err}")
        return None
    return find(text, models)
