from phronesis.tools.knowledge import _intro, _round


def test_prices_round_the_way_people_say_them() -> None:
    assert _round(32_487_500) == 32_500_000
    assert _round(48_912_000) == 48_900_000


def test_summaries_stop_at_a_sentence_before_the_first_section() -> None:
    text = "The Wish is a compact MPV. " * 40 + "\n== History ==\nMore."
    out = _intro(text, 200)
    assert out.endswith(".") and len(out) <= 200 and "History" not in out
    assert _intro("Short intro.\n== Specs ==\nx") == "Short intro."
