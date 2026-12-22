import pytest
from engine import config


@pytest.fixture(autouse=True)
def clean_env(monkeypatch):
    for k in ("WV_LLM_API_KEY", "OPENROUTER_API_KEY", "WV_LLM_BASE_URL", "WV_LLM_MODEL"):
        monkeypatch.delenv(k, raising=False)


def write(tmp_path, data: bytes):
    p = tmp_path / ".env"
    p.write_bytes(data)
    return p


def test_plain_env_file(tmp_path):
    config.load_dotenv(write(tmp_path, b'# comment\nOPENROUTER_API_KEY="abc"\nWV_LLM_MODEL=\'m1\'\n\n'))
    assert config.os.environ["OPENROUTER_API_KEY"] == "abc" and config.os.environ["WV_LLM_MODEL"] == "m1"


def test_env_file_saved_by_notepad_with_a_bom_and_crlf(tmp_path):
    config.load_dotenv(write(tmp_path, b"\xef\xbb\xbfOPENROUTER_API_KEY=abc123\r\nWV_LLM_MODEL=m2\r\n"))
    assert config.os.environ.get("OPENROUTER_API_KEY") == "abc123"
    assert config.os.environ.get("WV_LLM_MODEL") == "m2"


def test_export_prefix_is_accepted(tmp_path):
    config.load_dotenv(write(tmp_path, b"export OPENROUTER_API_KEY=abc123\n"))
    assert config.os.environ.get("OPENROUTER_API_KEY") == "abc123"


def test_real_environment_wins_over_the_file(tmp_path, monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "from-env")
    config.load_dotenv(write(tmp_path, b"OPENROUTER_API_KEY=from-file\n"))
    assert config.os.environ["OPENROUTER_API_KEY"] == "from-env"


def test_settings_prefer_wv_variables_and_default_to_openrouter(monkeypatch):
    monkeypatch.setattr(config, "load_dotenv", lambda *a, **k: None)
    monkeypatch.setenv("OPENROUTER_API_KEY", "k1")
    s = config.llm_settings()
    assert (s.api_key, s.base_url, s.model) == ("k1", "https://openrouter.ai/api/v1", "openai/gpt-4o-mini")
    monkeypatch.setenv("WV_LLM_API_KEY", "k2")
    monkeypatch.setenv("WV_LLM_BASE_URL", "http://localhost:1234/v1")
    s = config.llm_settings()
    assert (s.api_key, s.base_url) == ("k2", "http://localhost:1234/v1")


def test_missing_key_explains_what_to_do(monkeypatch):
    monkeypatch.setattr(config, "load_dotenv", lambda *a, **k: None)
    with pytest.raises(RuntimeError, match="OPENROUTER_API_KEY"):
        config.llm_settings()


def test_browser_channels_have_one_definition():
    assert config.channel_for("chrome") == "chrome"
    assert config.channel_for("msedge") == "msedge"
    assert config.channel_for("chromium") is None  # Playwright's bundled build
    for bad in ("brave", "firefox", "", "Chrome2"):
        with pytest.raises(RuntimeError, match="not supported"):
            config.channel_for(bad)
