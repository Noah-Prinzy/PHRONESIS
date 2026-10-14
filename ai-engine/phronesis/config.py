from pathlib import Path
from typing import Annotated

from pydantic import AliasChoices, Field, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

ROOT_ENV = Path(__file__).resolve().parents[2] / ".env"


class Settings(BaseSettings):
    """One .env at the repo root serves every service; in Docker, compose supplies the values."""

    # The model_* fields clash with pydantic's reserved "model_" prefix unless it is released.
    # An empty variable (compose passes "" for anything unset) keeps the default.
    model_config = SettingsConfigDict(
        env_file=ROOT_ENV, extra="ignore", protected_namespaces=(), env_ignore_empty=True
    )

    engine_port: int = 8000
    database_url: str = ""
    # The model he thinks with is one setting. A model may name its provider in front
    # ("openrouter:google/gemma-4-31b-it"); a bare name goes to model_provider. Each provider
    # has its own key (phronesis/llm/providers.py). Mistral Small 4: in the conversation eval
    # (14 October) it tied Large 3 on quality, starts speaking sooner (about 2 s) and is
    # allowed 100 requests a minute on our plan to Large's 15.
    model_provider: str = "mistral"
    model_name: str = "mistral-small-2603"
    mistral_api_key: str = ""
    # OpenRouter's key was MODEL_API_KEY when OpenRouter was the only provider; both names work.
    openrouter_api_key: str = Field(
        default="", validation_alias=AliasChoices("OPENROUTER_API_KEY", "MODEL_API_KEY")
    )
    # Tried in order when the one before fails before saying anything. Comma-separated in .env.
    # Mistral Large 3 covers Small being busy; Gemma on OpenRouter covers Mistral being down
    # (it needs OpenRouter credit); Google's free Gemma comes last: on 12 October it took
    # 7-34 s to start speaking and allowed only a few turns a minute.
    fallback_models: Annotated[list[str], NoDecode] = [
        "mistral-large-2512",
        "openrouter:google/gemma-4-31b-it",
        "google:gemma-4-26b-a4b-it",
    ]
    # The longest reply he may write in one round. Without it OpenRouter reserves the
    # model's whole output limit (over 100,000 tokens) against the account's credit, and
    # refuses the request (402) when the credit is low.
    model_max_tokens: int = 1500
    # His voice: Voxtral TTS (Mistral's key) for the Voxtral voices; see phronesis/voice/voices.py.
    voice_model: str = "voxtral-mini-tts-2603"
    # Hearing you: Voxtral transcription first (about half a second, Mistral's key); if it
    # fails, Gemini models that listen to the recording, straight from Google with a Google AI
    # Studio key (free tier), all asked at once, the first answer winning. Empty: Gemini only.
    voxtral_hearing_model: str = "voxtral-mini-2602"
    google_ai_api_key: str = ""
    hearing_models: Annotated[list[str], NoDecode] = [
        "gemini-3.5-flash-lite",
        "gemini-3.1-flash-lite",
    ]
    # Looking at photos and videos, listening to car sounds: the same way, with sharper models.
    observing_models: Annotated[list[str], NoDecode] = ["gemini-3.5-flash", "gemini-3.5-flash-lite"]

    # Searching by meaning: EmbeddingGemma. "local" runs it in the engine (ONNX, CPU): the best
    # search, and the whole engine peaks around 270 MB, so it fits a 512 MB host. "gemini"
    # (Google's gemini-embedding-001, 1,000 a day free) and "huggingface" (hosted, needs
    # hf_token) embed elsewhere. They make different vectors, so each records which made it;
    # changing provider means embedding again. The size ("q4" is 4-bit, about 200 MB, local
    # only) is a setting, and the database column is as large as embedding_dimensions.
    embedding_provider: str = "local"
    embedding_gemini_model: str = "gemini-embedding-001"
    hf_token: str = ""
    embedding_hosted_model: str = "google/embeddinggemma-300m"
    embedding_model: str = "onnx-community/embeddinggemma-300m-ONNX"
    embedding_variant: str = "q4"
    embedding_dimensions: int = 768
    embedding_dir: str = str(ROOT_ENV.parent / ".cache" / "embedding-model")
    # The knowledge graph (phronesis/knowledge/graph): the model that reads the passages for it,
    # and whether his searches follow its links. graph_in_prompt also adds its facts to the
    # passages looked up before he answers a symptom question: off, because on 14 October that
    # made him name the fix less often (4/12 against 9/12, evals/run_graph.py --answers); his
    # search_knowledge tool still gets them.
    graph_model: str = "mistral-small-2603"
    graph_enabled: bool = True
    graph_in_prompt: bool = False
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
