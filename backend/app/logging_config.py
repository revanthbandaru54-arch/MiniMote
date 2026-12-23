from datetime import datetime, timezone
import json
import logging
from pathlib import Path
import re
from typing import Any

from app.config import get_settings

SENSITIVE_KEYS = {
    "text",
    "transcript",
    "raw_text",
    "segments",
    "evidence_quote",
    "source_quote",
    "audio_path",
    "file_path",
    "temp_path",
    "temp_dir",
    "api_key",
    "authorization",
    "gemini_api_key",
    "gemini_spare_api_key",
    "x-gemini-api-key",
    "whisper_api_key",
    "hf_token",
    "pyannote_api_key",
}

_TEMP_PATH_PATTERN = re.compile(r"[^\s\"']*minimote_audio_[^\s\"']*", re.IGNORECASE)


def _redact_string(value: str) -> str:
    return _TEMP_PATH_PATTERN.sub("[REDACTED_AUDIO_PATH]", value)


def redact_value(key: str | None, value: Any) -> Any:
    if key and key.lower() in SENSITIVE_KEYS:
        return "[REDACTED]"
    if isinstance(value, dict):
        return {k: redact_value(str(k), v) for k, v in value.items()}
    if isinstance(value, list):
        return [redact_value(None, item) for item in value]
    if isinstance(value, str):
        return _redact_string(value)
    return value


class PrivacyRedactingFilter(logging.Filter):
    """Scrubs sensitive keys and temp audio paths from every log record."""

    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.msg, str):
            record.msg = _redact_string(record.msg)
        if record.args and isinstance(record.args, tuple):
            record.args = tuple(
                _redact_string(a) if isinstance(a, str) else a for a in record.args
            )
        if hasattr(record, "metadata") and isinstance(record.metadata, dict):
            record.metadata = redact_value(None, record.metadata)
        return True


class JsonFormatter(logging.Formatter):
    """Formats structured log records as single-line JSONL."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "event": record.getMessage(),
        }
        for attr in ("request_id", "workspace_id", "actor_id", "meeting_id"):
            val = getattr(record, attr, None)
            if val is not None:
                payload[attr] = _redact_string(str(val))
        metadata = getattr(record, "metadata", None)
        if isinstance(metadata, dict):
            payload["metadata"] = redact_value(None, metadata)
        return json.dumps(payload, ensure_ascii=False)


_APP_LOGGER_NAME = "minimote"
_AUDIT_LOGGER_NAME = "minimote.audit"
_configured_log_dir: str | None = None


def configure_logging(force_dir: str | None = None) -> None:
    """Configure privacy-redacted JSONL handlers for stdout, app.jsonl, and audit.jsonl."""
    global _configured_log_dir
    log_dir = force_dir if force_dir is not None else get_settings().log_dir
    log_path = Path(log_dir)
    resolved = str(log_path.resolve())
    if _configured_log_dir == resolved:
        return

    formatter = JsonFormatter()
    redactor = PrivacyRedactingFilter()

    app_logger = logging.getLogger(_APP_LOGGER_NAME)
    app_logger.setLevel(logging.INFO)
    app_logger.propagate = False
    for handler in list(app_logger.handlers):
        handler.close()
        app_logger.removeHandler(handler)

    stream_handler = logging.StreamHandler()
    stream_handler.setFormatter(formatter)
    stream_handler.addFilter(redactor)
    app_logger.addHandler(stream_handler)

    audit_logger = logging.getLogger(_AUDIT_LOGGER_NAME)
    audit_logger.setLevel(logging.INFO)
    audit_logger.propagate = False
    for handler in list(audit_logger.handlers):
        handler.close()
        audit_logger.removeHandler(handler)

    try:
        log_path.mkdir(parents=True, exist_ok=True)
        app_file_handler = logging.FileHandler(log_path / "app.jsonl", encoding="utf-8")
        app_file_handler.setFormatter(formatter)
        app_file_handler.addFilter(redactor)
        app_logger.addHandler(app_file_handler)

        audit_file_handler = logging.FileHandler(log_path / "audit.jsonl", encoding="utf-8")
        audit_file_handler.setFormatter(formatter)
        audit_file_handler.addFilter(redactor)
        audit_logger.addHandler(audit_file_handler)
    except OSError:
        audit_stream_handler = logging.StreamHandler()
        audit_stream_handler.setFormatter(formatter)
        audit_stream_handler.addFilter(redactor)
        audit_logger.addHandler(audit_stream_handler)

    _configured_log_dir = resolved


def reset_logging_cache() -> None:
    """Close open file handlers (useful in pytest teardown/isolation)."""
    global _configured_log_dir
    for name in (_APP_LOGGER_NAME, _AUDIT_LOGGER_NAME):
        logger = logging.getLogger(name)
        for handler in list(logger.handlers):
            handler.close()
            logger.removeHandler(handler)
    _configured_log_dir = None


def log_app_event(
    event: str,
    *,
    level: int = logging.INFO,
    request_id: str | None = None,
    workspace_id: str | None = None,
    actor_id: str | None = None,
    meeting_id: str | None = None,
    metadata: dict[str, Any] | None = None,
) -> None:
    configure_logging()
    logger = logging.getLogger(_APP_LOGGER_NAME)
    logger.log(
        level,
        event,
        extra={
            "request_id": request_id,
            "workspace_id": workspace_id,
            "actor_id": actor_id,
            "meeting_id": meeting_id,
            "metadata": metadata or {},
        },
    )


def log_audit_event(
    event: str,
    *,
    workspace_id: str | None = None,
    actor_id: str | None = None,
    meeting_id: str | None = None,
    metadata: dict[str, Any] | None = None,
) -> None:
    configure_logging()
    logger = logging.getLogger(_AUDIT_LOGGER_NAME)
    logger.info(
        event,
        extra={
            "workspace_id": workspace_id,
            "actor_id": actor_id,
            "meeting_id": meeting_id,
            "metadata": metadata or {},
        },
    )
