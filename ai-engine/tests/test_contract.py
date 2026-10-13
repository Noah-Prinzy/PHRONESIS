"""What the backend relies on: the engine's routes and the shape of their requests. The
engine can be rebuilt behind them, but these must not change without the backend changing."""

from fastapi.testclient import TestClient

from phronesis.app import app

SPEC = TestClient(app).get("/openapi.json").json()


def test_the_routes_the_backend_calls() -> None:
    routes = {(path, method) for path, ops in SPEC["paths"].items() for method in ops}
    assert routes == {
        ("/health", "get"),
        ("/chat", "post"),
        ("/summarize", "post"),
        ("/speak", "post"),
        ("/transcribe", "post"),
        ("/observe", "post"),
    }


def fields(schema: str) -> set[str]:
    return set(SPEC["components"]["schemas"][schema]["properties"])


def test_request_shapes() -> None:
    assert fields("ChatRequest") == {"messages", "name", "user_id", "mode"}
    assert fields("Turn") == {"role", "content"}
    assert fields("SpeakRequest") == {"text", "voice"}
    assert fields("SummaryRequest") == {"turns"}
    params = {p["name"] for p in SPEC["paths"]["/transcribe"]["post"]["parameters"]}
    assert params == {"format", "x-draft"}
    params = {p["name"] for p in SPEC["paths"]["/observe"]["post"]["parameters"]}
    assert params == {"kind", "format", "x-context"}


def test_health_says_whether_a_model_is_set() -> None:
    body = TestClient(app).get("/health").json()
    assert body["status"] == "ok" and isinstance(body["model_configured"], bool)
