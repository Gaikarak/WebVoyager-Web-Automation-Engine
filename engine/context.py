"""Per-run context: event emission, persistence, confirmations, cancellation."""
from __future__ import annotations

import asyncio
import json
import time
import uuid
from typing import Any, Dict, Optional

from . import protocol
from .config import ROOT

CONFIRM_TIMEOUT_S = 60


class RunContext:
    def __init__(self, cfg: Dict[str, Any]) -> None:
        self.cfg = cfg
        self.run_id = time.strftime("%Y%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:6]
        self.run_dir = ROOT / "runs" / self.run_id
        self.run_dir.mkdir(parents=True, exist_ok=True)
        self.t0 = time.perf_counter()
        self.task: Optional[asyncio.Task] = None
        self.stop_reason = "Stopped by user"
        self._pending: Dict[str, asyncio.Future] = {}
        self._events = (self.run_dir / "events.jsonl").open("a", encoding="utf-8")
        self._closed = False

    def elapsed(self) -> float:
        return round(time.perf_counter() - self.t0, 1)

    def emit(self, type_: str, **data: Any) -> None:
        ev = {"type": type_, "runId": self.run_id, "t": self.elapsed(), **data}
        if not self._closed:
            self._events.write(json.dumps(ev, default=str, ensure_ascii=False) + "\n")
            self._events.flush()
        protocol.emit_raw(ev)

    def log(self, msg: str, level: str = "info") -> None:
        self.emit("log", level=level, msg=msg)

    def cancel_run(self, reason: str) -> None:
        self.stop_reason = reason
        if self.task and not self.task.done():
            self.task.cancel()

    async def ask_confirm(self, payload: Dict[str, Any]) -> str:
        """Pause the agent and wait for the user. Returns allow | skip | stop. No answer means skip."""
        cid = uuid.uuid4().hex[:8]
        fut: asyncio.Future = asyncio.get_running_loop().create_future()
        self._pending[cid] = fut
        self.emit("confirm_needed", id=cid, timeoutS=CONFIRM_TIMEOUT_S, **payload)
        decision, timed_out = "skip", False
        try:
            decision = await asyncio.wait_for(fut, CONFIRM_TIMEOUT_S)
        except asyncio.TimeoutError:
            timed_out = True
        finally:
            self._pending.pop(cid, None)
            # Tell the UI the question is closed, so it never keeps showing a dialog nobody can act on.
            self.emit("confirm_resolved", id=cid, decision=decision, timedOut=timed_out)
        return decision

    def resolve_confirm(self, cid: str, decision: str) -> None:
        fut = self._pending.get(cid)
        if fut and not fut.done():
            fut.set_result(decision if decision in ("allow", "skip", "stop") else "skip")

    def close(self) -> None:
        if not self._closed:
            self._closed = True
            self._events.close()
