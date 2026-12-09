"""Sidecar entry point. Run:  python -u engine/sidecar.py --engine mock|webtactix

Reads JSON commands on stdin, writes JSON events on stdout (see protocol.py).
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from engine import protocol  # noqa: E402,F401  (must be first: redirects print to stderr)

import argparse  # noqa: E402
import asyncio  # noqa: E402
import json  # noqa: E402
import threading  # noqa: E402
import traceback  # noqa: E402
from typing import Any, Dict  # noqa: E402

from engine.context import RunContext  # noqa: E402


def _load_engine(name: str):
    if name == "webtactix":
        from engine import webtactix_engine as eng
    elif name == "browsercheck":
        from engine import browser_check as eng
    else:
        from engine import mock_engine as eng
    return eng


async def _run(ctx: RunContext, cfg: Dict[str, Any], engine_name: str) -> None:
    ctx.emit("run_started", goal=cfg["goal"], url=cfg["url"], browser=cfg.get("browser", "chrome"), engine=engine_name)
    status, verdict, evidence = "error", "error", ""
    try:
        result = await _load_engine(engine_name).run(ctx, cfg)
        status, verdict, evidence = result["status"], result.get("verdict", ""), result.get("evidence", "")
        extra = {k: v for k, v in result.items() if k not in ("status", "verdict", "evidence")}
    except asyncio.CancelledError:
        status, verdict, evidence, extra = "stopped", "stopped", ctx.stop_reason, {}
    except Exception as e:  # noqa: BLE001
        traceback.print_exc()
        status, verdict, evidence, extra = "error", "error", f"{type(e).__name__}: {e}", {}
    ctx.emit("run_finished", status=status, verdict=verdict, evidence=evidence, durationS=ctx.elapsed(), **extra)


async def main(engine_name: str) -> None:
    loop = asyncio.get_running_loop()
    q: asyncio.Queue = asyncio.Queue()

    def reader() -> None:
        for line in sys.stdin:
            line = line.strip()
            if not line:
                continue
            try:
                loop.call_soon_threadsafe(q.put_nowait, json.loads(line))
            except json.JSONDecodeError:
                continue
        loop.call_soon_threadsafe(q.put_nowait, {"cmd": "quit"})

    threading.Thread(target=reader, daemon=True).start()
    ctx = None
    task = None
    while True:
        msg = await q.get()
        cmd = msg.get("cmd")
        if cmd == "start" and (task is None or task.done()):
            ctx = RunContext(msg)
            name = msg.get("engine") or engine_name
            task = asyncio.create_task(_run(ctx, msg, name))
            ctx.task = task
        elif cmd == "stop" and ctx:
            ctx.cancel_run("Stopped by user")
        elif cmd == "confirm" and ctx:
            ctx.resolve_confirm(str(msg.get("id")), str(msg.get("decision")))
        elif cmd == "quit":
            if task and not task.done():
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)
            break
        if task is not None and task.done() and cmd == "stop":
            break


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--engine", default="mock")
    args = ap.parse_args()
    asyncio.run(main(args.engine))
