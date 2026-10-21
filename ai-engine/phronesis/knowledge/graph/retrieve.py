"""Following the graph from a question. What comes back are short facts ("grinding when braking
can mean worn brake pads", "worn brake pads is fixed by: replace brake pads") with the passages
behind them, so he can answer a chain (what is it, what's involved, how it's fixed, what it
leads to, which garage) from sources rather than from memory.

Where to start: matching a question to a node by meaning alone is unreliable (the right symptom
is often fourth or fifth nearest), but the passage search usually finds the right passage. So
the starting points are the symptoms and faults stated in the passages the search found, the
nodes the question names outright, and any node very close to it in meaning. From there links
are followed two steps, and the facts are ranked by how close their nodes are to the question,
by the kind of link (what it means and how it's fixed before what it's part of), and by how
many passages state them.
"""

import json
import re
import time
from typing import Any

import asyncpg

STARTS = ("symptom", "fault", "part", "system", "repair")
# Closer than this in meaning to the question, a symptom or fault starts the walk by itself.
NEAR = 0.3
# How many facts to hand him, and how many passages behind them. Brief (for the passages put
# in his prompt before he answers): a few facts, only what it means, how it's fixed and what
# it leads to, straight from where the walk started; ten facts there crowded out the passages.
FACTS = 10
PASSAGES = 4
BRIEF_FACTS = 4
BRIEF_LINKS = {"points_to", "fixed_by", "leads_to"}
SAYS = {
    "points_to": "{src} can mean {dst}",
    "affects": "{src} involves the {dst}",
    "leads_to": "{src}, left alone, leads to {dst}",
    "fixed_by": "{src} is fixed by: {dst}",
    "works_on": "{src} works on the {dst}",
    "part_of": "the {src} is part of the {dst}",
}
# How much each kind of link matters to a driver's question.
WORTH = {"points_to": 1.0, "fixed_by": 0.9, "leads_to": 0.9, "affects": 0.6, "works_on": 0.4, "part_of": 0.25}
# Links worth following from each kind of node: forwards (src -> dst) or back.
FOLLOW = {
    "symptom": [("points_to", "out")],
    "fault": [("points_to", "in"), ("affects", "out"), ("leads_to", "out"), ("fixed_by", "out")],
    "part": [("affects", "in"), ("part_of", "out"), ("works_on", "in")],
    "system": [("affects", "in")],
    "repair": [("fixed_by", "in"), ("works_on", "out")],
}

_names: tuple[float, list[tuple[re.Pattern[str], int]]] | None = None
NAMES_FOR = 600  # seconds the name list is kept before it's read again


async def _name_patterns(conn: asyncpg.Connection) -> list[tuple[re.Pattern[str], int]]:
    """Every starting node's name and aliases as a whole-word pattern, read now and then."""
    global _names
    if _names and time.monotonic() - _names[0] < NAMES_FOR:
        return _names[1]
    rows = await conn.fetch("select id, key, aliases from kg_node where kind = any($1)", list(STARTS))
    patterns = []
    for r in rows:
        for name in {r["key"], *(a.lower() for a in r["aliases"])}:
            # Two words at least: "brake pad" is a thing asked about; "brake" alone is everywhere.
            if len(name.split()) >= 2:
                patterns.append((re.compile(rf"\b{re.escape(name)}s?\b"), r["id"]))
    _names = (time.monotonic(), patterns)
    return patterns


async def starts(
    conn: asyncpg.Connection, question: str, vector: str | None, passage_ids: list[int]
) -> set[int]:
    """Where the walk starts: nodes named in the question, symptoms and faults the found passages
    state, and symptoms or faults very close to the question in meaning."""
    text = question.lower()
    found = {node_id for pattern, node_id in await _name_patterns(conn) if pattern.search(text)}
    if passage_ids:
        rows = await conn.fetch(
            """select distinct n.id from kg_edge e join kg_node n on n.id in (e.src, e.dst)
               where e.chunk_id = any($1) and n.kind in ('symptom', 'fault')""",
            passage_ids,
        )
        found |= {r["id"] for r in rows}
    if vector:
        rows = await conn.fetch(
            f"""select id from kg_node where kind in ('symptom', 'fault') and embedding is not null
                  and (embedding <=> $1::vector) < {NEAR}
                order by embedding <=> $1::vector limit 4""",
            vector,
        )
        found |= {r["id"] for r in rows}
    return found


def _props(value: Any) -> dict[str, Any]:
    # asyncpg hands jsonb over as text.
    return value if isinstance(value, dict) else json.loads(value or "{}")


async def explore(
    conn: asyncpg.Connection,
    question: str,
    vector: str | None,
    passage_ids: list[int] | None = None,
    brief: bool = False,
) -> dict[str, Any]:
    """Facts linked to the question, two steps out, and the passages that state them. Brief: a
    few facts of the kinds that answer a driver, from the starting points only, no passages."""
    entry = await starts(conn, question, vector, passage_ids or [])
    if not entry:
        return {"found": False, "facts": [], "passages": []}
    seen, frontier = set(entry), set(entry)
    links: dict[tuple[int, str, int], dict[str, Any]] = {}
    for step in range(2):
        rows = await conn.fetch(
            """select e.src, e.rel, e.dst, e.chunk_id, e.quote,
                      s.kind as s_kind, s.name as s_name, s.props as s_props,
                      d.kind as d_kind, d.name as d_name, d.props as d_props
               from kg_edge e join kg_node s on s.id = e.src join kg_node d on d.id = e.dst
               where (e.src = any($1) or e.dst = any($1)) and e.chunk_id is not null""",
            list(frontier),
        )
        nxt: set[int] = set()
        for r in rows:
            there, way = (r["dst"], "out") if r["src"] in frontier else (r["src"], "in")
            kind = r["s_kind"] if way == "out" else r["d_kind"]
            if (r["rel"], way) not in FOLLOW.get(kind, []):
                continue
            link = links.setdefault((r["src"], r["rel"], r["dst"]), {"row": r, "chunks": set(), "step": step})
            link["chunks"].add(r["chunk_id"])
            if there not in seen:
                nxt.add(there)
        seen |= nxt
        frontier = nxt
        if not frontier:
            break
    if not links:
        return {"found": False, "facts": [], "passages": []}

    # How close each node in the facts is to the question, in meaning.
    near: dict[int, float] = {}
    if vector:
        ids = list({n for key in links for n in (key[0], key[2])})
        rows = await conn.fetch(
            "select id, 1 - (embedding <=> $1::vector) as near from kg_node where id = any($2) and embedding is not null",
            vector,
            ids,
        )
        near = {r["id"]: r["near"] for r in rows}

    def score(link: dict[str, Any]) -> float:
        src, rel, dst = link["row"]["src"], link["row"]["rel"], link["row"]["dst"]
        closeness = max(near.get(src, 0.5), near.get(dst, 0.5))
        started_here = 1.0 if (src in entry or dst in entry) else 0.8
        return WORTH[rel] * closeness * started_here * (1 + len(link["chunks"])) ** 0.5

    pool = links.values()
    if brief:
        pool = [
            link
            for link in pool
            if link["row"]["rel"] in BRIEF_LINKS and (link["row"]["src"] in entry or link["row"]["dst"] in entry)
        ]
    ranked = sorted(pool, key=score, reverse=True)[: BRIEF_FACTS if brief else FACTS]
    if not ranked:
        return {"found": False, "facts": [], "passages": []}
    facts, chunk_ids = [], []
    for link in ranked:
        r = link["row"]
        extra = []
        for props in (_props(r["s_props"]), _props(r["d_props"])):
            if props.get("skill"):
                extra.append(f"garage skill: {props['skill']}")
            if props.get("area") and props["area"] != "other":
                extra.append(f"on the car: {props['area']}")
        fact = SAYS[r["rel"]].format(src=r["s_name"], dst=r["d_name"])
        facts.append(
            {
                "fact": fact + (f" ({'; '.join(dict.fromkeys(extra))})" if extra else ""),
                "sources": len(link["chunks"]),
                "quote": r["quote"],
            }
        )
        for c in sorted(link["chunks"]):
            if c not in chunk_ids and c not in (passage_ids or []):
                chunk_ids.append(c)
                break
    if brief:
        chunk_ids = []
    passages = await conn.fetch(
        "select id, title, heading, content, source_url, license from knowledge_chunk where id = any($1)",
        chunk_ids[:PASSAGES],
    )
    by_id = {p["id"]: p for p in passages}
    return {
        "found": True,
        "facts": facts,
        "passages": [
            {
                "from": by_id[c]["title"] + (f" — {by_id[c]['heading']}" if by_id[c]["heading"] else ""),
                "text": by_id[c]["content"],
                "source": by_id[c]["source_url"],
                "license": by_id[c]["license"],
            }
            for c in chunk_ids[:PASSAGES]
            if c in by_id
        ],
    }


# For his first answer: the symptom the question describes, only when one is this close in
# meaning (hissing and ticking have no node of their own and come out further). Others this
# much closer than the next count as the same symptom ("white exhaust smoke", "... vapour").
SYMPTOM_NEAR = 0.46
SAME_SYMPTOM = 0.015
CAUSES = 4


async def causes(conn: asyncpg.Connection, vector: str | None, passage_ids: list[int]) -> dict[str, Any]:
    """The symptom the question describes and its possible causes, each with how it's fixed and
    what it leads to. A cause counts if a passage the search found states it or two passages do;
    one stray passage gives vague ones ("engine fault"). Nothing if no symptom is close enough:
    facts about the wrong symptom misled him more than no facts."""
    none: dict[str, Any] = {"found": False, "facts": [], "passages": []}
    if not vector:
        return none
    near = await conn.fetch(
        """select id, name, embedding <=> $1::vector as d from kg_node
           where kind = 'symptom' and embedding is not null order by embedding <=> $1::vector limit 4""",
        vector,
    )
    if not near or near[0]["d"] > SYMPTOM_NEAR:
        return none
    symptoms = [r for r in near if r["d"] <= min(near[0]["d"] + SAME_SYMPTOM, SYMPTOM_NEAR)]
    rows = await conn.fetch(
        """select f.id, f.name, count(distinct e.chunk_id) as sources, bool_or(e.chunk_id = any($2)) as found
           from kg_edge e join kg_node f on f.id = e.dst
           where e.rel = 'points_to' and e.src = any($1) and f.kind = 'fault' and e.chunk_id is not null
           group by f.id, f.name
           having bool_or(e.chunk_id = any($2)) or count(distinct e.chunk_id) >= 2
           order by count(distinct e.chunk_id) desc, f.name limit $3""",
        [r["id"] for r in symptoms],
        passage_ids,
        CAUSES,
    )
    if not rows:
        return none
    links = await conn.fetch(
        """select e.src, e.rel, d.name, count(distinct e.chunk_id) as sources
           from kg_edge e join kg_node d on d.id = e.dst
           where e.src = any($1) and e.rel in ('fixed_by', 'leads_to') and e.chunk_id is not null
           group by e.src, e.rel, d.name order by count(distinct e.chunk_id) desc, d.name""",
        [r["id"] for r in rows],
    )
    facts = []
    for r in rows:
        fixes = [link["name"] for link in links if link["src"] == r["id"] and link["rel"] == "fixed_by"][:2]
        leads = [link["name"] for link in links if link["src"] == r["id"] and link["rel"] == "leads_to"][:1]
        said = [f"fixed by: {' or '.join(fixes)}"] if fixes else []
        said += [f"left alone, leads to: {leads[0]}"] if leads else []
        facts.append({"fact": r["name"] + (f" ({'; '.join(said)})" if said else ""), "sources": r["sources"]})
    return {"found": True, "symptom": symptoms[0]["name"], "facts": facts, "passages": []}


async def shared_engines(
    conn: asyncpg.Connection, make: str | None, model: str, year: int | None
) -> list[dict[str, Any]]:
    """The other cars built with the same engines as theirs (car -> generation -> engine ->
    other cars), from the car tables. In Uganda that's which engine parts fit: a 1NZ-FE part
    from a Vitz fits a Premio's 1NZ-FE. Their generation if the year is known, else the model's."""
    rows = await conn.fetch(
        """with mine as (
             select g.id from kg_node g
             where g.kind = 'generation' and g.props->>'model' ilike $1
               and ($2::text is null or g.props->>'make' ilike $2)
               and ($3::int is null or $3 between (g.props->>'year_from')::int
                                          and coalesce((g.props->>'year_to')::int, 9999)))
           select en.name as engine, en.props->>'size' as size,
                  array_agg(distinct (o.props->>'make') || ' ' || (o.props->>'model')) as cars
           from kg_edge e1
           join kg_node en on en.id = e1.dst
           join kg_edge e2 on e2.dst = en.id and e2.rel = 'uses_engine'
           join kg_node o on o.id = e2.src
           where e1.rel = 'uses_engine' and e1.src in (select id from mine)
             and o.props->>'model' not ilike $1
           group by en.name, en.props->>'size'
           order by en.name""",
        model.strip(),
        make.strip() if make else None,
        year,
    )
    # The cars most sold here first: those are where the parts are.
    counts = {
        r["car"]: r["n"]
        for r in await conn.fetch("select make || ' ' || model as car, count(*) as n from listing group by 1")
    }
    return [
        {
            "engine": r["engine"],
            "size": r["size"],
            "also_in": sorted(r["cars"], key=lambda car: (-counts.get(car, 0), car))[:10],
        }
        for r in rows
        if r["cars"]
    ]
