from phronesis.conversation.speech import SpeechGate, is_planning


def test_notes_to_himself_are_not_speech() -> None:
    for s in [
        "The user is asking about brake pads.",
        "User wants a price.",
        "So I should call car_prices.",
        "I need to respond to the user with the garage.",
        "Let me call the tool.",
        "Plan: look up the price, then answer.",
    ]:
        assert is_planning(s), s


def test_ordinary_speech_gets_through() -> None:
    for s in [
        "It's very likely your brake pads.",
        "I should warn you: don't drive it far.",
        "Let me know if it squeals again.",
        "Users of the Premio often see this.",
        "Sellers are asking about 26 million shillings.",
    ]:
        assert not is_planning(s), s


def test_sentences_wait_until_finished_and_thinking_waits_until_closed() -> None:
    gate = SpeechGate()
    assert gate.feed("It's the gas") == ""
    assert gate.feed("ket. Now") == "It's the gasket. "
    assert gate.feed(" <think>hmm") == ""
    assert gate.feed(" ok</think> the price? ") == "Now the price? "
    assert gate.flush() == ""


def test_a_half_sentence_before_a_tool_is_thinking() -> None:
    gate = SpeechGate()
    gate.feed("Right. Checking the price of")
    assert gate.drop() == ""
    gate.feed("Here it is.")
    assert gate.drop() == "Here it is. "
