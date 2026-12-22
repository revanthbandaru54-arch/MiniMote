from fastapi import APIRouter

from app.config import get_settings

router = APIRouter(tags=["health"])


@router.get("/health")
def health() -> dict[str, object]:
    settings = get_settings()
    return {
        "status": "ok",
        "model": settings.gemini_model,
        "live_streaming": True,
        "gemini_configured": settings.gemini_configured,
    }
