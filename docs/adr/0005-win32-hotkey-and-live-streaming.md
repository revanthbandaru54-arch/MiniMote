# ADR 0005: Win32 Global Hotkey Daemon & Ephemeral Live Streaming

- **Status**: Accepted
- **Date**: 2026-12-22

## Context
The user requires MiniMote to:
1. Launch/toggle via a global keyboard shortcut (e.g., `Ctrl+Shift+M`) without a frontend GUI.
2. Transcribe **live** while a meeting is in progress.
3. Transcribe **recorded** meetings (`.wav`, `.mp3`, `.m4a`, `.webm`).

## Decision
1. **Zero-Dependency Windows Global Hotkey**: Use stdlib `ctypes` calling Win32 `user32.RegisterHotKey` / `GetMessageW` / `UnregisterHotKey` (`MOD_NOREPEAT`). Paired with `scripts/install_shortcut.ps1` creating a Windows Desktop shortcut (`Ctrl+Alt+M`).
2. **In-Memory Live Chunking**: Capture rolling audio chunks strictly into memory (`io.BytesIO` + stdlib `wave`) via a pluggable `LiveAudioCapturer` (`SoundDeviceCapturer` with lazy optional `sounddevice` + `numpy` import, plus `WavFileReplayCapturer` for deterministic simulation/testing). Zero raw audio persists on the client disk.
3. **Dual Live Ingestion Endpoints**:
   - `WS /api/v1/meetings/{id}/stream` for persistent full-duplex clients (binary audio chunks -> JSON `"segments"` events, plus `{"type": "stop", "auto_summarize": true}`).
   - `POST /api/v1/meetings/{id}/stream/chunk` for simple stateless HTTP chunk uploads from the hotkey daemon.
4. **Ephemeral Server Cleanup Per Chunk**: Each live chunk uses the exact same scoped temp directory + `finally` deletion lifecycle as recorded uploads, appending transcribed segments as a new immutable `TranscriptRevision` (`source_type="live_stream"`).

## Alternatives Considered
- **`keyboard` / `pynput` packages**: Rejected because low-level global keyboard hooks can require elevated privileges, trigger antivirus heuristics, or add extra native dependencies.
- **Electron / desktop tray app**: Rejected because the requirement is strictly backend-only / no frontend UI.
- **Continuous disk recording until meeting end**: Rejected because it violates MiniMote's zero-retention ephemeral audio guarantee.

## Consequences
- Clean, zero-extra-dependency Windows shortcut trigger and toggleable live session controller.
- Seamless dual support for live meetings (`daemon` / `live` CLI, `WS /stream`, `POST /stream/chunk`) and recorded meetings (`record` CLI, `POST /audio`).
