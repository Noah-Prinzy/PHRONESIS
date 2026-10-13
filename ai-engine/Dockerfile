FROM python:3.12-slim
COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv
WORKDIR /app
COPY pyproject.toml uv.lock* ./
RUN uv sync --no-dev
COPY phronesis ./phronesis
# The embedding model (~200 MB) goes in the image, so a cold start doesn't download it.
RUN uv run --no-dev python -c "from phronesis.knowledge.embeddings import _load; _load()"
# The reranker (~90 MB) too.
RUN uv run --no-dev python -c "from phronesis.knowledge.reranker import _load; _load()"
EXPOSE 8000
CMD ["uv", "run", "--no-dev", "uvicorn", "phronesis.app:app", "--host", "0.0.0.0", "--port", "8000"]
