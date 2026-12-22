import base64
from pathlib import Path

from fastapi.testclient import TestClient
import pytest

from app.schemas import TranscriptSegmentIn
from app.services import gemini_service


def test_compat_health(client: TestClient) -> None:
    res = client.get("/api/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["model"] == "gemini-3.5-flash"
    assert body["fallbackModel"] == "gemini-3.5-flash-lite"
    assert "geminiConfigured" in body


def test_compat_analyze_offline_and_persists(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "your_gemini_api_key_here")
    res = client.post(
        "/api/analyze",
        json={
            "title": "Sprint Sync",
            "date": "2026-12-22",
            "participants": ["Revanth", "Priya"],
            "language": "en-te",
            "transcriptLines": [
                {
                    "id": "s1",
                    "speaker": "Speaker 1",
                    "text": "Revanth, nuvvu API docs repu 5 PM ki share cheyyali.",
                },
                {
                    "id": "s2",
                    "speaker": "Speaker 2",
                    "text": "Yeah, someone should check staging alerts soon.",
                },
                {
                    "id": "s3",
                    "speaker": "Speaker 1",
                    "text": "We decided to freeze the v1 backend JSON contract.",
                },
            ],
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["offlineDemo"] is True
    assert body["analysis"]["executiveSummary"]
    assert len(body["analysis"]["confirmedDecisions"]) == 1
    assert len(body["analysis"]["tasks"]) == 2
    assert body["analysis"]["tasks"][1]["owner"] == "Not Assigned"
    assert body["analysis"]["tasks"][1]["ownerNeedsReview"] is True

    # Confirm meeting persisted in our normalized SQLite database
    detail = client.get(f"/api/v1/meetings/{body['meetingId']}")
    assert detail.status_code == 200
    assert detail.json()["title"] == "Sprint Sync"


def test_compat_transcribe_consent_and_cleanup(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    b64 = base64.b64encode(b"RIFF0000WAVEfmt ").decode("ascii")

    # Rejects without consent
    denied = client.post(
        "/api/transcribe",
        json={
            "mediaBase64": b64,
            "mimeType": "audio/wav",
            "fileName": "meeting.wav",
            "consentConfirmed": False,
        },
    )
    assert denied.status_code == 400
    assert denied.json()["audioDeleted"] is True

    # Succeeds with consent & deletes temp file
    captured: list[Path] = []

    def fake_asr(audio_path: Path, mime_type: str) -> list[TranscriptSegmentIn]:
        captured.append(audio_path)
        assert audio_path.exists()
        return [
            TranscriptSegmentIn(
                segment_id="seg-1",
                speaker_label="Speaker 1",
                text="Testing MeetMind compat transcription.",
            )
        ]

    monkeypatch.setattr(gemini_service, "transcribe_and_diarize_audio", fake_asr)

    ok = client.post(
        "/api/transcribe",
        json={
            "mediaBase64": b64,
            "mimeType": "audio/wav",
            "fileName": "meeting.wav",
            "consentConfirmed": True,
        },
    )
    assert ok.status_code == 200
    assert ok.json()["audioDeleted"] is True
    assert "Speaker 1: Testing MeetMind compat transcription." in ok.json()["transcript"]
    assert not captured[0].exists()
    assert not captured[0].parent.exists()


def test_compat_followup_local_fallback(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "your_gemini_api_key_here")
    res = client.post(
        "/api/followup",
        json={
            "tone": "professional",
            "language": "en",
            "meeting": {
                "title": "Design Review",
                "executiveSummary": "Aligned on v1 release.",
                "decisions": [{"text": "Ship Friday."}],
                "tasks": [
                    {
                        "description": "Publish notes",
                        "owner": "Revanth",
                        "deadline": "Thursday",
                        "status": "pending",
                    }
                ],
            },
        },
    )
    assert res.status_code == 200
    msg = res.json()["message"]
    assert "Design Review" in msg
    assert "Ship Friday." in msg
    assert "Publish notes" in msg
