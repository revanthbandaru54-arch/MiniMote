from pathlib import Path
import shutil
import tempfile
from typing import Any

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.logging_config import log_app_event
from app.schemas import TranscriptSegmentIn
from app.security import RequestContext
from app.services import gemini_service, meeting_service


def _normalize_ext(ext: str) -> str:
    clean = (ext or ".wav").strip().lower()
    if not clean.startswith("."):
        clean = f".{clean}"
    return clean


def process_live_audio_chunk(
    db: Session,
    meeting_id: str,
    chunk_bytes: bytes,
    ext: str,
    chunk_index: int,
    offset_sec: float,
    ctx: RequestContext,
) -> dict[str, Any]:
    """Transcribe a live meeting audio chunk ephemerally and append segments as a new revision."""
    meeting = meeting_service._get_meeting_or_404(db, meeting_id, ctx)
    meeting_service._ensure_not_purged(meeting)

    if not meeting.consent_confirmed:
        raise HTTPException(
            status_code=400,
            detail="Recording consent must be confirmed before streaming audio.",
        )

    normalized_ext = _normalize_ext(ext)
    mime_type = meeting_service.ALLOWED_AUDIO_MIME.get(normalized_ext)
    if mime_type is None:
        raise HTTPException(
            status_code=400,
            detail="Unsupported audio chunk format. Allowed: .wav, .mp3, .m4a, .webm, .ogg",
        )

    if not chunk_bytes:
        raise HTTPException(status_code=400, detail="Audio chunk is empty.")
    if len(chunk_bytes) > meeting_service.MAX_AUDIO_BYTES:
        raise HTTPException(
            status_code=413, detail="Audio chunk exceeds 20 MB limit."
        )

    temp_dir = Path(tempfile.mkdtemp(prefix="minimote_audio_"))
    temp_chunk_path = temp_dir / f"chunk_{chunk_index}{normalized_ext}"

    try:
        temp_chunk_path.write_bytes(chunk_bytes)
        asr_kwargs: dict[str, str] = {}
        if ctx.gemini_api_key_override:
            asr_kwargs["api_key_override"] = ctx.gemini_api_key_override
        if ctx.gemini_model_override:
            asr_kwargs["model_override"] = ctx.gemini_model_override
        new_raw_segments = gemini_service.transcribe_and_diarize_audio(
            temp_chunk_path, mime_type, **asr_kwargs
        )
    except HTTPException:
        raise
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        log_app_event(
            "live_chunk_transcription_failed",
            level=40,
            workspace_id=ctx.workspace_id,
            actor_id=ctx.actor_id,
            meeting_id=meeting.id,
            metadata={"chunk_index": chunk_index, "error_type": type(exc).__name__},
        )
        raise HTTPException(
            status_code=502,
            detail="Live audio transcription provider failed.",
        ) from exc
    finally:
        try:
            if temp_chunk_path.exists():
                temp_chunk_path.unlink()
        except OSError:
            pass
        shutil.rmtree(temp_dir, ignore_errors=True)
        meeting.audio_received = True
        meeting.audio_deleted = True
        meeting.audio_deleted_at = meeting_service._utcnow()
        meeting_service._record_privacy_event(
            db,
            meeting_id=meeting.id,
            workspace_id=ctx.workspace_id,
            event_type="audio_deleted",
            actor_id=ctx.actor_id,
            metadata={
                "mode": "live_stream",
                "chunk_index": chunk_index,
                "ext": normalized_ext,
            },
        )
        db.commit()

    # Load existing latest segments so live chunks accumulate seamlessly
    latest = meeting_service._get_latest_revision(db, meeting.id)
    existing_segments: list[TranscriptSegmentIn] = []
    if latest is not None:
        for s in sorted(latest.segments, key=lambda x: x.order_index):
            existing_segments.append(
                TranscriptSegmentIn(
                    segment_id=s.segment_key,
                    speaker_label=s.speaker_label,
                    start_sec=s.start_sec,
                    end_sec=s.end_sec,
                    confidence=s.confidence,
                    text=s.text,
                )
            )

    appended: list[TranscriptSegmentIn] = []
    base_idx = len(existing_segments)
    for idx, seg in enumerate(new_raw_segments, start=1):
        text = seg.text.strip()
        if not text:
            continue
        start_val = (
            round(seg.start_sec + offset_sec, 2)
            if seg.start_sec is not None
            else round(offset_sec, 2)
        )
        end_val = (
            round(seg.end_sec + offset_sec, 2)
            if seg.end_sec is not None
            else None
        )
        appended.append(
            TranscriptSegmentIn(
                segment_id=f"seg-{base_idx + len(appended) + 1}",
                speaker_label=(seg.speaker_label or "Speaker 1").strip(),
                start_sec=start_val,
                end_sec=end_val,
                confidence=seg.confidence,
                text=text,
            )
        )

    all_segments = existing_segments + appended
    revision_version = latest.version if latest is not None else 0

    if appended:
        revision = meeting_service._save_new_revision(
            db,
            meeting,
            all_segments,
            source_type="live_stream",
            edited_by=ctx.actor_id,
            edit_reason=f"Live audio chunk {chunk_index}",
        )
        meeting.status = "transcribed"
        revision_version = revision.version
        db.commit()

    log_app_event(
        "live_chunk_transcribed",
        workspace_id=ctx.workspace_id,
        actor_id=ctx.actor_id,
        meeting_id=meeting.id,
        metadata={
            "chunk_index": chunk_index,
            "bytes": len(chunk_bytes),
            "new_segment_count": len(appended),
            "revision_version": revision_version,
        },
    )

    return {
        "event": "segments",
        "meeting_id": meeting.id,
        "chunk_index": chunk_index,
        "revision_version": revision_version,
        "audio_deleted": True,
        "new_segments": [s.model_dump() for s in appended],
        "total_segments": len(all_segments),
    }
