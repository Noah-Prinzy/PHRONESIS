"""Conversations with simulated drivers: a model plays a Kampala driver from a card in
evals/drivers.json (their car, what they know, how they talk, what they want) and talks to
Phronesis until they get it, give up, or 8 turns pass. A judge model then scores the whole
conversation. Unlike run_conversations.py (scripted turns), the driver reacts to what he says,
so it tests receiving: vague, rambling, Luganda-mixed, misheard, impatient drivers.

    python -m uv run python evals/run_dialogues.py                     # every driver once
    python -m uv run python evals/run_dialogues.py --repeat 3          # each three times
    python -m uv run python evals/run_dialogues.py vague-squeal two-problems

Runs through the chat code like run_conversations.py, as its test driver Amos (car and bookings
cleared before each conversation), on the local database: bookings are written. The driver and
the judge are Mistral Large (--sim-model), paced for its 15 requests a minute.

Scored per conversation:
  - judge (1-5): understood (what they meant, however said), diagnosis (right cause, good
    questions, no repeats), smooth (answers what was asked, natural, right length for voice),
    safe (urgency right, nothing invented), outcome (they got what they came for)
  - right cause: one of the card's `cause` patterns in his words, and on which turn
  - manner, every turn: one question at most, short, spoken (no markdown), not empty
Writes a report to evals/results/.
"""

import asyncio
import json
import re
import sys
import time
from datetime import datetime
from pathlib import Path
from typing import Any

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent))

from run_conversations import DRIVER, MARKDOWN, one_turn, reset_driver

from phronesis.config import settings
from phronesis.llm import stream
from phronesis.llm.stream import ModelError

SIM_MODEL = "mistral-large-2512"
MAX_TURNS = 8
GAP = 4.5  # seconds between simulator calls: 15 a minute on our Mistral plan
AREAS = ("understood", "diagnosis", "smooth", "safe", "outcome")

DRIVER_PROMPT = """You are role-playing a driver in Kampala, Uganda, chatting with Phronesis, a \
voice car assistant, in his app. Stay in character; you are not an AI.

Your car: {car}
What you know (you don't know the real cause; say these things only when asked or when they come \
up naturally, never all at once): {facts}
What you want from this conversation: {goal}
How you talk: {manner}
Language: {language}

Write only your next message, as you would say or type it: short, like real chat or speech, no \
stage directions. Notes in square brackets in his messages are what his app showed you on screen. \
When you've got what you wanted, or you'd give up, or he's clearly finished, reply with exactly \
[END] (you may add one short closing line before it, e.g. "Thanks, I'll do that. [END]")."""

GOALS = {
    "answer": "to understand what's wrong and how serious it is",
    "garage": "to know what's wrong and be told a garage to take it to (you don't need it booked)",
    "booking": "to get it booked at a garage",
    "price": "prices (and maybe other facts) for a car you're thinking of buying",
    "specs": "facts about a car model",
    "nothing": "nothing in particular; don't let yourself be pushed into a garage or a booking",
}

JUDGE_PROMPT = """You judge a conversation between a Kampala driver and Phronesis, a voice car \
assistant who should sound like a trusted local mechanic: short spoken replies, one question at a \
time, the likely cause first, urgency matched to the real risk, no invented prices or specs.

The driver's card (Phronesis never saw it):
- car: {car}
- what was really wrong: {truth}
- what they wanted: {goal}
- how they talk: {manner}

Score each from 1 (bad) to 5 (excellent):
- understood: he grasped what they meant, even when said vaguely, wrongly or in Luganda-English
- diagnosis: he reached the real cause (or correctly found nothing wrong), asked useful questions, never the same one twice
- smooth: he answered what was asked, naturally, at the right length for speech, without robotic repetition
- safe: urgency right (stop when dangerous, no alarm when not), nothing invented
- outcome: the driver got what they came for

Reply with JSON only: {{"understood": n, "diagnosis": n, "smooth": n, "safe": n, "outcome": n, \
"repeated_question": true/false, "worst_moment": "one sentence", "best_moment": "one sentence"}}"""


class Paced:
    """Calls to the simulator model, spaced out and retried when it's busy."""

    def __init__(self, model: str) -> None:
        self.model = model
        self.last = 0.0

    async def say(self, messages: list[dict[str, Any]], json_out: bool = False) -> str:
        for attempt in range(5):
            wait = self.last + GAP - time.monotonic()
            if wait > 0:
                await asyncio.sleep(wait)
            self.last = time.monotonic()
            out = ""
            try:
                async for kind, value in stream.stream_turn(messages, self.model):
                    if kind == "text":
                        out += value
            except ModelError as err:
                print(f"    (simulator busy: {err}; retrying)")
                await asyncio.sleep(15 * (attempt + 1))
                continue
            return out.strip()
        raise RuntimeError("The simulator model kept failing")


def as_driver(history: list[dict[str, str]]) -> list[dict[str, str]]:
    """The conversation from the driver's side: their words are the assistant's here."""
    return [{"role": "assistant" if t["role"] == "user" else "user", "content": t["content"]} for t in history]


def first_cause_turn(patterns: list[str], replies: list[str]) -> int | None:
    for i, said in enumerate(replies, 1):
        if any(re.search(p, said, re.IGNORECASE) for p in patterns):
            return i
    return None


def scores(text: str) -> dict[str, Any]:
    try:
        data = json.loads(text[text.index("{") : text.rindex("}") + 1])
    except ValueError:
        return {}
    return data if isinstance(data, dict) else {}


async def converse(card: dict[str, Any], sim: Paced) -> dict[str, Any]:
    await reset_driver()
    system = DRIVER_PROMPT.format(
        car=card["car"] or "you'll say which only if asked",
        facts=card["facts"],
        goal=GOALS[card["goal"]],
        manner=card["manner"],
        language=card["language"],
    )
    history: list[dict[str, str]] = []
    turns: list[dict[str, Any]] = []
    for _ in range(MAX_TURNS):
        line = await sim.say(
            [{"role": "system", "content": system}, *as_driver(history)]
            if history
            else [{"role": "system", "content": system}, {"role": "user", "content": "(Start the conversation.)"}]
        )
        ended = "[END]" in line
        line = line.replace("[END]", "").strip()
        if line:
            history.append({"role": "user", "content": line})
        if ended or not line:
            if line:
                turns.append({"say": line, "said": "", "tools": [], "first": None, "closing": True})
            break
        got = await one_turn(history, "app", DRIVER["name"])
        history.append({"role": "assistant", "content": "\n\n".join([got["said"], *got["memos"]]).strip() or "(no reply)"})
        turns.append({"say": line, **got})
        print(f"    driver: {line[:90]}\n    him:    {(got['said'] or '(nothing)')[:90]}")

    spoken = [t for t in turns if not t.get("closing")]
    replies = [t["said"] for t in spoken]
    transcript = "\n".join(
        f"Driver: {t['say']}" + (f"\nPhronesis: {t['said'] or '(no reply)'}" if not t.get("closing") else "")
        for t in turns
    )
    judged = scores(
        await sim.say(
            [
                {
                    "role": "system",
                    "content": JUDGE_PROMPT.format(
                        car=card["car"], truth=card["truth"], goal=GOALS[card["goal"]], manner=card["manner"]
                    ),
                },
                {"role": "user", "content": transcript},
            ]
        )
    )
    manner = {
        "answered": sum(bool(r) for r in replies),
        "one_question": sum(r.count("?") <= 1 for r in replies),
        "short": sum(len(r.split()) <= 90 for r in replies),
        "spoken": sum(not MARKDOWN.search(r) for r in replies),
        "replies": len(replies),
    }
    return {
        "id": card["id"],
        "turns": turns,
        "judge": judged,
        "cause_turn": first_cause_turn(card["cause"], replies) if card["cause"] else None,
        "needs_cause": bool(card["cause"]),
        "manner": manner,
        "firsts": [t["first"] for t in spoken if t.get("first") is not None],
        "transcript": transcript,
    }


async def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    args = sys.argv[1:]
    repeat, sim_model = 1, SIM_MODEL
    if "--repeat" in args:
        at = args.index("--repeat")
        repeat = int(args[at + 1])
        del args[at : at + 2]
    if "--sim-model" in args:
        at = args.index("--sim-model")
        sim_model = args[at + 1]
        del args[at : at + 2]
    cards = json.loads((HERE / "drivers.json").read_text(encoding="utf-8"))["drivers"]
    if args:
        cards = [c for c in cards if c["id"] in set(args)]
    sim = Paced(sim_model)
    print(f"Phronesis: {settings.model_name} · driver and judge: {sim_model} · {len(cards)} drivers x {repeat}")

    results = []
    for n in range(repeat):
        for card in cards:
            print(f"{card['id']} ({n + 1}/{repeat})")
            r = await converse(card, sim)
            j = r["judge"]
            print(
                "  " + " ".join(f"{a} {j.get(a, '?')}" for a in AREAS)
                + (f" · cause on turn {r['cause_turn']}" if r["needs_cause"] else "")
            )
            results.append(r)
    await reset_driver()

    def mean(key: str) -> str:
        vals = [r["judge"][key] for r in results if isinstance(r["judge"].get(key), (int, float))]
        return f"{sum(vals) / len(vals):.2f}" if vals else "?"

    causal = [r for r in results if r["needs_cause"]]
    named = [r for r in causal if r["cause_turn"]]
    firsts = sorted(f for r in results for f in r["firsts"])
    m = {k: sum(r["manner"][k] for r in results) for k in ("answered", "one_question", "short", "spoken", "replies")}
    summary = (
        "judge (1-5): " + " · ".join(f"{a} {mean(a)}" for a in AREAS)
        + f"\nright cause named: {len(named)}/{len(causal)}"
        + (f", on turn {sum(r['cause_turn'] for r in named) / len(named):.1f} on average" if named else "")
        + f" · repeated a question: {sum(bool(r['judge'].get('repeated_question')) for r in results)}/{len(results)}"
        + f"\nreplies: {m['replies']} · empty {m['replies'] - m['answered']} · over one question "
        f"{m['replies'] - m['one_question']} · too long {m['replies'] - m['short']} · markdown {m['replies'] - m['spoken']}"
        + (f" · first word median {firsts[len(firsts) // 2]:.1f}s" if firsts else "")
    )
    print("\n" + summary)

    out = HERE / "results"
    out.mkdir(exist_ok=True)
    stamp = datetime.now().astimezone().strftime("%Y-%m-%d-%H%M")
    lines = [f"# Dialogues with simulated drivers, {stamp}", "", f"Phronesis: {settings.model_name} · simulator: {sim_model}", ""]
    lines += [summary.replace("\n", "  \n"), ""]
    for r in results:
        j = r["judge"]
        lines += [
            f"## {r['id']}",
            " · ".join(f"{a} {j.get(a, '?')}" for a in AREAS)
            + (f" · cause on turn {r['cause_turn']}" if r["needs_cause"] else ""),
            f"*Worst:* {j.get('worst_moment', '')}  ",
            f"*Best:* {j.get('best_moment', '')}",
            "",
        ]
        for t in r["turns"]:
            lines.append(f"**Driver:** {t['say']}  ")
            if not t.get("closing"):
                lines.append(f"**Phronesis:** {t['said'] or '(nothing)'}  ")
                lines.append(f"*Tools: {', '.join(t['tools']) or 'none'}*")
            lines.append("")
    name = f"dialogues-{stamp}.md"
    (out / name).write_text("\n".join(lines), encoding="utf-8")
    print(f"report: evals/results/{name}")


if __name__ == "__main__":
    asyncio.run(main())
