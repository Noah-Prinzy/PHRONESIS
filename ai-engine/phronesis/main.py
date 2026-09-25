from fastapi import FastAPI

from phronesis.settings import settings

app = FastAPI(title="Phronesis AI engine")


@app.get("/health")
def health() -> dict[str, str | bool]:
    # The engine is the only service that talks to the model; report whether one is configured.
    return {"status": "ok", "model_configured": bool(settings.model_name)}
