"""Safety gate: decide whether an action needs a human decision before it runs."""
from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Iterable, Optional

CONSEQUENTIAL = re.compile(
    r"place (your )?order|buy now|pay now|complete (purchase|order)|confirm (order|payment|purchase)|"
    r"submit (payment|order)|send (message|email)|delete (account|item|all)|remove account|transfer (money|funds)",
    re.I,
)
SENSITIVE_FIELD = re.compile(r"password|passcode|cvv|cvc|card number|credit card|otp|one.?time|pin\b|ssn|aadhaar", re.I)


@dataclass
class GateResult:
    verdict: str  # ok | confirm | forbid
    reason: str = ""


def check_action(label: str, kind: str, extra_rules: Iterable[str] = (), ask_before_purchase: bool = True) -> GateResult:
    """label: visible name of the target element (plus any text to type). kind: click | input | ..."""
    if kind == "input" and SENSITIVE_FIELD.search(label):
        return GateResult("forbid", "The agent never types passwords, card numbers or one-time codes. Enter it in the browser window yourself.")
    if not ask_before_purchase:
        return GateResult("ok")
    if kind in ("click", "press_enter") and CONSEQUENTIAL.search(label):
        return GateResult("confirm", "Matches the purchase / send / delete rule.")
    for rule in extra_rules:
        if rule and re.search(re.escape(rule), label, re.I):
            return GateResult("confirm", f'Matches your rule "{rule}".')
    return GateResult("ok")
