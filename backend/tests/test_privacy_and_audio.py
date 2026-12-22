from pathlib import Path

from fastapi.testclient import TestClient
import pytest

from app.schemas import TranscriptSegmentIn
from app.services import gemini_service


def test_audio_upload_rejected_without_consent(
    client: TestClient, ws_headers: dict[str, str]
) -> None:
    mtg = client.post(
        "/api/v1/meetings",
        headers=ws_headers,
        json={"title": "No Consent", "consent_confirmed": False},
    ).json()

    res = client.post(
        f"/api/v1/meetings/{mtg['id']}/audio",
        headers=ws_headers,
        files={"file": ("meeting.wav", b"RIFF0000WAVEfmt ", "audio/wav")},
    )
    assert res.status_code == 400


def test_audio_upload_deletes_temp_file_and_redacts_logs(
    client: TestClient,
    log_dir: Path,
    ws_headers: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured: list[Path] = []
    secret_phrase = "CONFIDENTIAL_PROJECT_AURORA_SECRET_TOKEN_9912"

    def fake_asr(audio_path: Path, mime_type: str) -> list[TranscriptSegmentIn]:
        captured.append(audio_path)
        assert audio_path.exists()
        return [
            TranscriptSegmentIn(
                segment_id="seg-1",
                speaker_label="Speaker 1",
                start_sec=0.0,
                end_sec=4.0,
                text=secret_phrase,
            )
        ]

    monkeypatch.setattr(gemini_service, "transcribe_and_diarize_audio", fake_asr)

    mtg = client.post(
        "/api/v1/meetings",
        headers=ws_headers,
        json={"title": "Confidential Call", "consent_confirmed": True},
    ).json()

    res = client.post(
        f"/api/v1/meetings/{mtg['id']}/audio",
        headers=ws_headers,
        files={"file": ("call.webm", b"WEBMFAKEBYTES", "audio/webm")},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["audio_deleted"] is True
    assert body["status"] == "transcribed"
    assert len(captured) == 1
    assert not captured[0].exists()
    assert not captured[0].parent.exists()

    # Logs must NEVER contain raw transcript secrets or temp audio directory paths
    app_log = (log_dir / "app.jsonl").read_text(encoding="utf-8")
    audit_log = (log_dir / "audit.jsonl").read_text(encoding="utf-8")
    assert secret_phrase not in app_log
    assert secret_phrase not in audit_log
    assert "minimote_audio_" not in app_log
    assert "minimote_audio_" not in audit_log


def test_audio_provider_error_still_deletes_temp_file(
    client: TestClient, ws_headers: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    captured: list[Path] = []

    def failing_asr(audio_path: Path, mime_type: str) -> list[TranscriptSegmentIn]:
        captured.append(audio_path)
        assert audio_path.exists()
        raise ValueError("simulated ASR outage")

    monkeypatch.setattr(gemini_service, "transcribe_and_diarize_audio", failing_asr)

    mtg = client.post(
        "/api/v1/meetings",
        headers=ws_headers,
        json={"title": "Error Cleanup", "consent_confirmed": True},
    ).json()

    res = client.post(
        f"/api/v1/meetings/{mtg['id']}/audio",
        headers=ws_headers,
        files={"file": ("meeting.wav", b"RIFF0000WAVEfmt ", "audio/wav")},
    )
    assert res.status_code == 502
    assert len(captured) == 1
    assert not captured[0].exists()
    assert not captured[0].parent.exists()


def test_unsupported_audio_extension_and_full_purge(
    client: TestClient, ws_headers: dict[str, str]
) -> None:
    mtg = client.post(
        "/api/v1/meetings",
        headers=ws_headers,
        json={"title": "Purge Me", "consent_confirmed": True},
    ).json()

    bad = client.post(
        f"/api/v1/meetings/{mtg['id']}/audio",
        headers=ws_headers,
        files={"file": ("notes.txt", b"hello", "text/plain")},
    )
    assert bad.status_code == 400

    client.post(
        f"/api/v1/meetings/{mtg['id']}/transcript",
        headers=ws_headers,
        json={"segments": [{"segment_id": "seg-1", "speaker_label": "A", "text": "Sensitive line."}]},
    )

    purged = client.delete(f"/api/v1/meetings/{mtg['id']}", headers=ws_headers)
    assert purged.status_code == 200
    assert purged.json()["status"] == "purged"

    detail = client.get(f"/api/v1/meetings/{mtg['id']}", headers=ws_headers).json()
    assert detail["status"] == "purged"
    assert detail["title"] == "Purged Meeting"
    assert detail["latest_transcript"] is None
    assert detail["tasks"] == []


def test_ogg_upload_and_privacy_audit_endpoint(
    client: TestClient, ws_headers: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    captured: list[Path] = []
    secret_text = "ULTRA_SECRET_OGG_SENTENCE"

    def fake_asr(audio_path: Path, mime_type: str) -> list[TranscriptSegmentIn]:
        captured.append(audio_path)
        assert mime_type == "audio/ogg"
        return [
            TranscriptSegmentIn(
                segment_id="seg-1",
                speaker_label="Speaker 1",
                start_sec=0.0,
                end_sec=2.0,
                text=secret_text,
            )
        ]

    monkeypatch.setattr(gemini_service, "transcribe_and_diarize_audio", fake_asr)

    mtg = client.post(
        "/api/v1/meetings",
        headers=ws_headers,
        json={"title": "OGG Audit Test", "consent_confirmed": True},
    ).json()

    up = client.post(
        f"/api/v1/meetings/{mtg['id']}/audio",
        headers=ws_headers,
        files={"file": ("voice.ogg", b"OggSfakeaudio", "audio/ogg")},
    )
    assert up.status_code == 200
    assert up.json()["audio_deleted"] is True
    assert not captured[0].exists()

    client.delete(f"/api/v1/meetings/{mtg['id']}", headers=ws_headers)

    audit_res = client.get(
        f"/api/v1/meetings/{mtg['id']}/privacy-audit", headers=ws_headers
    )
    assert audit_res.status_code == 200
    events = audit_res.json()
    event_types = [e["event_type"] for e in events]
    assert "consent_recorded" in event_types
    assert "audio_ingested" in event_types
    assert "audio_deleted" in event_types
    assert "meeting_purged" in event_types
    assert secret_text not in audit_res.text
