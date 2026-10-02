"""Cutting the articles in knowledge_doc into passages and embedding them, so he can search
them by meaning. Only what changed is done again: a document whose hash moved, or whose
passages were embedded by another model.

    python -m uv run python -m phronesis.knowledge_index            # what's new or changed
    python -m uv run python -m phronesis.knowledge_index --rebuild  # everything again
"""

import asyncio
import sys

import asyncpg

from phronesis.chunking import chunk
from phronesis.db import pool
from phronesis.embeddings import EmbeddingError, embed, model_id, to_sql


async def stale_docs(conn: asyncpg.Connection, rebuild: bool) -> list[asyncpg.Record]:
    return await conn.fetch(
        """select d.source, d.title, d.kind, d.content, d.content_hash, d.source_url, d.license
           from knowledge_doc d
           where $1 or not exists (
                   select 1 from knowledge_chunk c
                   where c.source = d.source and c.title = d.title)
              or exists (
                   select 1 from knowledge_chunk c
                   where c.source = d.source and c.title = d.title
                     and (c.content_hash <> d.content_hash or c.embedding_model <> $2))
           order by d.kind, d.title""",
        rebuild,
        model_id(),
    )


async def index_doc(conn: asyncpg.Connection, doc: asyncpg.Record) -> int:
    """Cut one document, embed its passages, and replace what was stored for it."""
    passages = chunk(doc["title"], doc["content"])
    if not passages:
        await conn.execute(
            "delete from knowledge_chunk where source = $1 and title = $2", doc["source"], doc["title"]
        )
        return 0
    # The title goes in front of every passage, so "Overview" still says whose.
    texts = [f"{doc['title']} — {h}\n{body}" if h else f"{doc['title']}\n{body}" for h, body in passages]
    vectors = await embed(texts, "RETRIEVAL_DOCUMENT")
    async with conn.transaction():
        await conn.execute(
            "delete from knowledge_chunk where source = $1 and title = $2", doc["source"], doc["title"]
        )
        await conn.executemany(
            """insert into knowledge_chunk
                 (source, title, kind, position, heading, content, content_hash,
                  embedding_model, embedding, source_url, license)
               values ($1, $2, $3, $4, $5, $6, $7, $8, $9::vector, $10, $11)""",
            [
                (
                    doc["source"],
                    doc["title"],
                    doc["kind"],
                    i,
                    heading,
                    body,
                    doc["content_hash"],
                    model_id(),
                    to_sql(vector),
                    doc["source_url"],
                    doc["license"],
                )
                for i, ((heading, body), vector) in enumerate(zip(passages, vectors, strict=True))
            ],
        )
    return len(passages)


async def main(rebuild: bool) -> None:
    p = await pool()
    async with p.acquire() as conn:
        docs = await stale_docs(conn, rebuild)
        print(f"{len(docs)} documents to index with {model_id()}")
        total = 0
        for n, doc in enumerate(docs, 1):
            try:
                made = await index_doc(conn, doc)
            except EmbeddingError as err:
                # What's done is kept, and a later run carries on.
                print(f"stopped at {doc['title']}: {str(err)[:160]}")
                print("Run it again once that is fixed; finished documents are kept.")
                return
            total += made
            print(f"[{n}/{len(docs)}] {doc['kind']:13} {doc['title']}: {made} passages")
        print(f"done: {total} passages")


if __name__ == "__main__":
    asyncio.run(main("--rebuild" in sys.argv))
