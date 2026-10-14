"""Is his answer grounded in the articles? Asks the questions in evals/cases.json straight
through the chat code (no server needed, but it calls the chat model, so it uses quota), and
records which tools he used and what search_knowledge gave him.

    python -m uv run python evals/run_answers.py              # all cases
    python -m uv run python evals/run_answers.py oil-light    # just these
    python -m uv run python evals/run_answers.py --model openrouter:google/gemma-4-31b-it
                                    # one model only, no fallbacks, to compare models

For each question it checks:
  - searched:  for a symptom question, he searched the articles (not answered from memory)
  - sources:   the articles he was given, so you can see what he leaned on
  - grounded:  a cause he names (the case's `expect` words) is also in those articles, so the
               answer rests on the source rather than on his general knowledge
  - right:     he names a cause the published source gives (as in run_eval.py)
  - manner:    at most one question, short (90 words), spoken (no markdown), as in run_eval.py
It also times how long he takes to start speaking.
Spec and price questions come from exact lookups, not articles: they are checked for the right
tool instead. Writes a report to evals/results/.
"""

import asyncio
import json
import re
import sys
import time
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent))

from phronesis.brain import recall, turn
from phronesis.config import settings

MARKDOWN = re.compile(r"(\*\*|^#|^\s*[-*] |^\s*\d+\. )", re.MULTILINE)

# Questions answered by an exact lookup, not by the articles: which tool should he call.
LOOKUPS = {"fuel-premio": "car_facts", "engine-premio": "car_facts", "price-premio": "car_prices"}


async def ask(question: str) -> tuple[str, list[dict], float | None]:
    """His spoken reply, and every lookup behind it: the tools he called, and the passages the
    engine searched for him before he spoke (recorded as a "prefetch" call)."""
    calls: list[dict] = []
    real = turn.tools.run
    real_recall = recall.passages_for

    async def recording_recall(text: str, timing: dict | None = None):
        block = await real_recall(text, timing)
        if block:
            calls.append({"tool": "prefetch", "arguments": text, "result": block})
        return block

    async def recording(name: str, arguments: str, ctx):
        outcome = await real(name, arguments, ctx)
        calls.append({"tool": name, "arguments": arguments, "result": outcome.result})
        return outcome

    turn.tools.run = recording
    recall.passages_for = recording_recall
    try:
        said, first, started = "", None, time.perf_counter()
        async for event in turn.reply([{"role": "user", "content": question}], None):
            if event.get("delta") and first is None:
                first = time.perf_counter() - started
            said += event.get("delta", "")
    finally:
        turn.tools.run = real
        recall.passages_for = real_recall
    return said.strip(), calls, first


def sources(calls: list[dict]) -> tuple[list[str], str]:
    """The article titles search gave him, and all of their text."""
    titles: list[str] = []
    text = []
    for c in calls:
        if c["tool"] == "search_knowledge":
            for p in c["result"].get("passages", []):
                titles.append(p["from"].split(" — ")[0])
                text.append(p["text"])
        elif c["tool"] == "prefetch":  # lines of "- Title — Heading: passage"
            for line in c["result"].splitlines():
                titles.append(line.removeprefix("- ").split(" — ")[0].split(":")[0])
                text.append(line)
    return list(dict.fromkeys(titles)), " ".join(text)


def manner(said: str) -> dict[str, bool]:
    return {
        "one_question": said.count("?") <= 1,
        "short": len(said.split()) <= 90,
        "spoken": not MARKDOWN.search(said),
    }


def judge(case: dict, said: str, calls: list[dict]) -> dict:
    names = [c["tool"] for c in calls]
    titles, passages = sources(calls)
    named = [p for p in case.get("expect", []) if re.search(p, said, re.IGNORECASE)]
    if case["id"] in LOOKUPS:
        want = LOOKUPS[case["id"]]
        checks = {"right_tool": want in names, **manner(said)}
        return {"kind": "lookup", "checks": checks, "tools": names, "titles": []}
    in_sources = [p for p in named if re.search(p, passages, re.IGNORECASE)]
    return {
        "kind": "article",
        "checks": {
            "searched": "search_knowledge" in names or "prefetch" in names,
            "grounded": bool(in_sources),
            "right": bool(named),
            **manner(said),
        },
        "tools": names,
        "titles": titles,
        "grounded_on": in_sources,
    }


def mark(v: bool | None) -> str:
    return "—" if v is None else ("✓" if v else "✗")


async def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")  # the ✓ marks, on a Windows console
    cases = json.loads((HERE / "cases.json").read_text(encoding="utf-8"))
    args = sys.argv[1:]
    if "--model" in args:
        at = args.index("--model")
        settings.model_name, settings.fallback_models = args[at + 1], []
        del args[at : at + 2]
    if "--no-graph" in args:
        settings.graph_enabled = False
        args.remove("--no-graph")
    only = set(args)
    if only:
        cases = [c for c in cases if c["id"] in only]
    rows = []
    for c in cases:
        try:
            said, calls, first = await ask(c["ask"])
        except Exception as err:  # noqa: BLE001 - a busy model shouldn't end the whole run
            said, calls, first = f"[error: {err}]", [], None
        v = judge(c, said, calls)
        rows.append({"id": c["id"], "ask": c["ask"], "said": said, "first": first, **v})
        took = f"{first:4.1f}s" if first is not None else "  — "
        print(f"{c['id']:<15} {took}  " + "  ".join(f"{k} {mark(x)}" for k, x in v["checks"].items()))

    totals: dict[str, list[bool]] = {}
    for r in rows:
        for k, x in r["checks"].items():
            totals.setdefault(k, []).append(x)
    summary = "  ".join(f"{k}: {sum(x)}/{len(x)}" for k, x in totals.items())
    starts = sorted(r["first"] for r in rows if r["first"] is not None)
    if starts:
        summary += f"  first word: median {starts[len(starts) // 2]:.1f}s, slowest {starts[-1]:.1f}s"
    print("\n" + summary)

    out = HERE / "results"
    out.mkdir(exist_ok=True)
    stamp = datetime.now().astimezone().strftime("%Y-%m-%d-%H%M")
    chain = ", then ".join([settings.model_name, *settings.fallback_models])
    lines = [f"# Answer check, {stamp}", "", f"Model: {chain}", "", summary, ""]
    for r in rows:
        flags = " · ".join(f"{k} {mark(x)}" for k, x in r["checks"].items())
        lines += [
            f"## {r['id']} — {flags}",
            f"**Asked:** {r['ask']}",
            f"**He said:** {r['said'] or '(nothing)'}",
            f"**Tools:** {', '.join(r['tools']) or 'none'}"
            + (f" · **Read:** {', '.join(r['titles'])}" if r["titles"] else ""),
            "",
        ]
    graph = "" if settings.graph_enabled else "-nograph"
    name = f"answers-{stamp}-{re.sub(r'[^a-z0-9.]+', '-', settings.model_name.lower())}{graph}.md"
    (out / name).write_text("\n".join(lines), encoding="utf-8")
    print(f"report: evals/results/{name}")


if __name__ == "__main__":
    asyncio.run(main())
