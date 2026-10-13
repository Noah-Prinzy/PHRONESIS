"""Where each model is served, and with which key.

Every provider here speaks the OpenAI-style chat-completions API, so changing provider or
model is a setting, not a code change. A model may name its provider in front
("openrouter:google/gemma-4-31b-it"); a bare name ("mistral-large-2512") uses MODEL_PROVIDER.
"""

from dataclasses import dataclass

from phronesis.config import settings


@dataclass(frozen=True)
class Provider:
    name: str
    url: str
    key: str


URLS = {
    # Mistral's own API: the main models, fine-tuning, and Voxtral, on one key.
    "mistral": "https://api.mistral.ai/v1",
    # Many open models on one account (pay as you go): Gemma 4, the backup.
    "openrouter": "https://openrouter.ai/api/v1",
    # Google AI Studio: Gemma free of charge, with the key that already does his hearing.
    "google": "https://generativelanguage.googleapis.com/v1beta/openai",
}


def _key(provider: str) -> str:
    return {
        "mistral": settings.mistral_api_key,
        "openrouter": settings.openrouter_api_key,
        "google": settings.google_ai_api_key,
    }[provider]


class UnknownProvider(ValueError):
    pass


def resolve(model: str) -> tuple[Provider, str]:
    """(where it's served, the model's name there) for "provider:model" or a bare name."""
    # "qwen/qwen3.8-27b:free" has a colon too, but no provider in front of it.
    prefix, _, rest = model.partition(":")
    provider, name = (prefix, rest) if prefix in URLS else (settings.model_provider, model)
    if provider not in URLS:
        raise UnknownProvider(f"Unknown model provider {provider!r}")
    return Provider(provider, URLS[provider], _key(provider)), name


def configured(model: str) -> bool:
    """Whether a model can be called at all: a known provider with its key set."""
    try:
        return bool(resolve(model)[0].key)
    except UnknownProvider:
        return False
