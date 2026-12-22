from contextlib import asynccontextmanager
from pathlib import Path
import time
import uuid

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

# config.py reads os.environ first and live-reads repo-root .env via dotenv_values
_REPO_ROOT = Path(__file__).resolve().parents[2]

from app.config import get_settings  # noqa: E402
from app.database import init_db  # noqa: E402
from app.logging_config import configure_logging, log_app_event  # noqa: E402
from app.routes import (  # noqa: E402
    health,
    intelligence,
    meetmind_compat,
    meetings,
    stream,
    tasks,
)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    configure_logging()
    init_db()
    settings = get_settings()
    log_app_event(
        "app_startup",
        metadata={
            "model": settings.gemini_model,
            "gemini_configured": settings.gemini_configured,
            "thinking_extraction": settings.gemini_thinking_extraction,
            "delete_audio_after_processing": settings.delete_audio_after_processing,
        },
    )
    yield


app = FastAPI(
    title="MiniMote AI Backend",
    version="0.2.0",
    description=(
        "Backend-only AI Meeting Summarization, Live & Recorded Transcription, "
        "and Conditional Task Engine powered by Gemini 3.5 Flash (gemini-3.5-flash)."
    ),
    lifespan=lifespan,
)

_settings = get_settings()
app.add_middleware(
    CORSMiddleware,
    allow_origins=_settings.cors_origins,
    allow_credentials=False if "*" in _settings.cors_origins else True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def privacy_safe_request_logger(request: Request, call_next):
    request_id = request.headers.get("x-request-id") or f"req-{uuid.uuid4().hex[:8]}"
    workspace_id = request.headers.get("x-workspace-id", "default-workspace")
    start = time.perf_counter()
    response = await call_next(request)
    duration_ms = int((time.perf_counter() - start) * 1000)
    response.headers["X-Request-Id"] = request_id
    log_app_event(
        "http_request",
        request_id=request_id,
        workspace_id=workspace_id,
        metadata={
            "method": request.method,
            "path": request.url.path,
            "status_code": response.status_code,
            "duration_ms": duration_ms,
        },
    )
    return response


# Register API routers BEFORE SPA catch-all route
app.include_router(health.router)
app.include_router(meetmind_compat.router)
app.include_router(meetings.router)
app.include_router(stream.router)
app.include_router(intelligence.router)
app.include_router(tasks.router)

# Serve built React frontend directly on http://127.0.0.1:8000 for single-URL browser launch
_FRONTEND_DIST = _REPO_ROOT / "frontend" / "dist"
_RESERVED_PREFIXES = ("api/", "health", "docs", "openapi.json", "redoc")

if (_FRONTEND_DIST / "assets").is_dir():
    app.mount(
        "/assets",
        StaticFiles(directory=str(_FRONTEND_DIST / "assets")),
        name="frontend-assets",
    )


@app.get("/", include_in_schema=False)
def serve_spa_root():
    index_file = _FRONTEND_DIST / "index.html"
    if index_file.is_file():
        return FileResponse(str(index_file))
    return {
        "service": "MiniMote API",
        "docs": "/docs",
        "message": "Run `npm.cmd run build` inside frontend/ to serve the web UI here.",
    }


@app.get("/{full_path:path}", include_in_schema=False)
def serve_spa_fallback(full_path: str):
    if full_path.startswith(_RESERVED_PREFIXES):
        raise HTTPException(status_code=404, detail="Not found")
    candidate = _FRONTEND_DIST / full_path
    if candidate.is_file():
        return FileResponse(str(candidate))
    index_file = _FRONTEND_DIST / "index.html"
    if index_file.is_file():
        return FileResponse(str(index_file))
    raise HTTPException(status_code=404, detail="Not found")
