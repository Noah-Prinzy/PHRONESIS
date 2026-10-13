"""Does search find the right article? For each question in evals/retrieval_cases.json, the
top 5 passages are searched for one of the expected articles.

    python -m uv run python evals/run_retrieval.py            # the database in .env
    python -m uv run python evals/run_retrieval.py --misses   # only list the misses

Needs the database (and the embedding model, which downloads the first time). No chat
model is called, so it costs nothing and takes a minute. Prints hit@1, hit@5 and the mean
reciprocal rank, and writes a report to evals/results/.
"""

import asyncio
import json
import sys
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent))

from phronesis.db import pool
from phronesis.knowledge.embeddings import model_id
from phronesis.knowledge.search import search_knowledge

TOP = 5


async def main(only_misses: bool) -> None:
    cases = json.loads((HERE / "retrieval_cases.json").read_text(encoding="utf-8"))["cases"]
    p = await pool()
    rows, gaps = [], []
    async with p.acquire() as conn:
        for case in cases:
            found = await search_knowledge(conn, case["q"], limit=TOP)
            titles = [x["from"].split(" — ")[0] for x in found.get("passages", [])]
            if case.get("gap"):
                gaps.append((case, titles))
                continue
            rank = next((i + 1 for i, t in enumerate(titles) if t in case["expect"]), None)
            rows.append((case, titles, rank))

    n = len(rows)
    hit1 = sum(1 for _, _, r in rows if r == 1)
    hit5 = sum(1 for _, _, r in rows if r)
    mrr = sum(1 / r for _, _, r in rows if r) / n
    lines = [
        f"Retrieval eval · {datetime.now().astimezone():%Y-%m-%d %H:%M} · {model_id()} · {n} questions",
        f"hit@1 {hit1}/{n} ({hit1 / n:.0%})   hit@{TOP} {hit5}/{n} ({hit5 / n:.0%})   MRR {mrr:.2f}",
        "",
    ]
    for case, titles, rank in rows:
        if only_misses and rank:
            continue
        mark = f"#{rank}" if rank else "MISS"
        lines.append(f"{mark:5} {case['id']:22} {case['q']}")
        if not rank or rank > 1:
            lines.append(f"      wanted {case['expect']}; got {list(dict.fromkeys(titles))}")
    if gaps:
        lines += ["", "Known gaps (no article yet, not scored):"]
        lines += [f"      {c['q']} -> {list(dict.fromkeys(t))[:3]}" for c, t in gaps]

    report = "\n".join(lines)
    print(report)
    out = HERE / "results"
    out.mkdir(exist_ok=True)
    (out / f"retrieval-{datetime.now().astimezone():%Y%m%d-%H%M}.txt").write_text(
        report + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    asyncio.run(main("--misses" in sys.argv))
