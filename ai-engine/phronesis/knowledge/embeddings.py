"""Turning text into vectors, for searching by meaning.

Google's EmbeddingGemma (300M parameters, 100+ languages), free. "local" runs it in the
engine with ONNX Runtime on the CPU: nothing leaves the server, and it peaks at about 255 MB
with the rest of the engine, so it fits a 512 MB host. "gemini" and "huggingface" have
Google or Hugging Face embed instead. Every stored vector carries the name of what made it,
so changing provider means embedding again, never mixing the two.
"""

import asyncio
import time
from functools import lru_cache
from pathlib import Path

import httpx
import numpy as np
import onnxruntime as ort
import sentencepiece as spm
from huggingface_hub import hf_hub_download

from phronesis.config import settings

# The model's own prefixes: it embeds a question and a passage differently, for finding each other.
QUERY = "task: search result | query: "
MAX_TOKENS = 512
# The model's start and end tokens, around every text, as its Hugging Face tokenizer adds them.
BOS, EOS, PAD = 2, 1, 0
# Texts run through the model together; more is faster, but needs more memory.
BATCH = 16
HOSTED_URL = "https://router.huggingface.co/hf-inference/models/{model}/pipeline/feature-extraction"
HOSTED_TRIES = 3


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
    if settings.embedding_provider == "gemini":
        return f"{settings.embedding_gemini_model}-{settings.embedding_dimensions}"
    if settings.embedding_provider == "huggingface":
        return f"{settings.embedding_hosted_model.rsplit('/', 1)[-1]}-hosted"
    return f"{settings.embedding_model.rsplit('/', 1)[-1]}-{settings.embedding_variant}"


@lru_cache(maxsize=1)
def _load() -> tuple[ort.InferenceSession, spm.SentencePieceProcessor, str]:
    """The model, fetched once into a plain folder (ONNX Runtime refuses the hub's symlinks).

    The tokenizer is read from its 4.7 MB SentencePiece file, not tokenizer.json: parsing that
    20 MB JSON briefly takes about 350 MB, which is what pushed the engine past 512 MB. Both
    give the same tokens (checked on every passage in the library)."""
    folder = Path(settings.embedding_dir)
    repo, variant = settings.embedding_model, settings.embedding_variant
    try:
        graph = hf_hub_download(repo, f"onnx/model_{variant}.onnx", local_dir=folder)
        hf_hub_download(repo, f"onnx/model_{variant}.onnx_data", local_dir=folder)
        tokens = hf_hub_download(repo, "tokenizer.model", local_dir=folder)
    except Exception as err:  # offline, or the files moved
        raise EmbeddingError(f"Couldn't get {repo}: {err}") from err
    tokenizer = spm.SentencePieceProcessor(model_file=tokens)
    session = ort.InferenceSession(graph, providers=["CPUExecutionProvider"])
    output = next(o.name for o in session.get_outputs() if o.name == "sentence_embedding")
    return session, tokenizer, output


def _encode(tokenizer: spm.SentencePieceProcessor, texts: list[str]) -> tuple[np.ndarray, np.ndarray]:
    """Token ids and attention mask for a batch: start and end tokens, cut to the model's
    length, padded on the right to the longest."""
    rows = [[BOS, *ids[: MAX_TOKENS - 2], EOS] for ids in tokenizer.encode(texts)]
    width = max(len(r) for r in rows)
    ids = np.full((len(rows), width), PAD, dtype=np.int64)
    mask = np.zeros((len(rows), width), dtype=np.int64)
    for i, r in enumerate(rows):
        ids[i, : len(r)] = r
        mask[i, : len(r)] = 1
    return ids, mask


def _unit(vectors: np.ndarray) -> list[list[float]]:
    """Shortened to the column's size (the model is trained for it), then unit length again."""
    vectors = vectors[:, : settings.embedding_dimensions]
    return (vectors / np.linalg.norm(vectors, axis=1, keepdims=True)).tolist()


def _run_gemini(texts: list[str], is_query: bool) -> list[list[float]]:
    if not settings.google_ai_api_key:
        raise EmbeddingError("No GOOGLE_AI_API_KEY set for Gemini embeddings")
    model = settings.embedding_gemini_model
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:batchEmbedContents"
    headers = {"x-goog-api-key": settings.google_ai_api_key}
    task = "RETRIEVAL_QUERY" if is_query else "RETRIEVAL_DOCUMENT"
    out: list[list[float]] = []
    for start in range(0, len(texts), BATCH):
        body = {
            "requests": [
                {
                    "model": f"models/{model}",
                    "content": {"parts": [{"text": t}]},
                    "taskType": task,
                    "outputDimensionality": settings.embedding_dimensions,
                }
                for t in texts[start : start + BATCH]
            ]
        }
        res = _post_with_retry(url, headers, body, patient=not is_query)
        out += _unit(np.array([e["values"] for e in res.json()["embeddings"]], dtype=np.float32))
    return out


def _post_with_retry(url: str, headers: dict[str, str], body: dict, patient: bool = False) -> httpx.Response:
    """A busy or waking host answers 429 or 503; asking again a moment later usually works. A
    person waiting for an answer gets a few quick tries; indexing the articles (a free quota
    of so many a minute) waits the minute out."""
    tries, pause = (12, 10) if patient else (HOSTED_TRIES, 2)
    for attempt in range(tries):
        res = httpx.post(url, headers=headers, json=body, timeout=30)
        if res.status_code not in (429, 503) or attempt == tries - 1:
            break
        time.sleep(pause * (attempt + 1 if not patient else 1))
    if res.status_code != 200:
        raise EmbeddingError(f"{httpx.URL(url).host} answered {res.status_code}: {res.text[:120]}")
    return res


def _run_hosted(texts: list[str]) -> list[list[float]]:
    if not settings.hf_token:
        raise EmbeddingError("No HF_TOKEN set for hosted embeddings")
    url = HOSTED_URL.format(model=settings.embedding_hosted_model)
    headers = {"Authorization": f"Bearer {settings.hf_token}"}
    out: list[list[float]] = []
    for start in range(0, len(texts), BATCH):
        body = {"inputs": texts[start : start + BATCH], "truncate": True}
        res = _post_with_retry(url, headers, body)
        out += _unit(np.array(res.json(), dtype=np.float32))
    return out


def _run(texts: list[str], is_query: bool) -> list[list[float]]:
    if settings.embedding_provider == "gemini":
        return _run_gemini(texts, is_query)
    if settings.embedding_provider == "huggingface":
        return _run_hosted(texts)
    session, tokenizer, output = _load()
    out: list[list[float]] = []
    for start in range(0, len(texts), BATCH):
        ids, mask = _encode(tokenizer, texts[start : start + BATCH])
        (vectors,) = session.run([output], {"input_ids": ids, "attention_mask": mask})
        out += _unit(vectors)
    return out


async def warm() -> None:
    """Load the local model ahead of the first question (about 3 s), so the first person to
    describe a symptom doesn't wait for it. Hosted embedders need nothing."""
    if settings.embedding_provider in ("gemini", "huggingface"):
        return
    try:
        await embed(["warm up"], is_query=True)
    except EmbeddingError as err:
        print(f"embeddings: not warmed, {err}")


async def embed(texts: list[str], is_query: bool = False) -> list[list[float]]:
    """One vector per text. Questions get the model's question prefix; passages arrive already
    in its document form (see `document`)."""
    if not texts:
        return []
    if is_query and settings.embedding_provider != "gemini":  # Gemini takes the kind as a field
        texts = [QUERY + t for t in texts]
    try:
        return await asyncio.to_thread(_run, texts, is_query)
    except EmbeddingError:
        raise
    except Exception as err:
        raise EmbeddingError(f"Embedding failed: {err}") from err
