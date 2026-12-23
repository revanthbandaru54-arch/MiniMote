from collections.abc import Generator
from pathlib import Path
import sys

from fastapi.testclient import TestClient
import pytest

BACKEND_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_ROOT.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.database import dispose_engines, init_db  # noqa: E402
from app.logging_config import reset_logging_cache  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture()
def repo_root() -> Path:
    return REPO_ROOT


@pytest.fixture()
def log_dir(tmp_path: Path) -> Path:
    return tmp_path / "logs"


@pytest.fixture()
def client(
    tmp_path: Path, log_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> Generator[TestClient, None, None]:
    db_path = tmp_path / "test_minimote.db"
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db_path.as_posix()}")
    monkeypatch.setenv("LOG_DIR", str(log_dir))
    monkeypatch.delenv("API_KEY", raising=False)
    monkeypatch.setenv("GEMINI_SPARE_API_KEY", "")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-3.5-flash")
    monkeypatch.setenv("GEMINI_FALLBACK_MODEL", "gemini-3.5-flash-lite")
    monkeypatch.setenv("GEMINI_THINKING_EXTRACTION", "medium")

    reset_logging_cache()
    dispose_engines()
    init_db()

    with TestClient(app) as test_client:
        yield test_client

    reset_logging_cache()
    dispose_engines()


@pytest.fixture()
def ws_headers() -> dict[str, str]:
    return {"X-Workspace-Id": "ws-alpha", "X-User-Id": "user-revanth"}
