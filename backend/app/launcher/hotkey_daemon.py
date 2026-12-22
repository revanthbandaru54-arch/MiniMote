from collections.abc import Callable
import ctypes
from pathlib import Path
import subprocess
import sys
import threading
import time
from typing import Any

import httpx

from app.config import get_settings
from app.launcher.audio_capture import LiveAudioCapturer, SoundDeviceCapturer

# Win32 RegisterHotKey constants
MOD_ALT = 0x0001
MOD_CONTROL = 0x0002
MOD_SHIFT = 0x0004
MOD_WIN = 0x0008
MOD_NOREPEAT = 0x4000
WM_HOTKEY = 0x0312

_MODIFIER_MAP = {
    "alt": MOD_ALT,
    "ctrl": MOD_CONTROL,
    "control": MOD_CONTROL,
    "shift": MOD_SHIFT,
    "win": MOD_WIN,
    "super": MOD_WIN,
}


def parse_hotkey_combo(combo: str) -> tuple[int, int]:
    """Parse combos like 'ctrl+shift+m' or 'alt+f9' into (win32_modifiers, vk_code)."""
    parts = [p.strip().lower() for p in (combo or "").split("+") if p.strip()]
    if len(parts) < 2:
        raise ValueError(
            f"Invalid hotkey '{combo}'. Include at least one modifier and one key (e.g., 'ctrl+shift+m')."
        )

    modifiers = MOD_NOREPEAT
    key_part: str | None = None
    for part in parts:
        if part in _MODIFIER_MAP:
            modifiers |= _MODIFIER_MAP[part]
        elif key_part is None:
            key_part = part
        else:
            raise ValueError(f"Multiple non-modifier keys in hotkey '{combo}'.")

    if key_part is None or modifiers == MOD_NOREPEAT:
        raise ValueError(
            f"Invalid hotkey '{combo}'. Include at least one modifier and one key."
        )

    if len(key_part) == 1 and key_part.isalnum():
        vk_code = ord(key_part.upper())
    elif key_part.startswith("f") and key_part[1:].isdigit():
        fn_num = int(key_part[1:])
        if not (1 <= fn_num <= 12):
            raise ValueError(f"Unsupported function key '{key_part}'.")
        vk_code = 0x70 + (fn_num - 1)  # VK_F1 = 0x70
    elif key_part == "space":
        vk_code = 0x20
    else:
        raise ValueError(f"Unsupported hotkey key '{key_part}'.")

    return modifiers, vk_code


def _build_headers(workspace_id: str, user_id: str, api_key: str | None) -> dict[str, str]:
    headers = {"X-Workspace-Id": workspace_id, "X-User-Id": user_id}
    if api_key:
        headers["X-API-Key"] = api_key
    return headers


class HotkeySessionController:
    """Toggle-based live meeting session controller triggered by a global hotkey."""

    def __init__(
        self,
        *,
        backend_url: str | None = None,
        workspace_id: str = "default-workspace",
        user_id: str = "desktop-user",
        api_key: str | None = None,
        chunk_seconds: int = 8,
        sample_rate: int = 16000,
        capturer_factory: Callable[[], LiveAudioCapturer] | None = None,
        http_client: httpx.Client | None = None,
        auto_start_backend: bool = True,
        printer: Callable[[str], None] = print,
    ) -> None:
        settings = get_settings()
        self.backend_url = (backend_url or settings.backend_url).rstrip("/")
        self.workspace_id = workspace_id
        self.user_id = user_id
        self.api_key = api_key if api_key is not None else settings.api_key
        self.chunk_seconds = chunk_seconds
        self.sample_rate = sample_rate
        self.capturer_factory = capturer_factory or (
            lambda: SoundDeviceCapturer(sample_rate=self.sample_rate)
        )
        self._client = http_client
        self.auto_start_backend = auto_start_backend
        self.printer = printer

        self._lock = threading.Lock()
        self._stop_event = threading.Event()
        self._worker_thread: threading.Thread | None = None
        self._server_proc: subprocess.Popen[bytes] | None = None
        self.active_meeting_id: str | None = None
        self.is_running = False

    def _get_client(self) -> tuple[httpx.Client, bool]:
        if self._client is not None:
            return self._client, False
        return httpx.Client(base_url=self.backend_url, timeout=60.0), True

    def ensure_backend_running(self) -> None:
        client, should_close = self._get_client()
        try:
            try:
                res = client.get(f"{self.backend_url}/health", timeout=2.0)
                if res.status_code == 200:
                    return
            except Exception:
                pass

            if not self.auto_start_backend:
                raise RuntimeError(f"MiniMote backend is unreachable at {self.backend_url}.")

            backend_root = Path(__file__).resolve().parents[2]
            self.printer("[MiniMote] Starting local FastAPI backend...")
            self._server_proc = subprocess.Popen(
                [
                    sys.executable,
                    "-m",
                    "uvicorn",
                    "app.main:app",
                    "--host",
                    "127.0.0.1",
                    "--port",
                    "8000",
                ],
                cwd=str(backend_root),
            )
            for _ in range(30):
                try:
                    res = client.get(f"{self.backend_url}/health", timeout=1.0)
                    if res.status_code == 200:
                        self.printer("[MiniMote] Backend ready.")
                        return
                except Exception:
                    time.sleep(0.3)
            raise RuntimeError("Timed out waiting for MiniMote backend startup.")
        finally:
            if should_close:
                client.close()

    def start_session(self, title: str = "Live Shortcut Meeting") -> str:
        with self._lock:
            if self.is_running and self.active_meeting_id:
                return self.active_meeting_id

            self.ensure_backend_running()
            headers = _build_headers(self.workspace_id, self.user_id, self.api_key)
            client, should_close = self._get_client()
            try:
                res = client.post(
                    f"{self.backend_url}/api/v1/meetings",
                    headers=headers,
                    json={
                        "title": title,
                        "consent_confirmed": True,
                        "delete_audio_after_processing": True,
                    },
                )
                res.raise_for_status()
                meeting_id = str(res.json()["id"])
            finally:
                if should_close:
                    client.close()

            self.active_meeting_id = meeting_id
            self._stop_event = threading.Event()
            self.is_running = True
            self.printer(f"[MiniMote] LIVE started -> meeting_id={meeting_id}")

            self._worker_thread = threading.Thread(
                target=self._stream_loop, args=(meeting_id,), daemon=True
            )
            self._worker_thread.start()
            return meeting_id

    def _stream_loop(self, meeting_id: str) -> None:
        headers = _build_headers(self.workspace_id, self.user_id, self.api_key)
        capturer = self.capturer_factory()
        client, should_close = self._get_client()
        try:
            for chunk_index, offset_sec, wav_bytes in capturer.chunks(
                self._stop_event, chunk_seconds=self.chunk_seconds
            ):
                res = client.post(
                    f"{self.backend_url}/api/v1/meetings/{meeting_id}/stream/chunk",
                    headers=headers,
                    files={"file": (f"chunk_{chunk_index}.wav", wav_bytes, "audio/wav")},
                    data={"chunk_index": str(chunk_index), "offset_sec": str(offset_sec)},
                )
                if res.status_code == 200:
                    data = res.json()
                    for seg in data.get("new_segments", []):
                        self.printer(
                            f"  [{seg.get('segment_id')}] {seg.get('speaker_label')}: {seg.get('text')}"
                        )
                else:
                    self.printer(f"[MiniMote] Chunk {chunk_index} error: HTTP {res.status_code}")
        except Exception as exc:
            self.printer(f"[MiniMote] Live stream error: {type(exc).__name__}: {exc}")
        finally:
            if should_close:
                client.close()

    def stop_session(self, auto_summarize: bool = True) -> dict[str, Any] | None:
        with self._lock:
            if not self.is_running:
                return None
            meeting_id = self.active_meeting_id
            self._stop_event.set()
            worker = self._worker_thread
            self._worker_thread = None
            self.is_running = False

        if worker is not None:
            worker.join(timeout=15.0)

        if not meeting_id:
            return None

        self.printer(f"[MiniMote] LIVE stopped -> meeting_id={meeting_id}")
        result: dict[str, Any] = {"meeting_id": meeting_id, "summarized": False}
        if auto_summarize:
            headers = _build_headers(self.workspace_id, self.user_id, self.api_key)
            client, should_close = self._get_client()
            try:
                res = client.post(
                    f"{self.backend_url}/api/v1/meetings/{meeting_id}/summarize",
                    headers=headers,
                )
                if res.status_code == 200:
                    payload = res.json()
                    result["summarized"] = True
                    result["summary"] = payload.get("summary")
                    result["tasks"] = payload.get("tasks", [])
                    self.printer(
                        f"[MiniMote] Summary ready (draft tasks: {len(result['tasks'])})"
                    )
                else:
                    self.printer(f"[MiniMote] Summarize skipped: HTTP {res.status_code}")
            finally:
                if should_close:
                    client.close()
        self.active_meeting_id = None
        return result

    def toggle(self) -> str:
        if self.is_running:
            self.stop_session(auto_summarize=True)
            return "stopped"
        self.start_session()
        return "started"


def run_win32_hotkey_loop(
    hotkey_combo: str,
    on_trigger: Callable[[], None],
    printer: Callable[[str], None] = print,
) -> None:
    """Register a global Windows hotkey via stdlib ctypes and dispatch triggers."""
    if sys.platform != "win32":
        raise RuntimeError("Global Win32 hotkey daemon is supported on Windows only.")

    from ctypes import wintypes

    modifiers, vk_code = parse_hotkey_combo(hotkey_combo)
    user32 = ctypes.windll.user32
    hotkey_id = 1

    if not user32.RegisterHotKey(None, hotkey_id, modifiers, vk_code):
        raise RuntimeError(
            f"Failed to register hotkey '{hotkey_combo}'. It may already be in use."
        )

    printer(
        f"[MiniMote] Global hotkey registered: {hotkey_combo.upper()} "
        "(press to toggle LIVE meeting transcription; Ctrl+C to exit)."
    )
    msg = wintypes.MSG()
    try:
        while user32.GetMessageW(ctypes.byref(msg), None, 0, 0) != 0:
            if msg.message == WM_HOTKEY and msg.wParam == hotkey_id:
                on_trigger()
            user32.TranslateMessage(ctypes.byref(msg))
            user32.DispatchMessageW(ctypes.byref(msg))
    except KeyboardInterrupt:
        pass
    finally:
        user32.UnregisterHotKey(None, hotkey_id)
        printer("[MiniMote] Global hotkey unregistered.")
