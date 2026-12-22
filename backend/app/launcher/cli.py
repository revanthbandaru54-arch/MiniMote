import argparse
from pathlib import Path
import threading
import time

import httpx

from app.config import get_settings
from app.launcher.audio_capture import SoundDeviceCapturer, WavFileReplayCapturer
from app.launcher.hotkey_daemon import (
    HotkeySessionController,
    _build_headers,
    run_win32_hotkey_loop,
)


def _cmd_daemon(args: argparse.Namespace) -> None:
    settings = get_settings()
    controller = HotkeySessionController(
        backend_url=args.backend_url or settings.backend_url,
        workspace_id=args.workspace,
        user_id=args.user,
        api_key=settings.api_key,
        chunk_seconds=args.chunk_seconds or settings.live_chunk_seconds,
        sample_rate=settings.live_sample_rate,
    )
    run_win32_hotkey_loop(args.hotkey or settings.hotkey_combo, controller.toggle)


def _cmd_live(args: argparse.Namespace) -> None:
    settings = get_settings()
    if args.replay_wav:
        wav_path = Path(args.replay_wav)
        if not wav_path.exists():
            raise SystemExit(f"WAV file not found: {wav_path}")
        capturer_factory = lambda: WavFileReplayCapturer(wav_path)
    else:
        capturer_factory = lambda: SoundDeviceCapturer(sample_rate=settings.live_sample_rate)

    controller = HotkeySessionController(
        backend_url=args.backend_url or settings.backend_url,
        workspace_id=args.workspace,
        user_id=args.user,
        api_key=settings.api_key,
        chunk_seconds=args.chunk_seconds or settings.live_chunk_seconds,
        capturer_factory=capturer_factory,
    )
    controller.start_session(title=args.title)
    try:
        while controller._worker_thread and controller._worker_thread.is_alive():
            time.sleep(0.25)
    except KeyboardInterrupt:
        pass
    finally:
        controller.stop_session(auto_summarize=args.auto_summarize)


def _cmd_record(args: argparse.Namespace) -> None:
    settings = get_settings()
    audio_path = Path(args.file)
    if not audio_path.exists():
        raise SystemExit(f"Audio file not found: {audio_path}")

    backend_url = (args.backend_url or settings.backend_url).rstrip("/")
    headers = _build_headers(args.workspace, args.user, settings.api_key)

    with httpx.Client(base_url=backend_url, timeout=180.0) as client:
        meeting_res = client.post(
            "/api/v1/meetings",
            headers=headers,
            json={
                "title": args.title or audio_path.stem,
                "consent_confirmed": bool(args.consent),
                "delete_audio_after_processing": True,
            },
        )
        meeting_res.raise_for_status()
        meeting_id = meeting_res.json()["id"]
        print(f"[MiniMote] Created meeting: {meeting_id}")

        with audio_path.open("rb") as f:
            upload_res = client.post(
                f"/api/v1/meetings/{meeting_id}/audio",
                headers=headers,
                files={"file": (audio_path.name, f, "application/octet-stream")},
            )
        upload_res.raise_for_status()
        data = upload_res.json()
        print(
            f"[MiniMote] Transcribed {len(data['revision']['segments'])} segments "
            f"(audio_deleted={data['audio_deleted']})"
        )
        for seg in data["revision"]["segments"]:
            print(f"  [{seg['segment_id']}] {seg['speaker_label']}: {seg['text']}")

        if args.summarize:
            sum_res = client.post(
                f"/api/v1/meetings/{meeting_id}/summarize", headers=headers
            )
            sum_res.raise_for_status()
            summary = sum_res.json()
            print("\nExecutive Summary:\n" + summary["summary"]["executive_summary"])
            print(f"\nDraft Tasks: {len(summary['tasks'])}")
            for t in summary["tasks"]:
                print(
                    f"  - [{t['status']}] {t['title']} | {t['owner_display']} "
                    f"| Due: {t['deadline'] or 'Deadline: not set'}"
                )


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="minimote",
        description="MiniMote headless global shortcut daemon, live transcriber, and recorded-meeting uploader.",
    )
    parser.add_argument("--backend-url", default=None)
    parser.add_argument("--workspace", default="default-workspace")
    parser.add_argument("--user", default="desktop-user")

    sub = parser.add_subparsers(dest="command", required=True)

    p_daemon = sub.add_parser("daemon", help="Run Windows global shortcut trigger daemon.")
    p_daemon.add_argument("--hotkey", default=None, help="e.g., ctrl+shift+m")
    p_daemon.add_argument("--chunk-seconds", type=int, default=None)
    p_daemon.set_defaults(func=_cmd_daemon)

    p_live = sub.add_parser("live", help="Start live meeting transcription immediately.")
    p_live.add_argument("--title", default="Live Meeting")
    p_live.add_argument("--replay-wav", default=None, help="Simulate live chunks from a .wav file")
    p_live.add_argument("--chunk-seconds", type=int, default=None)
    p_live.add_argument("--auto-summarize", action="store_true", default=True)
    p_live.set_defaults(func=_cmd_live)

    p_rec = sub.add_parser("record", help="Upload and transcribe a recorded meeting file.")
    p_rec.add_argument("--file", required=True, help="Path to .wav, .mp3, .m4a, or .webm file")
    p_rec.add_argument("--title", default=None)
    p_rec.add_argument("--consent", action="store_true", help="Confirm recording consent")
    p_rec.add_argument("--summarize", action="store_true", help="Run gemini-3.5-flash summary after transcription")
    p_rec.set_defaults(func=_cmd_record)

    return parser


def main() -> None:
    parser = build_parser()
    args = parser.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
