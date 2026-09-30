from phronesis.tools.knowledge import (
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
