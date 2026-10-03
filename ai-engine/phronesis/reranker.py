"""Putting the best passages first. Search finds candidates by meaning and by words; the
reranker then reads the question and each candidate together and scores how well that passage
answers it, which catches what a single vector per passage misses ("exhaust smells like rotten
eggs" -> the catalytic converter's section on sulphur).

A small cross-encoder (MiniLM, 22M parameters) on ONNX Runtime and the CPU: free, no call out
to anyone. If it can't load, search simply keeps the order it had.
"""

import asyncio
from functools import lru_cache
from pathlib import Path

import numpy as np
import onnxruntime as ort
from huggingface_hub import hf_hub_download
from tokenizers import Tokenizer

from phronesis.settings import settings

MAX_TOKENS = 256
BATCH = 16


class RerankError(Exception):
    """The passages couldn't be scored."""


@lru_cache(maxsize=1)
def _load() -> tuple[ort.InferenceSession, Tokenizer, set[str]]:
    folder = Path(settings.reranker_dir)
    repo = settings.reranker_model
    try:
        graph = hf_hub_download(repo, settings.reranker_file, local_dir=folder)
        tokens = hf_hub_download(repo, "tokenizer.json", local_dir=folder)
    except Exception as err:  # offline, or the files moved
        raise RerankError(f"Couldn't get {repo}: {err}") from err
    session = ort.InferenceSession(graph, providers=["CPUExecutionProvider"])
    tokenizer = Tokenizer.from_file(tokens)
    tokenizer.enable_padding()
    tokenizer.enable_truncation(MAX_TOKENS)
    return session, tokenizer, {i.name for i in session.get_inputs()}


def _score(question: str, passages: list[str]) -> list[float]:
    session, tokenizer, wanted = _load()
    scores: list[float] = []
    for start in range(0, len(passages), BATCH):
        pairs = [(question, p) for p in passages[start : start + BATCH]]
        encoded = tokenizer.encode_batch(pairs)
        feed = {
            "input_ids": np.array([e.ids for e in encoded], dtype=np.int64),
            "attention_mask": np.array([e.attention_mask for e in encoded], dtype=np.int64),
            "token_type_ids": np.array([e.type_ids for e in encoded], dtype=np.int64),
        }
        (logits,) = session.run(None, {k: v for k, v in feed.items() if k in wanted})
        scores += logits.reshape(len(pairs), -1)[:, 0].tolist()
    return scores


async def rerank(question: str, passages: list[str]) -> list[float]:
    """How well each passage answers the question; higher is better."""
    if not passages:
        return []
    try:
        return await asyncio.to_thread(_score, question, passages)
    except RerankError:
        raise
    except Exception as err:
        raise RerankError(f"Reranking failed: {err}") from err
