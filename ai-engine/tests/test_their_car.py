from phronesis.brain.their_car import find

MODELS = (
    ("Toyota", "Premio"),
    ("Toyota", "Land Cruiser"),
    ("Toyota", "Land Cruiser Prado"),
    ("Toyota", "Wish"),
    ("Toyota", "Harrier"),
    ("Honda", "Fit"),
    ("Nissan", "X-Trail"),
)


def test_a_car_named_as_theirs() -> None:
    assert find("My 2012 Toyota Premio grinds when I brake.", MODELS) == {
        "make": "Toyota",
        "model": "Premio",
        "year": 2012,
    }
    assert find("I drive a 2008 Honda Fit.", MODELS) == {"make": "Honda", "model": "Fit", "year": 2008}
    assert find("my car is an x-trail and the AC is weak", MODELS) == {"make": "Nissan", "model": "X-Trail"}
    # The longest name wins.
    assert find("Our land cruiser prado overheats", MODELS)["model"] == "Land Cruiser Prado"


def test_cars_that_are_not_theirs() -> None:
    assert find("How much is a Harrier these days?", MODELS) is None
    assert find("My brother's Harrier pulls left.", MODELS) is None
    # Too far from "my" to be the car it names.
    assert find("My mechanic told me last week that most people who drive a Premio see this", MODELS) is None


def test_model_names_that_are_everyday_words_need_a_make_or_year() -> None:
    assert find("My wish is a quieter car.", MODELS) is None
    assert find("My 2005 Wish shakes at idle.", MODELS) == {"make": "Toyota", "model": "Wish", "year": 2005}
    assert find("My Toyota Wish shakes at idle.", MODELS)["model"] == "Wish"
