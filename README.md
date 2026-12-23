# WebVoyager Web Automation Engine

[![CI](https://github.com/Gaikarak/WebVoyager-Web-Automation-Engine/actions/workflows/ci.yml/badge.svg?branch=dev)](https://github.com/Gaikarak/WebVoyager-Web-Automation-Engine/actions/workflows/ci.yml)

**Say the goal. Watch the voyage.** WebVoyager is a desktop app that drives a real browser from a plain-language goal and shows every step as it happens: what the page looked like, what was decided, what was done, and a screenshot.

Electron + React UI, with a Python engine built on [WebTactix](https://github.com/paper-submission-anoymous/webtactix) and Playwright. It is the implementation for a BE final-year project on natural-language browser automation, execution monitoring and task verification.

## Status

Work in progress, on the `dev` branch.

| Part | State |
|---|---|
| Desktop app (Electron + React UI) | Working |
| Browser check engine (launches Chrome / Edge / Chromium, opens a URL, reads the page, scrolls, streams steps with screenshots) | Working, tested on Windows. Needs no API key |
| Demo engine (scripted run, no browser) | Working |
| WebTactix AI agent (plans and acts toward your goal) | First draft, **not yet tested end to end** |
| Safety gate (asks before purchase, never types passwords) | Implemented, tested in the demo engine only |

## Quick start

You need **Node.js 20+** and **Python 3.11+** (tick "Add python.exe to PATH" when installing). Windows is the tested platform.

```powershell
git clone -b dev https://github.com/Gaikarak/WebVoyager-Web-Automation-Engine.git
cd WebVoyager-Web-Automation-Engine
npm install
npm run setup
npm start
```

`npm run setup` is safe to re-run. It creates a Python virtual environment (`.venv`), installs the engine packages, downloads the Playwright Chromium browser, makes sure the Electron runtime is present (retrying through a mirror if the first download fails), creates your `.env`, and runs a health check. Expect a few minutes and about 600 MB of downloads the first time.

Check your setup any time:

```powershell
npm run doctor
```

## Try it

1. In **Set course**, keep the URL (`https://www.amazon.in`) or use `https://example.com`.
2. Pick **Google Chrome**, **Microsoft Edge** or **Playwright Chromium**.
3. Leave **Run options → Engine** on *Browser check*, then click **Launch automation**.
4. A real browser window opens. The **Voyage log** fills with steps and screenshots, and the status chip goes from amber *Running* to green *Success*.

## Using the AI agent

The agent needs an LLM key. Any OpenAI-compatible provider works; [OpenRouter](https://openrouter.ai) is the default.

1. Open the `.env` file created by `npm run setup` (or copy `.env.example`).
2. Set `OPENROUTER_API_KEY=your-key`. Optionally set `WV_LLM_MODEL`, `WV_LLM_BASE_URL`.
3. Restart the app. It switches to the **WebTactix agent** automatically when it finds a key.

Never commit `.env`. It is git-ignored. The app only checks whether a key exists and never displays it.

## Troubleshooting

**Electron download hangs or fails.** `npm run setup` already retries through a mirror. To do it by hand:

```powershell
$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"; node node_modules/electron/install.js
```

Or download `electron-v45.6.2-win32-x64.zip` from the [Electron releases](https://github.com/electron/electron/releases/tag/v45.6.2) page, then:

```powershell
Expand-Archive -Path "$env:USERPROFILE\Downloads\electron-v45.6.2-win32-x64.zip" -DestinationPath node_modules\electron\dist -Force
Set-Content -Path node_modules\electron\path.txt -Value "electron.exe" -NoNewline
```

**`python` not found.** Install Python 3.11+ and tick "Add python.exe to PATH", then reopen the terminal and run `npm run setup`. To use a specific interpreter, set `WV_PYTHON` to its full path.

**Chrome or Edge shows "Missing".** The app looks in the standard install folders. Pick **Playwright Chromium**, which is bundled.

**Launching says it could not start the engine.** Run `npm run doctor` and follow the `[fix]` lines.

## How it works

```
React UI  <-IPC->  Electron main  <-JSON lines over stdio->  Python sidecar (engine/)
                                                              |- browser_check.py    (keyless browser pipeline test)
                                                              |- mock_engine.py      (scripted demo)
                                                              |- webtactix_engine.py (WebTactix agent + safety gate + verifier)
```

The agent loop is Observe, Reason, Act, Verify. The agent's own "finished" claim is never trusted alone: a separate check looks for evidence that the goal was reached. Actions like placing an order or sending a message pause for your confirmation, and the agent never types passwords, card numbers or one-time codes. See [PLAN.md](PLAN.md) for the full design and milestones.

## Project layout

```
src/                React UI (design tokens from the "Futuristic Black Vector" mockup)
electron/           Electron main process and preload bridge
engine/             Python sidecar: protocol, engines, safety gate
vendor/webtactix/   Unmodified WebTactix copy (MIT), see UPSTREAM.md
scripts/            setup, doctor, icon generation
build/              App icons
runs/               Per-run events and screenshots (git-ignored)
```

Useful commands: `npm run dev` (hot reload), `npm run dev:web` (UI only, scripted bridge, no Python), `npm run typecheck`, `npm run icons`.

## Credits

- [WebTactix](https://github.com/paper-submission-anoymous/webtactix), MIT, vendored unmodified in `vendor/webtactix`.
- [Playwright](https://playwright.dev), [Electron](https://www.electronjs.org), [React](https://react.dev).
- Related work reviewed in the project paper: WebVoyager, OpenWebAgent, Steward, WebArena, AgentPbD, E2E-TestGen, OpenWebVoyager, Mind2Web, SeeAct.

## License

MIT, see [LICENSE](LICENSE). WebTactix keeps its own MIT license.

## Evidence

- CI typechecks and builds the React/Electron front end, and runs [`scripts/e2e_browsercheck.py`](scripts/e2e_browsercheck.py) on every push: it starts the Python sidecar exactly as the desktop app does, drives a real headless Chromium against a known page, and asserts the streamed events, the page structure read, and a screenshot per step. No API key is involved, so it covers the browser pipeline and the event protocol (the WebTactix agent layer is separate).
- [Recorded run](docs/proof/e2e-browsercheck.txt) and the [screenshot from its "Read the page" step](docs/proof/e2e-step-03-read-page.png).
- **Engine tests** (54, Python 3.11 and 3.12, no browser or key needed): the safety gate (a typed word is never mistaken for a password field; typed card numbers are refused; custom rules), `.env` parsing (BOM, CRLF, `export`), the run context's confirmation flow, and the sidecar's protocol, driven as a real subprocess (malformed commands, a bad start, stop, confirm, exit after the run).
- **App tests** (30, `npm test`): the run manager that owns the engine process (back-to-back runs, late exits of old runs, dead-engine writes, stop and kill), including two consecutive runs through the real sidecar; the run reducer and the input checks. [Recorded run](docs/proof/unit-tests.txt).
- The WebTactix agent engine itself needs a model key and is not exercised by CI.

<a href="https://github.com/Gaikarak"><img src="https://raw.githubusercontent.com/Gaikarak/relapse/main/docs/images/signature.svg" alt="Designed and developed by Ak" width="260"></a>
