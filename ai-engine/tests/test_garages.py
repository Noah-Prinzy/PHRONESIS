from datetime import datetime

from phronesis.tools.garages import KAMPALA, upcoming_slots


def test_first_free_slots_start_two_hours_ahead() -> None:
    now = datetime(2026, 9, 25, 9, 30, tzinfo=KAMPALA)  # a Friday
    slots = upcoming_slots(now, set())
    assert [s.hour for s in slots] == [12, 14, 16]


def test_skips_taken_slots_sundays_and_closed_hours() -> None:
    now = datetime(2026, 9, 26, 15, 0, tzinfo=KAMPALA)  # Saturday afternoon
    taken = {datetime(2026, 9, 28, 8, 0, tzinfo=KAMPALA)}
    slots = upcoming_slots(now, taken)
    # Nothing left on Saturday, closed Sunday, Monday 8:00 taken.
    assert slots[0] == datetime(2026, 9, 28, 10, 0, tzinfo=KAMPALA)
