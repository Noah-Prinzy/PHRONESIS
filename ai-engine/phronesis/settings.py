from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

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


settings = Settings()
