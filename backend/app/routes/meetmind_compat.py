import base64
from pathlib import Path
import shutil
import tempfile
from typing import Any

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.config import get_settings, is_gemini_configured
from app.database import get_db
from app.logging_config import log_app_event
from app.schemas import (
    MeetingCreateRequest,
    TranscriptIngestRequest,
    TranscriptSegmentIn,
)
from app.security import RequestContext, get_request_context
from app.services import gemini_service, meeting_service, transcript_parser

router = APIRouter(prefix="/api", tags=["meetmind-compat"])

EXTENDED_AUDIO_MIME = {
    ".wav": "audio/wav",
    ".mp3": "audio/mpeg",
    ".m4a": "audio/mp4",
    ".webm": "audio/webm",
    ".ogg": "audio/ogg",
    ".mp4": "video/mp4",
    ".mov": "video/quicktime",
    ".mkv": "video/x-matroska",
}
MAX_BASE64_MEDIA_BYTES = 50 * 1024 * 1024  # 50 MB


class CompatTranscriptLine(BaseModel):
    id: str | None = None
    speaker: str = "Speaker 1"
    text: str = ""
    timestamp: str | None = None


class CompatAnalyzeRequest(BaseModel):
    title: str = "Untitled Meeting"
    date: str | None = None
    participants: list[str] = Field(default_factory=list)
    language: str = "en"
    rawTranscript: str = ""
    transcriptLines: list[CompatTranscriptLine] = Field(default_factory=list)


class CompatTranscribeRequest(BaseModel):
    mediaBase64: str
    mimeType: str = "audio/webm"
    fileName: str = "recording.webm"
    language: str = "en-te"
    consentConfirmed: bool = False
    autoDelete: bool = True


class CompatFollowUpRequest(BaseModel):
    meeting: dict[str, Any]
    tone: str = "professional"
    language: str = "en"


@router.get("/health")
def compat_health() -> dict[str, Any]:
    settings = get_settings()
    return {
        "status": "ok",
        "geminiConfigured": settings.gemini_configured,
        "model": settings.gemini_model,
        "fallbackModel": settings.gemini_fallback_model,
        "liveStreaming": True,
    }


def _to_segment_inputs(payload: CompatAnalyzeRequest) -> list[TranscriptSegmentIn]:
    if payload.transcriptLines:
        segments: list[TranscriptSegmentIn] = []
        for idx, line in enumerate(payload.transcriptLines, start=1):
            text = (line.text or "").strip()
            if not text:
                continue
            segments.append(
                TranscriptSegmentIn(
                    segment_id=(line.id or f"s{idx}").strip(),
                    speaker_label=(line.speaker or "Speaker 1").strip(),
                    text=text,
                )
            )
        if segments:
            return segments
    if payload.rawTranscript.strip():
        return transcript_parser.parse_ami_or_plain_text(payload.rawTranscript)
    return []


@router.post("/analyze")
def compat_analyze(
    payload: CompatAnalyzeRequest,
    db: Session = Depends(get_db),
    ctx: RequestContext = Depends(get_request_context),
) -> JSONResponse:
    segments = _to_segment_inputs(payload)
    if not segments:
        return JSONResponse(
            status_code=400,
            content={"error": "Provide a non-empty transcript to analyze."},
        )

    settings = get_settings()
    effective_key = (ctx.gemini_api_key_override or "").strip() or settings.gemini_api_key
    use_offline_demo = not is_gemini_configured(effective_key)

    # Persist into normalized SQLite database so backend state stays in sync
    meeting = meeting_service.create_meeting(
        db,
        MeetingCreateRequest(
            title=payload.title.strip() or "Untitled Meeting",
            consent_confirmed=True,
            delete_audio_after_processing=True,
        ),
        ctx,
    )
    meeting_service.ingest_transcript(
        db,
        meeting.id,
        TranscriptIngestRequest(segments=segments, source_type="text_json"),
        ctx,
    )

    try:
        result = meeting_service.summarize_meeting(
            db, meeting.id, ctx, offline_demo=use_offline_demo
        )
    except Exception as exc:
        detail = getattr(exc, "detail", str(exc))
        status_code = getattr(exc, "status_code", 502)
        return JSONResponse(
            status_code=status_code,
            content={"error": str(detail)},
        )

    # Map backend SummaryOut + TaskOut[] -> MeetMind RawAnalysisResponse
    active_tasks = [
        t for t in result.tasks if t.status not in {"rejected", "superseded"}
    ]
    raw_tasks = []
    review_items = []
    for t in active_tasks:
        src_id = t.source_segment_ids[0] if t.source_segment_ids else ""
        needs_review = bool(
            t.needs_owner_input or t.needs_deadline_input or not t.grounding_verified
        )
        reasons = []
        if t.needs_owner_input:
            reasons.append("Owner not clearly assigned")
        if t.needs_deadline_input:
            reasons.append("Deadline not specified")
        if not t.grounding_verified:
            reasons.append("Quote could not be verbatim-verified")
        raw_tasks.append(
            {
                "description": t.title,
                "owner": t.owner or "Not Assigned",
                "deadline": t.deadline or "No Deadline Specified",
                "deadlineIso": None,
                "ownerNeedsReview": t.needs_owner_input,
                "deadlineNeedsReview": t.needs_deadline_input,
                "priority": "high" if t.deadline_confidence == "explicit" else "medium",
                "priorityBasis": (
                    "Explicit deadline stated"
                    if t.deadline_confidence == "explicit"
                    else "Standard draft extraction"
                ),
                "sourceSentenceId": src_id,
                "sourceQuote": t.evidence_quote or "",
                "needsReview": needs_review,
                "reviewReason": "; ".join(reasons) if reasons else None,
            }
        )
        if needs_review:
            review_items.append(
                {
                    "item": t.title,
                    "reason": "; ".join(reasons),
                    "sourceQuote": t.evidence_quote or "",
                }
            )

    decisions = [
        {
            "text": d,
            "peopleInvolved": payload.participants,
            "sourceSentenceId": segments[0].segment_id or "s1",
            "sourceQuote": d,
        }
        for d in result.summary.decisions
    ]

    analysis_payload = {
        "executiveSummary": result.summary.executive_summary,
        "mainTopics": [payload.title.strip() or "Meeting Discussion"],
        "keyDiscussionPoints": [
            line.strip()
            for line in result.summary.executive_summary.splitlines()
            if line.strip()
        ][:5],
        "confirmedDecisions": decisions,
        "suggestions": [],
        "scheduledEvents": [],
        "tasks": raw_tasks,
        "unresolvedQuestions": [],
        "risksAndBlockers": [],
        "nextSteps": [t.title for t in active_tasks[:4]],
        "itemsRequiringReview": review_items,
    }

    return JSONResponse(
        status_code=200,
        content={
            "analysis": analysis_payload,
            "meetingId": meeting.id,
            "modelUsed": result.summary.model_name,
            "offlineDemo": use_offline_demo,
        },
    )


@router.post("/transcribe")
def compat_transcribe(
    payload: CompatTranscribeRequest,
    db: Session = Depends(get_db),
    ctx: RequestContext = Depends(get_request_context),
) -> JSONResponse:
    if not payload.consentConfirmed:
        return JSONResponse(
            status_code=400,
            content={
                "error": "Confirm participant consent before uploading or transcribing audio.",
                "audioDeleted": True,
            },
        )

    ext = Path(payload.fileName or "recording.webm").suffix.lower() or ".webm"
    clean_payload_mime = (payload.mimeType or "audio/webm").split(";", 1)[0].strip().lower()
    mime_type = EXTENDED_AUDIO_MIME.get(ext, clean_payload_mime or "audio/webm")
    media_kind = "video" if mime_type.startswith("video/") else "audio"

    raw_b64 = payload.mediaBase64.strip()
    if "," in raw_b64 and raw_b64.startswith("data:"):
        raw_b64 = raw_b64.split(",", 1)[1]

    try:
        audio_bytes = base64.b64decode(raw_b64)
    except Exception:
        return JSONResponse(
            status_code=400,
            content={"error": "Invalid base64 media payload.", "audioDeleted": True},
        )

    if not audio_bytes:
        return JSONResponse(
            status_code=400,
            content={"error": "Uploaded media file is empty.", "audioDeleted": True},
        )
    if len(audio_bytes) > MAX_BASE64_MEDIA_BYTES:
        return JSONResponse(
            status_code=413,
            content={"error": "Media exceeds 50 MB upload limit.", "audioDeleted": True},
        )

    temp_dir = Path(tempfile.mkdtemp(prefix="minimote_audio_"))
    temp_path = temp_dir / f"upload{ext}"

    try:
        temp_path.write_bytes(audio_bytes)
        asr_kwargs: dict[str, str] = {}
        if ctx.gemini_api_key_override:
            asr_kwargs["api_key_override"] = ctx.gemini_api_key_override
        if ctx.gemini_model_override:
            asr_kwargs["model_override"] = ctx.gemini_model_override

        segments = gemini_service.transcribe_and_diarize_audio(
            temp_path, mime_type, **asr_kwargs
        )
        formatted = "\n".join(
            f"{seg.speaker_label}: {seg.text}" for seg in segments if seg.text.strip()
        )
        log_app_event(
            "compat_audio_transcribed",
            workspace_id=ctx.workspace_id,
            actor_id=ctx.actor_id,
            metadata={"ext": ext, "bytes": len(audio_bytes), "segments": len(segments)},
        )
        return JSONResponse(
            status_code=200,
            content={
                "transcript": formatted,
                "audioDeleted": True,
                "mediaKind": media_kind,
            },
        )
    except RuntimeError as exc:
        return JSONResponse(
            status_code=503,
            content={"error": str(exc), "audioDeleted": True},
        )
    except Exception as exc:
        log_app_event(
            "compat_audio_failed",
            level=40,
            workspace_id=ctx.workspace_id,
            actor_id=ctx.actor_id,
            metadata={"error_type": type(exc).__name__},
        )
        return JSONResponse(
            status_code=502,
            content={
                "error": f"Audio transcription failed ({type(exc).__name__}).",
                "audioDeleted": True,
            },
        )
    finally:
        try:
            if temp_path.exists():
                temp_path.unlink()
        except OSError:
            pass
        shutil.rmtree(temp_dir, ignore_errors=True)


def _build_local_followup(meeting: dict[str, Any], tone: str) -> str:
    title = str(meeting.get("title") or "Meeting")
    summary = str(meeting.get("executiveSummary") or "").strip()
    decisions = meeting.get("decisions") or []
    tasks = [
        t
        for t in (meeting.get("tasks") or [])
        if isinstance(t, dict) and t.get("status") != "rejected"
    ]
    greeting = (
        "Hi team,"
        if tone != "concise"
        else f"Recap — {title}:"
    )
    lines = [greeting, "", f"Here is a concise recap from **{title}**:"]
    if summary:
        lines.append(summary)
    if decisions:
        lines.append("")
        lines.append("Key Decisions:")
        for d in decisions:
            txt = d.get("text") if isinstance(d, dict) else str(d)
            if txt:
                lines.append(f"- {txt}")
    if tasks:
        lines.append("")
        lines.append("Action Items:")
        for t in tasks:
            owner = t.get("owner") or "Not Assigned"
            deadline = t.get("deadline") or "No Deadline Specified"
            lines.append(f"- {t.get('description', '')} — Owner: {owner} | Due: {deadline}")
    return "\n".join(lines).strip()


@router.post("/followup")
def compat_followup(
    payload: CompatFollowUpRequest,
    ctx: RequestContext = Depends(get_request_context),
) -> JSONResponse:
    settings = get_settings()
    effective_key = (ctx.gemini_api_key_override or "").strip() or settings.gemini_api_key
    if not is_gemini_configured(effective_key):
        return JSONResponse(
            status_code=200,
            content={"message": _build_local_followup(payload.meeting, payload.tone)},
        )

    try:
        client = gemini_service.get_gemini_client(
            api_key_override=ctx.gemini_api_key_override
        )
        model_name = (ctx.gemini_model_override or "").strip() or settings.gemini_model
        prompt = (
            f"Write a {payload.tone} follow-up message in {payload.language} "
            "strictly grounded in this meeting record. Do not invent facts or deadlines.\n"
            f"Title: {payload.meeting.get('title')}\n"
            f"Summary: {payload.meeting.get('executiveSummary')}\n"
            f"Decisions: {payload.meeting.get('decisions')}\n"
            f"Tasks: {payload.meeting.get('tasks')}\n"
        )
        try:
            response = client.models.generate_content(model=model_name, contents=prompt)
        except Exception as exc:
            if (
                gemini_service._should_fallback_model(exc)
                and settings.gemini_fallback_model
                and model_name != settings.gemini_fallback_model
            ):
                response = client.models.generate_content(
                    model=settings.gemini_fallback_model, contents=prompt
                )
            else:
                raise
        text = (getattr(response, "text", None) or "").strip()
        if not text:
            text = _build_local_followup(payload.meeting, payload.tone)
        return JSONResponse(status_code=200, content={"message": text})
    except Exception:
        return JSONResponse(
            status_code=200,
            content={"message": _build_local_followup(payload.meeting, payload.tone)},
        )
