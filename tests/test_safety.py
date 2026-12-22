import pytest
from engine.safety import check_action


@pytest.mark.parametrize("field", ["Password", "Confirm password", "confirmPassword", "user_password", "CVV", "Card number",
                                   "Credit card", "One-time code", "OTP", "login_otp", "PIN", "Aadhaar number", "SSN"])
def test_sensitive_fields_are_never_typed_into(field):
    assert check_action(field, "input").verdict == "forbid"


@pytest.mark.parametrize("typed", ["footprint reviews", "hotpot recipes", "spin class", "classname generator",
                                   "laptop under 50000", "how to reset a password", "pin board ideas"])
def test_words_inside_typed_text_do_not_block_a_normal_field(typed):
    # The gate looks at the field being typed into, not at the words typed. Searches must keep working.
    assert check_action("Search box", "input", text=typed).verdict == "ok"


def test_short_keywords_match_whole_words_only():
    for field in ["Spinner", "Shopping options", "Hotpot filter", "Classname"]:
        assert check_action(field, "input").verdict == "ok", field


def test_a_typed_card_number_is_refused_even_in_an_innocent_field():
    assert check_action("Search box", "input", text="4111 1111 1111 1111").verdict == "forbid"
    assert check_action("Notes", "input", text="4111-1111-1111-1111").verdict == "forbid"
    # a long number that is not a valid card (fails the Luhn check) is just a number
    assert check_action("Search box", "input", text="4111 1111 1111 1112").verdict == "ok"
    assert check_action("Search box", "input", text="order 2024 1234").verdict == "ok"


@pytest.mark.parametrize("label", ["Place your order", "Buy now", "Buy it now", "Pay now", "Complete purchase", "Send message",
                                   "Delete account", "Transfer funds", "Confirm payment"])
def test_consequential_clicks_need_confirmation(label):
    assert check_action(label, "click").verdict == "confirm"
    assert check_action(label, "press_enter").verdict == "confirm"


def test_ordinary_clicks_pass_and_typing_is_not_treated_as_consequential():
    assert check_action("Add to cart", "click").verdict == "ok"
    assert check_action("Search box", "input", text="buy now pay later deals").verdict == "ok"


def test_purchase_confirmation_can_be_turned_off():
    assert check_action("Place your order", "click", ask_before_purchase=False).verdict == "ok"


def test_custom_rules_are_trimmed_and_blank_ones_ignored():
    assert check_action("Add to cart", "click", extra_rules=[" ", "", "\t"]).verdict == "ok"
    r = check_action("Subscribe to newsletter", "click", extra_rules=["  subscribe  "])
    assert r.verdict == "confirm" and '"subscribe"' in r.reason


def test_custom_rules_still_apply_when_purchase_confirmation_is_off():
    assert check_action("Delete my cart", "click", extra_rules=["delete my cart"], ask_before_purchase=False).verdict == "confirm"


def test_forbid_wins_over_everything():
    assert check_action("Password", "input", extra_rules=["password"], ask_before_purchase=False).verdict == "forbid"
