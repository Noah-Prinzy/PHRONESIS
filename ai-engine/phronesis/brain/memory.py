"""What each conversation was about, in a line: its title in the Conversations list,
and his memory of it later ("Last month you mentioned your brakes...")."""

import json
import re
from datetime import datetime
from typing import Any

from phronesis import db
from phronesis.llm import ModelError, chain, stream

PROMPT = """Here is a conversation between a driver in Uganda and Phronesis, their car assistant. \
Write a JSON object with two fields:
- "title": at most 6 words, what it was about, with their car if known, like "Squealing brakes · 2010 Premio" or "Forester prices".
- "summary": one plain sentence for Phronesis to remember it by: the problem or question, what he advised, \
and anything he did (a garage booked, with where and when). Write it about "they", e.g. "They asked about \
squealing brakes on their 2010 Premio; likely worn pads; booked Kato Auto in Ntinda for Friday 10:00."
Reply with the JSON only."""


def transcript(turns: list[dict[str, Any]]) -> str:
    lines = []
    for t in turns[-40:]:
        who = "Driver" if t.get("role") == "user" else "Phronesis"
        text = str(t.get("content") or "").strip()
        if text:
            lines.append(f"{who}: {text[:600]}")
    return "\n".join(lines)


def parse(text: str) -> dict[str, str] | None:
    """The model's JSON, even if it wrapped it in a code block or added words around it."""
    match = re.search(r"\{.*\}", text, re.DOTALL)
    if not match:
        return None
    try:
        data = json.loads(match.group(0))
    except json.JSONDecodeError:
        return None
    title = str(data.get("title") or "").strip()[:80]
    summary = str(data.get("summary") or "").strip()[:400]
    return {"title": title, "summary": summary} if title else None


async def summarize(turns: list[dict[str, Any]]) -> dict[str, str] | None:
    """A title and summary for a conversation, or None if no model could write one."""
    text = transcript(turns)
    if not text:
        return None
    messages = [{"role": "system", "content": PROMPT}, {"role": "user", "content": text}]
    # Each model in turn, until one writes something usable (not just one that answers).
    for name in chain.models():
        out = ""
        try:
            async for kind, value in stream.stream_turn(messages, name):
                if kind == "text":
                    out += value
        except ModelError:
            continue
        if result := parse(out):
            return result
    return None


async def memories(user_id: str | None, limit: int = 5) -> list[str]:
    """Their recent conversations, newest first, as lines for him to remember them by."""
    if not user_id:
        return []
    try:
        pool = await db.pool()
    except db.NoDatabase:
        return []
    rows = await pool.fetch(
        """select summary, updated_at from conversation
           where user_id = $1 and summary is not null
           order by updated_at desc limit $2""",
        user_id,
        limit,
    )
    return [f"{when(r['updated_at'])}: {r['summary']}" for r in rows]


def when(at: datetime) -> str:
    return f"{at:%d %b %Y}"
