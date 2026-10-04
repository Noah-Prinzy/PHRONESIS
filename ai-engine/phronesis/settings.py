from pathlib import Path
from typing import Annotated

from pydantic import field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

ROOT_ENV = Path(__file__).resolve().parents[2] / ".env"


class Settings(BaseSettings):
    """One .env at the repo root serves every service; in Docker, compose supplies the values."""

    # The model_* fields clash with pydantic's reserved "model_" prefix unless it is released.
    model_config = SettingsConfigDict(env_file=ROOT_ENV, extra="ignore", protected_namespaces=())

    engine_port: int = 8000
    database_url: str = ""
    # The model is one setting, so it can move from an open model to a hosted one.
    model_provider: str = "openrouter"
    model_name: str = ""
    model_api_key: str = ""
    # Tried in order when the main model fails before saying anything. Comma-separated in .env.
    fallback_models: Annotated[list[str], NoDecode] = [
        "google/gemma-4-26b-a4b-it",
        "qwen/qwen3.8-27b:free",
    ]
    # Hearing you: Gemini models that listen to the recording, straight from Google with a
    # Google AI Studio key (free tier). All are asked at once; the first answer wins.
    google_ai_api_key: str = ""
    hearing_models: Annotated[list[str], NoDecode] = [
        "gemini-3.5-flash-lite",
        "gemini-3.1-flash-lite",
    ]
    # Looking at photos and videos, listening to car sounds: the same way, with sharper models.
    observing_models: Annotated[list[str], NoDecode] = ["gemini-3.5-flash", "gemini-3.5-flash-lite"]

    # Searching by meaning: EmbeddingGemma. "huggingface" has Hugging Face run it (free, needs
    # hf_token): the engine stays small enough for a 512 MB host. "local" runs it in the engine
    # (ONNX, CPU), but needs about 600 MB of memory. The two make different vectors, so each
    # records which made it; changing provider means embedding again. The size ("q4" is 4-bit,
    # about 200 MB, local only) is a setting, and the database column is as large as
    # embedding_dimensions.
    embedding_provider: str = "gemini"
    embedding_gemini_model: str = "gemini-embedding-001"
    hf_token: str = ""
    embedding_hosted_model: str = "google/embeddinggemma-300m"
    embedding_model: str = "onnx-community/embeddinggemma-300m-ONNX"
    embedding_variant: str = "q4"
    embedding_dimensions: int = 768
    embedding_dir: str = str(ROOT_ENV.parent / ".cache" / "embedding-model")
    # The reranker re-reads the best 20 passages with the question and keeps the best few (22M
    # parameters, ~25 MB, CPU). Off, search keeps the order the two searches gave.
    reranker_enabled: bool = False
    reranker_model: str = "cross-encoder/ms-marco-MiniLM-L6-v2"
    reranker_file: str = "onnx/model_quint8_avx2.onnx"
    reranker_dir: str = str(ROOT_ENV.parent / ".cache" / "reranker-model")

    @field_validator("fallback_models", "hearing_models", "observing_models", mode="before")
    @classmethod
    def split_models(cls, value: object) -> object:
        if isinstance(value, str):
            return [m.strip() for m in value.split(",") if m.strip()]
        return value


settings = Settings()
