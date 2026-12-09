"""LLM settings from environment variables or a local .env file. Keys never live in source."""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def load_dotenv(path: Path = ROOT / ".env") -> None:
    if not path.exists():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


@dataclass
class LLMSettings:
    base_url: str
    api_key: str
    model: str


def llm_settings() -> LLMSettings:
    """WV_LLM_* wins; otherwise fall back to OPENROUTER_API_KEY with OpenRouter's endpoint."""
    load_dotenv()
    key = os.environ.get("WV_LLM_API_KEY") or os.environ.get("OPENROUTER_API_KEY") or ""
    base = os.environ.get("WV_LLM_BASE_URL") or "https://openrouter.ai/api/v1"
    model = os.environ.get("WV_LLM_MODEL") or "openai/gpt-4o-mini"
    if not key:
        raise RuntimeError(
            "No API key found. Put OPENROUTER_API_KEY=... (or WV_LLM_API_KEY) in the .env file at the project root."
        )
    return LLMSettings(base_url=base, api_key=key, model=model)
