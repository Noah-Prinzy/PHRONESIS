"""Searching the reference articles: by meaning (EmbeddingGemma vectors) and by words
(Postgres full-text) together, merged, and optionally re-read by a small reranker."""

import time
from typing import Any

import asyncpg

from phronesis.config import settings
from phronesis.knowledge.embeddings import EmbeddingError, embed, model_id, to_sql
from phronesis.knowledge.graph import retrieve as graph
from phronesis.knowledge.reranker import RerankError, rerank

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


async def question_vector(query: str) -> str | None:
    """The question as a vector, or None if the embedder can't run (words only, then)."""
    try:
        return to_sql((await embed([query], is_query=True))[0])
    except EmbeddingError as err:
        print(f"search: words only, {err}")
        return None


async def lookup(
    pool: asyncpg.Pool,
    query: str,
    kind: str | None = None,
    limit: int = 4,
    timing: dict[str, float] | None = None,
    graph_facts: bool | None = None,
    brief: bool = False,
) -> dict[str, Any]:
    """What he looks up for a question: the best passages, and (graph on) the facts linked to
    it in his knowledge graph with the passages behind them. The question is embedded once; the
    graph walk starts from what the passages found. Brief (before his first answer): instead,
    the symptom asked about and its possible causes, each with its fix."""
    started = time.perf_counter()
    vector = await question_vector(query.strip()) if query.strip() else None
    if timing is not None:
        timing["embed"] = round(time.perf_counter() - started, 2)

    walked = time.perf_counter()
    facts: dict[str, Any] = {"found": False, "facts": [], "passages": []}
    async with pool.acquire() as conn:
        found = await search_knowledge(conn, query, kind, limit, None, vector)
        ids = [p.pop("id") for p in found.get("passages", [])]
        use_graph = settings.graph_enabled if graph_facts is None else graph_facts
        if use_graph and kind not in ("model", "manufacturing"):
            try:
                if brief:
                    facts = await graph.causes(conn, vector, ids)
                else:
                    facts = await graph.explore(conn, query, vector, ids)
            except Exception as err:  # noqa: BLE001 - the graph is extra; search stands without it
                print(f"search: graph skipped, {err}")
    if timing is not None:
        timing["database"] = round(time.perf_counter() - walked, 2)
    if facts["found"]:
        have = {p["from"] for p in found.get("passages", [])}
        extra = [p for p in facts["passages"] if p["from"] not in have][:2]
        found = {
            **found,
            "found": True,
            "passages": [*found.get("passages", []), *extra],
            "linked_facts": [
                f["fact"] if brief else f"{f['fact']} ({f['sources']} source{'s' if f['sources'] > 1 else ''})"
                for f in facts["facts"]
            ],
        }
        if facts.get("symptom"):
            found["symptom"] = facts["symptom"]
    return found


async def search_knowledge(
    conn: asyncpg.Connection,
    query: str,
    kind: str | None = None,
    limit: int = 4,
    timing: dict[str, float] | None = None,
    vector: str | None = None,
) -> dict[str, Any]:
    """Passages from the reference articles that answer `query`, found by meaning (vectors)
    and by words (full-text) together. Words alone still work if the embedder is down.
    `vector`: the question's, if it's already been embedded."""
    query = query.strip()
    if not query:
        return {"found": False, "note": "No question to look up."}
    started = time.perf_counter()
    if vector is None:
        vector = await question_vector(query)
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
           select c.id, c.title, c.heading, c.content, c.source_url, c.license, f.score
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
    if timing is not None:
        timing.update(
            embed=round(embedded - started, 2),
            database=round(searched - embedded, 2),
            rerank=round(done - searched, 2),
        )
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
                "id": r["id"],
                "from": r["title"] + (f" — {r['heading']}" if r["heading"] else ""),
                "text": r["content"],
                "source": r["source_url"],
                "license": r["license"],
            }
            for r in rows
        ],
    }
