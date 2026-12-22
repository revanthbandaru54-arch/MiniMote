from fastapi import APIRouter, Body, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas import SummarizeOptionsRequest, SummarizeResponse
from app.security import RequestContext, get_request_context
from app.services import meeting_service

router = APIRouter(prefix="/api/v1/meetings", tags=["intelligence"])


@router.post("/{meeting_id}/summarize", response_model=SummarizeResponse)
def summarize_meeting(
    meeting_id: str,
    payload: SummarizeOptionsRequest | None = Body(default=None),
    db: Session = Depends(get_db),
    ctx: RequestContext = Depends(get_request_context),
) -> SummarizeResponse:
    thinking_level = payload.thinking_level if payload else None
    offline_demo = payload.offline_demo if payload else False
    return meeting_service.summarize_meeting(
        db,
        meeting_id,
        ctx,
        thinking_level=thinking_level,
        offline_demo=offline_demo,
    )


@router.post("/{meeting_id}/reanalyze", response_model=SummarizeResponse)
def reanalyze_meeting(
    meeting_id: str,
    payload: SummarizeOptionsRequest | None = Body(default=None),
    db: Session = Depends(get_db),
    ctx: RequestContext = Depends(get_request_context),
) -> SummarizeResponse:
    thinking_level = payload.thinking_level if payload else None
    offline_demo = payload.offline_demo if payload else False
    return meeting_service.summarize_meeting(
        db,
        meeting_id,
        ctx,
        thinking_level=thinking_level,
        offline_demo=offline_demo,
    )
