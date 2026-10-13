"""Cutting an article into passages, each about one idea, small enough to search and to quote."""

import re

# About 300 tokens: big enough to hold a thought, small enough to point at one.
TARGET = 1200
MAX = 1600
MIN = 200
# Wikipedia section headings: "== History ==", "=== Engines ===".
HEADING = re.compile(r"^(={2,})\s*(.+?)\s*\1\s*$", re.MULTILINE)
# Sections that are lists of links, not knowledge.
SKIP = {"see also", "references", "external links", "notes", "further reading", "bibliography", "sources"}


def _pieces(text: str) -> list[str]:
    """Paragraphs, with any longer than MAX cut at sentence ends."""
    pieces: list[str] = []
    for para in re.split(r"\n\s*\n|\n(?=\S)", text):
        para = " ".join(para.split())
        while len(para) > MAX:
            cut = para.rfind(". ", 0, MAX)
            cut = cut + 1 if cut > MIN else MAX
            pieces.append(para[:cut].strip())
            para = para[cut:].strip()
        if para:
            pieces.append(para)
    return pieces


def chunk(title: str, text: str) -> list[tuple[str | None, str]]:
    """(heading, passage) pairs in reading order. The first has no heading: it is the intro."""
    sections: list[tuple[str | None, str]] = []
    marks = list(HEADING.finditer(text))
    sections.append((None, text[: marks[0].start()] if marks else text))
    for i, mark in enumerate(marks):
        end = marks[i + 1].start() if i + 1 < len(marks) else len(text)
        sections.append((mark.group(2), text[mark.end() : end]))

    out: list[tuple[str | None, str]] = []
    for heading, body in sections:
        if heading and heading.lower() in SKIP:
            continue
        current = ""
        for piece in _pieces(body):
            if current and len(current) + len(piece) + 1 > TARGET:
                out.append((heading, current))
                current = piece
            else:
                current = f"{current} {piece}".strip()
        if current:
            # A scrap too small to stand alone joins the passage before it, in the same section.
            if len(current) < MIN and out and out[-1][0] == heading:
                out[-1] = (heading, f"{out[-1][1]} {current}")
            else:
                out.append((heading, current))
    return out
