import json
from pathlib import Path

from fastapi.testclient import TestClient
import pytest

from app.schemas import ExtractedTaskSchema, GeminiAnalysisOutput
from app.services import gemini_service


def test_tenglish_summarization_and_grounding(
    client: TestClient,
    repo_root: Path,
    ws_headers: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fixture = json.loads(
        (repo_root / "samples" / "tenglish_meeting.json").read_text(encoding="utf-8")
    )

    def fake_analyze(segments, thinking_level=None):
        assert thinking_level is None
        return (
            GeminiAnalysisOutput(
                executive_summary="Team agreed to freeze the v1 API contract before the demo.",
                decisions=["Freeze the v1 backend JSON contract before tomorrow's demo."],
                tasks_required=True,
                no_tasks_reason=None,
                tasks=[
                    ExtractedTaskSchema(
                        title="Share API specification docs",
                        owner="Revanth",
                        deadline="Tomorrow 5 PM",
                        deadline_confidence="explicit",
                        source_segment_ids=["seg-1"],
                        evidence_quote="Revanth, nuvvu API specification docs repu 5 PM ki share cheyyali.",
                    )
                ],
            ),
            {"model_name": "gemini-4-hydrogen", "thinking_level": "high", "latency_ms": 210, "token_usage": {"total_token_count": 320}},
        )

    monkeypatch.setattr(gemini_service, "analyze_transcript_with_gemini", fake_analyze)

    mtg = client.post(
        "/api/v1/meetings",
        headers=ws_headers,
        json={"title": fixture["title"], "consent_confirmed": True},
    ).json()
    client.post(
        f"/api/v1/meetings/{mtg['id']}/transcript",
        headers=ws_headers,
        json={"segments": fixture["segments"]},
    )

    res = client.post(f"/api/v1/meetings/{mtg['id']}/summarize", headers=ws_headers)
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "summarized_draft"
    assert body["summary"]["model_name"] == "gemini-4-hydrogen"
    assert body["summary"]["thinking_level"] == "high"
    assert body["summary"]["tasks_required"] is True

    task = body["tasks"][0]
    assert task["status"] == "draft"
    assert task["owner"] == "Revanth"
    assert task["owner_display"] == "Revanth"
    assert task["needs_owner_input"] is False
    assert task["needs_deadline_input"] is False
    assert task["grounding_verified"] is True
    assert task["grounding_score"] == 1.0


def test_ambiguous_someone_soon_and_tarvata_flags(
    client: TestClient,
    repo_root: Path,
    ws_headers: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fixture = json.loads(
        (repo_root / "samples" / "ambiguous_meeting.json").read_text(encoding="utf-8")
    )

    def fake_analyze(segments, thinking_level=None):
        return (
            GeminiAnalysisOutput(
                executive_summary="Noisy staging logs discussed; follow-ups lack clear owners or dates.",
                decisions=[],
                tasks_required=True,
                no_tasks_reason=None,
                tasks=[
                    ExtractedTaskSchema(
                        title="Clean up staging error alerts",
                        owner="someone",
                        deadline="soon",
                        deadline_confidence="contextual",
                        source_segment_ids=["seg-2"],
                        evidence_quote="someone should do this soon and clean up those error alerts.",
                    ),
                    ExtractedTaskSchema(
                        title="Revisit deployment plan",
                        owner=None,
                        deadline="tarvata chuddam",
                        deadline_confidence="none",
                        source_segment_ids=["seg-3"],
                        evidence_quote="deployment tarvata chuddam",
                    ),
                ],
            ),
            {"model_name": "gemini-4-hydrogen", "thinking_level": "high", "latency_ms": 150, "token_usage": None},
        )

    monkeypatch.setattr(gemini_service, "analyze_transcript_with_gemini", fake_analyze)

    mtg = client.post(
        "/api/v1/meetings",
        headers=ws_headers,
        json={"title": fixture["title"], "consent_confirmed": True},
    ).json()
    client.post(
        f"/api/v1/meetings/{mtg['id']}/transcript",
        headers=ws_headers,
        json={"segments": fixture["segments"]},
    )

    res = client.post(f"/api/v1/meetings/{mtg['id']}/summarize", headers=ws_headers)
    assert res.status_code == 200
    tasks = res.json()["tasks"]
    assert len(tasks) == 2

    for t in tasks:
        assert t["owner"] is None
        assert t["owner_display"] == "Owner: not assigned"
        assert t["needs_owner_input"] is True
        assert t["deadline"] is None
        assert t["needs_deadline_input"] is True
        assert "Owner: not assigned" in t["needs_user_input"]
        assert "Deadline: not set" in t["needs_user_input"]
        assert t["grounding_verified"] is True


def test_conditional_todo_gate_returns_empty_tasks(
    client: TestClient, ws_headers: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    def fake_analyze(segments, thinking_level=None):
        return (
            GeminiAnalysisOutput(
                executive_summary="Purely informational status update with no commitments.",
                decisions=["Continue monitoring current metrics."],
                tasks_required=False,
                no_tasks_reason="No actionable tasks or commitments were made.",
                tasks=[],
            ),
            {"model_name": "gemini-4-hydrogen", "thinking_level": "high", "latency_ms": 95, "token_usage": None},
        )

    monkeypatch.setattr(gemini_service, "analyze_transcript_with_gemini", fake_analyze)

    mtg = client.post(
        "/api/v1/meetings",
        headers=ws_headers,
        json={"title": "FYI Status", "consent_confirmed": True},
    ).json()
    client.post(
        f"/api/v1/meetings/{mtg['id']}/transcript",
        headers=ws_headers,
        json={"segments": [{"segment_id": "seg-1", "speaker_label": "Alice", "text": "Everything is green today."}]},
    )

    res = client.post(f"/api/v1/meetings/{mtg['id']}/summarize", headers=ws_headers)
    assert res.status_code == 200
    data = res.json()
    assert data["summary"]["tasks_required"] is False
    assert data["tasks"] == []


def test_hallucinated_quote_and_invalid_segment_flagged_without_crashing(
    client: TestClient, ws_headers: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    def fake_analyze(segments, thinking_level=None):
        return (
            GeminiAnalysisOutput(
                executive_summary="Short check-in.",
                decisions=[],
                tasks_required=True,
                no_tasks_reason=None,
                tasks=[
                    ExtractedTaskSchema(
                        title="Bad segment ref",
                        owner="Alice",
                        deadline=None,
                        deadline_confidence="none",
                        source_segment_ids=["seg-999"],
                        evidence_quote="Wire transfer the funds immediately",
                    ),
                    ExtractedTaskSchema(
                        title="Altered quote",
                        owner="Alice",
                        deadline=None,
                        deadline_confidence="none",
                        source_segment_ids=["seg-1"],
                        evidence_quote="Completely fabricated claim never spoken here",
                    ),
                ],
            ),
            {"model_name": "gemini-4-hydrogen", "thinking_level": "high", "latency_ms": 100, "token_usage": None},
        )

    monkeypatch.setattr(gemini_service, "analyze_transcript_with_gemini", fake_analyze)

    mtg = client.post(
        "/api/v1/meetings",
        headers=ws_headers,
        json={"title": "Grounding Test", "consent_confirmed": True},
    ).json()
    client.post(
        f"/api/v1/meetings/{mtg['id']}/transcript",
        headers=ws_headers,
        json={"segments": [{"segment_id": "seg-1", "speaker_label": "Alice", "text": "Good morning team."}]},
    )

    res = client.post(f"/api/v1/meetings/{mtg['id']}/summarize", headers=ws_headers)
    assert res.status_code == 200
    tasks = res.json()["tasks"]
    assert all(t["grounding_verified"] is False for t in tasks)


def test_reanalyze_preserves_confirmed_tasks_and_supersedes_drafts(
    client: TestClient, ws_headers: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    call_count = {"n": 0}

    def fake_analyze(segments, thinking_level=None):
        call_count["n"] += 1
        if call_count["n"] == 1:
            return (
                GeminiAnalysisOutput(
                    executive_summary="Summary v1.",
                    decisions=[],
                    tasks_required=True,
                    no_tasks_reason=None,
                    tasks=[
                        ExtractedTaskSchema(
                            title="Task A (will confirm)",
                            owner="Alice",
                            deadline="Friday",
                            deadline_confidence="explicit",
                            source_segment_ids=["seg-1"],
                            evidence_quote="Alice will do Task A by Friday.",
                        ),
                        ExtractedTaskSchema(
                            title="Task B (unconfirmed draft)",
                            owner=None,
                            deadline=None,
                            deadline_confidence="none",
                            source_segment_ids=["seg-2"],
                            evidence_quote="Maybe look at Task B.",
                        ),
                    ],
                ),
                {"model_name": "gemini-4-hydrogen", "thinking_level": "high", "latency_ms": 110, "token_usage": None},
            )
        return (
            GeminiAnalysisOutput(
                executive_summary="Summary v2 after transcript edit.",
                decisions=[],
                tasks_required=True,
                no_tasks_reason=None,
                tasks=[
                    ExtractedTaskSchema(
                        title="Task C (new draft v2)",
                        owner="Bob",
                        deadline="Monday",
                        deadline_confidence="explicit",
                        source_segment_ids=["seg-2"],
                        evidence_quote="Bob will finish Task C on Monday.",
                    )
                ],
            ),
            {"model_name": "gemini-4-hydrogen", "thinking_level": "high", "latency_ms": 115, "token_usage": None},
        )

    monkeypatch.setattr(gemini_service, "analyze_transcript_with_gemini", fake_analyze)

    mtg = client.post(
        "/api/v1/meetings",
        headers=ws_headers,
        json={"title": "Reanalyze Test", "consent_confirmed": True},
    ).json()
    client.post(
        f"/api/v1/meetings/{mtg['id']}/transcript",
        headers=ws_headers,
        json={
            "segments": [
                {"segment_id": "seg-1", "speaker_label": "Alice", "text": "Alice will do Task A by Friday."},
                {"segment_id": "seg-2", "speaker_label": "Bob", "text": "Maybe look at Task B."},
            ]
        },
    )
    first = client.post(f"/api/v1/meetings/{mtg['id']}/summarize", headers=ws_headers).json()
    task_a = next(t for t in first["tasks"] if "Task A" in t["title"])
    task_b = next(t for t in first["tasks"] if "Task B" in t["title"])

    # Confirm Task A; leave Task B as draft
    client.post(f"/api/v1/meetings/{mtg['id']}/tasks/{task_a['id']}/confirm", headers=ws_headers)

    # Edit seg-2 and reanalyze
    client.patch(
        f"/api/v1/meetings/{mtg['id']}/segments/seg-2",
        headers=ws_headers,
        json={"text": "Bob will finish Task C on Monday."},
    )
    second = client.post(f"/api/v1/meetings/{mtg['id']}/reanalyze", headers=ws_headers).json()
    assert second["summary"]["version"] == 2
    assert second["preserved_confirmed_count"] == 1
    assert second["superseded_draft_count"] == 1

    by_id = {t["id"]: t for t in second["tasks"]}
    assert by_id[task_a["id"]]["status"] == "confirmed"
    assert by_id[task_b["id"]]["status"] == "superseded"
    new_drafts = [t for t in second["tasks"] if t["status"] == "draft"]
    assert len(new_drafts) == 1
    assert "Task C" in new_drafts[0]["title"]
