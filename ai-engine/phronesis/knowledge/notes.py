"""Loading our own notes (ai-engine/data/knowledge/*.md) into knowledge_doc, beside the
Wikipedia articles. Run it, then the indexer:

    python -m uv run python -m phronesis.knowledge.notes
    python -m uv run python -m phronesis.knowledge.index

A note starts at a line "# Title"; everything up to the next one is its text. Comments
(<!-- -->) are dropped. Editing a note and running both again re-embeds only that note.
"""

import asyncio
import hashlib
import re
from pathlib import Path

from phronesis.db import pool

FOLDER = Path(__file__).parents[2] / "data" / "knowledge"
SOURCE = "phronesis"
LICENSE = "Phronesis notes (written by Claude; not yet reviewed by a mechanic)"
KINDS = {"diagnosis.md": "diagnosis"}


def parse(text: str) -> list[tuple[str, str]]:
    """(title, body) for every "# Title" note in a file."""
    text = re.sub(r"<!--.*?-->", "", text, flags=re.DOTALL)
    parts = re.split(r"^# (.+)$", text, flags=re.MULTILINE)
    return [(parts[i].strip(), parts[i + 1].strip()) for i in range(1, len(parts) - 1, 2)]


async def main() -> None:
    p = await pool()
    notes = [
        (KINDS[f.name], t, b)
        for f in sorted(FOLDER.glob("*.md"))
        if f.name in KINDS
        for t, b in parse(f.read_text(encoding="utf-8"))
    ]
    # Notes missing from the file are deleted below, with their passages and graph links, so
    # finding none at all means the folder is wrong, not that every note was removed.
    if not notes:
        raise SystemExit(f"No notes found in {FOLDER}; nothing loaded or deleted.")
    async with p.acquire() as conn:
        for kind, title, body in notes:
            digest = hashlib.md5(body.encode("utf-8")).hexdigest()
            await conn.execute(
                """insert into knowledge_doc (source, title, kind, content, source_url, license, fetched_at, content_hash)
                   values ($1, $2, $3, $4, null, $5, now(), $6)
                   on conflict (source, title) do update
                   set kind = $3, content = $4, license = $5, content_hash = $6, fetched_at = now()
                   where knowledge_doc.content_hash <> $6""",
                SOURCE,
                title,
                kind,
                body,
                LICENSE,
                digest,
            )
        titles = [t for _, t, _ in notes]
        for table in ("knowledge_chunk", "knowledge_doc"):  # notes deleted from the file go too
            await conn.execute(
                f"delete from {table} where source = $1 and not (title = any($2::text[]))",
                SOURCE,
                titles,
            )
    print(f"{len(notes)} notes loaded")


if __name__ == "__main__":
    asyncio.run(main())
