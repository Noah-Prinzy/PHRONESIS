"""The part of the graph that comes from the car tables, exactly: makes, their models, each
model's generations, the engines each generation was sold with, and the garage skills."""

import re

import asyncpg

from phronesis.knowledge.graph import store
from phronesis.tools import SKILLS

# Engine codes as Wikipedia's infoboxes write them: Toyota and Nissan style with a dash
# ("1NZ-FE", "2ZR-FXE", "M20A-FKS", "QR25DE" has none) and Honda style ("L15A7", "R18A").
CODE = re.compile(r"\b(\d?[A-Z]{1,3}\d{0,2}[A-Z]?-[A-Z]{2,4}|[A-Z]{1,2}\d{2}[A-Z]{1,2}\d?)\b")
LITRES = re.compile(r"(\d\.\d)\s*L|(\d{3,4})\s*cc")


def engines(text: str | None) -> dict[str, str | None]:
    """Engine code -> its size ("1.5 L") as the infobox gives it, for each engine named."""
    found: dict[str, str | None] = {}
    for part in re.split(r"[;\n]", text or ""):
        size = LITRES.search(part)
        litres = (
            f"{size.group(1)} L" if size and size.group(1) else f"{int(size.group(2)) / 1000:.1f} L" if size else None
        )
        for code in CODE.findall(part):
            # "I4-FHEV", "V6-..." are layouts with a suffix, not engine codes.
            if not re.match(r"[IV]\d-", code):
                found.setdefault(code, litres)
    return found


async def build(conn: asyncpg.Connection) -> dict[str, int]:
    """Add every make, model, generation and engine, and the garage skills. Safe to run again."""
    count = {"nodes": 0, "edges": 0}
    rows = await conn.fetch(
        """select make, model, generation, model_code, year_from, year_to, engine, source_url
           from car_generation order by make, model, year_from"""
    )
    for r in rows:
        make = await store.node(conn, "make", r["make"])
        model = await store.node(conn, "model", f"{r['make']} {r['model']}", [r["model"]], {"make": r["make"]})
        years = f"{r['year_from'] or '?'}–{r['year_to'] or 'present'}"
        gen = await store.node(
            conn,
            "generation",
            f"{r['make']} {r['model']} {r['generation']}",
            [c.strip() for c in (r["model_code"] or "").split(";") if c.strip()][:6],
            {"make": r["make"], "model": r["model"], "year_from": r["year_from"], "year_to": r["year_to"],
             "years": years, "source": r["source_url"]},
        )
        count["nodes"] += 3
        count["edges"] += await store.edge(conn, make, "has_model", model, "car_generation")
        count["edges"] += await store.edge(conn, model, "has_generation", gen, "car_generation")
        for code, litres in engines(r["engine"]).items():
            eng = await store.node(conn, "engine", code, props={"size": litres} if litres else {})
            count["nodes"] += 1
            count["edges"] += await store.edge(conn, gen, "uses_engine", eng, "car_generation")
    for skill in SKILLS:
        await store.node(conn, "skill", skill)
        count["nodes"] += 1
    return count
