from fastapi import APIRouter, Depends, File, UploadFile
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas import (
    AudioIngestResponse,
    MeetingCreateRequest,
    MeetingDetailOut,
    MeetingListItemOut,
    PrivacyAuditEventOut,
    PurgeResponse,
    SegmentPatchRequest,
    SpeakerRenameRequest,
    TranscriptEditRequest,
    TranscriptIngestRequest,
    TranscriptRevisionOut,
)
from app.security import RequestContext, get_request_context
from app.services import meeting_service

router = APIRouter(prefix="/api/v1/meetings", tags=["meetings"])


@router.post("", response_model=MeetingDetailOut)
def create_meeting(
    payload: MeetingCreateRequest,
    db: Session = Depends(get_db),
    ctx: RequestContext = Depends(get_request_context),
) -> MeetingDetailOut:
    return meeting_service.create_meeting(db, payload, ctx)


@router.get("", response_model=list[MeetingListItemOut])
def list_meetings(
    db: Session = Depends(get_db),
    ctx: RequestContext = Depends(get_request_context),
) -> list[MeetingListItemOut]:
    return meeting_service.list_meetings(db, ctx)


@router.get("/{meeting_id}", response_model=MeetingDetailOut)
def get_meeting(
    meeting_id: str,
    db: Session = Depends(get_db),
    ctx: RequestContext = Depends(get_request_context),
) -> MeetingDetailOut:
    return meeting_service.get_meeting_detail(db, meeting_id, ctx)


@router.post("/{meeting_id}/transcript", response_model=TranscriptRevisionOut)
def ingest_transcript(
    meeting_id: str,
    payload: TranscriptIngestRequest,
    db: Session = Depends(get_db),
    ctx: RequestContext = Depends(get_request_context),
) -> TranscriptRevisionOut:
    return meeting_service.ingest_transcript(db, meeting_id, payload, ctx)


@router.post("/{meeting_id}/audio", response_model=AudioIngestResponse)
async def ingest_audio(
    meeting_id: str,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    ctx: RequestContext = Depends(get_request_context),
) -> AudioIngestResponse:
    return await meeting_service.ingest_audio_upload(
        db=db,
        meeting_id=meeting_id,
        filename=file.filename or "",
        read_chunk=file.read,
        close_file=file.close,
        ctx=ctx,
    )


@router.put("/{meeting_id}/transcript", response_model=TranscriptRevisionOut)
def edit_transcript(
    meeting_id: str,
    payload: TranscriptEditRequest,
    db: Session = Depends(get_db),
    ctx: RequestContext = Depends(get_request_context),
) -> TranscriptRevisionOut:
    return meeting_service.edit_transcript(db, meeting_id, payload, ctx)


@router.patch(
    "/{meeting_id}/segments/{segment_id}",
    response_model=TranscriptRevisionOut,
)
def patch_segment(
    meeting_id: str,
    segment_id: str,
    payload: SegmentPatchRequest,
    db: Session = Depends(get_db),
    ctx: RequestContext = Depends(get_request_context),
) -> TranscriptRevisionOut:
    return meeting_service.patch_single_segment(db, meeting_id, segment_id, payload, ctx)


@router.patch("/{meeting_id}/speakers/rename", response_model=MeetingDetailOut)
def rename_speaker(
    meeting_id: str,
    payload: SpeakerRenameRequest,
    db: Session = Depends(get_db),
    ctx: RequestContext = Depends(get_request_context),
) -> MeetingDetailOut:
    return meeting_service.rename_speaker(db, meeting_id, payload, ctx)


@router.get("/{meeting_id}/revisions", response_model=list[TranscriptRevisionOut])
def get_revisions(
    meeting_id: str,
    db: Session = Depends(get_db),
    ctx: RequestContext = Depends(get_request_context),
) -> list[TranscriptRevisionOut]:
    return meeting_service.get_revisions(db, meeting_id, ctx)


@router.get("/{meeting_id}/privacy-audit", response_model=list[PrivacyAuditEventOut])
def get_privacy_audit(
    meeting_id: str,
    db: Session = Depends(get_db),
    ctx: RequestContext = Depends(get_request_context),
) -> list[PrivacyAuditEventOut]:
    return meeting_service.get_privacy_audit_events(db, meeting_id, ctx)


@router.delete("/{meeting_id}/recording", response_model=PurgeResponse)
def purge_recording(
    meeting_id: str,
    db: Session = Depends(get_db),
    ctx: RequestContext = Depends(get_request_context),
) -> PurgeResponse:
    return meeting_service.purge_recording(db, meeting_id, ctx)


@router.delete("/{meeting_id}", response_model=PurgeResponse)
def purge_meeting(
    meeting_id: str,
    db: Session = Depends(get_db),
    ctx: RequestContext = Depends(get_request_context),
) -> PurgeResponse:
    return meeting_service.purge_meeting(db, meeting_id, ctx)
