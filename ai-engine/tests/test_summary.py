from phronesis.conversation.persona import system_prompt
from phronesis.conversation.summary import parse, transcript


def test_reads_the_title_and_summary_even_when_wrapped() -> None:
    text = 'Here you go:\n```json\n{"title": "Squealing brakes · 2010 Premio", "summary": "Worn pads."}\n```'
    assert parse(text) == {"title": "Squealing brakes · 2010 Premio", "summary": "Worn pads."}
    assert parse("no json here") is None
    assert parse('{"summary": "no title"}') is None


def test_the_transcript_names_who_said_what() -> None:
    turns = [{"role": "user", "content": "My brakes squeal."}, {"role": "assistant", "content": "Worn pads."}]
    assert transcript(turns) == "Driver: My brakes squeal.\nPhronesis: Worn pads."


def test_he_remembers_earlier_conversations_only_when_there_are_some() -> None:
    assert "earlier conversations" not in system_prompt("Noah")
    prompt = system_prompt("Noah", memories=["30 Sep 2026: They booked Kato Auto for Friday."])
    assert "- 30 Sep 2026: They booked Kato Auto for Friday." in prompt
