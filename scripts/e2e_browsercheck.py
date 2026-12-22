"""End-to-end check of the engine sidecar with a real headless browser (no LLM, no API key).

    python scripts/e2e_browsercheck.py

Serves a small known page on localhost, starts `engine/sidecar.py --engine browsercheck` exactly as the Electron app
does, sends a `start` command over stdin and reads the JSON events from stdout. Asserts that the run launches the
browser, opens the page, reads its structure correctly, scrolls, writes a screenshot per step and finishes with success.
Exits non-zero on any deviation.
"""

from __future__ import annotations

import http.server
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PAGE = """<!doctype html><title>Fixture shop</title><h1>Fixture shop</h1><h2>Deals</h2>
<a href="#a">one</a> <a href="#b">two</a> <a href="#c">three</a>
<button>Add to cart</button> <input name=q> <input name=email>
<div style="height:3000px">tall content so scrolling has somewhere to go</div>"""


def serve(directory: str) -> tuple[http.server.ThreadingHTTPServer, int]:
    handler = lambda *a, **k: http.server.SimpleHTTPRequestHandler(*a, directory=directory, **k)  # noqa: E731
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, srv.server_address[1]


def main() -> int:
    checks: list[tuple[bool, str]] = []

    def check(ok: bool, text: str) -> None:
        checks.append((ok, text))
        print(("PASS  " if ok else "FAIL  ") + text)

    with tempfile.TemporaryDirectory() as d:
        (Path(d) / "index.html").write_text(PAGE, encoding="utf-8")
        srv, port = serve(d)
        url = f"http://127.0.0.1:{port}/index.html"
        print(f"# sidecar end-to-end check, real headless Chromium, page {url}\n")
        env = {**os.environ, "WV_HEADLESS": "1", "PYTHONIOENCODING": "utf-8"}
        p = subprocess.Popen(
            [sys.executable, "-u", str(ROOT / "engine" / "sidecar.py"), "--engine", "browsercheck"],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8", env=env, cwd=ROOT,
        )
        start = {"cmd": "start", "goal": "check the browser pipeline", "url": url, "browser": "chromium", "engine": "browsercheck"}
        p.stdin.write(json.dumps(start) + "\n")
        p.stdin.flush()
        events, deadline = [], time.time() + 120
        while time.time() < deadline:
            line = p.stdout.readline()
            if not line:
                break
            ev = json.loads(line)
            events.append(ev)
            if ev["type"] == "step":
                print(f"  step {ev['index']}: {ev['title']} -> {ev['pageSummary']}")
            if ev["type"] == "run_finished":
                break
        try:
            p.stdin.write(json.dumps({"cmd": "quit"}) + "\n")
            p.stdin.flush()
        except OSError:
            pass
        try:
            p.wait(30)
        except subprocess.TimeoutExpired:
            p.kill()
        srv.shutdown()
        print()

    types = [e["type"] for e in events]
    steps = [e for e in events if e["type"] == "step"]
    fin = next((e for e in events if e["type"] == "run_finished"), {})
    check(types[:1] == ["run_started"], f"first event is run_started ({types[:1]})")
    check(len(steps) == 4, f"four steps streamed: {[s['title'] for s in steps]}")
    read = next((s for s in steps if s["title"] == "Read the page"), {})
    check("3 links, 1 buttons, 2 input fields" in read.get("pageSummary", ""), f"page structure read correctly: {read.get('pageSummary')}")
    check("Fixture shop" in read.get("pageSummary", ""), "headings read from the page")
    check(all(s.get("screenshot") and Path(s["screenshot"]).stat().st_size > 1000 for s in steps), "every step has a non-empty screenshot")
    check(fin.get("status") == "success", f"run_finished status={fin.get('status')}: {fin.get('evidence')}")

    bad = [t for ok, t in checks if not ok]
    print(f"\n{len(checks) - len(bad)}/{len(checks)} checks passed")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
