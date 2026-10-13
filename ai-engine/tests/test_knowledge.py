import asyncio

from phronesis.knowledge import search
from phronesis.knowledge.reranker import RerankError
from phronesis.knowledge.search import _best
from phronesis.tools.cars import (
    _intro,
    _round,
    fuel_figures,
    pick_generation,
    pick_listing_year,
)


def test_prices_round_the_way_people_say_them() -> None:
    assert _round(32_487_500) == 32_500_000
    assert _round(48_912_000) == 48_900_000


def test_summaries_stop_at_a_sentence_before_the_first_section() -> None:
    text = "The Wish is a compact MPV. " * 40 + "\n== History ==\nMore."
    out = _intro(text, 200)
    assert out.endswith(".") and len(out) <= 200 and "History" not in out
    assert _intro("Short intro.\n== Specs ==\nx") == "Short intro."


def test_a_year_finds_its_generation() -> None:
    gens = [
        {"generation": "E120", "year_from": 2000, "year_to": 2017},
        {"generation": "E140", "year_from": 2006, "year_to": 2020},
        {"generation": "E160", "year_from": 2012, "year_to": None},
    ]
    assert pick_generation(gens, 2003)["generation"] == "E120"
    # Overlapping years: most cars of that year are the newer one.
    assert pick_generation(gens, 2008)["generation"] == "E140"
    assert pick_generation(gens, 2024)["generation"] == "E160"
    assert pick_generation(gens, 1995) is None


def test_the_fuel_list_that_speaks_for_their_car() -> None:
    lists = [2012, 2013, 2016, 2019]
    assert pick_listing_year(lists, 2014) == 2016  # the first list from their car's year on
    assert pick_listing_year(lists, 2008, until=2021) == 2012  # older, but the same generation
    assert pick_listing_year(lists, 2004, until=2007) is None  # generation ended before the lists
    assert pick_listing_year(lists, None) == 2019


def test_fuel_figures_per_engine() -> None:
    def row(litres: float, lo: float, hi: float) -> dict:
        return {
            "fuel": "petrol",
            "displacement_l": litres,
            "drive": "2WD",
            "km_per_l_min": lo,
            "km_per_l_max": hi,
        }

    out = fuel_figures([row(1.5, 18.2, 18.2), row(1.8, 16.0, 16.4), row(1.8, 15.6, 16.0)])
    assert out[0] == {
        "engine": "1.5 L petrol",
        "drive": "2WD",
        "km_per_litre": "18.2",
        "litres_per_100km": "5.5",
    }
    assert out[1]["km_per_litre"] == "15.6–16.4" and out[1]["litres_per_100km"] == "6.1–6.4"


ROWS = [
    {"title": "Exhaust system", "heading": None, "content": "Pipes."},
    {
        "title": "Catalytic converter",
        "heading": "Unwanted reactions",
        "content": "Rotten egg smell.",
    },
    {"title": "Muffler", "heading": None, "content": "Quiet."},
]


def test_reranker_puts_the_best_passage_first(monkeypatch) -> None:
    async def fake(question: str, texts: list[str]) -> list[float]:
        return [1.0 if "Rotten" in t else 0.0 for t in texts]

    monkeypatch.setattr(search.settings, "reranker_enabled", True)
    monkeypatch.setattr(search, "rerank", fake)
    out = asyncio.run(_best("exhaust smells like rotten eggs", ROWS, 2))
    assert [r["title"] for r in out] == ["Catalytic converter", "Exhaust system"]


def test_search_keeps_its_order_when_the_reranker_cant_run(monkeypatch) -> None:
    async def broken(question: str, texts: list[str]) -> list[float]:
        raise RerankError("offline")

    monkeypatch.setattr(search.settings, "reranker_enabled", True)
    monkeypatch.setattr(search, "rerank", broken)
    out = asyncio.run(_best("anything", ROWS, 2))
    assert [r["title"] for r in out] == ["Exhaust system", "Catalytic converter"]


def test_notes_split_at_each_title_and_drop_comments() -> None:
    from phronesis.knowledge.notes import parse

    text = "<!-- not for him -->\n\n# One\nFirst.\n\n== A ==\nBody.\n\n# Two\nSecond.\n"
    assert parse(text) == [("One", "First.\n\n== A ==\nBody."), ("Two", "Second.")]


def test_symptom_questions_are_searched_for_him_and_the_rest_are_not() -> None:
    from phronesis.brain.recall import worth_searching

    assert worth_searching("The engine knocks, and it gets louder when I accelerate.")
    assert worth_searching("why does my car pull to the left")
    assert not worth_searching("yes please book it")  # too short, no symptom
    assert not worth_searching("How much does a 2010 Toyota Premio cost?")  # a price lookup
    assert not worth_searching("What's the fuel consumption of a Premio with a rough idle?")
