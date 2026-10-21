"""Build or update his knowledge graph. Each step only does what's new, so it can be run
again after every data run:

    python -m uv run python -m phronesis.knowledge.graph.build              # everything
    python -m uv run python -m phronesis.knowledge.graph.build --limit 20   # try 20 passages
    python -m uv run python -m phronesis.knowledge.graph.build --kinds part,diagnosis
    python -m uv run python -m phronesis.knowledge.graph.build --skip-extract --consolidate --join-kinds part

1. tables:  makes, models, generations, engines and garage skills, from the car tables
2. extract: passages read by a language model for parts, symptoms, faults and repairs
            (only passages not yet read by the current model; MISTRAL_API_KEY)
3. embed:   nodes given vectors, so a question finds them by meaning
4. consolidate: clusters of close names judged by a language model; names that mean exactly
            the same ("whine from gearbox", "gearbox whines") become one node (--consolidate).
            Closeness in meaning alone isn't trusted to merge: "headlamp aim too high" and
            "... too low" are close.
"""

import argparse
import asyncio

import asyncpg

from phronesis.config import settings
from phronesis.knowledge.embeddings import embed, model_id, to_sql
from phronesis.knowledge.graph import consolidate, extract, tables
from phronesis.knowledge.graph.extract import node_text

# Passages worth reading: how parts work and fail, and the diagnosis notes. Model histories
# and manufacturing say little about faults.
KINDS = ["diagnosis", "part"]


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


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--kinds", default=",".join(KINDS), help="passage kinds to read")
    parser.add_argument("--limit", type=int, help="read at most this many passages")
    parser.add_argument("--skip-extract", action="store_true", help="don't read passages")
    parser.add_argument("--skip-tables", action="store_true", help="don't rebuild from the car tables")
    parser.add_argument("--consolidate", action="store_true", help="also join same-meaning names (model)")
    parser.add_argument("--join-kinds", default=",".join(consolidate.KINDS), help="node kinds to consolidate")
    args = parser.parse_args()

    pool = await asyncpg.create_pool(settings.database_url, min_size=1, max_size=extract.CONCURRENCY + 2)
    # Thousands of small writes: quick locally, about 12 minutes on Neon, and only the car
    # tables change it.
    if not args.skip_tables:
        async with pool.acquire() as conn:
            print("tables:", await tables.build(conn))
    if not args.skip_extract:
        print("extract:", await extract.run(pool, args.kinds.split(","), args.limit))
    print("embedded nodes:", await embed_nodes(pool))
    if args.consolidate:
        print("consolidated:", await consolidate.run(pool, tuple(args.join_kinds.split(","))))
    stats = await pool.fetch("select kind, count(*) from kg_node group by 1 order by 2 desc")
    links = await pool.fetch("select rel, count(*) from kg_edge group by 1 order by 2 desc")
    print("nodes:", ", ".join(f"{r['kind']} {r['count']}" for r in stats))
    print("links:", ", ".join(f"{r['rel']} {r['count']}" for r in links))
    await pool.close()


if __name__ == "__main__":
    asyncio.run(main())
