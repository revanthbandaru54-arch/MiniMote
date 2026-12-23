from fastapi.testclient import TestClient
import pytest


def test_health_reports_placeholder_key_unconfigured(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "your_gemini_api_key_here")
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["gemini_configured"] is False


def test_placeholder_gemini_key_returns_clear_503(
    client: TestClient, ws_headers: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "your_gemini_api_key_here")
    mtg = client.post(
        "/api/v1/meetings",
        headers=ws_headers,
        json={"title": "Placeholder Key Test", "consent_confirmed": True},
    ).json()
    client.post(
        f"/api/v1/meetings/{mtg['id']}/transcript",
        headers=ws_headers,
        json={
            "segments": [
                {"segment_id": "seg-1", "speaker_label": "A", "text": "Test line."}
            ]
        },
    )
    res = client.post(f"/api/v1/meetings/{mtg['id']}/summarize", headers=ws_headers)
    assert res.status_code == 503
    assert "placeholder" in res.json()["detail"].lower()


def test_offline_demo_summarize_extracts_grounded_tasks_and_flags(
    client: TestClient, ws_headers: dict[str, str]
) -> None:
    mtg = client.post(
        "/api/v1/meetings",
        headers=ws_headers,
        json={"title": "Offline Demo", "consent_confirmed": True},
    ).json()
    client.post(
        f"/api/v1/meetings/{mtg['id']}/transcript",
        headers=ws_headers,
        json={
            "segments": [
                {
                    "segment_id": "seg-1",
                    "speaker_label": "Speaker 1",
                    "text": "Revanth, nuvvu API docs repu 5 PM ki share cheyyali.",
                },
                {
                    "segment_id": "seg-2",
                    "speaker_label": "Speaker 2",
                    "text": "Yeah, someone should check staging alerts soon.",
                },
                {
                    "segment_id": "seg-3",
                    "speaker_label": "Speaker 1",
                    "text": "We decided to freeze the API contract today.",
                },
            ]
        },
    )
    res = client.post(
        f"/api/v1/meetings/{mtg['id']}/summarize",
        headers=ws_headers,
        json={"offline_demo": True},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["summary"]["model_name"] == "offline-heuristic-demo"
    assert body["summary"]["tasks_required"] is True
    assert len(body["summary"]["decisions"]) == 1
    assert len(body["tasks"]) == 2
    assert body["tasks"][0]["owner"] == "Revanth"
    assert body["tasks"][0]["grounding_verified"] is True
    assert body["tasks"][1]["owner"] is None
    assert body["tasks"][1]["owner_display"] == "Owner: not assigned"
    assert body["tasks"][1]["needs_owner_input"] is True
    assert body["tasks"][1]["needs_deadline_input"] is True


def test_spa_root_serves_built_frontend(client: TestClient) -> None:
    res = client.get("/")
    assert res.status_code == 200
    assert "text/html" in res.headers.get("content-type", "")
    assert "MiniMote" in res.text
    assert 'id="root"' in res.text


def test_gemini_404_falls_back_to_gemini_3_5_flash_lite(
    client: TestClient, ws_headers: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    from types import SimpleNamespace

    from app.schemas import ExtractedTaskSchema, GeminiAnalysisOutput
    from app.services import gemini_service

    monkeypatch.setenv("GEMINI_API_KEY", "fake-live-looking-key-123456")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-3.5-flash")
    monkeypatch.setenv("GEMINI_FALLBACK_MODEL", "gemini-3.5-flash-lite")

    attempted_models: list[str] = []

    class FakeNotFound(Exception):
        code = 404

    class FakeModels:
        def generate_content(self, *, model, contents, config):
            attempted_models.append(model)
            if model == "gemini-3.5-flash":
                raise FakeNotFound("404 model gemini-3.5-flash not found")
            return SimpleNamespace(
                parsed=GeminiAnalysisOutput(
                    executive_summary="Fallback model succeeded.",
                    decisions=["Use fallback model when unavailable."],
                    tasks_required=True,
                    no_tasks_reason=None,
                    tasks=[
                        ExtractedTaskSchema(
                            title="Verify fallback output",
                            owner="Speaker 1",
                            deadline="Tomorrow",
                            deadline_confidence="explicit",
                            source_segment_ids=["seg-1"],
                            evidence_quote="I will verify the fallback output tomorrow.",
                        )
                    ],
                ),
                usage_metadata=None,
            )

    monkeypatch.setattr(
        gemini_service,
        "get_gemini_client",
        lambda api_key_override=None: SimpleNamespace(models=FakeModels()),
    )

    mtg = client.post(
        "/api/v1/meetings",
        headers=ws_headers,
        json={"title": "Fallback Test", "consent_confirmed": True},
    ).json()
    client.post(
        f"/api/v1/meetings/{mtg['id']}/transcript",
        headers=ws_headers,
        json={
            "segments": [
                {
                    "segment_id": "seg-1",
                    "speaker_label": "Speaker 1",
                    "text": "I will verify the fallback output tomorrow.",
                }
            ]
        },
    )

    res = client.post(f"/api/v1/meetings/{mtg['id']}/summarize", headers=ws_headers)
    assert res.status_code == 200
    assert attempted_models == ["gemini-3.5-flash", "gemini-3.5-flash-lite"]
    assert res.json()["summary"]["model_name"] == "gemini-3.5-flash-lite"
    assert res.json()["tasks"][0]["grounding_verified"] is True


def test_clean_mime_type_strips_codec_params() -> None:
    from app.services.gemini_service import _clean_mime_type

    assert _clean_mime_type("audio/webm;codecs=opus") == "audio/webm"
    assert _clean_mime_type("AUDIO/OGG; codecs=opus") == "audio/ogg"


def test_audio_upload_with_placeholder_key_returns_clear_503(
    client: TestClient, ws_headers: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "your_gemini_api_key_here")
    mtg = client.post(
        "/api/v1/meetings",
        headers=ws_headers,
        json={"title": "Audio Placeholder Test", "consent_confirmed": True},
    ).json()

    res = client.post(
        f"/api/v1/meetings/{mtg['id']}/audio",
        headers=ws_headers,
        files={"file": ("clip.wav", b"RIFF0000WAVEfmt ", "audio/wav")},
    )
    assert res.status_code == 503
    assert "placeholder" in res.json()["detail"].lower()

    detail = client.get(f"/api/v1/meetings/{mtg['id']}", headers=ws_headers).json()
    assert detail["privacy"]["audio_deleted"] is True


def test_vercel_env_uses_tmp_defaults(
    monkeypatch: pytest.MonkeyPatch, tmp_path
) -> None:
    from app import config

    monkeypatch.setattr(config, "_DOTENV_PATH", tmp_path / "nonexistent.env")
    monkeypatch.setenv("VERCEL", "1")
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("LOG_DIR", raising=False)

    settings = config.get_settings()
    assert settings.database_url == "sqlite:////tmp/minimote.db"
    assert settings.log_dir == "/tmp/minimote_logs"


def test_spare_key_only_marks_gemini_configured(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "your_gemini_api_key_here")
    monkeypatch.setenv("GEMINI_SPARE_API_KEY", "valid-spare-key-12345")

    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["gemini_configured"] is True


def test_primary_key_429_falls_back_to_spare_key(
    client: TestClient, ws_headers: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    from types import SimpleNamespace

    from app.schemas import ExtractedTaskSchema, GeminiAnalysisOutput
    from app.services import gemini_service

    monkeypatch.setenv("GEMINI_API_KEY", "fake-primary-key-123456")
    monkeypatch.setenv("GEMINI_SPARE_API_KEY", "fake-spare-key-654321")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-3.5-flash")
    monkeypatch.setenv("GEMINI_FALLBACK_MODEL", "gemini-3.5-flash-lite")

    attempted_keys: list[str | None] = []

    class FakeRateLimit(Exception):
        code = 429

    class FakePrimaryModels:
        def generate_content(self, *, model, contents, config):
            raise FakeRateLimit("429 RESOURCE_EXHAUSTED quota exceeded")

    class FakeSpareModels:
        def generate_content(self, *, model, contents, config):
            return SimpleNamespace(
                parsed=GeminiAnalysisOutput(
                    executive_summary="Spare key handled request.",
                    decisions=[],
                    tasks_required=True,
                    no_tasks_reason=None,
                    tasks=[
                        ExtractedTaskSchema(
                            title="Confirm spare key failover",
                            owner="Speaker 1",
                            deadline="Tomorrow",
                            deadline_confidence="explicit",
                            source_segment_ids=["seg-1"],
                            evidence_quote="I will confirm spare key failover tomorrow.",
                        )
                    ],
                ),
                usage_metadata=None,
            )

    def fake_get_client(api_key_override=None):
        attempted_keys.append(api_key_override)
        if api_key_override is None:
            return SimpleNamespace(models=FakePrimaryModels())
        return SimpleNamespace(models=FakeSpareModels())

    monkeypatch.setattr(gemini_service, "get_gemini_client", fake_get_client)
    monkeypatch.setattr(gemini_service.time, "sleep", lambda _secs: None)

    mtg = client.post(
        "/api/v1/meetings",
        headers=ws_headers,
        json={"title": "Spare Key Failover Test", "consent_confirmed": True},
    ).json()
    client.post(
        f"/api/v1/meetings/{mtg['id']}/transcript",
        headers=ws_headers,
        json={
            "segments": [
                {
                    "segment_id": "seg-1",
                    "speaker_label": "Speaker 1",
                    "text": "I will confirm spare key failover tomorrow.",
                }
            ]
        },
    )

    res = client.post(f"/api/v1/meetings/{mtg['id']}/summarize", headers=ws_headers)
    assert res.status_code == 200
    assert attempted_keys == [None, "fake-spare-key-654321"]
    assert res.json()["summary"]["executive_summary"] == "Spare key handled request."
    assert res.json()["tasks"][0]["grounding_verified"] is True
