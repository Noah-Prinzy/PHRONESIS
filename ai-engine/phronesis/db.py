"""The engine's connection to Postgres. The backend owns the schema (its
migrations); the engine reads and writes the tables his tools need."""

import asyncpg

from phronesis.settings import settings

_pool: asyncpg.Pool | None = None


class NoDatabase(Exception):
    """DATABASE_URL isn't set, so there's nothing to remember things in."""


async def pool() -> asyncpg.Pool:
    global _pool
    if _pool is None:
        if not settings.database_url:
            raise NoDatabase("No DATABASE_URL is set")
        _pool = await asyncpg.create_pool(settings.database_url, min_size=1, max_size=5)
    return _pool
