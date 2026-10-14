"""Reading the passages for the graph: a language model lists the parts, symptoms, faults
and repairs a passage states, and the links between them, in a fixed shape. Each link keeps
its passage and the words that support it, and nothing the passage doesn't say is kept:
links whose two ends or whose kind don't fit the graph's rules (store.LINKS) are dropped.

One thing must be one node, but the same symptom gets worded many ways ("AC blows warm air",
"warm air from the AC"), and closeness in meaning can't tell those apart from different things
("low refrigerant", "refrigerant leak"). So the model is shown the names already in the graph
nearest the passage, and told to reuse one exactly when it means the same thing.
"""

import asyncio
import json
import logging
import re
import time
from typing import Any

import asyncpg
import httpx

from phronesis.config import settings
from phronesis.knowledge.embeddings import document, embed, model_id, to_sql
from phronesis.knowledge.graph import store
from phronesis.tools import AREAS, SKILLS

log = logging.getLogger("phronesis.graph")
URL = "https://api.mistral.ai/v1/chat/completions"

PROMPT = f"""You build a knowledge graph about cars for a car assistant in Uganda. From the \
passage below, list what it states about car systems, parts, symptoms, faults and repairs, and \
how they link. Only what the passage itself states; nothing from general knowledge.

Things ("entities"), each with a kind:
- system: a group of parts that do one job (braking system, cooling system, ignition system).
- part: a physical component (brake pad, CV joint, alternator, spark plug, radiator hose).
- symptom: something a driver notices (grinding noise when braking, car pulls to one side, \
white exhaust smoke, engine overheats, battery warning light on).
- fault: what is actually wrong (worn brake pads, failing alternator, blown head gasket, low \
coolant, torn CV boot).
- repair: what fixes it (replace brake pads, bleed the brakes, replace the timing belt).

Name things the way a mechanic would say them to a driver: short (2 to 6 words), lower case, \
singular, generic (no car makes or models). Every name must make sense on its own, without the \
passage: name the part or system it's about ("automatic gearbox slips", not "slips"; "burnt \
gearbox clutches", not "burnt clutches"). One name per thing; put other names it goes by in \
"aliases". When a thing is one of the names already in the graph (given with the passage), use \
that name exactly.
For each part give "area", where it is on the car, one of: {", ".join(AREAS)}.
For each repair give "skill", the kind of garage work it is, one of: {", ".join(SKILLS)}.

Links ("relations"), each "from" and "to" naming entities you listed, with "rel" one of:
- points_to: symptom -> fault (the symptom can mean this fault)
- affects: fault -> part or system
- leads_to: fault -> fault (left alone, it causes the other)
- fixed_by: fault -> repair
- works_on: repair -> part
- part_of: part -> system or part
Give each link a "quote": the few words of the passage that state it.

Answer with JSON only:
{{"entities": [{{"kind": "...", "name": "...", "aliases": [], "area": "...", "skill": "..."}}],
 "relations": [{{"from": "...", "rel": "...", "to": "...", "quote": "..."}}]}}
If the passage states nothing of this kind (history, sales figures, a list of trims), answer \
{{"entities": [], "relations": []}}."""

def node_text(kind: str, name: str, aliases: list[str]) -> str:
    """A node as the embedder reads it."""
    also = f"; also called {', '.join(aliases)}" if aliases else ""
    return document(kind, None, f"{name}{also}")


# Our plan's limit for Mistral Small: 100 requests and 100,000 tokens a minute. Stay under.
CONCURRENCY = 4
TOKENS_A_MINUTE = 80_000


class Pace:
    """Keeps the tokens sent in any minute under the limit."""

    def __init__(self, per_minute: int) -> None:
        self.per_minute = per_minute
        self.sent: list[tuple[float, int]] = []
        self.lock = asyncio.Lock()

    async def wait(self, tokens: int) -> None:
        async with self.lock:
            while True:
                now = time.monotonic()
                self.sent = [(t, n) for t, n in self.sent if now - t < 60]
                if sum(n for _, n in self.sent) + tokens <= self.per_minute:
                    self.sent.append((now, tokens))
                    return
                await asyncio.sleep(1)


def _plain(text: str) -> str:
    return " ".join(re.sub(r"[^\w\s]", " ", text.lower()).split())


def clean(raw: dict[str, Any], passage: str = "") -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """The model's answer, with anything that doesn't fit the graph's rules left out, and any
    link whose quote isn't in the passage (the model's own idea, not the source's)."""
    said = _plain(passage)
    entities: dict[str, dict[str, Any]] = {}
    for e in raw.get("entities") or []:
        if not isinstance(e, dict):
            continue
        kind, name = e.get("kind"), str(e.get("name") or "").strip()
        if kind not in ("system", "part", "symptom", "fault", "repair") or not store.key(name):
            continue
        if len(name.split()) > 7:
            continue
        props = {}
        if kind == "part" and e.get("area") in AREAS:
            props["area"] = e["area"]
        if kind == "repair" and e.get("skill") in SKILLS:
            props["skill"] = e["skill"]
        # The reader's own "aliases" aren't kept: it lists related things as other names
        # ("automatic gearbox slips" with "bangs" and "hesitates"). Names are joined only by
        # consolidate.py's stricter judge.
        entities[store.key(name)] = {"kind": kind, "name": name, "aliases": [], "props": props}
    relations = []
    for r in raw.get("relations") or []:
        if not isinstance(r, dict):
            continue
        src, dst = entities.get(store.key(str(r.get("from") or ""))), entities.get(store.key(str(r.get("to") or "")))
        rel = r.get("rel")
        if not src or not dst:
            continue
        # A fault that "causes" a symptom is the same link as the symptom pointing to it.
        if rel == "causes" and src["kind"] == "fault" and dst["kind"] == "symptom":
            src, dst, rel = dst, src, "points_to"
        if (src["kind"], rel, dst["kind"]) not in store.LINKS:
            continue
        quote = str(r.get("quote") or "")[:300]
        if passage and (not _plain(quote) or _plain(quote) not in said):
            continue
        relations.append({"src": src, "rel": rel, "dst": dst, "quote": quote})
    return list(entities.values()), relations


# How many of the graph's existing names to show with each passage.
KNOWN = 40


async def known_names(conn: asyncpg.Connection, chunk_id: int) -> str:
    """The graph's names nearest this passage in meaning, by kind, for the model to reuse."""
    rows = await conn.fetch(
        """select n.kind, n.name from kg_node n, knowledge_chunk c
           where c.id = $1 and n.kind = any($2) and n.embedding is not null
             and n.embedding_model = c.embedding_model
           order by n.embedding <=> c.embedding limit $3""",
        chunk_id,
        ["system", "part", "symptom", "fault", "repair"],
        KNOWN,
    )
    by_kind: dict[str, list[str]] = {}
    for r in rows:
        by_kind.setdefault(r["kind"], []).append(r["name"])
    return "\n".join(f"- {kind}: {'; '.join(names)}" for kind, names in sorted(by_kind.items()))


async def ask(client: httpx.AsyncClient, passage: str, pace: Pace) -> dict[str, Any]:
    body = {
        "model": settings.graph_model,
        "messages": [{"role": "system", "content": PROMPT}, {"role": "user", "content": passage}],
        "response_format": {"type": "json_object"},
        "temperature": 0,
        "max_tokens": 2000,
    }
    for attempt in range(5):
        await pace.wait(len(PROMPT + passage) // 3 + 1000)
        res = await client.post(URL, json=body, headers={"Authorization": f"Bearer {settings.mistral_api_key}"})
        if res.status_code == 429 or res.status_code >= 500:
            await asyncio.sleep(5 * (attempt + 1))
            continue
        res.raise_for_status()
        text = res.json()["choices"][0]["message"]["content"]
        try:
            return json.loads(text)
        except json.JSONDecodeError:
            return {}
    raise RuntimeError("Mistral kept refusing (rate limit or outage)")


async def one(pool: asyncpg.Pool, client: httpx.AsyncClient, chunk: asyncpg.Record, pace: Pace) -> tuple[int, int]:
    passage = f"{chunk['title']}" + (f" — {chunk['heading']}" if chunk["heading"] else "") + f"\n\n{chunk['content']}"
    async with pool.acquire() as conn:
        known = await known_names(conn, chunk["id"])
    if known:
        passage += f"\n\nNames already in the graph (reuse one exactly if it's the same thing):\n{known}"
    entities, relations = clean(await ask(client, passage, pace), chunk["content"])
    # Always in the same order, so two passages adding the same names can't deadlock.
    entities.sort(key=lambda e: (e["kind"], store.key(e["name"])))
    for attempt in range(3):
        try:
            ids, edges = await _save(pool, chunk["id"], entities, relations)
            break
        except asyncpg.exceptions.DeadlockDetectedError:
            if attempt == 2:
                raise
            await asyncio.sleep(0.5 * (attempt + 1))
    # New nodes get vectors at once, so the next passages see them among the known names.
    async with pool.acquire() as conn:
        new = await conn.fetch(
            "select id, kind, name, aliases from kg_node where id = any($1) and embedding is null",
            list(ids.values()),
        )
        if new:
            vectors = await embed([node_text(r["kind"], r["name"], list(r["aliases"])) for r in new])
            await conn.executemany(
                "update kg_node set embedding = $2::vector, embedding_model = $3 where id = $1",
                [(r["id"], to_sql(v), model_id()) for r, v in zip(new, vectors, strict=True)],
            )
    return len(ids), edges


async def _save(
    pool: asyncpg.Pool, chunk_id: int, entities: list[dict[str, Any]], relations: list[dict[str, Any]]
) -> tuple[dict[str, int], int]:
    source = f"extracted:{settings.graph_model}"
    async with pool.acquire() as conn, conn.transaction():
        ids: dict[str, int] = {}
        for e in entities:
            node_id = await store.node(conn, e["kind"], e["name"], e["aliases"], e["props"])
            if node_id:
                ids[store.key(e["name"])] = node_id
        edges = 0
        for r in relations:
            src, dst = ids.get(store.key(r["src"]["name"])), ids.get(store.key(r["dst"]["name"]))
            if src and dst:
                edges += await store.edge(conn, src, r["rel"], dst, source, chunk_id, r["quote"])
        await conn.execute(
            """insert into kg_extraction (chunk_id, model, nodes, edges) values ($1, $2, $3, $4)
               on conflict (chunk_id) do update set model = excluded.model, nodes = excluded.nodes,
                 edges = excluded.edges, extracted_at = now()""",
            chunk_id,
            settings.graph_model,
            len(ids),
            edges,
        )
    return ids, edges


async def run(pool: asyncpg.Pool, kinds: list[str], limit: int | None = None) -> dict[str, int]:
    """Read every passage of these kinds not yet read by the current model."""
    if not settings.mistral_api_key:
        raise RuntimeError("Reading passages for the graph needs MISTRAL_API_KEY")
    chunks = await pool.fetch(
        """select c.id, c.title, c.heading, c.content from knowledge_chunk c
           left join kg_extraction x on x.chunk_id = c.id and x.model = $2
           where c.kind = any($1) and x.chunk_id is null
           order by c.kind, c.title, c.position""",
        kinds,
        settings.graph_model,
    )
    chunks = chunks[:limit] if limit else chunks
    total = {"passages": 0, "nodes": 0, "edges": 0, "failed": 0}
    pace, gate = Pace(TOKENS_A_MINUTE), asyncio.Semaphore(CONCURRENCY)
    started = time.monotonic()
    print(f"graph: reading {len(chunks)} passages with {settings.graph_model}")

    async with httpx.AsyncClient(timeout=httpx.Timeout(90, connect=10)) as client:

        async def guarded(chunk: asyncpg.Record) -> None:
            async with gate:
                try:
                    nodes, edges = await one(pool, client, chunk, pace)
                except Exception as err:  # noqa: BLE001 - one bad passage mustn't stop the rest
                    total["failed"] += 1
                    print(f"graph: passage {chunk['id']} ({chunk['title']}) failed: {err}")
                    return
                total["passages"] += 1
                total["nodes"] += nodes
                total["edges"] += edges
                if total["passages"] % 50 == 0:
                    rate = total["passages"] / max(time.monotonic() - started, 1) * 60
                    print(f"graph: {total['passages']}/{len(chunks)} read, {rate:.0f} a minute")

        await asyncio.gather(*(guarded(c) for c in chunks))
    return total
