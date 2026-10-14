"""Does he hear Ugandan English? Voxtral and Gemini, side by side, on real recordings.

Put recordings in evals/hearing/ (git-ignored: they're people's voices), each with a .txt
of what was actually said beside it:

    evals/hearing/premio-brakes.webm
    evals/hearing/premio-brakes.txt     "My Premio's brakes squeal when I stop in Ntinda."

Any format the apps send works (webm, ogg, m4a, mp3, wav). Then:

    python -m uv run python evals/run_hearing.py

For each recording and each listener it reports the word error rate (lower is better) and
whether the names and car words in it came through (Ntinda, Premio, alternator...), and how
long it took. Writes a report to evals/results/.
"""

import asyncio
import re
import sys
import time
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent))

from phronesis.voice import stt

FOLDER = HERE / "hearing"
TERMS = {w.lower() for w in stt.BIAS}


def words(text: str) -> list[str]:
    return re.sub(r"[^\w\s']", " ", text.lower()).split()


def wer(said: list[str], heard: list[str]) -> float:
    """Word error rate: edits (substitutions, insertions, deletions) per word said."""
    prev = list(range(len(heard) + 1))
    for i, s in enumerate(said, 1):
        cur = [i]
        for j, h in enumerate(heard, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (s != h)))
        prev = cur
    return prev[-1] / max(len(said), 1)


async def listen(name: str, audio: bytes, fmt: str) -> tuple[str, float]:
    mime = stt.MIME_TYPES[fmt]
    started = time.perf_counter()
    try:
        if name == "voxtral":
            text = await stt._voxtral(audio, fmt, mime)
        else:
            text = await stt._gemini(audio, mime, None)
    except stt.HearingError as err:
        text = f"[failed: {err}]"
    return text, time.perf_counter() - started


async def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    clips = sorted(p for p in FOLDER.glob("*") if p.suffix.lstrip(".") in stt.MIME_TYPES)
    clips = [c for c in clips if c.with_suffix(".txt").exists()]
    if not clips:
        print(f"No recordings with a .txt beside them in {FOLDER}. See this file's docstring.")
        return
    totals: dict[str, list[tuple[float, int, int, float]]] = {"voxtral": [], "gemini": []}
    lines = [f"# Hearing check, {datetime.now().astimezone():%Y-%m-%d %H:%M}", ""]
    for clip in clips:
        truth = clip.with_suffix(".txt").read_text(encoding="utf-8").strip()
        said = words(truth)
        terms = [w for w in dict.fromkeys(said) if w in TERMS]
        lines += [f"## {clip.name}", f"**Said:** {truth}", ""]
        print(clip.name)
        for name, rows in totals.items():
            text, took = await listen(name, clip.read_bytes(), clip.suffix.lstrip("."))
            heard = words(text)
            rate = wer(said, heard)
            got = sum(t in heard for t in terms)
            rows.append((rate, got, len(terms), took))
            print(f"  {name:8} WER {rate:5.1%}  terms {got}/{len(terms)}  {took:4.1f}s  {text[:70]}")
            lines.append(f"- **{name}** (WER {rate:.0%}, terms {got}/{len(terms)}, {took:.1f} s): {text}")
        lines.append("")
    summary = []
    for name, rows in totals.items():
        mean = sum(r[0] for r in rows) / len(rows)
        got, of = sum(r[1] for r in rows), sum(r[2] for r in rows)
        took = sorted(r[3] for r in rows)[len(rows) // 2]
        summary.append(f"{name}: WER {mean:.1%}, names and car words {got}/{of}, median {took:.1f}s")
    print("\n" + "\n".join(summary))
    lines[1:1] = ["", *summary]
    out = HERE / "results"
    out.mkdir(exist_ok=True)
    name = f"hearing-{datetime.now().astimezone():%Y-%m-%d-%H%M}.md"
    (out / name).write_text("\n".join(lines), encoding="utf-8")
    print(f"report: evals/results/{name}")


if __name__ == "__main__":
    asyncio.run(main())
