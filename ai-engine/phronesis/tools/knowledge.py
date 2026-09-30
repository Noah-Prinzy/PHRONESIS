"""What he looks up before he answers: real asking prices from this week's
listings, facts about a car model, and how a part works. All of it comes
from the tables the R pipeline refreshes (docs/PLAN.md: knowledge comes from
retrieval first); every answer carries where it came from.
"""

import statistics
from datetime import timedelta
from typing import Any

import asyncpg

# Listings older than this don't count: prices move.
FRESH = timedelta(days=30)
# Around the year he's asked about, how far either side to look.
YEAR_SPAN = 2
MIN_LISTINGS = 3


def _round(ugx: float) -> int:
    """Asking prices to the nearest 100,000, the way people say them."""
    return int(round(ugx / 100_000) * 100_000)


async def car_prices(
    conn: asyncpg.Connection, model: str, year: int | None, now: Any
) -> dict[str, Any]:
    # The model as filed ("C-Class", or "Mercedes-Benz C-Class"); failing that, words in the
    # listing titles ("C200", "Corolla Fielder").
    rows = await conn.fetch(
        """with found as (
             select make, model, year, price_ugx,
                    case when model ilike $1 or make || ' ' || model ilike $1 then 1 else 2 end as how
             from listing
             where (model ilike $1 or make || ' ' || model ilike $1 or title ilike '%' || $1 || '%')
               and price_ugx > 1000000 and last_seen_at > $2)
           select make, model, year, price_ugx from found where how = (select min(how) from found)""",
        model.strip(),
        now - FRESH,
    )
    if not rows:
        return {"found": False, "note": f"No current listings for a {model}."}
    named = {f"{r['make']} {r['model']}" for r in rows}
    model = named.pop() if len(named) == 1 else model
    matched = rows
    if year:
        near = [r for r in rows if r["year"] and abs(r["year"] - year) <= YEAR_SPAN]
        if len(near) >= MIN_LISTINGS:
            matched = near
    prices = sorted(float(r["price_ugx"]) for r in matched)
    if len(prices) < MIN_LISTINGS:
        return {"found": False, "note": f"Too few current listings for a {model} to say."}
    q = statistics.quantiles(prices, n=4)
    years = [r["year"] for r in matched if r["year"]]
    return {
        "found": True,
        "model": model,
        "listings": len(prices),
        "model_years": f"{min(years)}–{max(years)}" if years else None,
        "narrowed_to_year": bool(year) and matched is not rows,
        "typical_low_ugx": _round(q[0]),
        "typical_high_ugx": _round(q[2]),
        "middle_ugx": _round(statistics.median(prices)),
        "source": "asking prices on jiji.ug in the last 30 days",
    }


def pick_generation(generations: list[dict[str, Any]], year: int) -> dict[str, Any] | None:
    """The generation a car of that year belongs to. Where two overlap (an old one still
    sold beside its successor), the newer one: most cars of that year are."""
    fits = [
        g
        for g in generations
        if g["year_from"] and g["year_from"] <= year <= (g["year_to"] or 9999)
    ]
    return max(fits, key=lambda g: g["year_from"]) if fits else None


def _spec(g: dict[str, Any]) -> dict[str, Any]:
    """One generation, the way he reads it out: long lists trimmed, empty fields left out."""
    years = f"{g['year_from'] or '?'}–{g['year_to'] or 'present'}"
    out = {
        "generation": g["generation"],
        "code": g["model_code"],
        "years": years,
        "engines": g["engine"],
        "gearboxes": g["transmission"],
        "drive": g["layout"],
        "length": g["length"],
        "wheelbase": g["wheelbase"],
        "weight": g["weight"],
    }
    return {k: (v[:300] if isinstance(v, str) else v) for k, v in out.items() if v}


async def generations(
    conn: asyncpg.Connection, make: str | None, model: str, year: int | None
) -> dict[str, Any] | None:
    """Specs by generation (Wikipedia's infoboxes): the one for their year, or all of them."""
    name = model.strip()
    full = f"{make} {name}".strip() if make else name
    rows = await conn.fetch(
        """with found as (
             select *, case when model ilike $1 or make || ' ' || model ilike $2 then 1 else 2 end as how
             from car_generation
             where model ilike $1 or make || ' ' || model ilike $2 or model ilike '%' || $1 || '%')
           select * from found where how = (select min(how) from found) order by year_from""",
        name,
        full,
    )
    if not rows:
        return None
    gens = [dict(r) for r in rows]
    source = sorted({g["source_url"] for g in gens})
    if year:
        g = pick_generation(gens, year)
        if g:
            return {"for_year": year, **_spec(g), "source": g["source_url"]}
    return {"generations": [_spec(g) for g in gens], "source": source}


def _intro(text: str, limit: int = 700) -> str:
    """The first paragraph or two of an article, cut at a sentence."""
    head = text.split("\n==", 1)[0].strip()
    if len(head) <= limit:
        return head
    cut = head[:limit]
    end = cut.rfind(". ")
    return cut[: end + 1] if end > limit // 3 else cut


async def car_facts(
    conn: asyncpg.Connection, make: str | None, model: str, year: int | None = None
) -> dict[str, Any]:
    name = f"{make} {model}".strip() if make else model.strip()
    fact = await conn.fetchrow(
        """select label, description, manufacturer, class, body, production_start,
                  production_end, assembly, wikidata_id
           from car_model
           where label ilike $1 or label ilike $2
           order by (label ilike $1) desc, length(label)
           limit 1""",
        name,
        f"%{model.strip()}%",
    )
    article = await conn.fetchrow(
        """select title, content, source_url, license from knowledge_doc
           where kind = 'model' and title ilike $1
           order by length(title) limit 1""",
        f"%{model.strip()}%",
    )
    specs = await generations(conn, make, model, year)
    if not fact and not article and not specs:
        return {"found": False, "note": f"Nothing on file about the {name}."}
    out: dict[str, Any] = {"found": True}
    if specs:
        out["specs"] = specs
        out["specs_note"] = "From Wikipedia. Fuel consumption and top speed aren't in these; give those as typical figures."
    if fact:
        years = [fact["production_start"], fact["production_end"]]
        out["facts"] = {
            "name": fact["label"],
            "maker": fact["manufacturer"],
            "kind": fact["class"],
            "body": fact["body"],
            "made": " to ".join(y[:4] for y in years if y) or None,
            "assembled_in": fact["assembly"],
            "source": f"https://www.wikidata.org/wiki/{fact['wikidata_id']}",
        }
    if article:
        out["summary"] = _intro(article["content"])
        out["summary_source"] = article["source_url"]
    return out


async def part_knowledge(conn: asyncpg.Connection, topic: str) -> dict[str, Any]:
    rows = await conn.fetch(
        """select title, content, source_url,
                  ts_rank(to_tsvector('english', title || ' ' || content), plainto_tsquery('english', $1)) as rank
           from knowledge_doc
           where kind = 'part'
             and to_tsvector('english', title || ' ' || content) @@ plainto_tsquery('english', $1)
           order by (title ilike '%' || $1 || '%') desc, rank desc
           limit 2""",
        topic.strip(),
    )
    # A loose full-text match can land on the wrong part (brake pads -> "S-cam"); only keep
    # articles whose title shares a real word with what was asked.
    words = [w for w in topic.lower().replace("-", " ").split() if len(w) > 3]
    rows = [r for r in rows if any(w.rstrip("s") in r["title"].lower() for w in words)]
    if not rows:
        return {"found": False, "note": f"Nothing on file about {topic}."}
    return {
        "found": True,
        "articles": [
            {"title": r["title"], "summary": _intro(r["content"], 600), "source": r["source_url"]}
            for r in rows
        ],
    }
