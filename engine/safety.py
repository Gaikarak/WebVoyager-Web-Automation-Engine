"""Safety gate: decide whether an action needs a human decision before it runs.

The gate looks at *which field* the agent is acting on (`label`) and, separately, at *what it types* (`text`).
Keywords are matched against the field, never against typed text, so a search for "footprint reviews" is not
mistaken for an one-time-password field. Typed text is only checked for something that looks like a card number.
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Iterable

CONSEQUENTIAL = re.compile(
    r"place (your )?order|buy (it )?now|pay now|complete (purchase|order)|confirm (order|payment|purchase)|"
    r"submit (payment|order)|send (message|email)|delete (account|item|all)|remove account|transfer (money|funds)",
    re.I,
)
# Long tokens are safe to match inside a longer name (confirmPassword, user_password). Short ones must stand alone:
# the letter lookarounds keep "otp" out of "hotpot" and "pin" out of "spin" while still matching "login_otp".
SENSITIVE_FIELD = re.compile(
    r"password|passcode|passphrase|card number|credit card|debit card|aadhaar|one[\s-]?time"
    r"|(?<![a-z])(?:cvv|cvc|otp|pin|ssn)(?![a-z])",
    re.I,
)
_CARD_CANDIDATE = re.compile(r"(?<![\d])(?:\d[ -]?){12,18}\d(?![\d])")


@dataclass
class GateResult:
    verdict: str  # ok | confirm | forbid
    reason: str = ""


def _split_camel(s: str) -> str:
    return re.sub(r"(?<=[a-z])(?=[A-Z])", " ", s)


def _luhn_ok(digits: str) -> bool:
    total, flip = 0, False
    for ch in reversed(digits):
        d = int(ch)
        if flip:
            d *= 2
            if d > 9:
                d -= 9
        total += d
        flip = not flip
    return total % 10 == 0


def looks_like_card_number(text: str) -> bool:
    for m in _CARD_CANDIDATE.finditer(text):
        digits = re.sub(r"\D", "", m.group())
        if 13 <= len(digits) <= 19 and _luhn_ok(digits):
            return True
    return False


def check_action(label: str, kind: str, extra_rules: Iterable[str] = (), ask_before_purchase: bool = True, text: str = "") -> GateResult:
    """label: visible name of the target element. kind: click | input | press_enter | ... text: what would be typed."""
    if kind == "input":
        if SENSITIVE_FIELD.search(_split_camel(label)):
            return GateResult("forbid", "The agent never types passwords, card numbers or one-time codes. Enter it in the browser window yourself.")
        if text and looks_like_card_number(text):
            return GateResult("forbid", "The text to type looks like a payment card number. The agent never types card numbers. Enter it in the browser window yourself.")
    if ask_before_purchase and kind in ("click", "press_enter") and CONSEQUENTIAL.search(label):
        return GateResult("confirm", "Matches the purchase / send / delete rule.")
    target = f"{label} {text}".strip()
    for rule in extra_rules:
        rule = (rule or "").strip()
        if rule and re.search(re.escape(rule), target, re.I):
            return GateResult("confirm", f'Matches your rule "{rule}".')
    return GateResult("ok")
