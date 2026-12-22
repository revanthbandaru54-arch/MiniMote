import json
from pathlib import Path
import secrets

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
)
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models import Meeting
from app.security import RequestContext, get_request_context
from app.services import live_stream_service, meeting_service

router = APIRouter(prefix="/api/v1/meetings", tags=["live-stream"])


@router.post("/{meeting_id}/stream/chunk")
async def upload_live_chunk(
    meeting_id: str,
    file: UploadFile = File(...),
    chunk_index: int = Form(0),
    offset_sec: float = Form(0.0),
    db: Session = Depends(get_db),
    ctx: RequestContext = Depends(get_request_context),
) -> dict:
    ext = Path(file.filename or "chunk.wav").suffix.lower() or ".wav"
    try:
        chunk_bytes = await file.read()
    finally:
        await file.close()

    return live_stream_service.process_live_audio_chunk(
        db=db,
        meeting_id=meeting_id,
        chunk_bytes=chunk_bytes,
        ext=ext,
        chunk_index=chunk_index,
        offset_sec=offset_sec,
        ctx=ctx,
    )


@router.websocket("/{meeting_id}/stream")
async def websocket_live_stream(
    websocket: WebSocket,
    meeting_id: str,
    workspace_id: str = "default-workspace",
    user_id: str = "anonymous-user",
    api_key: str | None = None,
    chunk_format: str = "wav",
    db: Session = Depends(get_db),
) -> None:
    settings = get_settings()
    if settings.api_key:
        provided = (api_key or "").strip() or (
            websocket.headers.get("x-api-key", "").strip()
        )
        if not provided or not secrets.compare_digest(provided, settings.api_key):
            await websocket.close(code=4401, reason="Invalid or missing API key.")
            return

    ctx = RequestContext(
        workspace_id=workspace_id.strip() or "default-workspace",
        actor_id=user_id.strip() or "anonymous-user",
    )

    meeting = (
        db.query(Meeting)
        .filter(Meeting.id == meeting_id, Meeting.workspace_id == ctx.workspace_id)
        .one_or_none()
    )
    if meeting is None:
        await websocket.close(code=4404, reason="Meeting not found.")
        return
    if meeting.status == "purged":
        await websocket.close(code=4410, reason="Meeting has been purged.")
        return
    if not meeting.consent_confirmed:
        await websocket.close(
            code=4400, reason="Recording consent must be confirmed before streaming."
        )
        return

    await websocket.accept()
    await websocket.send_json(
        {
            "event": "connected",
            "meeting_id": meeting_id,
            "status": "live",
            "chunk_format": chunk_format,
        }
    )

    chunk_index = 0
    chunk_seconds = float(settings.live_chunk_seconds)

    try:
        while True:
            message = await websocket.receive()
            if message.get("type") == "websocket.disconnect":
                break

            if message.get("bytes") is not None:
                chunk_bytes = message["bytes"]
                offset_sec = chunk_index * chunk_seconds
                try:
                    result = live_stream_service.process_live_audio_chunk(
                        db=db,
                        meeting_id=meeting_id,
                        chunk_bytes=chunk_bytes,
                        ext=chunk_format,
                        chunk_index=chunk_index,
                        offset_sec=offset_sec,
                        ctx=ctx,
                    )
                    chunk_index += 1
                    await websocket.send_json(result)
                except HTTPException as exc:
                    await websocket.send_json(
                        {
                            "event": "error",
                            "status_code": exc.status_code,
                            "detail": exc.detail,
                        }
                    )
                continue

            text_frame = message.get("text")
            if text_frame is not None:
                try:
                    control = json.loads(text_frame)
                except json.JSONDecodeError:
                    await websocket.send_json(
                        {"event": "error", "detail": "Invalid JSON control message."}
                    )
                    continue

                msg_type = str(control.get("type", "")).lower()
                if msg_type == "ping":
                    await websocket.send_json({"event": "pong"})
                elif msg_type == "stop":
                    auto_summarize = bool(control.get("auto_summarize", False))
                    if auto_summarize:
                        latest = meeting_service._get_latest_revision(db, meeting_id)
                        if latest is not None and latest.segments:
                            try:
                                res = meeting_service.summarize_meeting(
                                    db, meeting_id, ctx
                                )
                                await websocket.send_json(
                                    {
                                        "event": "summary_ready",
                                        "meeting_id": meeting_id,
                                        "summary": res.summary.model_dump(mode="json"),
                                        "task_count": len(res.tasks),
                                    }
                                )
                            except HTTPException as exc:
                                await websocket.send_json(
                                    {
                                        "event": "error",
                                        "status_code": exc.status_code,
                                        "detail": exc.detail,
                                    }
                                )
                    await websocket.send_json(
                        {
                            "event": "stopped",
                            "meeting_id": meeting_id,
                            "audio_deleted": True,
                        }
                    )
                    await websocket.close(code=1000)
                    break
    except WebSocketDisconnect:
        return
