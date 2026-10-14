"""Adding to the graph. A node is one thing of one kind ("part: brake pad"); its key is the
name normalised, so the same thing named twice ("Brake pads", "brake pad") is one node, and
what different passages say about it all hangs off the same place."""

import json
import re
from typing import Any

import asyncpg

KINDS = ("make", "model", "generation", "engine", "system", "part", "symptom", "fault", "repair", "skill")
# Which links may join which kinds of node: (from, link, to).
LINKS = {
    ("make", "has_model", "model"),
    ("model", "has_generation", "generation"),
    ("generation", "uses_engine", "engine"),
    ("part", "part_of", "system"),
    ("part", "part_of", "part"),
    ("symptom", "points_to", "fault"),
    ("fault", "affects", "part"),
    ("fault", "affects", "system"),
    ("fault", "leads_to", "fault"),
    ("fault", "fixed_by", "repair"),
    ("repair", "works_on", "part"),
    ("repair", "needs", "skill"),
}
# Plural endings that aren't plurals: "glass", "exhaust gas", "chassis", "bus".
NOT_PLURAL = ("ss", "us", "is", "as")


def key(name: str) -> str:
    """A name as the node's key: lower case, plain spaces, the last word singular."""
    words = re.sub(r"[^\w\s/+-]", " ", name.lower()).split()
    if not words:
        return ""
    last = words[-1]
    if len(last) > 3 and last.endswith("s") and not last.endswith(NOT_PLURAL):
        last = last[:-3] + "y" if last.endswith("ies") else last[:-1]
    return " ".join([*words[:-1], last])


async def node(
    conn: asyncpg.Connection,
    kind: str,
    name: str,
    aliases: list[str] | tuple[str, ...] = (),
    props: dict[str, Any] | None = None,
) -> int | None:
    """The node's id, made if it's new; aliases and props are added to what's there."""
    k = key(name)
    if kind not in KINDS or not k:
        return None
    others = sorted({a.strip() for a in aliases if a and key(a) != k})
    return await conn.fetchval(
        """insert into kg_node (kind, name, key, aliases, props) values ($1, $2, $3, $4, $5::jsonb)
           on conflict (kind, key) do update set
             aliases = array(select distinct unnest(kg_node.aliases || excluded.aliases)),
             props = kg_node.props || excluded.props
           returning id""",
        kind,
        name.strip(),
        k,
        others,
        json.dumps(props or {}),
    )


async def edge(
    conn: asyncpg.Connection,
    src: int,
    rel: str,
    dst: int,
    source: str,
    chunk_id: int | None = None,
    quote: str | None = None,
) -> bool:
    """Link two nodes; False if that exact link (from the same passage) was already there."""
    if src == dst:
        return False
    done = await conn.fetchval(
        """insert into kg_edge (src, rel, dst, chunk_id, source, quote) values ($1, $2, $3, $4, $5, $6)
           on conflict do nothing returning id""",
        src,
        rel,
        dst,
        chunk_id,
        source,
        (quote or "")[:300] or None,
    )
    return done is not None
