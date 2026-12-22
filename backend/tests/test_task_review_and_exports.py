from fastapi.testclient import TestClient
import httpx
import pytest

from app.schemas import ExtractedTaskSchema, GeminiAnalysisOutput
from app.services import gemini_service


def _seed_meeting_with_drafts(
    client: TestClient, ws_headers: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> tuple[str, list[dict]]:
    def fake_analyze(segments, thinking_level=None):
        return (
            GeminiAnalysisOutput(
                executive_summary="Review workflow test meeting.",
                decisions=["Use structured exports."],
                tasks_required=True,
                no_tasks_reason=None,
                tasks=[
                    ExtractedTaskSchema(
                        title="Ship backend API",
                        owner=None,
                        deadline=None,
                        deadline_confidence="none",
                        source_segment_ids=["seg-1"],
                        evidence_quote="Ship the backend API.",
                    ),
                    ExtractedTaskSchema(
                        title="Invented filler task",
                        owner="Someone",
                        deadline="soon",
                        deadline_confidence="none",
                        source_segment_ids=["seg-1"],
                        evidence_quote="Ship the backend API.",
                    ),
                ],
            ),
            {"model_name": "gemini-4-hydrogen", "thinking_level": "high", "latency_ms": 80, "token_usage": None},
        )

    monkeypatch.setattr(gemini_service, "analyze_transcript_with_gemini", fake_analyze)

    mtg = client.post(
        "/api/v1/meetings",
        headers=ws_headers,
        json={"title": "Export Demo", "consent_confirmed": True},
    ).json()
    client.post(
        f"/api/v1/meetings/{mtg['id']}/transcript",
        headers=ws_headers,
        json={"segments": [{"segment_id": "seg-1", "speaker_label": "Lead", "text": "Ship the backend API."}]},
    )
    res = client.post(f"/api/v1/meetings/{mtg['id']}/summarize", headers=ws_headers).json()
    return mtg["id"], res["tasks"]


def test_task_review_lifecycle_and_audit_trail(
    client: TestClient, ws_headers: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    meeting_id, tasks = _seed_meeting_with_drafts(client, ws_headers, monkeypatch)
    t_real = next(t for t in tasks if "Ship backend" in t["title"])
    t_fake = next(t for t in tasks if "Invented" in t["title"])

    # Edit owner/deadline and confirm real task
    patched = client.patch(
        f"/api/v1/meetings/{meeting_id}/tasks/{t_real['id']}",
        headers=ws_headers,
        json={"owner": "Revanth", "deadline": "Friday 5 PM"},
    ).json()
    assert patched["owner"] == "Revanth"
    assert patched["needs_owner_input"] is False
    assert patched["needs_deadline_input"] is False

    confirmed = client.post(
        f"/api/v1/meetings/{meeting_id}/tasks/{t_real['id']}/confirm",
        headers=ws_headers,
    ).json()
    assert confirmed["status"] == "confirmed"

    # Reject invented task
    rejected = client.post(
        f"/api/v1/meetings/{meeting_id}/tasks/{t_fake['id']}/reject",
        headers=ws_headers,
    ).json()
    assert rejected["status"] == "rejected"

    # Add a manual missed task
    manual = client.post(
        f"/api/v1/meetings/{meeting_id}/tasks",
        headers=ws_headers,
        json={"title": "Prepare pitch slides", "owner": "Priya", "deadline": "Saturday"},
    ).json()
    assert manual["origin"] == "manual"
    assert manual["status"] == "confirmed"

    # Verify immutable AI draft snapshot & audit events
    audit = client.get(
        f"/api/v1/meetings/{meeting_id}/tasks/{t_real['id']}/audit",
        headers=ws_headers,
    ).json()
    assert audit["origin"] == "ai_draft"
    assert audit["ai_draft_snapshot"]["owner"] is None
    assert audit["ai_draft_snapshot"]["deadline"] is None
    assert audit["current_state"]["owner"] == "Revanth"
    assert audit["current_state"]["status"] == "confirmed"
    assert [e["action"] for e in audit["events"]] == ["ai_draft_created", "updated", "confirmed"]


def test_approve_all_and_all_five_export_adapters(
    client: TestClient, ws_headers: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    meeting_id, tasks = _seed_meeting_with_drafts(client, ws_headers, monkeypatch)
    t_fake = next(t for t in tasks if "Invented" in t["title"])

    # Reject invented task first, then approve-all remaining drafts
    client.post(f"/api/v1/meetings/{meeting_id}/tasks/{t_fake['id']}/reject", headers=ws_headers)
    approved = client.post(
        f"/api/v1/meetings/{meeting_id}/tasks/approve-all", headers=ws_headers
    ).json()
    statuses = {t["title"]: t["status"] for t in approved}
    assert statuses["Ship backend API"] == "confirmed"
    assert statuses["Invented filler task"] == "rejected"

    # todo_json excludes rejected task
    todo_json = client.post(
        f"/api/v1/meetings/{meeting_id}/exports/todo_json", headers=ws_headers
    ).json()
    assert todo_json["exported_count"] == 1
    assert todo_json["payload"]["tasks"][0]["title"] == "Ship backend API"

    # markdown (Notion checklist)
    md = client.post(
        f"/api/v1/meetings/{meeting_id}/exports/markdown", headers=ws_headers
    ).json()
    assert "- [ ] **Ship backend API**" in md["payload"]

    # csv
    csv_out = client.post(
        f"/api/v1/meetings/{meeting_id}/exports/csv", headers=ws_headers
    ).json()
    assert "Ship backend API" in csv_out["payload"]

    # ical
    ical = client.post(
        f"/api/v1/meetings/{meeting_id}/exports/ical", headers=ws_headers
    ).json()
    assert "BEGIN:VCALENDAR" in ical["payload"]
    assert "BEGIN:VTODO" in ical["payload"]
    assert "END:VCALENDAR" in ical["payload"]

    # webhook dry_run=True
    wh_dry = client.post(
        f"/api/v1/meetings/{meeting_id}/exports/webhook",
        headers=ws_headers,
        json={"webhook_url": "https://example.test/hook", "dry_run": True},
    ).json()
    assert wh_dry["dry_run"] is True
    assert wh_dry["exported_count"] == 1

    # webhook live (monkeypatched httpx.post)
    called: list[dict] = []

    def fake_post(url: str, json: dict, timeout: float):
        called.append({"url": url, "json": json})
        return httpx.Response(200, request=httpx.Request("POST", url))

    monkeypatch.setattr(httpx, "post", fake_post)
    wh_live = client.post(
        f"/api/v1/meetings/{meeting_id}/exports/webhook",
        headers=ws_headers,
        json={"webhook_url": "https://example.test/hook", "dry_run": False},
    ).json()
    assert wh_live["dry_run"] is False
    assert wh_live["payload"]["status_code"] == 200
    assert len(called) == 1
