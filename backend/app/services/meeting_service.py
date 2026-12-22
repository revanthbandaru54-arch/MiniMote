from datetime import datetime, timezone
import json
from pathlib import Path
import shutil
import tempfile
from typing import Any
import uuid

from fastapi import HTTPException
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.logging_config import log_app_event, log_audit_event
from app.models import (
    Meeting,
    Participant,
    PrivacyAuditEvent,
    SummaryVersion,
    Task,
    TaskAuditEvent,
    TranscriptRevision,
    TranscriptSegmentRow,
)
from app.schemas import (
    AudioIngestResponse,
    MeetingCreateRequest,
    MeetingDetailOut,
    MeetingListItemOut,
    ParticipantOut,
    PrivacyAuditEventOut,
    PrivacyStatusOut,
    PurgeResponse,
    SegmentPatchRequest,
    SpeakerRenameRequest,
    SummarizeResponse,
    SummaryOut,
    TaskAuditEventOut,
    TaskAuditTrailOut,
    TaskCreateManualRequest,
    TaskOut,
    TaskPatchRequest,
    TranscriptEditRequest,
    TranscriptIngestRequest,
    TranscriptRevisionOut,
    TranscriptSegmentIn,
    TranscriptSegmentOut,
)
from app.security import RequestContext
from app.services import gemini_service, grounding, transcript_parser

ALLOWED_AUDIO_MIME = {
    ".wav": "audio/wav",
    ".mp3": "audio/mpeg",
    ".m4a": "audio/mp4",
    ".webm": "audio/webm",
    ".ogg": "audio/ogg",
}
MAX_AUDIO_BYTES = 20 * 1024 * 1024


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _new_id(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:10]}"


def _record_privacy_event(
    db: Session,
    *,
    meeting_id: str,
    workspace_id: str,
    event_type: str,
    actor_id: str,
    metadata: dict[str, Any] | None = None,
) -> None:
    event = PrivacyAuditEvent(
        id=_new_id("prv"),
        meeting_id=meeting_id,
        workspace_id=workspace_id,
        event_type=event_type,
        actor_id=actor_id,
        metadata_json=json.dumps(metadata or {}, ensure_ascii=False),
    )
    db.add(event)
    log_audit_event(
        event_type,
        workspace_id=workspace_id,
        actor_id=actor_id,
        meeting_id=meeting_id,
        metadata=metadata or {},
    )


def _task_snapshot(task: Task) -> dict[str, Any]:
    return {
        "title": task.title,
        "owner": task.owner,
        "deadline": task.deadline,
        "deadline_confidence": task.deadline_confidence,
        "needs_owner_input": task.needs_owner_input,
        "needs_deadline_input": task.needs_deadline_input,
        "source_segment_ids": json.loads(task.source_segment_ids_json or "[]"),
        "evidence_quote": task.evidence_quote,
        "grounding_verified": task.grounding_verified,
        "grounding_score": task.grounding_score,
        "status": task.status,
    }


def _record_task_audit(
    db: Session,
    *,
    task: Task,
    action: str,
    actor_id: str,
    before: dict[str, Any] | None,
    after: dict[str, Any] | None,
) -> None:
    db.add(
        TaskAuditEvent(
            id=_new_id("taud"),
            task_id=task.id,
            meeting_id=task.meeting_id,
            action=action,
            actor_id=actor_id,
            before_json=json.dumps(before, ensure_ascii=False) if before is not None else None,
            after_json=json.dumps(after, ensure_ascii=False) if after is not None else None,
        )
    )


def _get_meeting_or_404(db: Session, meeting_id: str, ctx: RequestContext) -> Meeting:
    meeting = db.execute(
        select(Meeting).where(
            Meeting.id == meeting_id,
            Meeting.workspace_id == ctx.workspace_id,
        )
    ).scalar_one_or_none()
    if meeting is None:
        raise HTTPException(status_code=404, detail="Meeting not found.")
    return meeting


def _ensure_not_purged(meeting: Meeting) -> None:
    if meeting.status == "purged":
        raise HTTPException(status_code=410, detail="Meeting has been purged.")


def _serialize_revision(revision: TranscriptRevision) -> TranscriptRevisionOut:
    return TranscriptRevisionOut(
        id=revision.id,
        version=revision.version,
        source_type=revision.source_type,
        edited_by=revision.edited_by,
        edit_reason=revision.edit_reason,
        created_at=revision.created_at,
        segments=[
            TranscriptSegmentOut(
                segment_id=s.segment_key,
                speaker_label=s.speaker_label,
                start_sec=s.start_sec,
                end_sec=s.end_sec,
                confidence=s.confidence,
                text=s.text,
            )
            for s in sorted(revision.segments, key=lambda x: x.order_index)
        ],
    )


def _serialize_summary(summary: SummaryVersion) -> SummaryOut:
    return SummaryOut(
        id=summary.id,
        version=summary.version,
        transcript_revision_id=summary.transcript_revision_id,
        executive_summary=summary.executive_summary,
        decisions=json.loads(summary.decisions_json or "[]"),
        tasks_required=summary.tasks_required,
        no_tasks_reason=summary.no_tasks_reason,
        model_name=summary.model_name,
        thinking_level=summary.thinking_level,
        latency_ms=summary.latency_ms,
        token_usage=(
            json.loads(summary.token_usage_json) if summary.token_usage_json else None
        ),
        created_at=summary.created_at,
    )


def serialize_task(task: Task) -> TaskOut:
    return TaskOut(
        id=task.id,
        meeting_id=task.meeting_id,
        summary_version_id=task.summary_version_id,
        transcript_revision_id=task.transcript_revision_id,
        title=task.title,
        owner=task.owner,
        deadline=task.deadline,
        deadline_confidence=task.deadline_confidence,  # type: ignore[arg-type]
        needs_owner_input=task.needs_owner_input,
        needs_deadline_input=task.needs_deadline_input,
        source_segment_ids=json.loads(task.source_segment_ids_json or "[]"),
        evidence_quote=task.evidence_quote,
        grounding_verified=task.grounding_verified,
        grounding_score=task.grounding_score,
        status=task.status,  # type: ignore[arg-type]
        origin=task.origin,  # type: ignore[arg-type]
        ai_draft_snapshot=(
            json.loads(task.ai_draft_snapshot_json) if task.ai_draft_snapshot_json else None
        ),
        confirmed_by=task.confirmed_by,
        confirmed_at=task.confirmed_at,
        created_at=task.created_at,
        updated_at=task.updated_at,
    )


def _get_latest_revision(db: Session, meeting_id: str) -> TranscriptRevision | None:
    return db.execute(
        select(TranscriptRevision)
        .where(TranscriptRevision.meeting_id == meeting_id)
        .order_by(TranscriptRevision.version.desc())
        .limit(1)
    ).scalar_one_or_none()


def _get_latest_summary(db: Session, meeting_id: str) -> SummaryVersion | None:
    return db.execute(
        select(SummaryVersion)
        .where(SummaryVersion.meeting_id == meeting_id)
        .order_by(SummaryVersion.version.desc())
        .limit(1)
    ).scalar_one_or_none()


def _sync_participants(db: Session, meeting_id: str, speaker_labels: list[str]) -> None:
    existing = {
        p.speaker_label.strip().lower(): p
        for p in db.execute(
            select(Participant).where(Participant.meeting_id == meeting_id)
        ).scalars()
    }
    for label in speaker_labels:
        clean = label.strip()
        if not clean:
            continue
        key = clean.lower()
        if key not in existing:
            participant = Participant(
                id=_new_id("prt"),
                meeting_id=meeting_id,
                speaker_label=clean,
                display_name=clean,
            )
            db.add(participant)
            existing[key] = participant


def _save_new_revision(
    db: Session,
    meeting: Meeting,
    segments: list[TranscriptSegmentIn],
    *,
    source_type: str,
    edited_by: str,
    edit_reason: str | None,
) -> TranscriptRevision:
    next_version = meeting.current_transcript_version + 1
    revision = TranscriptRevision(
        id=_new_id("rev"),
        meeting_id=meeting.id,
        version=next_version,
        source_type=source_type,
        edited_by=edited_by,
        edit_reason=edit_reason,
    )
    db.add(revision)
    db.flush()

    seen_ids: set[str] = set()
    speakers: list[str] = []
    for idx, seg in enumerate(segments, start=1):
        seg_key = (seg.segment_id or f"seg-{idx}").strip()
        if seg_key in seen_ids:
            seg_key = f"{seg_key}-{idx}"
        seen_ids.add(seg_key)
        speaker = seg.speaker_label.strip()
        speakers.append(speaker)
        db.add(
            TranscriptSegmentRow(
                id=_new_id("segrow"),
                revision_id=revision.id,
                segment_key=seg_key,
                order_index=idx,
                speaker_label=speaker,
                start_sec=seg.start_sec,
                end_sec=seg.end_sec,
                confidence=seg.confidence,
                text=seg.text.strip(),
            )
        )

    meeting.current_transcript_version = next_version
    meeting.updated_at = _utcnow()
    _sync_participants(db, meeting.id, speakers)
    db.flush()
    db.refresh(revision)
    return revision


def build_meeting_detail(db: Session, meeting: Meeting) -> MeetingDetailOut:
    latest_rev = _get_latest_revision(db, meeting.id)
    latest_sum = _get_latest_summary(db, meeting.id)
    participants = (
        db.execute(
            select(Participant)
            .where(Participant.meeting_id == meeting.id)
            .order_by(Participant.created_at)
        )
        .scalars()
        .all()
    )
    tasks = (
        db.execute(
            select(Task)
            .where(Task.meeting_id == meeting.id)
            .order_by(Task.created_at)
        )
        .scalars()
        .all()
    )
    return MeetingDetailOut(
        id=meeting.id,
        workspace_id=meeting.workspace_id,
        created_by=meeting.created_by,
        title=meeting.title,
        status=meeting.status,
        current_transcript_version=meeting.current_transcript_version,
        current_summary_version=meeting.current_summary_version,
        privacy=PrivacyStatusOut(
            consent_confirmed=meeting.consent_confirmed,
            consent_confirmed_at=meeting.consent_confirmed_at,
            consent_confirmed_by=meeting.consent_confirmed_by,
            delete_audio_after_processing=meeting.delete_audio_after_processing,
            audio_received=meeting.audio_received,
            audio_deleted=meeting.audio_deleted,
            audio_deleted_at=meeting.audio_deleted_at,
            purged_at=meeting.purged_at,
        ),
        participants=[
            ParticipantOut(
                speaker_label=p.speaker_label,
                display_name=p.display_name,
                role=p.role,
            )
            for p in participants
        ],
        latest_transcript=_serialize_revision(latest_rev) if latest_rev else None,
        latest_summary=_serialize_summary(latest_sum) if latest_sum else None,
        tasks=[serialize_task(t) for t in tasks],
        created_at=meeting.created_at,
        updated_at=meeting.updated_at,
    )


# ---------------------------------------------------------------------------
# Public Service Workflows
# ---------------------------------------------------------------------------
def create_meeting(
    db: Session, payload: MeetingCreateRequest, ctx: RequestContext
) -> MeetingDetailOut:
    now = _utcnow()
    meeting = Meeting(
        id=_new_id("mtg"),
        workspace_id=ctx.workspace_id,
        created_by=ctx.actor_id,
        title=payload.title.strip(),
        status="created",
        consent_confirmed=payload.consent_confirmed,
        consent_confirmed_at=now if payload.consent_confirmed else None,
        consent_confirmed_by=ctx.actor_id if payload.consent_confirmed else None,
        delete_audio_after_processing=payload.delete_audio_after_processing,
    )
    db.add(meeting)
    db.flush()

    if payload.consent_confirmed:
        _record_privacy_event(
            db,
            meeting_id=meeting.id,
            workspace_id=ctx.workspace_id,
            event_type="consent_recorded",
            actor_id=ctx.actor_id,
            metadata={"delete_audio_after_processing": payload.delete_audio_after_processing},
        )
    db.commit()
    db.refresh(meeting)
    return build_meeting_detail(db, meeting)


def list_meetings(db: Session, ctx: RequestContext) -> list[MeetingListItemOut]:
    rows = (
        db.execute(
            select(Meeting)
            .where(Meeting.workspace_id == ctx.workspace_id)
            .order_by(Meeting.created_at.desc())
        )
        .scalars()
        .all()
    )
    return [
        MeetingListItemOut(
            id=m.id,
            workspace_id=m.workspace_id,
            title=m.title,
            status=m.status,
            current_transcript_version=m.current_transcript_version,
            current_summary_version=m.current_summary_version,
            consent_confirmed=m.consent_confirmed,
            audio_deleted=m.audio_deleted,
            created_at=m.created_at,
            updated_at=m.updated_at,
        )
        for m in rows
    ]


def get_meeting_detail(
    db: Session, meeting_id: str, ctx: RequestContext
) -> MeetingDetailOut:
    meeting = _get_meeting_or_404(db, meeting_id, ctx)
    return build_meeting_detail(db, meeting)


def ingest_transcript(
    db: Session,
    meeting_id: str,
    payload: TranscriptIngestRequest,
    ctx: RequestContext,
) -> TranscriptRevisionOut:
    meeting = _get_meeting_or_404(db, meeting_id, ctx)
    _ensure_not_purged(meeting)

    if payload.segments:
        segments = payload.segments
        source_type = payload.source_type or "text_json"
    elif payload.raw_text and payload.raw_text.strip():
        segments = transcript_parser.parse_ami_or_plain_text(payload.raw_text)
        source_type = payload.source_type or "ami_text"
    else:
        raise HTTPException(
            status_code=400,
            detail="Provide either non-empty segments or raw_text.",
        )

    if not segments:
        raise HTTPException(
            status_code=400,
            detail="No transcript segments could be parsed from input.",
        )

    revision = _save_new_revision(
        db,
        meeting,
        segments,
        source_type=source_type,
        edited_by=ctx.actor_id,
        edit_reason=payload.edit_reason or "Initial transcript ingestion",
    )
    meeting.status = "transcribed" if meeting.current_transcript_version == 1 else "reviewed"
    db.commit()
    db.refresh(revision)
    log_app_event(
        "transcript_ingested",
        workspace_id=ctx.workspace_id,
        actor_id=ctx.actor_id,
        meeting_id=meeting.id,
        metadata={
            "source_type": source_type,
            "version": revision.version,
            "segment_count": len(segments),
        },
    )
    return _serialize_revision(revision)


async def ingest_audio_upload(
    db: Session,
    meeting_id: str,
    filename: str,
    read_chunk: Any,
    close_file: Any,
    ctx: RequestContext,
) -> AudioIngestResponse:
    meeting = _get_meeting_or_404(db, meeting_id, ctx)
    _ensure_not_purged(meeting)

    if not meeting.consent_confirmed:
        await close_file()
        raise HTTPException(
            status_code=400,
            detail="Recording consent must be confirmed before uploading audio.",
        )

    ext = Path(filename or "").suffix.lower()
    mime_type = ALLOWED_AUDIO_MIME.get(ext)
    if mime_type is None:
        await close_file()
        raise HTTPException(
            status_code=400,
            detail="Unsupported audio format. Allowed: .wav, .mp3, .m4a, .webm, .ogg",
        )

    temp_dir = Path(tempfile.mkdtemp(prefix="minimote_audio_"))
    temp_audio_path = temp_dir / f"upload{ext}"
    total_bytes = 0
    audio_deleted = False

    try:
        with temp_audio_path.open("wb") as out_file:
            while True:
                chunk = await read_chunk(1024 * 1024)
                if not chunk:
                    break
                total_bytes += len(chunk)
                if total_bytes > MAX_AUDIO_BYTES:
                    raise HTTPException(
                        status_code=413,
                        detail="Audio file exceeds 20 MB limit.",
                    )
                out_file.write(chunk)

        if total_bytes == 0:
            raise HTTPException(status_code=400, detail="Uploaded audio file is empty.")

        meeting.audio_received = True
        meeting.status = "uploaded"
        _record_privacy_event(
            db,
            meeting_id=meeting.id,
            workspace_id=ctx.workspace_id,
            event_type="audio_ingested",
            actor_id=ctx.actor_id,
            metadata={"ext": ext, "bytes": total_bytes},
        )
        db.commit()

        asr_kwargs: dict[str, str] = {}
        if ctx.gemini_api_key_override:
            asr_kwargs["api_key_override"] = ctx.gemini_api_key_override
        if ctx.gemini_model_override:
            asr_kwargs["model_override"] = ctx.gemini_model_override
        segments = gemini_service.transcribe_and_diarize_audio(
            temp_audio_path, mime_type, **asr_kwargs
        )
        revision = _save_new_revision(
            db,
            meeting,
            segments,
            source_type="audio_asr",
            edited_by=ctx.actor_id,
            edit_reason="Audio ASR + diarization draft transcript",
        )
        meeting.status = "transcribed"
        db.commit()
        db.refresh(revision)
        log_app_event(
            "audio_transcribed",
            workspace_id=ctx.workspace_id,
            actor_id=ctx.actor_id,
            meeting_id=meeting.id,
            metadata={
                "ext": ext,
                "bytes": total_bytes,
                "segment_count": len(segments),
                "version": revision.version,
            },
        )
        return AudioIngestResponse(
            meeting_id=meeting.id,
            status=meeting.status,
            audio_deleted=True,
            revision=_serialize_revision(revision),
        )
    except HTTPException:
        raise
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        log_app_event(
            "audio_transcription_failed",
            level=40,
            workspace_id=ctx.workspace_id,
            actor_id=ctx.actor_id,
            meeting_id=meeting.id,
            metadata={"error_type": type(exc).__name__},
        )
        raise HTTPException(
            status_code=502,
            detail="Audio transcription provider failed.",
        ) from exc
    finally:
        await close_file()
        try:
            if temp_audio_path.exists():
                temp_audio_path.unlink()
        except OSError:
            pass
        shutil.rmtree(temp_dir, ignore_errors=True)
        audio_deleted = not temp_audio_path.exists() and not temp_dir.exists()
        if audio_deleted:
            meeting.audio_deleted = True
            meeting.audio_deleted_at = _utcnow()
            _record_privacy_event(
                db,
                meeting_id=meeting.id,
                workspace_id=ctx.workspace_id,
                event_type="audio_deleted",
                actor_id=ctx.actor_id,
                metadata={"cleanup": "finally_ephemeral_delete", "ext": ext},
            )
            db.commit()


def edit_transcript(
    db: Session,
    meeting_id: str,
    payload: TranscriptEditRequest,
    ctx: RequestContext,
) -> TranscriptRevisionOut:
    meeting = _get_meeting_or_404(db, meeting_id, ctx)
    _ensure_not_purged(meeting)
    revision = _save_new_revision(
        db,
        meeting,
        payload.segments,
        source_type="manual_edit",
        edited_by=ctx.actor_id,
        edit_reason=payload.edit_reason,
    )
    meeting.status = "reviewed"
    db.commit()
    db.refresh(revision)
    return _serialize_revision(revision)


def patch_single_segment(
    db: Session,
    meeting_id: str,
    segment_id: str,
    payload: SegmentPatchRequest,
    ctx: RequestContext,
) -> TranscriptRevisionOut:
    meeting = _get_meeting_or_404(db, meeting_id, ctx)
    _ensure_not_purged(meeting)
    latest = _get_latest_revision(db, meeting.id)
    if latest is None:
        raise HTTPException(status_code=404, detail="No transcript exists for this meeting.")

    updated_segments: list[TranscriptSegmentIn] = []
    found = False
    for s in sorted(latest.segments, key=lambda x: x.order_index):
        if s.segment_key == segment_id:
            found = True
            new_text = payload.text.strip() if payload.text is not None else s.text
            new_speaker = (
                payload.speaker_label.strip()
                if payload.speaker_label is not None
                else s.speaker_label
            )
            updated_segments.append(
                TranscriptSegmentIn(
                    segment_id=s.segment_key,
                    speaker_label=new_speaker or s.speaker_label,
                    start_sec=s.start_sec,
                    end_sec=s.end_sec,
                    confidence=s.confidence,
                    text=new_text or s.text,
                )
            )
        else:
            updated_segments.append(
                TranscriptSegmentIn(
                    segment_id=s.segment_key,
                    speaker_label=s.speaker_label,
                    start_sec=s.start_sec,
                    end_sec=s.end_sec,
                    confidence=s.confidence,
                    text=s.text,
                )
            )

    if not found:
        raise HTTPException(status_code=404, detail="Transcript segment not found.")

    revision = _save_new_revision(
        db,
        meeting,
        updated_segments,
        source_type="manual_edit",
        edited_by=ctx.actor_id,
        edit_reason=payload.edit_reason or f"Patched {segment_id}",
    )
    meeting.status = "reviewed"
    db.commit()
    db.refresh(revision)
    return _serialize_revision(revision)


def rename_speaker(
    db: Session,
    meeting_id: str,
    payload: SpeakerRenameRequest,
    ctx: RequestContext,
) -> MeetingDetailOut:
    meeting = _get_meeting_or_404(db, meeting_id, ctx)
    _ensure_not_purged(meeting)
    old_clean = payload.old_speaker.strip()
    new_clean = payload.new_speaker.strip()
    if not old_clean or not new_clean:
        raise HTTPException(
            status_code=400, detail="old_speaker and new_speaker must not be empty."
        )
    old_norm = old_clean.lower()

    latest = _get_latest_revision(db, meeting.id)
    if latest is not None:
        new_segments: list[TranscriptSegmentIn] = []
        for s in sorted(latest.segments, key=lambda x: x.order_index):
            speaker = new_clean if s.speaker_label.strip().lower() == old_norm else s.speaker_label
            new_segments.append(
                TranscriptSegmentIn(
                    segment_id=s.segment_key,
                    speaker_label=speaker,
                    start_sec=s.start_sec,
                    end_sec=s.end_sec,
                    confidence=s.confidence,
                    text=s.text,
                )
            )
        _save_new_revision(
            db,
            meeting,
            new_segments,
            source_type="speaker_rename",
            edited_by=ctx.actor_id,
            edit_reason=f"Renamed speaker {old_clean} -> {new_clean}",
        )
        meeting.status = "reviewed"

    # Update Participant display names
    participants = db.execute(
        select(Participant).where(Participant.meeting_id == meeting.id)
    ).scalars()
    for p in participants:
        if p.speaker_label.strip().lower() == old_norm or p.display_name.strip().lower() == old_norm:
            p.display_name = new_clean

    # Propagate to active task owners with audit trail
    tasks = db.execute(select(Task).where(Task.meeting_id == meeting.id)).scalars()
    for task in tasks:
        if task.status in {"rejected", "superseded"}:
            continue
        if task.owner and task.owner.strip().lower() == old_norm:
            before = _task_snapshot(task)
            task.owner = new_clean
            task.needs_owner_input = False
            task.updated_at = _utcnow()
            _record_task_audit(
                db,
                task=task,
                action="speaker_renamed",
                actor_id=ctx.actor_id,
                before=before,
                after=_task_snapshot(task),
            )

    db.commit()
    db.refresh(meeting)
    return build_meeting_detail(db, meeting)


def get_revisions(
    db: Session, meeting_id: str, ctx: RequestContext
) -> list[TranscriptRevisionOut]:
    meeting = _get_meeting_or_404(db, meeting_id, ctx)
    revs = (
        db.execute(
            select(TranscriptRevision)
            .where(TranscriptRevision.meeting_id == meeting.id)
            .order_by(TranscriptRevision.version.asc())
        )
        .scalars()
        .all()
    )
    return [_serialize_revision(r) for r in revs]


def summarize_meeting(
    db: Session,
    meeting_id: str,
    ctx: RequestContext,
    thinking_level: str | None = None,
    offline_demo: bool = False,
) -> SummarizeResponse:
    meeting = _get_meeting_or_404(db, meeting_id, ctx)
    _ensure_not_purged(meeting)
    latest = _get_latest_revision(db, meeting.id)
    if latest is None or not latest.segments:
        raise HTTPException(
            status_code=400, detail="Meeting has no transcript to summarize."
        )

    ordered_segs = sorted(latest.segments, key=lambda x: x.order_index)
    seg_inputs = [
        TranscriptSegmentIn(
            segment_id=s.segment_key,
            speaker_label=s.speaker_label,
            start_sec=s.start_sec,
            end_sec=s.end_sec,
            confidence=s.confidence,
            text=s.text,
        )
        for s in ordered_segs
    ]
    segment_map = {s.segment_key: s.text for s in ordered_segs}

    try:
        if offline_demo:
            analysis, meta = gemini_service.analyze_transcript_offline_demo(seg_inputs)
        else:
            llm_kwargs: dict[str, str] = {}
            if ctx.gemini_api_key_override:
                llm_kwargs["api_key_override"] = ctx.gemini_api_key_override
            if ctx.gemini_model_override:
                llm_kwargs["model_override"] = ctx.gemini_model_override
            analysis, meta = gemini_service.analyze_transcript_with_gemini(
                seg_inputs, thinking_level=thinking_level, **llm_kwargs
            )
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        log_app_event(
            "gemini_analysis_failed",
            level=40,
            workspace_id=ctx.workspace_id,
            actor_id=ctx.actor_id,
            meeting_id=meeting.id,
            metadata={"error_type": type(exc).__name__},
        )
        raise HTTPException(
            status_code=502, detail="Summarization provider failed."
        ) from exc

    next_sum_version = meeting.current_summary_version + 1
    summary = SummaryVersion(
        id=_new_id("sum"),
        meeting_id=meeting.id,
        version=next_sum_version,
        transcript_revision_id=latest.id,
        executive_summary=analysis.executive_summary.strip(),
        decisions_json=json.dumps(
            [d.strip() for d in analysis.decisions if d.strip()], ensure_ascii=False
        ),
        tasks_required=analysis.tasks_required,
        no_tasks_reason=analysis.no_tasks_reason,
        model_name=meta["model_name"],
        thinking_level=meta["thinking_level"],
        latency_ms=meta.get("latency_ms"),
        token_usage_json=(
            json.dumps(meta["token_usage"]) if meta.get("token_usage") else None
        ),
    )
    db.add(summary)
    db.flush()

    # Preserve already confirmed/todo/done tasks; supersede unconfirmed draft tasks
    existing_tasks = db.execute(
        select(Task).where(Task.meeting_id == meeting.id)
    ).scalars().all()
    preserved_confirmed = 0
    superseded_drafts = 0
    for existing in existing_tasks:
        if existing.status in {"confirmed", "todo", "done"}:
            preserved_confirmed += 1
        elif existing.status == "draft":
            before = _task_snapshot(existing)
            existing.status = "superseded"
            existing.updated_at = _utcnow()
            superseded_drafts += 1
            _record_task_audit(
                db,
                task=existing,
                action="superseded_by_reanalysis",
                actor_id=ctx.actor_id,
                before=before,
                after=_task_snapshot(existing),
            )

    new_tasks: list[Task] = []
    if analysis.tasks_required:
        for extracted in analysis.tasks:
            title = extracted.title.strip()
            if not title:
                continue
            owner, needs_owner = grounding.resolve_owner(extracted.owner)
            deadline, needs_deadline, deadline_conf = grounding.resolve_deadline(
                extracted.deadline, extracted.deadline_confidence
            )
            verified, score, valid_ids = grounding.verify_evidence_grounding(
                extracted.source_segment_ids,
                extracted.evidence_quote,
                segment_map,
            )
            stored_ids = valid_ids if valid_ids else extracted.source_segment_ids
            draft_snapshot = {
                "title": title,
                "owner": owner,
                "deadline": deadline,
                "deadline_confidence": deadline_conf,
                "needs_owner_input": needs_owner,
                "needs_deadline_input": needs_deadline,
                "source_segment_ids": stored_ids,
                "evidence_quote": extracted.evidence_quote.strip(),
                "grounding_verified": verified,
                "grounding_score": score,
                "summary_version": next_sum_version,
                "transcript_version": latest.version,
            }
            task = Task(
                id=_new_id("task"),
                meeting_id=meeting.id,
                summary_version_id=summary.id,
                transcript_revision_id=latest.id,
                title=title,
                owner=owner,
                deadline=deadline,
                deadline_confidence=deadline_conf,
                needs_owner_input=needs_owner,
                needs_deadline_input=needs_deadline,
                source_segment_ids_json=json.dumps(stored_ids, ensure_ascii=False),
                evidence_quote=extracted.evidence_quote.strip(),
                grounding_verified=verified,
                grounding_score=score,
                status="draft",
                origin="ai_draft",
                ai_draft_snapshot_json=json.dumps(draft_snapshot, ensure_ascii=False),
            )
            db.add(task)
            db.flush()
            _record_task_audit(
                db,
                task=task,
                action="ai_draft_created",
                actor_id=meta["model_name"],
                before=None,
                after=_task_snapshot(task),
            )
            new_tasks.append(task)

    meeting.current_summary_version = next_sum_version
    meeting.status = "summarized_draft"
    meeting.updated_at = _utcnow()
    db.commit()

    all_tasks = (
        db.execute(
            select(Task)
            .where(Task.meeting_id == meeting.id)
            .order_by(Task.created_at)
        )
        .scalars()
        .all()
    )
    return SummarizeResponse(
        meeting_id=meeting.id,
        status=meeting.status,
        summary=_serialize_summary(summary),
        tasks=[serialize_task(t) for t in all_tasks],
        preserved_confirmed_count=preserved_confirmed,
        superseded_draft_count=superseded_drafts,
    )


def list_tasks(
    db: Session,
    meeting_id: str,
    ctx: RequestContext,
    *,
    status: str | None = None,
    needs_owner_input: bool | None = None,
    needs_deadline_input: bool | None = None,
) -> list[TaskOut]:
    meeting = _get_meeting_or_404(db, meeting_id, ctx)
    query = select(Task).where(Task.meeting_id == meeting.id)
    if status is not None:
        query = query.where(Task.status == status)
    if needs_owner_input is not None:
        query = query.where(Task.needs_owner_input == needs_owner_input)
    if needs_deadline_input is not None:
        query = query.where(Task.needs_deadline_input == needs_deadline_input)
    rows = db.execute(query.order_by(Task.created_at)).scalars().all()
    return [serialize_task(t) for t in rows]


def _get_task_or_404(db: Session, meeting_id: str, task_id: str, ctx: RequestContext) -> tuple[Meeting, Task]:
    meeting = _get_meeting_or_404(db, meeting_id, ctx)
    task = db.execute(
        select(Task).where(Task.id == task_id, Task.meeting_id == meeting.id)
    ).scalar_one_or_none()
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found.")
    return meeting, task


def add_manual_task(
    db: Session,
    meeting_id: str,
    payload: TaskCreateManualRequest,
    ctx: RequestContext,
) -> TaskOut:
    meeting = _get_meeting_or_404(db, meeting_id, ctx)
    _ensure_not_purged(meeting)
    latest = _get_latest_revision(db, meeting.id)

    owner, needs_owner = grounding.resolve_owner(payload.owner)
    deadline, needs_deadline, conf = grounding.resolve_deadline(payload.deadline, "explicit")
    verified = False
    score = 0.0
    valid_ids = payload.source_segment_ids
    if latest and payload.source_segment_ids and payload.evidence_quote:
        seg_map = {s.segment_key: s.text for s in latest.segments}
        verified, score, valid_ids = grounding.verify_evidence_grounding(
            payload.source_segment_ids, payload.evidence_quote, seg_map
        )

    now = _utcnow()
    task = Task(
        id=_new_id("task"),
        meeting_id=meeting.id,
        transcript_revision_id=latest.id if latest else None,
        title=payload.title.strip(),
        owner=owner,
        deadline=deadline,
        deadline_confidence=conf,
        needs_owner_input=needs_owner,
        needs_deadline_input=needs_deadline,
        source_segment_ids_json=json.dumps(valid_ids, ensure_ascii=False),
        evidence_quote=payload.evidence_quote.strip() if payload.evidence_quote else None,
        grounding_verified=verified,
        grounding_score=score,
        status="confirmed",
        origin="manual",
        ai_draft_snapshot_json=None,
        confirmed_by=ctx.actor_id,
        confirmed_at=now,
    )
    db.add(task)
    db.flush()
    _record_task_audit(
        db,
        task=task,
        action="manual_created",
        actor_id=ctx.actor_id,
        before=None,
        after=_task_snapshot(task),
    )
    meeting.status = "tasks_confirmed"
    db.commit()
    db.refresh(task)
    return serialize_task(task)


def update_task(
    db: Session,
    meeting_id: str,
    task_id: str,
    payload: TaskPatchRequest,
    ctx: RequestContext,
) -> TaskOut:
    meeting, task = _get_task_or_404(db, meeting_id, task_id, ctx)
    _ensure_not_purged(meeting)
    before = _task_snapshot(task)
    fields = payload.model_fields_set

    if "title" in fields and payload.title is not None and payload.title.strip():
        task.title = payload.title.strip()
    if payload.clear_owner:
        task.owner = None
        task.needs_owner_input = True
    elif "owner" in fields:
        owner, needs_owner = grounding.resolve_owner(payload.owner)
        task.owner = owner
        task.needs_owner_input = needs_owner

    if payload.clear_deadline:
        task.deadline = None
        task.needs_deadline_input = True
        task.deadline_confidence = "none"
    elif "deadline" in fields:
        deadline, needs_deadline, conf = grounding.resolve_deadline(payload.deadline, "explicit")
        task.deadline = deadline
        task.needs_deadline_input = needs_deadline
        task.deadline_confidence = conf

    if "status" in fields and payload.status is not None:
        task.status = payload.status
        if payload.status in {"confirmed", "todo", "done"} and not task.confirmed_at:
            task.confirmed_by = ctx.actor_id
            task.confirmed_at = _utcnow()
            meeting.status = "tasks_confirmed"

    task.updated_at = _utcnow()
    _record_task_audit(
        db,
        task=task,
        action="updated",
        actor_id=ctx.actor_id,
        before=before,
        after=_task_snapshot(task),
    )
    db.commit()
    db.refresh(task)
    return serialize_task(task)


def confirm_task(
    db: Session, meeting_id: str, task_id: str, ctx: RequestContext
) -> TaskOut:
    meeting, task = _get_task_or_404(db, meeting_id, task_id, ctx)
    _ensure_not_purged(meeting)
    before = _task_snapshot(task)
    task.status = "confirmed"
    task.confirmed_by = ctx.actor_id
    task.confirmed_at = _utcnow()
    task.updated_at = _utcnow()
    meeting.status = "tasks_confirmed"
    _record_task_audit(
        db,
        task=task,
        action="confirmed",
        actor_id=ctx.actor_id,
        before=before,
        after=_task_snapshot(task),
    )
    db.commit()
    db.refresh(task)
    return serialize_task(task)


def reject_task(
    db: Session, meeting_id: str, task_id: str, ctx: RequestContext
) -> TaskOut:
    meeting, task = _get_task_or_404(db, meeting_id, task_id, ctx)
    _ensure_not_purged(meeting)
    before = _task_snapshot(task)
    task.status = "rejected"
    task.updated_at = _utcnow()
    _record_task_audit(
        db,
        task=task,
        action="rejected",
        actor_id=ctx.actor_id,
        before=before,
        after=_task_snapshot(task),
    )
    db.commit()
    db.refresh(task)
    return serialize_task(task)


def approve_all_drafts(
    db: Session, meeting_id: str, ctx: RequestContext
) -> list[TaskOut]:
    meeting = _get_meeting_or_404(db, meeting_id, ctx)
    _ensure_not_purged(meeting)
    drafts = db.execute(
        select(Task).where(Task.meeting_id == meeting.id, Task.status == "draft")
    ).scalars().all()
    now = _utcnow()
    for task in drafts:
        before = _task_snapshot(task)
        task.status = "confirmed"
        task.confirmed_by = ctx.actor_id
        task.confirmed_at = now
        task.updated_at = now
        _record_task_audit(
            db,
            task=task,
            action="confirmed_bulk",
            actor_id=ctx.actor_id,
            before=before,
            after=_task_snapshot(task),
        )
    if drafts:
        meeting.status = "tasks_confirmed"
    db.commit()
    return list_tasks(db, meeting_id, ctx)


def get_task_audit_trail(
    db: Session, meeting_id: str, task_id: str, ctx: RequestContext
) -> TaskAuditTrailOut:
    _meeting, task = _get_task_or_404(db, meeting_id, task_id, ctx)
    events = (
        db.execute(
            select(TaskAuditEvent)
            .where(TaskAuditEvent.task_id == task.id)
            .order_by(TaskAuditEvent.created_at.asc())
        )
        .scalars()
        .all()
    )
    return TaskAuditTrailOut(
        task_id=task.id,
        origin=task.origin,  # type: ignore[arg-type]
        ai_draft_snapshot=(
            json.loads(task.ai_draft_snapshot_json) if task.ai_draft_snapshot_json else None
        ),
        current_state=_task_snapshot(task),
        events=[
            TaskAuditEventOut(
                id=e.id,
                action=e.action,
                actor_id=e.actor_id,
                before=json.loads(e.before_json) if e.before_json else None,
                after=json.loads(e.after_json) if e.after_json else None,
                created_at=e.created_at,
            )
            for e in events
        ],
    )


def purge_recording(
    db: Session, meeting_id: str, ctx: RequestContext
) -> PurgeResponse:
    meeting = _get_meeting_or_404(db, meeting_id, ctx)
    now = _utcnow()
    meeting.audio_deleted = True
    meeting.audio_deleted_at = now
    meeting.updated_at = now
    _record_privacy_event(
        db,
        meeting_id=meeting.id,
        workspace_id=ctx.workspace_id,
        event_type="audio_deleted",
        actor_id=ctx.actor_id,
        metadata={"cleanup": "explicit_purge_recording"},
    )
    db.commit()
    return PurgeResponse(
        meeting_id=meeting.id,
        status=meeting.status,
        audio_deleted=True,
        purged_at=meeting.purged_at,
    )


def purge_meeting(
    db: Session, meeting_id: str, ctx: RequestContext
) -> PurgeResponse:
    meeting = _get_meeting_or_404(db, meeting_id, ctx)
    now = _utcnow()

    db.execute(delete(TaskAuditEvent).where(TaskAuditEvent.meeting_id == meeting.id))
    db.execute(delete(Task).where(Task.meeting_id == meeting.id))
    db.execute(delete(SummaryVersion).where(SummaryVersion.meeting_id == meeting.id))
    rev_ids = db.execute(
        select(TranscriptRevision.id).where(TranscriptRevision.meeting_id == meeting.id)
    ).scalars().all()
    if rev_ids:
        db.execute(
            delete(TranscriptSegmentRow).where(
                TranscriptSegmentRow.revision_id.in_(rev_ids)
            )
        )
    db.execute(
        delete(TranscriptRevision).where(TranscriptRevision.meeting_id == meeting.id)
    )
    db.execute(delete(Participant).where(Participant.meeting_id == meeting.id))

    meeting.title = "Purged Meeting"
    meeting.status = "purged"
    meeting.audio_deleted = True
    meeting.audio_deleted_at = meeting.audio_deleted_at or now
    meeting.current_transcript_version = 0
    meeting.current_summary_version = 0
    meeting.purged_at = now
    meeting.updated_at = now

    _record_privacy_event(
        db,
        meeting_id=meeting.id,
        workspace_id=ctx.workspace_id,
        event_type="meeting_purged",
        actor_id=ctx.actor_id,
        metadata={"deleted_revisions": len(rev_ids)},
    )
    db.commit()
    return PurgeResponse(
        meeting_id=meeting.id,
        status="purged",
        audio_deleted=True,
        purged_at=now,
    )


def get_privacy_audit_events(
    db: Session, meeting_id: str, ctx: RequestContext
) -> list[PrivacyAuditEventOut]:
    meeting = _get_meeting_or_404(db, meeting_id, ctx)
    rows = (
        db.execute(
            select(PrivacyAuditEvent)
            .where(
                PrivacyAuditEvent.meeting_id == meeting.id,
                PrivacyAuditEvent.workspace_id == ctx.workspace_id,
            )
            .order_by(PrivacyAuditEvent.created_at.asc())
        )
        .scalars()
        .all()
    )
    return [
        PrivacyAuditEventOut(
            id=row.id,
            meeting_id=row.meeting_id,
            event_type=row.event_type,
            actor_id=row.actor_id,
            metadata=json.loads(row.metadata_json or "{}"),
            created_at=row.created_at,
        )
        for row in rows
    ]
