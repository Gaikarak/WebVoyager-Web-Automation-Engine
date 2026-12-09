# WebVoyager - Overview and Build Plan

Basis: your IEEE paper (5-component architecture, Observe-Reason-Act-Verify loop, evaluation metrics), the Stage-I report, and your 3 UI screenshots.

## 1. What we are building

A desktop app (Electron + React). The user enters a **Start URL** and a **Goal** ("add to cart iphone"), picks a **browser**, and clicks Launch. A real browser window opens and an AI agent drives it. The app shows live:

- the browser preview (latest screenshot),
- a **Steps timeline**: for each step the action, the **decision** (what it saw, why it chose it, what it expects), a **screenshot**, the result and duration,
- a **final report**: goal, outcome (Success / Failed / Stopped), verification evidence, the step trail, time and cost. "Copy review" and export (Markdown/PDF/JSON).

The purpose, in your words: see exactly what steps were taken, what decision was made at each, and how it reached (or failed to reach) the end goal.

## 2. Open-source base: browser-use (MIT)

Confirmed repo: https://github.com/browser-use/browser-use. Findings from its README and docs (read via a helper agent; **to be re-checked by a hands-on spike, M0.5**):

- MIT license, Python 3.11+, current line is 1.x. Install by `pip install browser-use` (pin the version).
- Drives the browser over raw **CDP**, not Playwright. Works with your installed Chrome/Edge (`Browser('chromium', executable_path=..., user_data_dir=...)`) or `Browser('chrome', profile=...)`.
- Models: OpenAI, Anthropic, Google, any OpenAI-compatible `base_url` (OpenRouter, Ollama, DeepSeek...), plus its own gateway. Keys come from env vars, so "API keys later" works.
- Useful built-ins: `max_steps` / `timeout` on `run()`, `sensitive_data` with domain scoping, `Browser(allowed_domains=...)`, an end-of-run **judge** (success/failure reason, CAPTCHA/bot-block detection), orange action highlighting.

**The catch for our core feature.** The docs say 1.x removed per-step hooks and the old history helpers (`screenshots()`, `model_thoughts()`, `urls()`, step callbacks). Our whole purpose is step-by-step screenshots and decisions, so we must confirm how to get them. Options:

| Option | How | Trade-off |
|---|---|---|
| A. browser-use 1.x as the engine | Run it as a Python sidecar. Capture our own screenshots over CDP on a timer and on page events. Read decisions from its `messages` / observability logs | Least code, but step boundaries and "decision" text may be coarse |
| B. Pin an older 0.x release | 0.x had a per-step callback and history with screenshots and thoughts | Exact step data, but an older codebase and an API that differs from the current docs |
| C. Own agent on Playwright (original plan) | Section 3 below | Full control of every step and the verification the paper asks for; more work |

Recommendation: run the M0.5 spike on A and B (one afternoon), then pick. Keep the engine behind one interface (`AgentEngine.run(goal, url) -> stream of StepEvent`), so the UI and report never depend on the choice. Paper-wise, the Observe-Reason-Act-Verify layers and our own final-state check stay ours whichever engine runs the browser.

If A or B wins, the engine is Python, so Electron spawns a Python sidecar and streams JSON events to the UI over stdio or a local WebSocket. Packaging then needs a bundled Python (PyInstaller or embedded runtime).

## 2b. Decision: build the pipeline around WebTactix (cloned locally)

Cloned (shallow, nothing run or installed yet): `vendor/webtactix` from github.com/paper-submission-anoymous/webtactix, commit a24ebc7. MIT license (cite it as third-party work in the report). It is a research harness for WebArena and Online Mind2Web, not an end-user app, so we wrap it rather than use it as is.

**Why it fits better than browser-use**
- Already **Playwright** + Python, as your paper specifies.
- Already **OpenAI-compatible** LLM client (`llm/openai_compat.py`), so OpenRouter, DeepSeek, GPT, Qwen all work through a base URL and key.
- Has the paper's layers as agents: `planner_agent`, `decision_agent`, `constraint_agent` (extracts task constraints, like your "filter: must be a Sony Bravia TV"), `data_agent`.
- Its `Recorder` already writes, per round: planner output, decision output, an accessibility-tree dump and a **screenshot** (`record/<dataset>/task_<id>/round_NNN/...`). That is exactly the step data the UI needs, and `tools/build_record_site.py` is a ready reference for a report view.
- Compact accessibility-tree observations with snapshot de-duplication, in line with the Mind2Web finding in your paper.

**What we must change (all outside `vendor/`, by wrapping or subclassing, so the clone stays pristine)**

| Gap | Fix |
|---|---|
| Designed for benchmark task IDs and `TaskSpec` | New `engine/single_task.py`: build a `TaskSpec` from (start URL, goal) |
| WebArena-specific `evaluator` decides "finish" | Add a generic LLM + evidence **final-state verifier** (your paper's verify step) |
| `headless=True`, plain `chromium.launch` | Our `PlaywrightConfig` subclass: headed, `channel="chrome"` / `"msedge"` or Playwright Chromium, persistent profile option |
| Keys hard-coded as `"sk-xxx"` in `llm/presets.py` | Our own preset reading env vars / app settings. Never edit keys into vendor files |
| Output only goes to disk and `print` | Subclass `Recorder` to also **emit JSON-lines events** (round start, plan, decision, action, screenshot path, final) |
| Search-tree design: a frontier of candidate nodes, run in parallel tabs, not a linear list | UI shows each **round** as a step: chosen action, plus collapsed "alternatives considered" |
| No Stop, no confirmation, no safety rules | Orchestrator wrapper: cancel the asyncio task on Stop, step and time limits, forbid-list and confirm-before-purchase gate in front of `apply_step` |
| `requirements.txt` pins torch and transformers (heavy) | Install only what the imports need; check later whether they are really used |
| Browser window closed kills the run | Catch the Playwright close error and mark the run Stopped with steps kept |

**Pipeline**

```
React UI -> Electron main --spawn--> python sidecar.py (JSON-lines over stdio)
                                      |- single_task wrapper (URL + goal + constraints)
                                      |- WebTactix ExperimentRunner (planner / decision / constraint / data agents)
                                      |- EventRecorder (Recorder subclass -> events + screenshots + report.json)
                                      |- Verifier (final-state check) + SafetyGate
UI <-- events: run_started, step{round, plan, decision, action, screenshot}, confirm_needed, run_finished{verdict, evidence}
```

browser-use stays as a **fallback engine** behind the same `AgentEngine` interface; we only build it if WebTactix turns out unsuitable.

## 3. Architecture (maps 1:1 to paper Fig. 1)

```
 React UI (renderer)  <--IPC-->  Electron main  <--spawn/stdio or WS-->  Agent engine (Node)
                                                                          |-- Orchestrator   (state, step budget, retries)
                                                                          |-- Reasoner       (LLM call -> JSON action)
                                                                          |-- Playwright ctl (observe + act)
                                                                          |-- Monitor/Verify (events, evidence, final check)
```

Decision: write the engine in **TypeScript/Node** inside the Electron main process (or a child process). One language, Playwright's Node API is first-class, and no Python bundling is needed. Python 3.13 is installed here but would complicate packaging.

**Loop per step:**
1. **Observe**: screenshot, URL, title, list of interactive elements with numeric IDs (drawn as labels on the screenshot).
2. **Reason**: the LLM gets goal, constraints, last N steps and the observation. It returns strict JSON: `{observation, reasoning, expected_outcome, action, args, confidence}`.
3. **Act**: Playwright executes (`click`, `type`, `select`, `scroll`, `goto`, `back`, `wait`, `finish`, `ask_user`).
4. **Verify (per step)**: did the page change as expected? If not, bounded retry or re-plan.
5. **Final verify**: a separate check (own LLM call plus rule checks, for example the cart count increased and the product title matches) before marking Success. The agent's own "I'm done" is never trusted alone (paper Section VI).

## 4. Safety (from paper and the Stage-I report)

- Explicit **safety and stop rules** passed to the model. Your screenshot already shows these, such as "do not purchase" and "stop once added to cart".
- **Confirmation modal** before consequential actions (purchase, payment, send, delete, submit sensitive data).
- Never type passwords or card numbers. Pause with `ask_user` so the human logs in or enters them in the visible window.
- Max steps, max time, max retries per step, and a Stop button that actually kills the run.
- API keys in the OS keychain or `.env`, never in source. Redact screenshots and logs where possible.

## 5. Issues visible in your screenshots (to fix in the build)

1. "Could not finish: The browser window was closed." The run dies if the user or a crash closes the window. Handle it: detect the close, mark the run Stopped, keep the steps already recorded.
2. Amazon search page returned blank or no visible elements at step 2 ("results not rendered"). Needs `waitForLoadState`, a render-settle check and a retry or reload rule, plus handling of cookie, location and CAPTCHA pages. We must **not** bypass CAPTCHAs: pause and ask the user.
3. Header says "No voyage yet" while running. The status text should reflect the live run.
4. The planner label shows `xiaomi/mimo-v2.6-pro`, so a model is already wired through some gateway. We will make the provider and model configurable.
5. Layout: the steps column needs to be wider and show a screenshot thumbnail per step.

## 6. UI (enhance your existing 3-column layout)

- **Left, Launch**: Goal, Start URL, browser picker (Chrome, Edge, Playwright Chromium, plus detection of installed browsers as you already have), Launch and Stop, advanced settings (model, max steps, headless, profile).
- **Center, Browser Preview**: live screenshot stream with the current action highlighted (a box over the clicked element), URL bar.
- **Right, Steps**: cards with step number, action badge, one-line decision, expandable details (observation, reasoning, expected result, actual result), screenshot thumbnail (click to enlarge), status, duration.
- **Report view** at the end, and a **History** list of past runs (stored locally in SQLite or JSON plus a screenshots folder).
- Night mode (exists already).

## 7. Data model

`Run { id, goal, startUrl, browser, model, status, startedAt, endedAt, tokens, cost, verdict }`
`Step { runId, index, observation, reasoning, action, args, expected, result, screenshotPath, urlBefore, urlAfter, durationMs, error }`

## 8. Milestones

| # | Milestone | Done when |
|---|---|---|
| M0 | Scaffold: Electron + React + Vite + TypeScript, IPC skeleton | App opens, UI shell renders |
| M0.5 | Spike: install a minimal env for `vendor/webtactix`, run one headed task on a simple site, inspect `record/` output | We know the real per-round data and any blockers |
| M1 | Playwright control: launch Chrome/Edge/Chromium, goto, screenshot, element extraction with labels | Script opens amazon.in and returns a labeled screenshot |
| M2 | LLM reasoner: provider interface, strict JSON action schema, validation | Model returns a valid action for a real page |
| M3 | Agent loop + orchestrator: step budget, retries, stop, window-closed handling | "Search Sony Bravia TV on amazon.in" works end to end |
| M4 | Live UI: preview, steps timeline, per-step screenshots and decisions | User watches a run in real time |
| M5 | Verification and safety: final-state check, confirmation modal, `ask_user`, redaction | Goal "add to cart" stops before checkout and reports evidence |
| M6 | Reports and history: Markdown/PDF export, "Copy review", run history | A finished run can be shared |
| M7 | Evaluation harness (paper Section VII): fixed task set, repeated trials, metrics table, with/without-verification ablation | Auto-generated metrics for the paper |
| M8 | Packaging (electron-builder), settings, polish | Windows installer |

## 9. Tech stack

Electron, React, Vite, TypeScript, Playwright (Node), Zod (action-schema validation), Zustand (UI state), better-sqlite3 (history), electron-builder. LLM access via a provider-agnostic client (OpenAI-compatible endpoint, which covers OpenRouter, so your current model works, and also Anthropic, Gemini and others).

## 10. Open questions for you

1. Is option A, B or C in section 2 acceptable, or should I run the spike first and recommend? (I suggest the spike.)
2. Which LLM provider and key for the first build? Your screenshot used `xiaomi/mimo-v2.6-pro`. Does it accept images, or is it text-only? If text-only, we use the element list and skip the screenshots in the prompt.
3. The folder `WebVoyager` is empty. Is the app in your screenshots an earlier prototype elsewhere that I should reuse, or do we start fresh?
4. Reuse the user's real browser profile (stays logged in, but riskier) or a clean Playwright profile by default? I recommend the clean profile with an opt-in toggle.
5. For the paper, should the evaluation harness (M7) be in scope for this semester?
