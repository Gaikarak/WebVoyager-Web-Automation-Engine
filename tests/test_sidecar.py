"""Drives the real sidecar process over its stdin/stdout protocol, using the scripted mock engine (no browser, no key)."""

import json
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
START = {"cmd": "start", "goal": "Add a TV to the cart", "url": "https://shop.example", "engine": "mock", "ask_before_purchase": True}


class Sidecar:
    def __init__(self):
        self.p = subprocess.Popen([sys.executable, "-u", str(ROOT / "engine" / "sidecar.py"), "--engine", "mock"], cwd=ROOT,
                                  stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8")
        self.events = []

    def send(self, obj):
        self.p.stdin.write((obj if isinstance(obj, str) else json.dumps(obj)) + "\n")
        self.p.stdin.flush()

    def read_until(self, kind, timeout=30):
        end = time.time() + timeout
        while time.time() < end:
            line = self.p.stdout.readline()
            if not line:
                break
            ev = json.loads(line)
            self.events.append(ev)
            if ev["type"] == kind:
                return ev
        raise AssertionError(f"no {kind} event; got {[e['type'] for e in self.events]}")

    def close(self):
        try:
            self.p.stdin.close()
        except OSError:
            pass
        try:
            self.p.wait(10)
        except subprocess.TimeoutExpired:
            self.p.kill()
            self.p.wait()
        self.p.stdout.close()
        self.p.stderr.close()


def test_a_full_mock_run_streams_events_and_the_process_then_exits():
    s = Sidecar()
    try:
        s.send(START)
        fin = s.read_until("run_finished")
        kinds = [e["type"] for e in s.events]
        assert kinds[0] == "run_started" and kinds.count("step") == 3 and fin["status"] == "success"
        assert s.p.wait(15) == 0  # one process per run: it exits by itself once the run is over
    finally:
        s.close()


def test_garbage_lines_do_not_kill_the_sidecar():
    s = Sidecar()
    try:
        for junk in ["not json", "123", '"text"', "[1, 2]", "null", "{}"]:
            s.send(junk)
        s.send(START)
        assert s.read_until("run_finished")["status"] == "success"
    finally:
        s.close()


def test_a_start_command_without_a_goal_or_url_is_reported_not_swallowed():
    for bad in ({"cmd": "start", "url": "https://a.example"}, {"cmd": "start", "goal": "x"}, {"cmd": "start", "goal": "  ", "url": "https://a.example"}):
        s = Sidecar()
        try:
            s.send(bad)
            fin = s.read_until("run_finished", timeout=10)
            assert fin["status"] == "error" and "missing a required" in fin["evidence"]
        finally:
            s.close()


def test_stop_cancels_a_running_run():
    s = Sidecar()
    try:
        s.send(START)
        s.read_until("step")
        s.send({"cmd": "stop"})
        fin = s.read_until("run_finished")
        assert fin["status"] == "stopped" and fin["evidence"] == "Stopped by user"
    finally:
        s.close()


def test_a_purchase_goal_pauses_for_confirmation_and_skip_ends_safely():
    s = Sidecar()
    try:
        s.send({**START, "goal": "buy the Sony TV and place the order"})
        conf = s.read_until("confirm_needed")
        assert "Place your order" in conf["action"] and conf["timeoutS"] > 0
        s.send({"cmd": "confirm", "id": conf["id"], "decision": "skip"})
        resolved = s.read_until("confirm_resolved")
        assert resolved["id"] == conf["id"] and resolved["decision"] == "skip"
        fin = s.read_until("run_finished")
        assert fin["verdict"] == "unverified" and "Stopped before" in fin["evidence"]
    finally:
        s.close()


def test_the_purchase_gate_can_be_turned_off():
    s = Sidecar()
    try:
        s.send({**START, "goal": "buy the Sony TV and place the order", "ask_before_purchase": False})
        s.read_until("run_finished")
        assert "confirm_needed" not in [e["type"] for e in s.events]
    finally:
        s.close()
