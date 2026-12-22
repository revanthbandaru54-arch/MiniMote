from fastapi import APIRouter, Body, Depends, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas import (
    ExportRequest,
    ExportResultOut,
    TaskAuditTrailOut,
    TaskCreateManualRequest,
    TaskOut,
    TaskPatchRequest,
)
from app.security import RequestContext, get_request_context
from app.services import export_service, meeting_service

router = APIRouter(prefix="/api/v1/meetings", tags=["tasks"])


@router.get("/{meeting_id}/tasks", response_model=list[TaskOut])
def list_tasks(
    meeting_id: str,
    status: str | None = Query(default=None),
    needs_owner_input: bool | None = Query(default=None),
    needs_deadline_input: bool | None = Query(default=None),
    db: Session = Depends(get_db),
    ctx: RequestContext = Depends(get_request_context),
) -> list[TaskOut]:
    return meeting_service.list_tasks(
        db,
        meeting_id,
        ctx,
        status=status,
        needs_owner_input=needs_owner_input,
        needs_deadline_input=needs_deadline_input,
    )


@router.post("/{meeting_id}/tasks", response_model=TaskOut)
def create_manual_task(
    meeting_id: str,
    payload: TaskCreateManualRequest,
    db: Session = Depends(get_db),
    ctx: RequestContext = Depends(get_request_context),
) -> TaskOut:
    return meeting_service.add_manual_task(db, meeting_id, payload, ctx)


@router.post("/{meeting_id}/tasks/approve-all", response_model=list[TaskOut])
def approve_all_tasks(
    meeting_id: str,
    db: Session = Depends(get_db),
    ctx: RequestContext = Depends(get_request_context),
) -> list[TaskOut]:
    return meeting_service.approve_all_drafts(db, meeting_id, ctx)


@router.patch("/{meeting_id}/tasks/{task_id}", response_model=TaskOut)
def patch_task(
    meeting_id: str,
    task_id: str,
    payload: TaskPatchRequest,
    db: Session = Depends(get_db),
    ctx: RequestContext = Depends(get_request_context),
) -> TaskOut:
    return meeting_service.update_task(db, meeting_id, task_id, payload, ctx)


@router.post("/{meeting_id}/tasks/{task_id}/confirm", response_model=TaskOut)
def confirm_task(
    meeting_id: str,
    task_id: str,
    db: Session = Depends(get_db),
    ctx: RequestContext = Depends(get_request_context),
) -> TaskOut:
    return meeting_service.confirm_task(db, meeting_id, task_id, ctx)


@router.post("/{meeting_id}/tasks/{task_id}/reject", response_model=TaskOut)
def reject_task(
    meeting_id: str,
    task_id: str,
    db: Session = Depends(get_db),
    ctx: RequestContext = Depends(get_request_context),
) -> TaskOut:
    return meeting_service.reject_task(db, meeting_id, task_id, ctx)


@router.get("/{meeting_id}/tasks/{task_id}/audit", response_model=TaskAuditTrailOut)
def get_task_audit(
    meeting_id: str,
    task_id: str,
    db: Session = Depends(get_db),
    ctx: RequestContext = Depends(get_request_context),
) -> TaskAuditTrailOut:
    return meeting_service.get_task_audit_trail(db, meeting_id, task_id, ctx)


@router.post("/{meeting_id}/exports/{adapter}", response_model=ExportResultOut)
def export_tasks(
    meeting_id: str,
    adapter: str,
    payload: ExportRequest | None = Body(default=None),
    db: Session = Depends(get_db),
    ctx: RequestContext = Depends(get_request_context),
) -> ExportResultOut:
    req = payload if payload is not None else ExportRequest()
    return export_service.export_confirmed_tasks(db, meeting_id, adapter, req, ctx)
