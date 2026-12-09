"""JSON-lines protocol between the Electron main process and the Python sidecar.

stdout is reserved for protocol events (one JSON object per line). WebTactix
prints freely, so importing this module first redirects every other print to
stderr.

Commands (stdin):  start {goal,url,browser,engine,max_rounds,rules,ask_before_purchase}
                   stop | confirm {id, decision: allow|skip|stop}
Events (stdout):   run_started, constraints, step, confirm_needed, log, run_finished
"""
from __future__ import annotations

import io
import json
import sys
import threading

_real_out = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", newline="\n", write_through=True)
sys.stdout = sys.stderr
try:
    sys.stdin.reconfigure(encoding="utf-8")  # type: ignore[attr-defined]
except Exception:
    pass

_lock = threading.Lock()


def emit_raw(event: dict) -> None:
    line = json.dumps(event, default=str, ensure_ascii=False)
    with _lock:
        _real_out.write(line + "\n")
        _real_out.flush()
