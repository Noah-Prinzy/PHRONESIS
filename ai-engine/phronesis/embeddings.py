"""Turning text into vectors, for searching by meaning.

Google's EmbeddingGemma (300M parameters, 100+ languages), run here in the engine with
ONNX Runtime on the CPU: free, no quota, no call out to anyone, and nothing leaves the
server. The model is one setting; every stored vector carries its model's name, so changing
it means embedding again, never mixing the two.
"""

import asyncio
from functools import lru_cache
from pathlib import Path

import numpy as np
import onnxruntime as ort
from huggingface_hub import hf_hub_download
from tokenizers import Tokenizer

from phronesis.settings import settings

# The model's own prefixes: it embeds a question and a passage differently, for finding each other.
QUERY = "task: search result | query: "
MAX_TOKENS = 512
# Texts run through the model together; more is faster, but needs more memory.
BATCH = 16


class EmbeddingError(Exception):
    """The texts couldn't be embedded."""


def to_sql(vector: list[float]) -> str:
    """A vector as pgvector reads it."""
    return "[" + ",".join(f"{x:.6f}" for x in vector) + "]"


def document(title: str, heading: str | None, body: str) -> str:
    """A passage as the model reads documents: its title in front, so "Overview" says whose."""
    return f"title: {title}{' — ' + heading if heading else ''} | text: {body}"


def model_id() -> str:
    """What is written beside every vector it makes."""
    return f"{settings.embedding_model.rsplit('/', 1)[-1]}-{settings.embedding_variant}"


@lru_cache(maxsize=1)
def _load() -> tuple[ort.InferenceSession, Tokenizer, str]:
    """The model, fetched once into a plain folder (ONNX Runtime refuses the hub's symlinks)."""
    folder = Path(settings.embedding_dir)
    repo, variant = settings.embedding_model, settings.embedding_variant
    try:
        graph = hf_hub_download(repo, f"onnx/model_{variant}.onnx", local_dir=folder)
        hf_hub_download(repo, f"onnx/model_{variant}.onnx_data", local_dir=folder)
        tokens = hf_hub_download(repo, "tokenizer.json", local_dir=folder)
    except Exception as err:  # offline, or the files moved
        raise EmbeddingError(f"Couldn't get {repo}: {err}") from err
    session = ort.InferenceSession(graph, providers=["CPUExecutionProvider"])
    tokenizer = Tokenizer.from_file(tokens)
    tokenizer.enable_padding()
    tokenizer.enable_truncation(MAX_TOKENS)
    output = next(o.name for o in session.get_outputs() if o.name == "sentence_embedding")
    return session, tokenizer, output


def _run(texts: list[str]) -> list[list[float]]:
    session, tokenizer, output = _load()
    out: list[list[float]] = []
    for start in range(0, len(texts), BATCH):
        encoded = tokenizer.encode_batch(texts[start : start + BATCH])
        (vectors,) = session.run(
            [output],
            {
                "input_ids": np.array([e.ids for e in encoded], dtype=np.int64),
                "attention_mask": np.array([e.attention_mask for e in encoded], dtype=np.int64),
            },
        )
        # Shortened to the column's size (the model is trained for it), then unit length again.
        vectors = vectors[:, : settings.embedding_dimensions]
        vectors = vectors / np.linalg.norm(vectors, axis=1, keepdims=True)
        out += vectors.tolist()
    return out


async def embed(texts: list[str], is_query: bool = False) -> list[list[float]]:
    """One vector per text. Questions get the model's question prefix; passages arrive already
    in its document form (see `document`)."""
    if not texts:
        return []
    if is_query:
        texts = [QUERY + t for t in texts]
    try:
        return await asyncio.to_thread(_run, texts)
    except EmbeddingError:
        raise
    except Exception as err:
        raise EmbeddingError(f"Embedding failed: {err}") from err
