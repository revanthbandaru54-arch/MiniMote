from dataclasses import dataclass
import os
from pathlib import Path

from dotenv import dotenv_values

_REPO_ROOT = Path(__file__).resolve().parents[2]
_DOTENV_PATH = _REPO_ROOT / ".env"


def _parse_bool(value: str | None, default: bool) -> bool:
    if value is None or value.strip() == "":
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _parse_int(value: str | None, default: int) -> int:
    if value is None or value.strip() == "":
        return default
    try:
        return int(value.strip())
    except ValueError:
        return default


def _read_env(name: str, default: str = "") -> str:
    """Read os.environ first (so tests win), then live-read repo-root .env."""
    if name in os.environ:
        return os.environ[name]
    if _DOTENV_PATH.is_file():
        values = dotenv_values(_DOTENV_PATH)
        val = values.get(name)
        if val is not None:
            return val
    return default


_PLACEHOLDER_KEYS = {
    "",
    "your_gemini_api_key_here",
    "replace_me",
    "changeme",
    "your_api_key",
}


def is_gemini_configured(api_key: str | None) -> bool:
    if not api_key:
        return False
    return api_key.strip().lower() not in _PLACEHOLDER_KEYS


@dataclass(frozen=True)
class Settings:
    gemini_api_key: str
    gemini_spare_api_key: str
    gemini_configured: bool
    gemini_model: str
    gemini_audio_model: str
    gemini_fallback_model: str
    gemini_thinking_extraction: str
    gemini_thinking_fast: str
    database_url: str
    api_key: str | None
    cors_origins: list[str]
    stt_provider: str
    whisper_api_url: str | None
    whisper_api_key: str | None
    hf_token: str | None
    pyannote_api_url: str | None
    pyannote_api_key: str | None
    delete_audio_after_processing: bool
    log_dir: str
    hotkey_combo: str
    live_chunk_seconds: int
    live_sample_rate: int
    backend_url: str


def get_settings() -> Settings:
    """Read settings dynamically from env vars + live .env so changes apply immediately."""
    model = _read_env("GEMINI_MODEL", "gemini-3.5-flash").strip() or "gemini-3.5-flash"
    audio_model = _read_env("GEMINI_AUDIO_MODEL", "").strip() or model
    fallback_model = (
        _read_env("GEMINI_FALLBACK_MODEL", "gemini-3.5-flash-lite").strip()
        or "gemini-3.5-flash-lite"
    )

    raw_origins = _read_env("CORS_ORIGINS", "*").strip()
    if not raw_origins or raw_origins == "*":
        cors_origins = ["*"]
    else:
        cors_origins = [o.strip() for o in raw_origins.split(",") if o.strip()]

    is_vercel = bool(os.environ.get("VERCEL"))
    default_db_url = "sqlite:////tmp/minimote.db" if is_vercel else "sqlite:///./minimote.db"
    default_log_dir = "/tmp/minimote_logs" if is_vercel else "./logs"

    gemini_key = _read_env("GEMINI_API_KEY", "").strip()
    gemini_spare_key = _read_env("GEMINI_SPARE_API_KEY", "").strip()
    return Settings(
        gemini_api_key=gemini_key,
        gemini_spare_api_key=gemini_spare_key,
        gemini_configured=(
            is_gemini_configured(gemini_key) or is_gemini_configured(gemini_spare_key)
        ),
        gemini_model=model,
        gemini_audio_model=audio_model,
        gemini_fallback_model=fallback_model,
        gemini_thinking_extraction=(
            _read_env("GEMINI_THINKING_EXTRACTION", "medium").strip().lower() or "medium"
        ),
        gemini_thinking_fast=(
            _read_env("GEMINI_THINKING_FAST", "low").strip().lower() or "low"
        ),
        database_url=_read_env("DATABASE_URL", default_db_url).strip()
        or default_db_url,
        api_key=_read_env("API_KEY", "").strip() or None,
        cors_origins=cors_origins,
        stt_provider=(_read_env("STT_PROVIDER", "gemini").strip().lower() or "gemini"),
        whisper_api_url=_read_env("WHISPER_API_URL", "").strip() or None,
        whisper_api_key=_read_env("WHISPER_API_KEY", "").strip() or None,
        hf_token=_read_env("HF_TOKEN", "").strip() or None,
        pyannote_api_url=_read_env("PYANNOTE_API_URL", "").strip() or None,
        pyannote_api_key=_read_env("PYANNOTE_API_KEY", "").strip() or None,
        delete_audio_after_processing=_parse_bool(
            _read_env("DELETE_AUDIO_AFTER_PROCESSING"), True
        ),
        log_dir=_read_env("LOG_DIR", default_log_dir).strip() or default_log_dir,
        hotkey_combo=(
            _read_env("HOTKEY_COMBO", "ctrl+shift+m").strip().lower() or "ctrl+shift+m"
        ),
        live_chunk_seconds=max(1, _parse_int(_read_env("LIVE_CHUNK_SECONDS"), 8)),
        live_sample_rate=max(8000, _parse_int(_read_env("LIVE_SAMPLE_RATE"), 16000)),
        backend_url=(
            _read_env("BACKEND_URL", "http://127.0.0.1:8000").strip().rstrip("/")
            or "http://127.0.0.1:8000"
        ),
    )
