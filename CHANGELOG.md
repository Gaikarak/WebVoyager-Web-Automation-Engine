# Changelog

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.2.0]

### Fixed
- Safety gate refused ordinary typed words (`footprint`, `hotpot`, `spin class`) because keywords were matched against the typed text; it now judges the field, and refuses a typed card number anywhere.
- A `.env` saved with a BOM or an `export` prefix hid the API key; an unknown browser silently fell back to Chromium.
- The sidecar crashed on a non-object JSON line and ignored a start command without a goal or URL, leaving the UI on "running".
- Launch could be refused right after a run, an old run's exit could wipe the next run's state, writing to a dead engine could throw, and Stop left the browser running on Windows.
- A confirmation that timed out in the engine left its dialog open in the UI; `http://localhost:3000` was rejected as a start URL; the rounds field reset itself.

### Added
- 54 engine tests and 30 app tests; ruff and tests in CI on Python 3.11 and 3.12.
- Live countdown on the confirmation dialog; Escape skips it.

## [0.1.0]

- Desktop automation engine: Electron and React UI with a Python sidecar that drives the browser.
- CI runs the frontend (install, typecheck, build) and a real headless Chromium end-to-end check of the sidecar pipeline (6 of 6 checks); transcript and a screenshot are in `docs/proof/`.
- Dependabot, CodeQL, security policy, contributing guide, templates and pre-commit added.
