from phronesis.tools.knowledge import _intro, _round, pick_generation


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
