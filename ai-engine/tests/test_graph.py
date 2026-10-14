from phronesis.knowledge.graph.extract import clean
from phronesis.knowledge.graph.store import key
from phronesis.knowledge.graph.tables import engines


def test_one_thing_is_one_key() -> None:
    assert key("Brake pads") == key("brake pad") == "brake pad"
    assert key("Batteries") == "battery"
    # Words that only look plural stay as they are.
    assert [key(w) for w in ("Glass", "exhaust gas", "Chassis")] == ["glass", "exhaust gas", "chassis"]
    assert key("  CV-joint  ") == "cv-joint"


PASSAGE = "A grinding noise when braking means the pads are worn through. Replace the pads and check the discs."


def test_only_links_the_passage_states_and_the_graph_allows() -> None:
    raw = {
        "entities": [
            {"kind": "symptom", "name": "grinding noise when braking", "aliases": ["squealing brakes"]},
            {"kind": "fault", "name": "worn brake pads"},
            {"kind": "repair", "name": "replace brake pads", "skill": "brakes"},
            {"kind": "part", "name": "brake pad", "area": "front_brakes"},
            {"kind": "car", "name": "Toyota Premio"},
        ],
        "relations": [
            {"from": "grinding noise when braking", "rel": "points_to", "to": "worn brake pads",
             "quote": "grinding noise when braking means the pads are worn through"},
            # A fault "causing" a symptom is turned round into the symptom pointing to it.
            {"from": "worn brake pads", "rel": "causes", "to": "grinding noise when braking",
             "quote": "Grinding noise when braking"},
            {"from": "worn brake pads", "rel": "fixed_by", "to": "replace brake pads", "quote": "Replace the pads"},
            # Quote not in the passage: the model's idea, not the source's.
            {"from": "worn brake pads", "rel": "affects", "to": "brake pad", "quote": "pads wear out every 40,000 km"},
            # Wrong kinds for the link.
            {"from": "brake pad", "rel": "points_to", "to": "worn brake pads", "quote": "the pads are worn"},
            {"from": "Toyota Premio", "rel": "affects", "to": "brake pad", "quote": "pads"},
        ],
    }
    entities, relations = clean(raw, PASSAGE)
    assert {e["kind"] for e in entities} == {"symptom", "fault", "repair", "part"}
    assert next(e for e in entities if e["kind"] == "part")["props"] == {"area": "front_brakes"}
    # The reader's aliases are never kept (it lists related things as other names).
    assert all(e["aliases"] == [] for e in entities)
    links = [(r["src"]["name"], r["rel"], r["dst"]["name"]) for r in relations]
    assert links == [
        ("grinding noise when braking", "points_to", "worn brake pads"),
        ("grinding noise when braking", "points_to", "worn brake pads"),
        ("worn brake pads", "fixed_by", "replace brake pads"),
    ]


def test_engine_codes_from_the_infobox() -> None:
    assert engines("1.5 L 1NZ-FE I4; 1.8 L 2ZR-FE I4; 2.0 L 3ZR-FAE I4") == {
        "1NZ-FE": "1.5 L",
        "2ZR-FE": "1.8 L",
        "3ZR-FAE": "2.0 L",
    }
    assert engines("Petrol: 1986 cc M20A-FKS I4 (MXUA80/85)") == {"M20A-FKS": "2.0 L"}
    assert engines("1.5 L L15A7 SOHC i-VTEC I4") == {"L15A7": "1.5 L"}
    assert engines("2.5 L I4-FHEV hybrid") == {}
    assert engines(None) == {}
