from abc import ABC, abstractmethod
import csv
from datetime import datetime, timezone
import io
import json
from typing import Any

from fastapi import HTTPException
import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Task
from app.schemas import ExportRequest, ExportResultOut, TaskOut
from app.security import RequestContext
from app.services import meeting_service


def _escape_ics(text: str) -> str:
    return (
        text.replace("\\", "\\\\")
        .replace(";", "\\;")
        .replace(",", "\\,")
        .replace("\n", "\\n")
    )


class TaskExportAdapter(ABC):
    name: str
    content_type: str

    @abstractmethod
    def export(
        self,
        meeting_id: str,
        meeting_title: str,
        tasks: list[TaskOut],
        req: ExportRequest,
    ) -> ExportResultOut:
        raise NotImplementedError


class TodoJsonExportAdapter(TaskExportAdapter):
    name = "todo_json"
    content_type = "application/json"

    def export(
        self,
        meeting_id: str,
        meeting_title: str,
        tasks: list[TaskOut],
        req: ExportRequest,
    ) -> ExportResultOut:
        items = [
            {
                "id": t.id,
                "title": t.title,
                "owner": t.owner,
                "owner_display": t.owner_display,
                "deadline": t.deadline,
                "status": t.status,
                "needs_user_input": t.needs_user_input,
                "source_segment_ids": t.source_segment_ids,
                "evidence_quote": t.evidence_quote,
                "grounding_verified": t.grounding_verified,
            }
            for t in tasks
        ]
        return ExportResultOut(
            meeting_id=meeting_id,
            adapter=self.name,
            exported_count=len(items),
            dry_run=False,
            content_type=self.content_type,
            payload={"meeting_id": meeting_id, "meeting_title": meeting_title, "tasks": items},
        )


class MarkdownExportAdapter(TaskExportAdapter):
    name = "markdown"
    content_type = "text/markdown"

    def export(
        self,
        meeting_id: str,
        meeting_title: str,
        tasks: list[TaskOut],
        req: ExportRequest,
    ) -> ExportResultOut:
        lines = [f"# {meeting_title} — Confirmed Tasks", ""]
        for t in tasks:
            checked = "x" if t.status == "done" else " "
            deadline_txt = t.deadline or "Deadline: not set"
            lines.append(
                f"- [{checked}] **{t.title}** — {t.owner_display} | Due: {deadline_txt}"
            )
            if t.evidence_quote:
                segs = ", ".join(t.source_segment_ids) or "manual"
                lines.append(f"  - Evidence (`{segs}`): \"{t.evidence_quote}\"")
        if not tasks:
            lines.append("_No confirmed tasks to export._")
        return ExportResultOut(
            meeting_id=meeting_id,
            adapter=self.name,
            exported_count=len(tasks),
            dry_run=False,
            content_type=self.content_type,
            payload="\n".join(lines),
        )


class CsvExportAdapter(TaskExportAdapter):
    name = "csv"
    content_type = "text/csv"

    def export(
        self,
        meeting_id: str,
        meeting_title: str,
        tasks: list[TaskOut],
        req: ExportRequest,
    ) -> ExportResultOut:
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(
            [
                "id",
                "title",
                "owner_display",
                "deadline",
                "status",
                "grounding_verified",
                "source_segment_ids",
                "evidence_quote",
            ]
        )
        for t in tasks:
            writer.writerow(
                [
                    t.id,
                    t.title,
                    t.owner_display,
                    t.deadline or "Deadline: not set",
                    t.status,
                    t.grounding_verified,
                    ",".join(t.source_segment_ids),
                    t.evidence_quote or "",
                ]
            )
        return ExportResultOut(
            meeting_id=meeting_id,
            adapter=self.name,
            exported_count=len(tasks),
            dry_run=False,
            content_type=self.content_type,
            payload=buf.getvalue(),
        )


class ICalExportAdapter(TaskExportAdapter):
    name = "ical"
    content_type = "text/calendar"

    def export(
        self,
        meeting_id: str,
        meeting_title: str,
        tasks: list[TaskOut],
        req: ExportRequest,
    ) -> ExportResultOut:
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        lines = [
            "BEGIN:VCALENDAR",
            "VERSION:2.0",
            "PRODID:-//MiniMote//Meeting Tasks//EN",
        ]
        for t in tasks:
            status_map = {"done": "COMPLETED", "todo": "IN-PROCESS", "confirmed": "NEEDS-ACTION"}
            desc_parts = [f"Owner: {t.owner_display}"]
            if t.deadline:
                desc_parts.append(f"Deadline: {t.deadline}")
            if t.evidence_quote:
                desc_parts.append(f"Quote: {t.evidence_quote}")
            lines.extend(
                [
                    "BEGIN:VTODO",
                    f"UID:{t.id}@minimote.local",
                    f"DTSTAMP:{stamp}",
                    f"SUMMARY:{_escape_ics(t.title)}",
                    f"DESCRIPTION:{_escape_ics(' | '.join(desc_parts))}",
                    f"STATUS:{status_map.get(t.status, 'NEEDS-ACTION')}",
                    "END:VTODO",
                ]
            )
        lines.append("END:VCALENDAR")
        return ExportResultOut(
            meeting_id=meeting_id,
            adapter=self.name,
            exported_count=len(tasks),
            dry_run=False,
            content_type=self.content_type,
            payload="\r\n".join(lines),
        )


class WebhookExportAdapter(TaskExportAdapter):
    name = "webhook"
    content_type = "application/json"

    def export(
        self,
        meeting_id: str,
        meeting_title: str,
        tasks: list[TaskOut],
        req: ExportRequest,
    ) -> ExportResultOut:
        envelope: dict[str, Any] = {
            "event": "meeting.tasks.confirmed",
            "meeting_id": meeting_id,
            "meeting_title": meeting_title,
            "tasks": [
                {
                    "id": t.id,
                    "title": t.title,
                    "owner": t.owner,
                    "owner_display": t.owner_display,
                    "deadline": t.deadline,
                    "status": t.status,
                    "evidence_quote": t.evidence_quote,
                    "source_segment_ids": t.source_segment_ids,
                }
                for t in tasks
            ],
        }
        if req.dry_run:
            return ExportResultOut(
                meeting_id=meeting_id,
                adapter=self.name,
                exported_count=len(tasks),
                dry_run=True,
                content_type=self.content_type,
                payload={"webhook_url": req.webhook_url, "body": envelope},
            )
        if not req.webhook_url:
            raise HTTPException(
                status_code=400,
                detail="webhook_url is required when dry_run=false.",
            )
        response = httpx.post(req.webhook_url, json=envelope, timeout=15.0)
        response.raise_for_status()
        return ExportResultOut(
            meeting_id=meeting_id,
            adapter=self.name,
            exported_count=len(tasks),
            dry_run=False,
            content_type=self.content_type,
            payload={
                "webhook_url": req.webhook_url,
                "status_code": response.status_code,
                "body": envelope,
            },
        )


ADAPTER_REGISTRY: dict[str, TaskExportAdapter] = {
    adapter.name: adapter
    for adapter in (
        TodoJsonExportAdapter(),
        MarkdownExportAdapter(),
        CsvExportAdapter(),
        ICalExportAdapter(),
        WebhookExportAdapter(),
    )
}


def export_confirmed_tasks(
    db: Session,
    meeting_id: str,
    adapter_name: str,
    req: ExportRequest,
    ctx: RequestContext,
) -> ExportResultOut:
    adapter = ADAPTER_REGISTRY.get(adapter_name.strip().lower())
    if adapter is None:
        raise HTTPException(
            status_code=404,
            detail=f"Unknown export adapter '{adapter_name}'. Available: {sorted(ADAPTER_REGISTRY)}",
        )
    meeting = meeting_service._get_meeting_or_404(db, meeting_id, ctx)
    allowed_statuses = {"confirmed", "todo", "done"} if req.include_done else {"confirmed", "todo"}
    rows = (
        db.execute(
            select(Task)
            .where(Task.meeting_id == meeting.id, Task.status.in_(allowed_statuses))
            .order_by(Task.created_at)
        )
        .scalars()
        .all()
    )
    task_outs = [meeting_service.serialize_task(t) for t in rows]
    result = adapter.export(meeting.id, meeting.title, task_outs, req)

    if not req.dry_run or adapter.name != "webhook":
        for task in rows:
            meeting_service._record_task_audit(
                db,
                task=task,
                action=f"exported_{adapter.name}",
                actor_id=ctx.actor_id,
                before=None,
                after={"adapter": adapter.name, "dry_run": result.dry_run},
            )
        db.commit()

    return result
