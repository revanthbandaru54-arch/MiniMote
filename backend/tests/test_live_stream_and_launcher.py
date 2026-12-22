from pathlib import Path
import threading

from fastapi.testclient import TestClient
import httpx
import pytest
from starlette.websockets import WebSocketDisconnect

from app.launcher.audio_capture import WavFileReplayCapturer, create_pcm_wav_bytes
from app.launcher.hotkey_daemon import (
    MOD_CONTROL,
    MOD_NOREPEAT,
    MOD_SHIFT,
    HotkeySessionController,
    parse_hotkey_combo,
)
from app.schemas import ExtractedTaskSchema, GeminiAnalysisOutput, TranscriptSegmentIn
from app.services import gemini_service


def test_websocket_live_stream_rejects_unconsented(
    client: TestClient, ws_headers: dict[str, str]
) -> None:
    mtg = client.post(
        "/api/v1/meetings",
        headers=ws_headers,
        json={"title": "Unconsented Live", "consent_confirmed": False},
    ).json()

    with pytest.raises(WebSocketDisconnect) as exc_info:
        with client.websocket_connect(
            f"/api/v1/meetings/{mtg['id']}/stream?workspace_id=ws-alpha&user_id=user-revanth"
        ):
            pass
    assert exc_info.value.code == 4400


def test_websocket_live_stream_chunks_cleanup_and_auto_summarize(
    client: TestClient, ws_headers: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    captured_paths: list[Path] = []
    chunk_texts = [
        "Revanth will send the demo deck tomorrow.",
        "We decided to launch the beta Friday.",
    ]

    def fake_asr(audio_path: Path, mime_type: str) -> list[TranscriptSegmentIn]:
        idx = len(captured_paths)
        captured_paths.append(audio_path)
        assert audio_path.exists()
        return [
            TranscriptSegmentIn(
                segment_id="seg-1",
                speaker_label="Speaker 1",
                start_sec=0.0,
                end_sec=3.0,
                text=chunk_texts[idx],
            )
        ]

    def fake_analyze(segments, thinking_level=None):
        return (
            GeminiAnalysisOutput(
                executive_summary="Live meeting covered demo deck and beta launch.",
                decisions=["Launch beta Friday."],
                tasks_required=True,
                no_tasks_reason=None,
                tasks=[
                    ExtractedTaskSchema(
                        title="Send demo deck",
                        owner="Revanth",
                        deadline="Tomorrow",
                        deadline_confidence="explicit",
                        source_segment_ids=["seg-1"],
                        evidence_quote="Revanth will send the demo deck tomorrow.",
                    )
                ],
            ),
            {"model_name": "gemini-4-hydrogen", "thinking_level": "high", "latency_ms": 90, "token_usage": None},
        )

    monkeypatch.setattr(gemini_service, "transcribe_and_diarize_audio", fake_asr)
    monkeypatch.setattr(gemini_service, "analyze_transcript_with_gemini", fake_analyze)

    mtg = client.post(
        "/api/v1/meetings",
        headers=ws_headers,
        json={"title": "Live Sync", "consent_confirmed": True},
    ).json()

    wav_chunk = create_pcm_wav_bytes(b"\x00\x00" * 1600, sample_rate=16000)

    with client.websocket_connect(
        f"/api/v1/meetings/{mtg['id']}/stream?workspace_id=ws-alpha&user_id=user-revanth"
    ) as ws:
        hello = ws.receive_json()
        assert hello["event"] == "connected"

        ws.send_bytes(wav_chunk)
        ev1 = ws.receive_json()
        assert ev1["event"] == "segments"
        assert ev1["audio_deleted"] is True
        assert ev1["total_segments"] == 1
        assert ev1["new_segments"][0]["segment_id"] == "seg-1"

        ws.send_bytes(wav_chunk)
        ev2 = ws.receive_json()
        assert ev2["event"] == "segments"
        assert ev2["audio_deleted"] is True
        assert ev2["total_segments"] == 2
        assert ev2["new_segments"][0]["segment_id"] == "seg-2"
        assert ev2["new_segments"][0]["start_sec"] >= 1.0

        ws.send_json({"type": "stop", "auto_summarize": True})
        sum_ev = ws.receive_json()
        assert sum_ev["event"] == "summary_ready"
        assert sum_ev["task_count"] == 1
        stop_ev = ws.receive_json()
        assert stop_ev["event"] == "stopped"
        assert stop_ev["audio_deleted"] is True

    # Every ephemeral chunk temp file & directory must be gone
    assert len(captured_paths) == 2
    for p in captured_paths:
        assert not p.exists()
        assert not p.parent.exists()


def test_http_live_chunk_endpoint(
    client: TestClient, ws_headers: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    captured: list[Path] = []

    def fake_asr(audio_path: Path, mime_type: str) -> list[TranscriptSegmentIn]:
        captured.append(audio_path)
        return [
            TranscriptSegmentIn(
                segment_id="seg-1",
                speaker_label="Speaker 1",
                start_sec=0.0,
                end_sec=2.0,
                text="Chunk uploaded via HTTP.",
            )
        ]

    monkeypatch.setattr(gemini_service, "transcribe_and_diarize_audio", fake_asr)

    mtg = client.post(
        "/api/v1/meetings",
        headers=ws_headers,
        json={"title": "HTTP Chunk Test", "consent_confirmed": True},
    ).json()
    wav_chunk = create_pcm_wav_bytes(b"\x00\x00" * 800, sample_rate=16000)

    res = client.post(
        f"/api/v1/meetings/{mtg['id']}/stream/chunk",
        headers=ws_headers,
        files={"file": ("chunk_0.wav", wav_chunk, "audio/wav")},
        data={"chunk_index": "0", "offset_sec": "0.0"},
    )
    assert res.status_code == 200
    assert res.json()["audio_deleted"] is True
    assert res.json()["total_segments"] == 1
    assert not captured[0].exists()
    assert not captured[0].parent.exists()


def test_hotkey_parser_and_wav_replay_controller(tmp_path: Path) -> None:
    mods, vk = parse_hotkey_combo("ctrl+shift+m")
    assert mods == (MOD_NOREPEAT | MOD_CONTROL | MOD_SHIFT)
    assert vk == ord("M")

    with pytest.raises(ValueError):
        parse_hotkey_combo("m")
    with pytest.raises(ValueError):
        parse_hotkey_combo("ctrl+alt+unknownkey")

    # Write a 2-second silent WAV and verify slicing into 1-second chunks
    wav_path = tmp_path / "sample.wav"
    wav_path.write_bytes(create_pcm_wav_bytes(b"\x00\x00" * 16000, sample_rate=16000))

    capturer = WavFileReplayCapturer(wav_path)
    chunks = list(capturer.chunks(threading.Event(), chunk_seconds=1))
    assert len(chunks) == 1
    assert chunks[0][0] == 0
    assert chunks[0][1] == 0.0
    assert chunks[0][2].startswith(b"RIFF")

    # Exercise HotkeySessionController toggle start/stop offline with MockTransport
    events: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        events.append(f"{request.method} {request.url.path}")
        if request.url.path == "/health":
            return httpx.Response(200, json={"status": "ok"})
        if request.method == "POST" and request.url.path == "/api/v1/meetings":
            return httpx.Response(200, json={"id": "mtg-hotkey-1"})
        if request.url.path.endswith("/stream/chunk"):
            return httpx.Response(
                200,
                json={
                    "new_segments": [
                        {
                            "segment_id": "seg-1",
                            "speaker_label": "Speaker 1",
                            "text": "Live test line.",
                        }
                    ]
                },
            )
        if request.url.path.endswith("/summarize"):
            return httpx.Response(
                200, json={"summary": {"executive_summary": "Done."}, "tasks": []}
            )
        return httpx.Response(404)

    mock_client = httpx.Client(transport=httpx.MockTransport(handler))
    controller = HotkeySessionController(
        backend_url="http://127.0.0.1:8000",
        chunk_seconds=1,
        capturer_factory=lambda: WavFileReplayCapturer(wav_path),
        http_client=mock_client,
        auto_start_backend=False,
        printer=lambda _msg: None,
    )

    assert controller.toggle() == "started"
    if controller._worker_thread is not None:
        controller._worker_thread.join(timeout=5.0)
    assert controller.toggle() == "stopped"
    mock_client.close()

    assert "GET /health" in events
    assert "POST /api/v1/meetings" in events
    assert "POST /api/v1/meetings/mtg-hotkey-1/stream/chunk" in events
    assert "POST /api/v1/meetings/mtg-hotkey-1/summarize" in events
