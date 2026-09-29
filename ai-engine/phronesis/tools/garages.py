"""Garages: which one he'd send you to, when they're free, and booking it."""

from datetime import datetime, timedelta, timezone

import asyncpg

KAMPALA = timezone(timedelta(hours=3))
# Garages take cars in two-hour slots, Monday to Saturday.
SLOT_HOURS = (8, 10, 12, 14, 16)


def upcoming_slots(now: datetime, taken: set[datetime], count: int = 3) -> list[datetime]:
    """The next free slots, starting at least two hours from now (Kampala time)."""
    local = now.astimezone(KAMPALA) + timedelta(hours=2)
    day = local.replace(minute=0, second=0, microsecond=0)
    found: list[datetime] = []
    for _ in range(14):
        if day.weekday() != 6:  # closed on Sundays
            for hour in SLOT_HOURS:
                slot = day.replace(hour=hour)
                if slot >= local and slot not in taken:
                    found.append(slot)
                    if len(found) == count:
                        return found
        day = (day + timedelta(days=1)).replace(hour=0)
    return found


def score(garage: asyncpg.Record, make: str | None, skill: str) -> float:
    """How well a garage suits the job: can they do it, do they know the car, rating, distance, price."""
    s = float(garage["rating"]) * 2
    if skill in garage["skills"]:
        s += 4
    if make and any(m.lower() == make.lower() for m in garage["makes"]):
        s += 3
    s -= float(garage["distance_km"]) / 6
    s -= (float(garage["price_factor"]) - 1) * 2
    return s


async def recommend(
    conn: asyncpg.Connection,
    make: str | None,
    skill: str,
    estimate_min: int | None,
    estimate_max: int | None,
    exclude: list[str],
    now: datetime,
) -> dict | None:
    rows = await conn.fetch("select * from garage where not (id = any($1::text[]))", exclude)
    if not rows:
        return None
    best = max(rows, key=lambda g: score(g, make, skill))
    taken = {
        r["slot"]
        for r in await conn.fetch(
            "select slot from booking where garage_id = $1 and status = 'booked' and slot > $2",
            best["id"],
            now,
        )
    }
    estimate = None
    if estimate_min and estimate_max:
        estimate = round((estimate_min + estimate_max) / 2 * float(best["price_factor"]), -4)
    return {
        "id": best["id"],
        "name": best["name"],
        "area": best["area"],
        "distance_km": float(best["distance_km"]),
        "rating": float(best["rating"]),
        "reviews": best["reviews"],
        "about": best["about"],
        "sample": best["sample"],
        "estimate_ugx": int(estimate) if estimate else None,
        "slots": [s.isoformat() for s in upcoming_slots(now, taken)],
    }


async def book(
    conn: asyncpg.Connection,
    user_id: str,
    garage_id: str,
    slot: datetime,
    job: str,
    estimate: int | None,
    car_id: str | None,
) -> dict:
    garage = await conn.fetchrow("select name, area from garage where id = $1", garage_id)
    if garage is None:
        raise ValueError(f"No garage {garage_id!r}")
    row = await conn.fetchrow(
        """insert into booking (user_id, garage_id, car_id, job, slot, estimate_ugx)
           values ($1, $2, $3, $4, $5, $6) returning id""",
        user_id,
        garage_id,
        car_id,
        job,
        slot,
        estimate,
    )
    return {
        "id": str(row["id"]),
        "garage": garage["name"],
        "area": garage["area"],
        "job": job,
        "slot": slot.astimezone(KAMPALA).isoformat(),
        "estimate_ugx": estimate,
        "pay": "At the garage",
    }
