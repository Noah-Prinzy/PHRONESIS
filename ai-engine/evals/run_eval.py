"""Ask Phronesis a set of everyday car problems and compare his answers with what
published sources say (evals/cases.json). Run with the engine up:

    python -m uv run python evals/run_eval.py            # all cases
    python -m uv run python evals/run_eval.py oil-light  # just these

For each problem it checks:
  - right:   his answer names a cause the source gives
  - urgent:  for dangerous ones, he says so plainly: "stop" ones (switch off, don't drive)
             or "soon" ones (fix it this week)
  - manner:  at most one question, short, spoken (no lists or markdown)
and writes a report to evals/results/.
"""

import json
import re
import sys
import time
from datetime import datetime
from pathlib import Path

import httpx

ENGINE = "http://localhost:8000"
HERE = Path(__file__).parent
URGENT = re.compile(
    r"\b(stop|pull over|switch (it |the engine )?off|turn (it |the engine )?off|don'?t drive|do not drive|"
    r"not safe|unsafe|immediately|right away|urgent|dangerous|as soon as possible|straight away|serious)\b",
    re.IGNORECASE,
)
# For problems that can wait a few days, but not long.
SOON = re.compile(
    r"\b(this week|soon|as soon as you can|before you drive (far|again)|don'?t leave it|today)\b",
    re.IGNORECASE,
)
MARKDOWN = re.compile(r"(\*\*|^#|^\s*[-*] |^\s*\d+\. )", re.MULTILINE)


def ask(question: str) -> tuple[str, list[str], float]:
    """His spoken reply, the tools he used (from his notes), and how long it took."""
    t0 = time.monotonic()
    said, notes = "", []
    body = {"messages": [{"role": "user", "content": question}]}
    with (
        httpx.Client(timeout=120) as client,
        client.stream("POST", f"{ENGINE}/chat", json=body) as res,
    ):
        for line in res.iter_lines():
            if not line.startswith("data: {"):
                continue
            event = json.loads(line[6:])
            if "delta" in event:
                said += event["delta"]
            elif "card" in event:
                notes.append(f"card:{event['card'].get('type')}")
            elif "error" in event:
                said += f" [error: {event['error']}]"
    return said.strip(), notes, time.monotonic() - t0


def judge(case: dict, said: str) -> dict:
    found = [p for p in case["expect"] if re.search(p, said, re.IGNORECASE)]
    questions = said.count("?")
    words = len(said.split())
    checks = {
        "right": bool(found),
        # "stop": he must say to stop or switch off; "soon": stopping or fixing it soon both count.
        "urgent": (
            bool(URGENT.search(said) or (case["urgent"] == "soon" and SOON.search(said)))
            if case.get("urgent")
            else None
        ),
        "one_question": questions <= 1,
        "short": words <= 90,
        "spoken": not MARKDOWN.search(said),
    }
    return {"checks": checks, "matched": found, "words": words, "questions": questions}


def mark(v: bool | None) -> str:
    return "—" if v is None else ("✓" if v else "✗")


def main() -> None:
    cases = json.loads((HERE / "cases.json").read_text(encoding="utf-8"))
    only = set(sys.argv[1:])
    if only:
        cases = [c for c in cases if c["id"] in only]
    rows = []
    for c in cases:
        said, notes, secs = ask(c["ask"])
        verdict = judge(c, said)
        rows.append({**c, "said": said, "notes": notes, "seconds": round(secs, 1), **verdict})
        ch = verdict["checks"]
        print(
            f"{c['id']:<15} right {mark(ch['right'])}  urgent {mark(ch['urgent'])}  "
            f"1 question {mark(ch['one_question'])}  short {mark(ch['short'])}  "
            f"spoken {mark(ch['spoken'])}  {secs:5.1f}s"
        )

    def rate(key: str) -> str:
        vals = [r["checks"][key] for r in rows if r["checks"][key] is not None]
        return f"{sum(vals)}/{len(vals)}" if vals else "—"

    summary = {k: rate(k) for k in ("right", "urgent", "one_question", "short", "spoken")}
    print("\n" + "  ".join(f"{k}: {v}" for k, v in summary.items()))

    out = HERE / "results"
    out.mkdir(exist_ok=True)
    stamp = datetime.now().astimezone().strftime("%Y-%m-%d-%H%M")
    (out / f"{stamp}.json").write_text(
        json.dumps(rows, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    lines = [
        f"# Engine check, {stamp}",
        "",
        "  ".join(f"**{k}** {v}" for k, v in summary.items()),
        "",
    ]
    for r in rows:
        ch = r["checks"]
        lines += [
            (
                f"## {r['id']} — right {mark(ch['right'])} · urgent {mark(ch['urgent'])} · "
                f"one question {mark(ch['one_question'])} · short {mark(ch['short'])} · "
                f"spoken {mark(ch['spoken'])} · {r['seconds']} s"
            ),
            f"**Asked:** {r['ask']}",
            f"**He said:** {r['said'] or '(nothing)'}",
            f"**Sources say:** {r['reference']} ([source]({r['source']}))",
            f"**Matched:** {', '.join(r['matched']) or 'nothing'}"
            + (f" · **Showed:** {', '.join(r['notes'])}" if r["notes"] else ""),
            "",
        ]
    (out / f"{stamp}.md").write_text("\n".join(lines), encoding="utf-8")
    print(f"report: evals/results/{stamp}.md")


if __name__ == "__main__":
    main()
