from phronesis.knowledge.chunking import MAX, chunk
from phronesis.knowledge.embeddings import document, to_sql

ARTICLE = (
    "A CV joint is a joint in the drive shaft. " * 12
    + "\n== Failure ==\n"
    + "A clicking noise when turning means the outer joint is worn. " * 30
    + "\n== See also ==\n* Differential\n"
    + "\n== Maintenance ==\nCheck the rubber boots for splits and grease.\n"
)


def test_an_article_is_cut_by_heading_and_in_reading_order() -> None:
    parts = chunk("CV joint", ARTICLE)
    headings = [h for h, _ in parts]
    assert headings[0] is None
    assert "Failure" in headings and "Maintenance" in headings
    assert headings.index("Failure") < headings.index("Maintenance")


def test_lists_of_links_are_not_knowledge() -> None:
    assert all(h != "See also" and "Differential" not in b for h, b in chunk("CV joint", ARTICLE))


def test_no_passage_is_too_long_and_none_lose_words() -> None:
    parts = chunk("CV joint", ARTICLE)
    assert all(len(b) <= MAX + 400 for _, b in parts)
    assert sum(b.count("clicking noise") for h, b in parts if h == "Failure") == 30


def test_a_scrap_joins_the_passage_before_it() -> None:
    parts = chunk("Brake", "Intro text. " * 20 + "\n== Wear ==\n" + "Pads wear down. " * 70 + "\nTiny.")
    assert not any(b == "Tiny." for _, b in parts)


def test_nothing_to_cut() -> None:
    assert chunk("Empty", "") == []


def test_vectors_are_written_the_way_the_database_reads_them() -> None:
    assert to_sql([0.5, -0.25]) == "[0.500000,-0.250000]"


def test_a_passage_is_read_with_its_title_in_front() -> None:
    assert document("Ball joint", "Failure", "It clicks.") == "title: Ball joint — Failure | text: It clicks."
    assert document("Ball joint", None, "It pivots.") == "title: Ball joint | text: It pivots."
