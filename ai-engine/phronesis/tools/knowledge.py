"""What he looks up before he answers: real asking prices from this week's
listings, facts about a car model, and how a part works. All of it comes
from the tables the R pipeline refreshes (docs/PLAN.md: knowledge comes from
retrieval first); every answer carries where it came from.
"""

import statistics
import time
from datetime import timedelta
from typing import Any

import asyncpg

from phronesis.embeddings import EmbeddingError, embed, model_id, to_sql
from phronesis.reranker import RerankError, rerank
from phronesis.settings import settings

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


async def _rows_for(
    conn: asyncpg.Connection, table: str, make: str | None, model: str, order: str
) -> list[dict[str, Any]]:
    """A model's rows in one of the pipeline's tables: the model as filed first, else a close name."""
    name = model.strip()
    full = f"{make} {name}".strip() if make else name
    rows = await conn.fetch(
        f"""with found as (
              select *, case when model ilike $1 or make || ' ' || model ilike $2 then 1 else 2 end as how
              from {table}
              where model ilike $1 or make || ' ' || model ilike $2 or model ilike '%' || $1 || '%')
            select * from found where how = (select min(how) from found) order by {order}""",
        name,
        full,
    )
    return [dict(r) for r in rows]


async def generations(
    conn: asyncpg.Connection, make: str | None, model: str, year: int | None
) -> dict[str, Any] | None:
    """Specs by generation (Wikipedia's infoboxes): the one for their year, or all of them."""
    gens = await _rows_for(conn, "car_generation", make, model, "year_from")
    if not gens:
        return None
    source = sorted({g["source_url"] for g in gens})
    if year:
        g = pick_generation(gens, year)
        if g:
            return {"for_year": year, **_spec(g), "source": g["source_url"]}
    return {"generations": [_spec(g) for g in gens], "source": source}


# Lab tests, newest (closest to real driving) first.
TESTS = ("WLTC", "JC08", "10-15")


def pick_listing_year(on_sale: list[int], year: int | None, until: int | None = None) -> int | None:
    """Which year's official list speaks for their car: the first one from their car's year
    on (the lists begin with 2012 cars), as long as it's still the same generation (`until`).
    Without a year, the latest."""
    if not on_sale:
        return None
    if not year:
        return max(on_sale)
    later = [y for y in on_sale if year <= y <= (until or 9999)]
    return min(later) if later else None


def _km(lo: float, hi: float) -> str:
    return f"{lo:g}" if lo == hi else f"{lo:g}–{hi:g}"


def fuel_figures(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """One year's list of a model -> a figure per engine size, fuel and drive."""
    groups: dict[tuple, list[dict[str, Any]]] = {}
    for r in rows:
        key = (r["fuel"], float(r["displacement_l"] or 0), r["drive"] or "")
        groups.setdefault(key, []).append(r)
    out = []
    for (fuel, litres, drive), rs in sorted(
        groups.items(), key=lambda kv: (kv[0][1], kv[0][0], kv[0][2])
    ):
        lo = min(float(r["km_per_l_min"]) for r in rs)
        hi = max(float(r["km_per_l_max"]) for r in rs)
        out.append(
            {
                "engine": f"{litres:g} L {fuel}" if litres else fuel,
                "drive": drive or None,
                "km_per_litre": _km(lo, hi),
                "litres_per_100km": _km(round(100 / hi, 1), round(100 / lo, 1)),
            }
        )
    return out[:10]


async def official_fuel(
    conn: asyncpg.Connection, make: str | None, model: str, year: int | None, until: int | None
) -> dict[str, Any] | None:
    """Japan's certified fuel figures for their car (MLIT lists), or None if there are none."""
    rows = await _rows_for(conn, "car_fuel", make, model, "on_sale")
    listed = pick_listing_year(sorted({r["on_sale"] for r in rows}), year, until)
    if listed is None:
        return None
    that_year = [r for r in rows if r["on_sale"] == listed]
    test = next((t for t in TESTS if any(r["test"] == t for r in that_year)), that_year[0]["test"])
    chosen = [r for r in that_year if r["test"] == test]
    return {
        "figures": fuel_figures(chosen),
        "as_listed_for": listed,
        "test": f"{test} (Japan's official lab test)",
        "note": "Official figures. Real driving uses more fuel, especially in Kampala traffic: "
        "say so, roughly 20–30% more than a JC08 figure, 10–20% more than WLTC.",
        "source": chosen[0]["source_url"],
    }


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
    # Fuel figures only speak for their car if the list is from the same generation.
    gens = await _rows_for(conn, "car_generation", make, model, "year_from")
    gen = pick_generation(gens, year) if year else None
    fuel = await official_fuel(conn, make, model, year, gen["year_to"] if gen else None)
    if not fact and not article and not specs and not fuel:
        return {"found": False, "note": f"Nothing on file about the {name}."}
    out: dict[str, Any] = {"found": True}
    if specs:
        out["specs"] = specs
        out["specs_note"] = "From Wikipedia. Top speed isn't in these; give it as a typical figure."
    out["fuel"] = fuel or {
        "note": "No official figure for this car (not on Japan's lists from 2012 on): "
        "give a typical one, and say so."
    }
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


# Reciprocal rank fusion: a passage's score is the sum of 1/(K + rank) over each search
# that found it, so being near the top of either search counts and both counts more.
RRF_K = 60
CANDIDATES = 20
# The reranker reads this many of the best, then keeps `limit`.
RERANK_POOL = 20


async def _best(query: str, rows: list[Any], limit: int) -> list[Any]:
    """The `limit` passages that answer the question best, by the reranker; if it can't run,
    the order the two searches gave."""
    if not settings.reranker_enabled or len(rows) <= 1:
        return rows[:limit]
    texts = [
        f"{r['title']} — {r['heading']}: {r['content']}"
        if r["heading"]
        else f"{r['title']}: {r['content']}"
        for r in rows
    ]
    try:
        scores = await rerank(query, texts)
    except RerankError as err:
        print(f"search_knowledge: not reranked, {err}")
        return rows[:limit]
    order = sorted(range(len(rows)), key=lambda i: scores[i], reverse=True)
    return [rows[i] for i in order[:limit]]


async def search_knowledge(
    conn: asyncpg.Connection, query: str, kind: str | None = None, limit: int = 4
) -> dict[str, Any]:
    """Passages from the reference articles that answer `query`, found by meaning (vectors)
    and by words (full-text) together. Words alone still work if the embedder is down."""
    query = query.strip()
    if not query:
        return {"found": False, "note": "No question to look up."}
    started = time.perf_counter()
    vector: str | None = None
    try:
        vector = to_sql((await embed([query], is_query=True))[0])
    except EmbeddingError as err:
        print(f"search_knowledge: words only, {err}")
    embedded = time.perf_counter()
    rows = await conn.fetch(
        f"""with
           by_meaning as (
             select id, row_number() over (order by embedding <=> $2::vector) as rank
             from knowledge_chunk
             where $2::text is not null and embedding_model = $5 and ($3::text is null or kind = $3)
             order by embedding <=> $2::vector limit {CANDIDATES}),
           by_words as (
             select id, row_number() over (order by ts_rank(fts, q) desc) as rank
             from knowledge_chunk, plainto_tsquery('english', $1) q
             where fts @@ q and ($3::text is null or kind = $3)
             order by ts_rank(fts, q) desc limit {CANDIDATES}),
           fused as (
             select id, sum(1.0 / ({RRF_K} + rank)) as score
             from (select * from by_meaning union all select * from by_words) hits
             group by id)
           select c.title, c.heading, c.content, c.source_url, c.license, f.score
           from fused f join knowledge_chunk c using (id)
           order by f.score desc limit $4""",
        query,
        vector,
        kind,
        RERANK_POOL if settings.reranker_enabled else limit,
        model_id(),
    )
    if not rows:
        return {"found": False, "note": f"Nothing on file that answers: {query}"}
    searched = time.perf_counter()
    rows = await _best(query, rows, limit)
    done = time.perf_counter()
    # Timings, to judge on the hosting whether the reranker is worth its delay.
    print(
        f"search_knowledge: embed {embedded - started:.2f}s, database {searched - embedded:.2f}s, "
        f"rerank {done - searched:.2f}s ({'on' if settings.reranker_enabled else 'off'}), "
        f"{len(rows)} passages"
    )
    return {
        "found": True,
        "passages": [
            {
                "from": r["title"] + (f" — {r['heading']}" if r["heading"] else ""),
                "text": r["content"],
                "source": r["source_url"],
                "license": r["license"],
            }
            for r in rows
        ],
    }
