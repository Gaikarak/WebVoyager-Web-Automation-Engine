# Security policy

Please report vulnerabilities privately through GitHub: **Security -> Report a vulnerability** on this repository. Do not open a public issue for them.

Running this project:

- The engine drives a real browser, so it can act on any site and session available to it. Run it with a clean profile that holds no logins you cannot afford to expose. LLM keys are read from the environment (`WV_LLM_API_KEY`, `OPENROUTER_API_KEY`); never commit them.
- Secrets (API keys, tokens) belong in environment variables, never in the repository. CodeQL and Dependabot are enabled on this repository.
