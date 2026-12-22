import json
from pathlib import Path

from fastapi.testclient import TestClient
import pytest


def test_ami_corpus_text_ingestion(
    client: TestClient, repo_root: Path, ws_headers: dict[str, str]
) -> None:
    meeting = client.post(
        "/api/v1/meetings",
        headers=ws_headers,
        json={"title": "AMI Kickoff", "consent_confirmed": True},
    ).json()

    ami_text = (repo_root / "samples" / "ami_corpus_sample.txt").read_text(encoding="utf-8")
    res = client.post(
        f"/api/v1/meetings/{meeting['id']}/transcript",
        headers=ws_headers,
        json={"raw_text": ami_text, "source_type": "ami_text"},
    )
    assert res.status_code == 200
    rev = res.json()
    assert rev["version"] == 1
    assert rev["source_type"] == "ami_text"
    assert len(rev["segments"]) == 4
    assert rev["segments"][0]["speaker_label"] == "PM"
    assert rev["segments"][0]["start_sec"] == 5.0
    assert rev["segments"][0]["end_sec"] == 14.0
    assert rev["segments"][1]["speaker_label"] == "ID"


def test_tenglish_json_ingestion_and_immutable_revisions(
    client: TestClient, repo_root: Path, ws_headers: dict[str, str]
) -> None:
    fixture = json.loads(
        (repo_root / "samples" / "tenglish_meeting.json").read_text(encoding="utf-8")
    )
    meeting = client.post(
        "/api/v1/meetings",
        headers=ws_headers,
        json={"title": fixture["title"], "consent_confirmed": True},
    ).json()

    # v1 ingestion
    r1 = client.post(
        f"/api/v1/meetings/{meeting['id']}/transcript",
        headers=ws_headers,
        json={"segments": fixture["segments"], "source_type": "text_json"},
    )
    assert r1.status_code == 200
    assert r1.json()["version"] == 1

    # v2 single-segment Tenglish edit
    r2 = client.patch(
        f"/api/v1/meetings/{meeting['id']}/segments/seg-1",
        headers=ws_headers,
        json={
            "text": "Good morning everyone. Revanth, nuvvu API docs repu 6 PM ki share cheyyali.",
            "edit_reason": "Corrected deadline time",
        },
    )
    assert r2.status_code == 200
    assert r2.json()["version"] == 2
    assert "6 PM" in r2.json()["segments"][0]["text"]

    # v3 full transcript edit
    edited_segs = r2.json()["segments"]
    edited_segs[1]["text"] = "Sure, README tonight lo update chestanu."
    r3 = client.put(
        f"/api/v1/meetings/{meeting['id']}/transcript",
        headers=ws_headers,
        json={"segments": edited_segs, "edit_reason": "Full transcript polish"},
    )
    assert r3.status_code == 200
    assert r3.json()["version"] == 3

    revisions = client.get(
        f"/api/v1/meetings/{meeting['id']}/revisions", headers=ws_headers
    ).json()
    assert [r["version"] for r in revisions] == [1, 2, 3]
    assert "5 PM" in revisions[0]["segments"][0]["text"]
    assert "6 PM" in revisions[1]["segments"][0]["text"]


def test_speaker_rename_propagates_to_revision_participant_and_tasks(
    client: TestClient, ws_headers: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.schemas import ExtractedTaskSchema, GeminiAnalysisOutput
    from app.services import gemini_service

    def fake_analyze(segments, thinking_level=None):
        return (
            GeminiAnalysisOutput(
                executive_summary="Speaker 1 committed to docs; Speaker 2 owns review.",
                decisions=[],
                tasks_required=True,
                no_tasks_reason=None,
                tasks=[
                    ExtractedTaskSchema(
                        title="Share API docs",
                        owner="Speaker 1",
                        deadline="Tomorrow",
                        deadline_confidence="explicit",
                        source_segment_ids=["seg-1"],
                        evidence_quote="I will share API docs tomorrow.",
                    ),
                    ExtractedTaskSchema(
                        title="Review PR",
                        owner="Speaker 2",
                        deadline=None,
                        deadline_confidence="none",
                        source_segment_ids=["seg-2"],
                        evidence_quote="I will review the PR.",
                    ),
                ],
            ),
            {"model_name": "gemini-4-hydrogen", "thinking_level": "high", "latency_ms": 120, "token_usage": None},
        )

    monkeypatch.setattr(gemini_service, "analyze_transcript_with_gemini", fake_analyze)

    mtg = client.post(
        "/api/v1/meetings",
        headers=ws_headers,
        json={"title": "Rename Test", "consent_confirmed": True},
    ).json()
    client.post(
        f"/api/v1/meetings/{mtg['id']}/transcript",
        headers=ws_headers,
        json={
            "segments": [
                {"segment_id": "seg-1", "speaker_label": "Speaker 1", "text": "I will share API docs tomorrow."},
                {"segment_id": "seg-2", "speaker_label": "Speaker 2", "text": "I will review the PR."},
            ]
        },
    )
    client.post(f"/api/v1/meetings/{mtg['id']}/summarize", headers=ws_headers)

    renamed = client.patch(
        f"/api/v1/meetings/{mtg['id']}/speakers/rename",
        headers=ws_headers,
        json={"old_speaker": "Speaker 1", "new_speaker": "Priya"},
    )
    assert renamed.status_code == 200
    detail = renamed.json()
    assert detail["latest_transcript"]["version"] == 2
    assert detail["latest_transcript"]["segments"][0]["speaker_label"] == "Priya"
    assert detail["latest_transcript"]["segments"][1]["speaker_label"] == "Speaker 2"
    owners = {t["title"]: t["owner"] for t in detail["tasks"]}
    assert owners["Share API docs"] == "Priya"
    assert owners["Review PR"] == "Speaker 2"
    participants = {p["speaker_label"]: p["display_name"] for p in detail["participants"]}
    assert participants["Speaker 1"] == "Priya"


def test_workspace_isolation_and_optional_api_key(
    client: TestClient, ws_headers: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    mtg = client.post(
        "/api/v1/meetings",
        headers=ws_headers,
        json={"title": "Confidential Sync", "consent_confirmed": True},
    ).json()

    # Different workspace gets 404 (no existence leak)
    other_ws = {"X-Workspace-Id": "ws-beta", "X-User-Id": "mallory"}
    assert client.get(f"/api/v1/meetings/{mtg['id']}", headers=other_ws).status_code == 404
    assert client.get("/api/v1/meetings", headers=other_ws).json() == []

    # Enable optional API_KEY enforcement
    monkeypatch.setenv("API_KEY", "secret-hackathon-key")
    assert client.get("/api/v1/meetings", headers=ws_headers).status_code == 401
    authed = {**ws_headers, "X-API-Key": "secret-hackathon-key"}
    assert client.get("/api/v1/meetings", headers=authed).status_code == 200
    bearer = {**ws_headers, "Authorization": "Bearer secret-hackathon-key"}
    assert client.get("/api/v1/meetings", headers=bearer).status_code == 200
