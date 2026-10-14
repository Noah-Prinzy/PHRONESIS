"""Build or update his knowledge graph. Each step only does what's new, so it can be run
again after every data run:

    python -m uv run python -m phronesis.knowledge.graph.build              # everything
    python -m uv run python -m phronesis.knowledge.graph.build --limit 20   # try 20 passages
    python -m uv run python -m phronesis.knowledge.graph.build --kinds part,diagnosis

1. tables:  makes, models, generations, engines and garage skills, from the car tables
2. extract: passages read by a language model for parts, symptoms, faults and repairs
            (only passages not yet read by the current model; MISTRAL_API_KEY)
3. embed:   nodes given vectors, so a question finds them by meaning
4. merge:   nodes of one kind that mean the same ("worn brake pad", "worn brake pads") joined
"""

import argparse
import asyncio

import asyncpg

from phronesis.config import settings
from phronesis.knowledge.embeddings import embed, model_id, to_sql
from phronesis.knowledge.graph import extract, tables
from phronesis.knowledge.graph.extract import node_text

# Passages worth reading: how parts work and fail, and the diagnosis notes. Model histories
# and manufacturing say little about faults.
KINDS = ["diagnosis", "part"]
# Two nodes of one kind closer than this (cosine distance) are one thing named twice.
SAME = 0.04
MERGEABLE = ("system", "part", "symptom", "fault", "repair")


async def embed_nodes(pool: asyncpg.Pool) -> int:
    rows = await pool.fetch(
        "select id, kind, name, aliases from kg_node where embedding is null or embedding_model <> $1",
        model_id(),
    )
    for start in range(0, len(rows), 64):
        batch = rows[start : start + 64]
        vectors = await embed([node_text(r["kind"], r["name"], list(r["aliases"])) for r in batch])
        await pool.executemany(
            "update kg_node set embedding = $2::vector, embedding_model = $3 where id = $1",
            [(r["id"], to_sql(v), model_id()) for r, v in zip(batch, vectors, strict=True)],
        )
    return len(rows)


async def merge(pool: asyncpg.Pool) -> int:
    """Join nodes that mean the same: the one with more links keeps its name and takes the
    other's links and names."""
    pairs = await pool.fetch(
        f"""select a.id as a, b.id as b, a.name as a_name, b.name as b_name
            from kg_node a join kg_node b
              on a.kind = b.kind and a.id < b.id and a.embedding_model = b.embedding_model
            where a.kind = any($1) and (a.embedding <=> b.embedding) < {SAME}
            order by a.embedding <=> b.embedding""",
        list(MERGEABLE),
    )
    gone: set[int] = set()
    merged = 0
    async with pool.acquire() as conn:
        for p in pairs:
            if p["a"] in gone or p["b"] in gone:
                continue
            links = await conn.fetch(
                "select n, count(*) from (select src n from kg_edge union all select dst from kg_edge) e "
                "where n = any($1) group by n",
                [p["a"], p["b"]],
            )
            count = {r["n"]: r["count"] for r in links}
            keep, drop = (p["a"], p["b"]) if count.get(p["a"], 0) >= count.get(p["b"], 0) else (p["b"], p["a"])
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
            gone.add(drop)
            merged += 1
    return merged


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--kinds", default=",".join(KINDS), help="passage kinds to read")
    parser.add_argument("--limit", type=int, help="read at most this many passages")
    parser.add_argument("--skip-extract", action="store_true", help="don't read passages")
    args = parser.parse_args()

    pool = await asyncpg.create_pool(settings.database_url, min_size=1, max_size=extract.CONCURRENCY + 2)
    async with pool.acquire() as conn:
        print("tables:", await tables.build(conn))
    if not args.skip_extract:
        print("extract:", await extract.run(pool, args.kinds.split(","), args.limit))
    print("embedded nodes:", await embed_nodes(pool))
    print("merged nodes:", await merge(pool))
    stats = await pool.fetch("select kind, count(*) from kg_node group by 1 order by 2 desc")
    links = await pool.fetch("select rel, count(*) from kg_edge group by 1 order by 2 desc")
    print("nodes:", ", ".join(f"{r['kind']} {r['count']}" for r in stats))
    print("links:", ", ".join(f"{r['rel']} {r['count']}" for r in links))
    await pool.close()


if __name__ == "__main__":
    asyncio.run(main())
