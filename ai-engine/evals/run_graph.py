"""Does the knowledge graph give him more to answer from? For each question (the symptom
questions in cases.json, and the chain questions in graph_cases.json), what he's handed is
built twice, with the graph off (passages only) and on (passages plus linked facts and their
passages), and searched for the cause and, for chain questions, the fix.

    python -m uv run python evals/run_graph.py             # what he's handed (no chat model)
    python -m uv run python evals/run_graph.py --answers   # and what he says (calls the model)

It needs the database and the graph built (python -m phronesis.knowledge.graph.build). With
--answers each question is also put to him, graph off and on, and his reply is checked for
the cause and the fix. Writes a report to evals/results/.
"""

import asyncio
import json
import re
import sys
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent))

from phronesis.brain import turn
from phronesis.config import settings
from phronesis.db import pool
from phronesis.knowledge.search import lookup

# What his prompt gets for a symptom question: the best three passages (brain/recall.py).
LIMIT = 3


def context(found: dict) -> str:
    text = " ".join(p["text"] for p in found.get("passages", []))
    return text + " " + " ".join(found.get("linked_facts", []))


def has(patterns: list[str], text: str) -> bool:
    return any(re.search(p, text, re.IGNORECASE) for p in patterns)


async def reply(question: str) -> str:
    said = ""
    async for event in turn.reply([{"role": "user", "content": question}], None):
        said += event.get("delta", "")
    return said.strip()


async def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    answers = [c for c in json.loads((HERE / "cases.json").read_text(encoding="utf-8")) if c.get("expect")]
    chains = json.loads((HERE / "graph_cases.json").read_text(encoding="utf-8"))["cases"]
    cases = [{"id": c["id"], "q": c["ask"], "cause": c["expect"]} for c in answers if "-premio" not in c["id"]]
    cases += chains
    answers_too = "--answers" in sys.argv
    p = await pool()
    rows = []
    for case in cases:
        got = {}
        for on in (False, True):
            settings.graph_enabled = on
            settings.graph_in_prompt = on
            found = await lookup(p, case["q"], limit=LIMIT, brief=True)
            text = context(found)
            got[on] = {
                "cause": has(case["cause"], text),
                "fix": has(case["fix"], text) if case.get("fix") else None,
                "facts": found.get("linked_facts", []),
            }
            if answers_too:
                said = await reply(case["q"])
                got[on] |= {
                    "said": said,
                    "said_cause": has(case["cause"], said),
                    "said_fix": has(case["fix"], said) if case.get("fix") else None,
                }
        rows.append((case, got))
        def mark(v: bool | None) -> str:
            return "—" if v is None else ("✓" if v else "✗")
        line = (
            f"{case['id']:<20} cause {mark(got[False]['cause'])}→{mark(got[True]['cause'])}  "
            f"fix {mark(got[False]['fix'])}→{mark(got[True]['fix'])}  facts {len(got[True]['facts'])}"
        )
        if answers_too:
            line += (
                f"  | he said cause {mark(got[False]['said_cause'])}→{mark(got[True]['said_cause'])}"
                f"  fix {mark(got[False]['said_fix'])}→{mark(got[True]['said_fix'])}"
            )
        print(line)
    settings.graph_enabled, settings.graph_in_prompt = True, False

    def score(on: bool, key: str) -> str:
        vals = [g[on][key] for _, g in rows if g[on][key] is not None]
        return f"{sum(vals)}/{len(vals)}"

    summary = (
        f"cause found: {score(False, 'cause')} without the graph, {score(True, 'cause')} with it · "
        f"fix found: {score(False, 'fix')} without, {score(True, 'fix')} with · "
        f"questions given linked facts: {sum(1 for _, g in rows if g[True]['facts'])}/{len(rows)}"
    )
    if answers_too:
        summary += (
            f"\nhe named the cause: {score(False, 'said_cause')} without, {score(True, 'said_cause')} with · "
            f"he named the fix: {score(False, 'said_fix')} without, {score(True, 'said_fix')} with"
        )
    print("\n" + summary)
    lines = [f"# Graph check, {datetime.now().astimezone():%Y-%m-%d %H:%M}", "", summary, ""]
    for case, got in rows:
        lines += [f"## {case['id']}", f"**Asked:** {case['q']}", ""]
        lines += [f"- {f}" for f in got[True]["facts"]] or ["- (no linked facts)"]
        if answers_too:
            lines += ["", f"**Without the graph he said:** {got[False]['said']}", f"**With it:** {got[True]['said']}"]
        lines.append("")
    out = HERE / "results"
    out.mkdir(exist_ok=True)
    name = f"graph-{datetime.now().astimezone():%Y-%m-%d-%H%M}.md"
    (out / name).write_text("\n".join(lines), encoding="utf-8")
    print(f"report: evals/results/{name}")


if __name__ == "__main__":
    asyncio.run(main())
