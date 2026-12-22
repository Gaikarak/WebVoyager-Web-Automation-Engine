import asyncio
import io
import json

import pytest
from engine import context, protocol


@pytest.fixture
def ctx(tmp_path, monkeypatch):
    out = io.StringIO()
    monkeypatch.setattr(protocol, "_real_out", out)
    monkeypatch.setattr(context, "ROOT", tmp_path)
    monkeypatch.setattr(context, "CONFIRM_TIMEOUT_S", 0.2)
    c = context.RunContext({"goal": "g", "url": "https://x.y"})
    c.out = out
    yield c
    c.close()


def events(ctx):
    return [json.loads(x) for x in ctx.out.getvalue().splitlines()]


def test_events_go_to_stdout_protocol_and_to_the_run_file(ctx):
    ctx.emit("log", level="info", msg="hello")
    (ev,) = events(ctx)
    assert ev["type"] == "log" and ev["runId"] == ctx.run_id and ev["msg"] == "hello"
    saved = (ctx.run_dir / "events.jsonl").read_text(encoding="utf-8").splitlines()
    assert json.loads(saved[0])["msg"] == "hello"


def test_confirmation_returns_the_users_decision_and_announces_it_resolved(ctx):
    async def go():
        t = asyncio.create_task(ctx.ask_confirm({"action": "click Buy now"}))
        await asyncio.sleep(0.02)
        cid = next(iter(ctx._pending))
        ctx.resolve_confirm(cid, "allow")
        return await t

    assert asyncio.run(go()) == "allow"
    kinds = [e["type"] for e in events(ctx)]
    assert kinds == ["confirm_needed", "confirm_resolved"]
    assert events(ctx)[1]["decision"] == "allow" and events(ctx)[1]["id"] == events(ctx)[0]["id"]


def test_unanswered_confirmation_skips_and_tells_the_ui_to_close_its_dialog(ctx):
    assert asyncio.run(ctx.ask_confirm({"action": "click Buy now"})) == "skip"
    last = events(ctx)[-1]
    assert last["type"] == "confirm_resolved" and last["decision"] == "skip" and last["timedOut"] is True


def test_unknown_decisions_and_stale_ids_are_safe(ctx):
    async def go():
        t = asyncio.create_task(ctx.ask_confirm({}))
        await asyncio.sleep(0.02)
        ctx.resolve_confirm("not-an-id", "allow")  # ignored
        ctx.resolve_confirm(next(iter(ctx._pending)), "format-disk")  # not a valid decision -> skip
        return await t

    assert asyncio.run(go()) == "skip"


def test_close_is_idempotent(ctx):
    ctx.close()
    ctx.close()
