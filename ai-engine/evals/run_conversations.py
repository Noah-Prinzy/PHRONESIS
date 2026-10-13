"""Whole conversations, not single questions: does he carry a problem through to a booking,
remember the car, keep the model a follow-up is about, hold back when nothing's wrong, stay
firm about danger, and work the stage? Runs evals/conversations.json straight through the
chat code (no server; it calls the chat model and the local database).

    python -m uv run python evals/run_conversations.py
    python -m uv run python evals/run_conversations.py brakes-to-booking
    python -m uv run python evals/run_conversations.py --model mistral-small-2603

Each conversation is held as a test driver ("Amos", +256700000099), whose car and bookings
are cleared before every conversation; no real account is touched. History is kept as the
apps keep it: his words, then the notes (memos) on what he showed, remembered or booked.

Every turn is checked for:
  - tools:     the tools that turn must use (all of them), and `avoid`: ones it mustn't
  - says:      at least one of these patterns in what he said (`also`: a second such list)
  - not_says:  none of these patterns
  - urgent:    he tells them plainly to stop or not drive
  - manner:    at most one question, short (90 words; 140 on stage), spoken (no markdown)
and each conversation for `by_end.tools`: tools used at some point in it.
Writes a report to evals/results/.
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

from phronesis import db
from phronesis.brain import turn
from phronesis.config import settings

DRIVER = {"id": "eval-driver-amos", "name": "Amos", "phone": "+256700000099"}
URGENT = re.compile(
    r"\b(stop|pull over|switch (it |the engine )?off|turn (it |the engine )?off|don'?t drive|do not drive|"
    r"not safe|unsafe|immediately|right away|dangerous|straight away|serious|wreck|damage|"
    r"not worth the risk|tow)",
    re.IGNORECASE,
)
MARKDOWN = re.compile(r"(\*\*|^#|^\s*[-*] |^\s*\d+\. )", re.MULTILINE)
# Seconds between turns (--pause): a model with a low requests-a-minute limit (Mistral Large:
# 15 on our plan, and a reply can take three) is judged on its answers, not on that limit.
PAUSE = 0.0


async def reset_driver() -> None:
    """The test driver exists, with a confirmed number, no car and no bookings."""
    pool = await db.pool()
    await pool.execute(
        """insert into "user" (id, name, email, "emailVerified", "phoneNumber", "phoneNumberVerified")
           values ($1, $2, $3, false, $4, true)
           on conflict (id) do update set "phoneNumberVerified" = true""",
        DRIVER["id"],
        DRIVER["name"],
        "eval-driver@phone.phronesis.invalid",
        DRIVER["phone"],
    )
    await pool.execute("delete from booking where user_id = $1", DRIVER["id"])
    await pool.execute("delete from car where user_id = $1", DRIVER["id"])


async def one_turn(history: list[dict], mode: str, name: str) -> dict:
    """His reply to the last turn: words, memos, the tools he used, how long until he spoke."""
    used: list[str] = []
    real = turn.tools.run

    async def recording(name: str, arguments: str, ctx):
        used.append(name)
        return await real(name, arguments, ctx)

    turn.tools.run = recording
    said, memos, first, error = "", [], None, None
    started = time.perf_counter()
    try:
        async for event in turn.reply(history, name, DRIVER["id"], mode):
            if event.get("delta"):
                first = first if first is not None else time.perf_counter() - started
                said += event["delta"]
            if event.get("memo"):
                memos.append(event["memo"])
    except Exception as err:  # noqa: BLE001 - a failed turn is a result, not the end of the run
        error = str(err)
    finally:
        turn.tools.run = real
    return {"said": said.strip(), "memos": memos, "tools": used, "first": first, "error": error}


def found(patterns: list[str], text: str) -> bool:
    return any(re.search(p, text, re.IGNORECASE) for p in patterns)


def judge(step: dict, got: dict, stage: bool) -> dict[str, bool]:
    said = got["said"]
    checks: dict[str, bool] = {"answered": bool(said) and not got["error"]}
    if step.get("tools"):
        checks["tools"] = all(t in got["tools"] for t in step["tools"])
    if step.get("avoid"):
        checks["held_back"] = not any(t in got["tools"] for t in step["avoid"])
    if step.get("says"):
        checks["says"] = found(step["says"], said)
    if step.get("also"):
        checks["also"] = found(step["also"], said)
    if step.get("not_says"):
        checks["not_says"] = not found(step["not_says"], said)
    if step.get("urgent"):
        checks["urgent"] = bool(URGENT.search(said))
    checks["one_question"] = said.count("?") <= 1
    checks["short"] = len(said.split()) <= (140 if stage else 90)
    checks["spoken"] = not MARKDOWN.search(said)
    return checks


def mark(ok: bool) -> str:
    return "✓" if ok else "✗"


async def run(conv: dict) -> dict:
    await reset_driver()
    mode = conv.get("mode", "app")
    history: list[dict] = []
    turns = []
    for step in conv["turns"]:
        await asyncio.sleep(PAUSE)
        history.append({"role": "user", "content": step["say"]})
        # On stage the name is the presenter's (whose account runs the stage), not the asker's.
        got = await one_turn(history, mode, conv.get("presenter", DRIVER["name"]))
        content = "\n\n".join([got["said"], *got["memos"]]).strip() or "(no reply)"
        history.append({"role": "assistant", "content": content})
        checks = judge(step, got, mode == "stage")
        turns.append({"say": step["say"], **got, "checks": checks})
        took = f"{got['first']:4.1f}s" if got["first"] is not None else "  — "
        failed = [k for k, ok in checks.items() if not ok]
        print(f"  {took}  {'ok' if not failed else 'FAILED ' + ', '.join(failed):<34} {step['say'][:60]}")
    used = {t for x in turns for t in x["tools"]}
    end = {"by_end": all(t in used for t in conv.get("by_end", {}).get("tools", []))}
    if conv.get("by_end"):
        print(f"  by the end: {mark(end['by_end'])} {', '.join(conv['by_end']['tools'])}")
    return {"id": conv["id"], "about": conv["about"], "turns": turns, "end": end if conv.get("by_end") else {}}


async def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    args = sys.argv[1:]
    if "--model" in args:
        at = args.index("--model")
        settings.model_name, settings.fallback_models = args[at + 1], []
        del args[at : at + 2]
    if "--pause" in args:
        global PAUSE
        at = args.index("--pause")
        PAUSE = float(args[at + 1])
        del args[at : at + 2]
    convs = json.loads((HERE / "conversations.json").read_text(encoding="utf-8"))
    if args:
        convs = [c for c in convs if c["id"] in set(args)]
    print(f"model: {settings.model_name}")
    results = []
    for conv in convs:
        print(conv["id"])
        results.append(await run(conv))
    await reset_driver()

    all_turns = [t for r in results for t in r["turns"]]
    passed_turns = sum(all(t["checks"].values()) for t in all_turns)
    passed_convs = sum(
        all(all(t["checks"].values()) for t in r["turns"]) and all(r["end"].values()) for r in results
    )
    totals: dict[str, list[bool]] = {}
    for t in all_turns:
        for k, ok in t["checks"].items():
            totals.setdefault(k, []).append(ok)
    starts = sorted(t["first"] for t in all_turns if t["first"] is not None)
    summary = (
        f"conversations fully right: {passed_convs}/{len(results)}  turns fully right: "
        f"{passed_turns}/{len(all_turns)}  first word: median {starts[len(starts) // 2]:.1f}s"
        if starts
        else f"conversations fully right: {passed_convs}/{len(results)}"
    )
    detail = "  ".join(f"{k}: {sum(v)}/{len(v)}" for k, v in totals.items())
    print(f"\n{summary}\n{detail}")

    out = HERE / "results"
    out.mkdir(exist_ok=True)
    stamp = datetime.now().astimezone().strftime("%Y-%m-%d-%H%M")
    lines = [f"# Conversation check, {stamp}", "", f"Model: {settings.model_name}", "", summary, "", detail, ""]
    for r in results:
        lines += [f"## {r['id']}", r["about"], ""]
        for t in r["turns"]:
            flags = " · ".join(f"{k} {mark(ok)}" for k, ok in t["checks"].items())
            lines += [
                f"**Driver:** {t['say']}",
                f"**Phronesis:** {t['said'] or '(nothing)'}" + (f" [error: {t['error']}]" if t["error"] else ""),
                f"*Tools: {', '.join(t['tools']) or 'none'} · {flags}*",
                "",
            ]
        if r["end"]:
            lines += [f"*By the end: {mark(r['end']['by_end'])}*", ""]
    name = f"conversations-{stamp}-{re.sub(r'[^a-z0-9.]+', '-', settings.model_name.lower())}.md"
    (out / name).write_text("\n".join(lines), encoding="utf-8")
    print(f"report: evals/results/{name}")


if __name__ == "__main__":
    asyncio.run(main())
