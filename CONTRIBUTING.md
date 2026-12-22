# Contributing

```bash
npm ci
pip install -r engine/requirements.txt pre-commit
pre-commit install          # optional: runs the hooks on each commit
npm run typecheck && npm run build
```
Then: `python scripts/e2e_browsercheck.py`

- Work on a branch (this repository's default branch is `dev`) and open a pull request; CI must pass.
- A bug fix starts with a failing test that reproduces it.
- Commit messages are imperative and say why.
- Do not hand-edit `docs/proof/` outputs; regenerate them from a real run.
