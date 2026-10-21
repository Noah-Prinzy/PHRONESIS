"""One thing, one node. The same symptom gets named many ways across passages ("whine from
gearbox", "gearbox whines"), and closeness in meaning can't tell those from different things
named alike ("white exhaust smoke", "blue exhaust smoke"). So nodes close in meaning are put
in small clusters, and a language model groups the names in each that mean exactly the same
thing; each group becomes one node with the others' names as aliases and all their links.
"""

import asyncio
import json
from typing import Any

import asyncpg
import httpx

from phronesis.config import settings
from phronesis.knowledge.graph.extract import URL, Pace

# How close in meaning two nodes must be to be judged at all, per kind (parts are many and
# mostly distinct, so only very close ones).
CLOSE = {"symptom": 0.22, "fault": 0.2, "repair": 0.2, "system": 0.2, "part": 0.14}
CLUSTER = 25

PROMPT = """These are names of car {kind}s in a knowledge graph for a car assistant. Group only \
names that are the same {kind} worded differently, so that any one could replace any other in \
any sentence without changing what it means ("whine from gearbox" and "gearbox whines"; "heavy \
steering" and "steering is heavy"; "ac blows warm air" and "air conditioning blows warm air").

These are always different, never group them:
- different sounds: grinding, squeal, squeak, whine, click, clunk, thud, knock, rattle, hiss
- different behaviours: slips, bangs, hesitates, shifts harshly, will not move, stalls
- different places or parts: knocking from the engine vs knocking over bumps; front vs rear
- different colours or smells: white, blue and black smoke; burnt and sweet smells
- a warning light or gauge vs any other symptom, and one light vs another
- a general name vs a specific one ("vibration" vs "steering wheel shakes"; "brake noise" vs \
"squealing brakes")
When in any doubt, leave them apart: a wrong merge is worse than a missed one.
Answer with JSON only: {{"groups": [["name", "name", ...], ...]}}, groups of two or more names \
copied exactly, and nothing for names that stand alone."""
# A sharper model than the one that reads passages: a wrong merge corrupts every fact through
# that node, and there are only a few dozen clusters to judge.
JUDGE = "mistral-large-2512"
# Mistral Large allows 15 requests a minute on our plan.
JUDGE_GAP = 4.5


async def join(conn: asyncpg.Connection, keep: int, drop: int) -> None:
    """Fold node `drop` into `keep`: its links, names and props move over, then it's deleted."""
    async with conn.transaction():
        for end in ("src", "dst"):
            other = "dst" if end == "src" else "src"
            await conn.execute(
                f"""insert into kg_edge (src, rel, dst, chunk_id, source, quote)
                    select {"$1" if end == "src" else "src"}, rel, {"$1" if end == "dst" else "dst"},
                           chunk_id, source, quote
                    from kg_edge where {end} = $2 and {other} <> $1
                    on conflict do nothing""",
                keep,
                drop,
            )
        await conn.execute(
            """update kg_node k set aliases = array(select distinct unnest(
                 k.aliases || d.aliases || array[d.name])), props = d.props || k.props
               from kg_node d where k.id = $1 and d.id = $2""",
            keep,
            drop,
        )
        await conn.execute("delete from kg_node where id = $1", drop)


async def links(conn: asyncpg.Connection, ids: list[int]) -> dict[int, int]:
    rows = await conn.fetch(
        "select n, count(*) from (select src n from kg_edge union all select dst from kg_edge) e "
        "where n = any($1) group by n",
        ids,
    )
    return {r["n"]: r["count"] for r in rows}


async def clusters(conn: asyncpg.Connection, kind: str) -> list[list[asyncpg.Record]]:
    """Small groups of nodes close in meaning: each node with its near neighbours not yet in one."""
    pairs = await conn.fetch(
        """select a.id as a, b.id as b from kg_node a join kg_node b on a.kind = b.kind and a.id <> b.id
           where a.kind = $1 and (a.embedding <=> b.embedding) < $2
           order by a.id, a.embedding <=> b.embedding""",
        kind,
        CLOSE[kind],
    )
    near: dict[int, list[int]] = {}
    for p in pairs:
        near.setdefault(p["a"], []).append(p["b"])
    names = {r["id"]: r for r in await conn.fetch("select id, name from kg_node where kind = $1", kind)}
    placed: set[int] = set()
    out = []
    # Nodes with the most neighbours first, so a crowd of variants lands in one cluster.
    for node in sorted(near, key=lambda n: -len(near[n])):
        if node in placed:
            continue
        members = [node, *[n for n in near[node] if n not in placed]][:CLUSTER]
        if len(members) > 1:
            placed |= set(members)
            out.append([names[m] for m in members])
    return out


async def judge(client: httpx.AsyncClient, kind: str, members: list[asyncpg.Record], pace: Pace) -> list[list[str]]:
    body = {
        "model": JUDGE,
        "messages": [
            {"role": "system", "content": PROMPT.format(kind=kind)},
            {"role": "user", "content": "\n".join(m["name"] for m in members)},
        ],
        "response_format": {"type": "json_object"},
        "temperature": 0,
        "max_tokens": 1500,
    }
    for attempt in range(5):
        async with pace.lock:
            await asyncio.sleep(JUDGE_GAP)
        res = await client.post(URL, json=body, headers={"Authorization": f"Bearer {settings.mistral_api_key}"})
        if res.status_code == 429 or res.status_code >= 500:
            await asyncio.sleep(15 * (attempt + 1))
            continue
        res.raise_for_status()
        try:
            groups: Any = json.loads(res.json()["choices"][0]["message"]["content"]).get("groups") or []
        except (json.JSONDecodeError, AttributeError):
            return []
        return [[str(n) for n in g] for g in groups if isinstance(g, list) and len(g) > 1]
    raise RuntimeError("Mistral kept refusing (rate limit or outage)")


SAME_PROMPT = """Two names from a car knowledge graph, both {kind}s. Are they exactly the same \
{kind}, so that either could replace the other in any sentence without changing its meaning? \
Answer "no" if one is more general or more specific, if they differ in sound, behaviour, place, \
part, colour, smell, or manual vs automatic, or if one could be true without the other. Answer \
with JSON only: {{"same": true}} or {{"same": false}}."""


async def same(client: httpx.AsyncClient, kind: str, a: str, b: str, pace: Pace) -> bool:
    """A second, strict look at one proposed join: both names alone, yes or no."""
    body = {
        "model": JUDGE,
        "messages": [
            {"role": "system", "content": SAME_PROMPT.format(kind=kind)},
            {"role": "user", "content": f"1. {a}\n2. {b}"},
        ],
        "response_format": {"type": "json_object"},
        "temperature": 0,
        "max_tokens": 20,
    }
    for attempt in range(5):
        async with pace.lock:
            await asyncio.sleep(JUDGE_GAP)
        res = await client.post(URL, json=body, headers={"Authorization": f"Bearer {settings.mistral_api_key}"})
        if res.status_code == 429 or res.status_code >= 500:
            await asyncio.sleep(15 * (attempt + 1))
            continue
        res.raise_for_status()
        try:
            return json.loads(res.json()["choices"][0]["message"]["content"]).get("same") is True
        except (json.JSONDecodeError, AttributeError):
            return False
    raise RuntimeError("Mistral kept refusing (rate limit or outage)")


KINDS = ("symptom", "fault", "repair", "system", "part")


async def run(pool: asyncpg.Pool, kinds: tuple[str, ...] = KINDS) -> dict[str, int]:
    """Judge every cluster of close nodes and fold each group of same-meaning names into one."""
    if not settings.mistral_api_key:
        raise RuntimeError("Consolidating the graph needs MISTRAL_API_KEY")
    merged: dict[str, int] = {}
    pace = Pace(60_000)
    # A fresh connection after each long round of judging: a hosted database (Neon) drops
    # one that sits idle that long.
    async with httpx.AsyncClient(timeout=httpx.Timeout(60, connect=10)) as client:
        for kind in kinds:
            async with pool.acquire() as conn:
                found = await clusters(conn, kind)
            groups_of = await asyncio.gather(*(judge(client, kind, c, pace) for c in found))
            async with pool.acquire() as conn:
                merged[kind] = await join_groups(conn, client, kind, groups_of, pace)
    return merged


async def join_groups(
    conn: asyncpg.Connection, client: httpx.AsyncClient, kind: str, groups_of: list[list[list[str]]], pace: Pace
) -> int:
    """Fold each judged group into one node, each join checked once more on its own."""
    joined = 0
    by_name = {r["name"]: r["id"] for r in await conn.fetch("select id, name from kg_node where kind = $1", kind)}
    names = {v: k for k, v in by_name.items()}
    gone: set[int] = set()
    for groups in groups_of:
        for group in groups:
            ids = [by_name[n] for n in dict.fromkeys(group) if n in by_name and by_name[n] not in gone]
            if len(ids) < 2:
                continue
            count = await links(conn, ids)
            keep = max(ids, key=lambda i: count.get(i, 0))
            for drop in ids:
                if drop == keep:
                    continue
                if not await same(client, kind, names[keep], names[drop], pace):
                    print(f"  {kind}: kept apart: {names[keep]} / {names[drop]}")
                    continue
                print(f"  {kind}: joined: {names[keep]} <= {names[drop]}")
                await join(conn, keep, drop)
                gone.add(drop)
                joined += 1
    return joined
