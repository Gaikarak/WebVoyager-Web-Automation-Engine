"""Real engine: wraps the WebTactix ExperimentRunner (vendor/webtactix) for one task.

WebTactix is imported from vendor/ and never modified. We add:
  - a single-task entry (URL + goal -> TaskSpec)
  - EventRecorder: a Recorder subclass that turns each round into a UI `step` event
  - GatedSession: headed browser with channel selection and the safety gate in front of apply_step
  - a generic LLM final-state verifier

STATUS: first draft, not yet run end to end. Hook points marked TODO(spike) need checking in M0.5.
"""
from __future__ import annotations

import asyncio
import json
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

from .config import ROOT, llm_settings
from .context import RunContext
from .safety import check_action

VENDOR = ROOT / "vendor" / "webtactix"
if str(VENDOR) not in sys.path:
    sys.path.insert(0, str(VENDOR))

CHANNELS = {"chrome": "chrome", "msedge": "msedge", "chromium": None}


def _g(obj: Any, name: str, default: Any = "") -> Any:
    return obj.get(name, default) if isinstance(obj, dict) else getattr(obj, name, default)


def _build_classes():
    """Import WebTactix lazily so the mock engine works without its dependencies installed."""
    from playwright.async_api import async_playwright
    from webtactix.browser.playwright_session import PlaywrightSession
    from webtactix.runner.recorder import Recorder

    class EventRecorder(Recorder):
        def __init__(self, ctx: RunContext, **kw: Any) -> None:
            super().__init__(**kw)
            self.ctx = ctx
            self._round = 0
            self._plans: List[Any] = []
            self._decision: Any = None
            self._actions: List[Dict[str, Any]] = []
            self._t_round = time.perf_counter()
            self.last_summary = ""

        def _flush(self) -> None:
            if not self._plans and self._decision is None:
                return
            summary = next((_g(p, "page_summary") for p in self._plans if _g(p, "page_summary")), "")
            progress = next((_g(p, "progress_analysis") for p in self._plans if _g(p, "progress_analysis")), "")
            self.last_summary = summary or self.last_summary
            alts = [{"name": _g(pl, "name"), "goal": _g(pl, "goal")} for p in self._plans for pl in (_g(p, "plans", ()) or ())]
            d = self._decision
            sel = _g(d, "selected_node_id", None)
            shot = self._find_shot(sel)
            self.ctx.emit(
                "step", index=self._round, title=f"Round {self._round}: {_g(d, 'kind', 'plan')}",
                pageSummary=summary, reasoning=(_g(d, "reason") or _g(d, "reflection") or progress),
                actions=[{"type": "action", "name": a.get("action_sig", ""), "text": a.get("error", "") or "", "status": "failed" if a.get("error") else "done"} for a in self._actions],
                alternatives=alts, url="", screenshot=shot, durationS=round(time.perf_counter() - self._t_round, 1),
            )
            self._plans, self._decision, self._actions = [], None, []

        def _find_shot(self, node_id: Optional[str]) -> Optional[str]:
            files = list(self.task_dir.glob("round_*/pages/*_snapshot.png"))
            if node_id:
                m = [f for f in files if f.name.startswith(f"{node_id}_")]
                if m:
                    return str(max(m, key=lambda f: f.stat().st_mtime))
            return str(max(files, key=lambda f: f.stat().st_mtime)) if files else None

        def start_round(self, round_idx: int, *, frontier: Any, f_parent: Any) -> None:
            self._flush()
            super().start_round(round_idx, frontier=frontier, f_parent=f_parent)
            self._round, self._t_round = int(round_idx), time.perf_counter()

        def save_plan(self, *, node_id: str, result: Any, usage: Dict[str, Any]) -> None:
            super().save_plan(node_id=node_id, result=result, usage=usage)
            self._plans.append(result)

        def save_decision(self, *, result: Any, usage: Dict[str, Any]) -> None:
            super().save_decision(result=result, usage=usage)
            self._decision = result

        def log_action(self, item: Dict[str, Any]) -> None:
            super().log_action(item)
            self._actions.append(item)

        def write_final(self, **kw: Any) -> None:
            self._flush()
            super().write_final(**kw)

    class GatedSession(PlaywrightSession):
        """Headed browser with channel selection and a human-confirmation gate before risky actions."""

        def __init__(self, cfg: Any, ctx: RunContext, channel: Optional[str]) -> None:
            super().__init__(cfg)
            self.ctx = ctx
            self.channel = channel
            self._approved: set = set()
            self.closing = False
            self.apply_step = self._gated_apply  # instance attribute shadows the static method

        async def start(self, storage_state: Optional[Path] = None, geolocation: Any = None) -> None:
            self._pw = await async_playwright().start()
            self._browser = await self._pw.chromium.launch(headless=self.cfg.headless, slow_mo=self.cfg.slow_mo_ms, channel=self.channel)
            self._browser.on("disconnected", lambda *_: None if self.closing else self.ctx.cancel_run("The browser window was closed"))
            kw: Dict[str, Any] = {}
            if storage_state is not None:
                kw["storage_state"] = str(storage_state)
            if geolocation is not None:
                kw["geolocation"] = geolocation
            kw["viewport"] = self.cfg.viewport or {"width": 1280, "height": 800}
            self._context = await self._browser.new_context(**kw)

        async def _gated_apply(self, page: Any, step: Any, replay: bool) -> Any:
            kind = getattr(step.action, "value", str(step.action))
            label = f"{step.name} {step.text or ''}".strip()
            sig = (kind, label, page.url)
            if not replay and sig not in self._approved:
                gate = check_action(label, kind, self.ctx.cfg.get("rules", []), self.ctx.cfg.get("ask_before_purchase", True))
                if gate.verdict == "forbid":
                    self.ctx.log(gate.reason, "warn")
                    raise PermissionError(gate.reason)
                if gate.verdict == "confirm":
                    decision = await self.ctx.ask_confirm({
                        "action": f'{kind} "{step.name}"', "page": page.url, "reason": gate.reason,
                        "goal": self.ctx.cfg["goal"], "reasoning": "", "screenshot": await self._shot(page),
                    })
                    if decision == "stop":
                        self.ctx.cancel_run("Stopped at a confirmation prompt")
                        raise asyncio.CancelledError()
                    if decision != "allow":
                        raise PermissionError("Action skipped by the user")
                    self._approved.add(sig)
            return await PlaywrightSession.apply_step(page, step, replay)

        async def _shot(self, page: Any) -> Optional[str]:
            try:
                p = self.ctx.run_dir / f"confirm_{int(time.time())}.png"
                await page.screenshot(path=str(p))
                return str(p)
            except Exception:
                return None

    _orig_close = PlaywrightSession.close

    async def _close(self: Any) -> None:
        self.closing = True
        await _orig_close(self)

    GatedSession.close = _close  # type: ignore[method-assign]
    return EventRecorder, GatedSession


async def _verify(llm: Any, goal: str, constraints: List[str], answer: str, summary: str) -> Dict[str, str]:
    """Separate final-state check. Never trusts the agent's own 'finish' alone."""
    system = "You verify whether a web agent really achieved the user's goal. Reply with JSON only: {\"verdict\":\"success|failed|unverified\",\"evidence\":\"one or two sentences\"}."
    user = f"Goal: {goal}\nConstraints: {constraints}\nAgent's final claim: {answer}\nLast page summary: {summary}\nOnly answer success if the evidence clearly shows the goal state."
    try:
        obj, _ = await llm.chat_json(system=system, user=user)
        v = str(obj.get("verdict", "unverified")).lower()
        return {"verdict": v if v in ("success", "failed", "unverified") else "unverified", "evidence": str(obj.get("evidence", ""))}
    except Exception as e:  # noqa: BLE001
        return {"verdict": "unverified", "evidence": f"Verifier unavailable: {e}"}


async def run(ctx: RunContext, cfg: Dict[str, Any]) -> Dict[str, Any]:
    EventRecorder, GatedSession = _build_classes()
    from webtactix.agents.constraint_agent import ConstraintAgent
    from webtactix.agents.data_agent import DataExtractionAgent
    from webtactix.agents.decision_agent import DecisionAgent
    from webtactix.agents.planner_agent import PlannerAgent
    from webtactix.browser.playwright_session import PlaywrightConfig
    from webtactix.core.schemas import TaskSpec
    from webtactix.core.semantic_tree import SemanticTree
    from webtactix.llm.openai_compat import OpenAICompatClient, OpenAICompatConfig
    from webtactix.runner.experiment_runner import ExperimentRunner, RunnerConfig
    from webtactix.workflows.execute import Executor

    s = llm_settings()
    llm = OpenAICompatClient(OpenAICompatConfig(base_url=s.base_url, api_key=s.api_key, model=s.model, timeout_s=120.0))
    task = TaskSpec(dataset="webvoyager", task_id=int(time.time()) % 10_000_000, intent=cfg["goal"], start_url=cfg["url"])

    rec = EventRecorder(ctx, base_dir=ctx.run_dir / "record", task=task, model_name=s.model.replace("/", "_"))
    sess = GatedSession(PlaywrightConfig(headless=False), ctx, CHANNELS.get(cfg.get("browser", "chrome")))
    tree = SemanticTree()

    constraints = await ConstraintAgent(llm=llm, task=task).run()
    cons_text = [str(_g(c, "text", c)) for c in (constraints or [])]
    rec.write_task_info(task, constraints=constraints)
    ctx.emit("constraints", items=cons_text)

    extractor = DataExtractionAgent(task=task, llm=llm, tree=tree, sess=sess, rec=rec)
    executor = Executor(sess=sess, tree=tree, rec=rec, data_agent=extractor, evaluator=None)
    planner = PlannerAgent(llm=llm, q=task.intent, constraints=constraints, tree=tree, rec=rec)
    decision = DecisionAgent(llm=llm, q=task.intent, constraints=constraints, executor=executor, tree=tree, sess=sess, rec=rec)
    runner = ExperimentRunner(sess=sess, tree=tree, planner=planner, decision=decision, task=task, rec=rec,
                              cfg=RunnerConfig(max_rounds=int(cfg.get("max_rounds", 15))))
    try:
        res = await runner.run(start_url=task.start_url)
    finally:
        try:
            await sess.close()
        except Exception:
            pass

    usage = {"tokens": rec.total_tokens, "llmCalls": rec.llm_calls, "model": s.model}
    if res.status != "finish":
        return {"status": "failed", "verdict": "failed", "evidence": res.answer or "The agent stopped without finishing.", **usage}
    v = await _verify(llm, cfg["goal"], cons_text, res.answer, rec.last_summary)
    return {"status": "success" if v["verdict"] == "success" else "failed" if v["verdict"] == "failed" else "unverified", **v, **usage}
