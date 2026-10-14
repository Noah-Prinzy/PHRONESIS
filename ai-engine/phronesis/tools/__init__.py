"""What Phronesis can do besides talk: remember your car, show it to you as a
hologram, put his finding on screen, recommend a garage and book it.

Each tool returns what the model needs to carry on (`result`), what the app
should draw (`card`), and a short `memo` that stays in the conversation, so on
later turns he still knows what he showed and booked ("book it" means that
garage, at that time).
"""

import json
import logging
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

import asyncpg

from phronesis import db
from phronesis.knowledge import search
from phronesis.tools import cars, garages

# Which tools he reaches for shows up beside the requests in the server's log.
log = logging.getLogger("uvicorn.error")

AREAS = [
    "engine",
    "cooling",
    "gearbox",
    "clutch",
    "front_brakes",
    "rear_brakes",
    "front_suspension",
    "rear_suspension",
    "steering",
    "exhaust",
    "battery_electrical",
    "fuel_system",
    "tyres",
    "body",
    "interior",
    "other",
]
URGENCY = ["stop_now", "this_week", "this_month", "when_convenient"]
# Where the hologram can look ("whole" is the entire car), and what can move.
FOCUS = [a for a in AREAS if a not in ("clutch", "other")]
FOCUS.insert(0, "whole")
MOTION = ["none", "wheels", "brakes", "drive", "engine"]
TONES = ["info", "warn", "danger"]
MAX_STEPS = 5
SKILLS = [
    "engine",
    "brakes",
    "clutch",
    "gearbox",
    "suspension",
    "cooling",
    "electrical",
    "battery",
    "diagnostics",
    "tyres",
    "service",
]


def _fn(name: str, description: str, properties: dict, required: list[str]) -> dict:
    return {
        "type": "function",
        "function": {
            "name": name,
            "description": description,
            "parameters": {"type": "object", "properties": properties, "required": required},
        },
    }


SCHEMAS = [
    _fn(
        "car_prices",
        "Real asking prices for a used model in Uganda from this week's listings. Look it up before "
        "you say what a car costs to buy; never guess a price.",
        {
            "model": {"type": "string", "description": "e.g. Premio, Fielder, X-Trail, Forester, C-Class, Range Rover"},
            "year": {"type": "integer", "description": "The year they have in mind, if any"},
        },
        ["model"],
    ),
    _fn(
        "car_facts",
        "Facts about a car model: its specs by generation (engines, gearboxes, drive, size, weight, "
        "years made), what kind of car it is, where it was built, a short summary, and which other "
        "cars share its engines (so engine parts fit both). Give the year when you know it, to get "
        "that generation's specs. Look it up before stating specs or history, or which parts fit.",
        {
            "make": {"type": "string", "description": "e.g. Toyota"},
            "model": {"type": "string", "description": "e.g. Wish"},
            "year": {"type": "integer", "description": "The car's year, if known"},
        },
        ["model"],
    ),
    _fn(
        "part_knowledge",
        "How a car part or system works, from reference articles. Use it when explaining a part "
        "you're less sure about.",
        {"topic": {"type": "string", "description": "e.g. alternator, CV joint, radiator"}},
        ["topic"],
    ),
    _fn(
        "search_knowledge",
        "Search the reference articles by meaning: how a part works or fails, what a symptom can "
        "point to, how a car is built. Ask it in plain words, as the problem is described "
        "(\"knocking when turning\", \"why a CV joint clicks\"). Quote nothing it doesn't say; if "
        "it finds nothing, say you don't have that.",
        {
            "question": {"type": "string", "description": "What to look up, in plain words"},
            "kind": {
                "type": "string",
                "enum": ["part", "model", "manufacturing", "diagnosis"],
                "description": "Narrow to parts, car models, how cars are made or symptom diagnosis notes, when clear",
            },
        },
        ["question"],
    ),
    _fn(
        "show_hologram",
        "Show their car as a hologram while you explain: where a problem is, how a part works, how "
        "fast it goes. Call it BEFORE you speak, with one step per sentence you're about to say (2 to "
        "5); each step plays as you start that sentence. Keep labels short and only state facts you "
        "are sure of.",
        {
            "steps": {
                "type": "array",
                "minItems": 1,
                "maxItems": MAX_STEPS,
                "items": {
                    "type": "object",
                    "properties": {
                        "focus": {"type": "string", "enum": FOCUS, "description": "Where to look"},
                        "label_title": {
                            "type": "string",
                            "description": "Up to 4 words, e.g. Brake pads worn",
                        },
                        "label_detail": {
                            "type": "string",
                            "description": "Up to 8 words, e.g. About 2 mm left",
                        },
                        "tone": {
                            "type": "string",
                            "enum": TONES,
                            "description": "danger for faults, warn for wear",
                        },
                        "motion": {
                            "type": "string",
                            "enum": MOTION,
                            "description": "What moves: drive for speed",
                        },
                        "speed_kmh": {
                            "type": "integer",
                            "description": "With motion drive: the speed to show",
                        },
                    },
                    "required": ["focus"],
                },
            },
        },
        ["steps"],
    ),
    _fn(
        "remember_car",
        "Save the person's car as soon as they tell you what it is, so you know it from now on.",
        {
            "make": {"type": "string", "description": "e.g. Toyota"},
            "model": {"type": "string", "description": "e.g. Premio"},
            "year": {"type": "integer"},
            "engine": {"type": "string", "description": "e.g. 1.8 L"},
            "fuel": {"type": "string", "enum": ["petrol", "diesel", "hybrid", "electric"]},
        },
        ["make", "model"],
    ),
    _fn(
        "show_finding",
        "Put your diagnosis on screen, once you're reasonably sure what's wrong (ask questions first "
        "if you aren't). The card shows the details, so keep what you say about it short.",
        {
            "title": {
                "type": "string",
                "description": "The problem, e.g. Oil leak at the valve cover gasket",
            },
            "area": {"type": "string", "enum": AREAS, "description": "Where on the car it is"},
            "confidence": {
                "type": "integer",
                "minimum": 1,
                "maximum": 5,
                "description": "1 = a guess, 5 = certain",
            },
            "urgency": {"type": "string", "enum": URGENCY},
            "cost_min_ugx": {
                "type": "integer",
                "description": "Typical Kampala cost to fix, low end",
            },
            "cost_max_ugx": {"type": "integer", "description": "High end"},
            "cost_note": {
                "type": "string",
                "description": "What the cost covers, e.g. gasket and labour",
            },
            "basis": {"type": "string", "description": "What it's based on, in one sentence"},
        },
        ["title", "area", "confidence", "urgency"],
    ),
    _fn(
        "recommend_garage",
        "Find the one garage you'd send them to for a job, when they want it fixed. Pass the cost "
        "range from your finding. For 'other garages', exclude the ones already shown.",
        {
            "job": {"type": "string", "description": "e.g. Replace valve cover gasket"},
            "skill": {"type": "string", "enum": SKILLS},
            "estimate_min_ugx": {"type": "integer"},
            "estimate_max_ugx": {"type": "integer"},
            "exclude_garage_ids": {"type": "array", "items": {"type": "string"}},
        },
        ["job", "skill"],
    ),
    _fn(
        "book_garage",
        "Book the garage, only after the person has clearly said yes to that garage and time.",
        {
            "garage_id": {"type": "string"},
            "slot": {
                "type": "string",
                "description": "One of the garage's free slots, exactly as given",
            },
            "job": {"type": "string"},
            "estimate_ugx": {"type": "integer"},
        },
        ["garage_id", "slot", "job"],
    ),
]


@dataclass
class Context:
    user_id: str | None
    now: datetime
    car: dict[str, Any] | None = None
    car_id: str | None = None
    notes: list[str] = field(default_factory=list)


@dataclass
class Outcome:
    result: dict[str, Any]
    card: dict[str, Any] | None = None
    memo: str | None = None


def describe_car(car: dict[str, Any]) -> str:
    parts = [
        str(car.get("year") or ""),
        car["make"],
        car["model"],
        car.get("engine") or "",
        car.get("fuel") or "",
    ]
    return " ".join(p for p in parts if p)


async def load_car(user_id: str | None) -> tuple[str | None, dict[str, Any] | None]:
    """The person's car, if he knows it."""
    if not user_id:
        return None, None
    try:
        pool = await db.pool()
    except db.NoDatabase:
        return None, None
    row = await pool.fetchrow(
        "select id, make, model, year, engine, fuel from car where user_id = $1 order by updated_at desc limit 1",
        user_id,
    )
    if row is None:
        return None, None
    car = {k: row[k] for k in ("make", "model", "year", "engine", "fuel")}
    return str(row["id"]), car


async def run(name: str, arguments: str, ctx: Context) -> Outcome:
    """Carry out one tool call. Failures come back as results, so he can say what went wrong."""
    try:
        args = json.loads(arguments or "{}")
    except json.JSONDecodeError:
        return Outcome({"error": "The arguments weren't valid JSON."})
    log.info("tool %s %s", name, json.dumps(args, ensure_ascii=False)[:200])
    try:
        return await _run(name, args, ctx)
    except db.NoDatabase:
        return Outcome({"error": "There's nowhere to save this right now."})
    except asyncpg.UniqueViolationError:
        return Outcome({"error": "That time was just taken. Offer them the next free one."})
    except (KeyError, ValueError, TypeError) as err:
        return Outcome({"error": f"That didn't work: {err}"})


def _clip(text: Any, words: int) -> str | None:
    if not isinstance(text, str) or not text.strip():
        return None
    return " ".join(text.split()[:words])


def hologram_steps(raw: Any) -> list[dict[str, Any]]:
    """The steps as the app can draw them: known values only, short labels, at most five."""
    steps = []
    for item in raw if isinstance(raw, list) else []:
        if not isinstance(item, dict):
            continue
        focus = item.get("focus") if item.get("focus") in FOCUS else "whole"
        speed = item.get("speed_kmh")
        steps.append(
            {
                "focus": focus,
                "label_title": _clip(item.get("label_title"), 5),
                "label_detail": _clip(item.get("label_detail"), 10),
                "tone": item.get("tone") if item.get("tone") in TONES else "info",
                "motion": item.get("motion") if item.get("motion") in MOTION else "none",
                "speed_kmh": int(speed)
                if isinstance(speed, int | float) and 0 < speed < 400
                else None,
            }
        )
    return steps[:MAX_STEPS]


async def _run(name: str, args: dict[str, Any], ctx: Context) -> Outcome:
    if name == "show_hologram":
        steps = hologram_steps(args.get("steps"))
        if not steps:
            return Outcome({"error": "A hologram needs at least one step."})
        focus = ", ".join(dict.fromkeys(s["focus"] for s in steps))
        return Outcome(
            {"shown": True, "steps": len(steps)},
            {"type": "hologram", "car": ctx.car, "steps": steps},
            f"[On screen: a hologram of their car, showing {focus}]",
        )

    if name == "show_finding":
        card = {
            "type": "finding",
            **{
                k: args.get(k)
                for k in (
                    "title",
                    "area",
                    "confidence",
                    "urgency",
                    "cost_min_ugx",
                    "cost_max_ugx",
                    "cost_note",
                    "basis",
                )
            },
        }
        if ctx.car:
            card["car"] = ctx.car
        cost = ""
        if args.get("cost_min_ugx") and args.get("cost_max_ugx"):
            cost = f", {args['cost_min_ugx']:,}–{args['cost_max_ugx']:,} UGX"
        memo = f"[On screen: your finding — {args['title']} ({args['urgency']}, confidence {args['confidence']}/5{cost})]"
        return Outcome({"shown": True}, card, memo)

    if name in ("car_prices", "car_facts", "part_knowledge", "search_knowledge"):
        pool = await db.pool()
        async with pool.acquire() as conn:
            if name == "car_prices":
                year = args.get("year") if isinstance(args.get("year"), int) else None
                return Outcome(await cars.car_prices(conn, str(args["model"]), year, ctx.now))
            if name == "car_facts":
                year = args.get("year") if isinstance(args.get("year"), int) else None
                return Outcome(
                    await cars.car_facts(conn, args.get("make"), str(args["model"]), year)
                )
            if name == "search_knowledge":
                kind = args.get("kind") if args.get("kind") in ("part", "model", "manufacturing", "diagnosis") else None
                return Outcome(await search.lookup(pool, str(args["question"]), kind))
            return Outcome(await cars.part_knowledge(conn, str(args["topic"])))

    if not ctx.user_id:
        return Outcome({"error": "They aren't signed in, so this can't be saved."})
    pool = await db.pool()

    if name == "remember_car":
        car = {
            "make": args["make"].strip(),
            "model": args["model"].strip(),
            "year": args.get("year"),
            "engine": args.get("engine"),
            "fuel": args.get("fuel"),
        }
        if ctx.car_id:
            await pool.execute(
                """update car set make = $2, model = $3, year = $4, engine = $5, fuel = $6, updated_at = now()
                   where id = $1""",
                ctx.car_id,
                car["make"],
                car["model"],
                car["year"],
                car["engine"],
                car["fuel"],
            )
        else:
            row = await pool.fetchrow(
                """insert into car (user_id, make, model, year, engine, fuel)
                   values ($1, $2, $3, $4, $5, $6) returning id""",
                ctx.user_id,
                car["make"],
                car["model"],
                car["year"],
                car["engine"],
                car["fuel"],
            )
            ctx.car_id = str(row["id"])
        ctx.car = car
        return Outcome(
            {"saved": True, "car": car},
            {"type": "car", "car": car},
            f"[Remembered their car: {describe_car(car)}]",
        )

    if name == "recommend_garage":
        async with pool.acquire() as conn:
            garage = await garages.recommend(
                conn,
                ctx.car["make"] if ctx.car else None,
                args["skill"],
                args.get("estimate_min_ugx"),
                args.get("estimate_max_ugx"),
                args.get("exclude_garage_ids") or [],
                ctx.now,
            )
        if garage is None:
            return Outcome({"error": "No other garages to suggest."})
        card = {"type": "garage", "job": args["job"], "garage": garage}
        estimate = f", estimate {garage['estimate_ugx']:,} UGX" if garage["estimate_ugx"] else ""
        memo = (
            f"[On screen: garage {garage['name']} (id {garage['id']}), {garage['area']}{estimate}, "
            f"for: {args['job']}; free slots: {', '.join(garage['slots'])}]"
        )
        return Outcome(garage, card, memo)

    if name == "book_garage":
        # The garage confirms by phone, so the number is confirmed first (once, at the first booking).
        who = await pool.fetchrow(
            'select "phoneNumber" as phone, "phoneNumberVerified" as confirmed from "user" where id = $1',
            ctx.user_id,
        )
        if not who or not who["confirmed"]:
            phone = who["phone"] if who else None
            return Outcome(
                {"needs_confirmed_phone": True, "phone": phone},
                {"type": "verify_phone", "phone": phone},
                "[Asked them to confirm their phone number before booking]",
            )
        slot = datetime.fromisoformat(args["slot"])
        async with pool.acquire() as conn:
            booking = await garages.book(
                conn,
                ctx.user_id,
                args["garage_id"],
                slot,
                args["job"],
                args.get("estimate_ugx"),
                ctx.car_id,
            )
        memo = f"[Booked: {booking['garage']}, {booking['slot']}, {booking['job']} (booking {booking['id']})]"
        return Outcome({"booked": True, **booking}, {"type": "booking", "booking": booking}, memo)

    return Outcome({"error": f"There's no tool called {name}."})
