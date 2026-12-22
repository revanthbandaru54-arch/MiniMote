# MiniMote Build Log

Chronological engineering log documenting setup, design milestones, library justifications, and verification runs.

## 2026-12-22 — Architecture Alignment & Scaffold
- Reviewed `masterpmt.md` (`IGNITE 2026 — Problem Statement 10`, backend-only web application, `gemini-4-hydrogen`).
- Confirmed design decisions with user via structured interview:
  - Runtime: Python 3.14 + FastAPI + Pydantic v2 + `google-genai` (managed with `uv`).
  - Persistence: SQLAlchemy 2.0 ORM over zero-config SQLite (`WAL` + `FOREIGN KEY` pragmas), portable to PostgreSQL via `DATABASE_URL`.
  - Access control: Header-based workspace/user scoping (`X-Workspace-Id`, `X-User-Id`) + optional `API_KEY` / Bearer auth.
  - Audio ASR & diarization: Pluggable provider interface defaulting to Gemini inline audio (`Part.from_bytes`, zero remote retention), with optional Whisper/pyannote HTTP adapters and immediate `finally` deletion.
  - Ambiguity & auditability: `owner=None` (`owner_display="Owner: not assigned"`), `deadline=None`, `needs_owner_input` / `needs_deadline_input`, immutable `ai_draft_snapshot_json`, and `task_audit_events`.
  - Revisioning: Immutable `transcript_revisions` and `summary_versions`; re-summarization preserves confirmed tasks and supersedes unconfirmed draft tasks.
  - Downstream exporters: `todo_json`, `markdown`, `csv`, `ical`, and `webhook` (dry-run supported).
- Created root config (`.gitignore`, `.env.example`, `README.md`), documentation suite (`docs/ARCHITECTURE.md`, `docs/TECH_STACK_JUSTIFICATION.md`, `docs/adr/0001..0004`), and sample fixtures (`samples/tenglish_meeting.json`, `samples/ambiguous_meeting.json`, `samples/ami_corpus_sample.txt`).

## 2026-12-22 — Global Shortcut Trigger & Live Meeting Streaming Added
- Added dual-mode transcription support per follow-up request:
  - **Live meeting mode**: `backend/app/services/live_stream_service.py`, `backend/app/routes/stream.py` (`WS /api/v1/meetings/{id}/stream` + `POST /api/v1/meetings/{id}/stream/chunk`), ephemeral chunk cleanup in `finally`, sequential segment accumulation into immutable `TranscriptRevision` (`source_type="live_stream"`).
  - **Recorded meeting mode**: `POST /api/v1/meetings/{id}/audio` and CLI `python -m app.launcher.cli record`.
  - **Global shortcut trigger**: `backend/app/launcher/hotkey_daemon.py` (Win32 `RegisterHotKey` via stdlib `ctypes`, zero extra deps), `backend/app/launcher/audio_capture.py` (in-memory WAV chunking via stdlib `wave` + optional `sounddevice`), `backend/app/launcher/cli.py`, and `scripts/install_shortcut.ps1`.
- Documented rationale in `docs/adr/0005-win32-hotkey-and-live-streaming.md` and updated `docs/ARCHITECTURE.md`, `docs/TECH_STACK_JUSTIFICATION.md`, and `README.md`.

## 2026-12-22 — Environment & Verification Results
- **Virtual environment**: `backend/.venv` (CPython `3.14.6` via `uv 0.11.23`).
- **Key installed versions** (46 packages total):
  - `fastapi==0.168.4`
  - `uvicorn==0.58.0`
  - `pydantic==2.14.4`
  - `sqlalchemy==2.1.10`
  - `google-genai==3.12.0`
  - `httpx==0.29.0`
  - `pytest==9.2.0`
  - `python-dotenv==1.2.4`
  - `python-multipart==0.0.37`
- **SDK symbol check (`google-genai==3.12.0`)**:
  - `genai.Client`: `True`
  - `types.GenerateContentConfig.thinking_config`: present
  - `types.ThinkingConfig` fields: `['include_thoughts', 'thinking_budget', 'thinking_level']`
  - `types.ThinkingLevel` enum: `['THINKING_LEVEL_UNSPECIFIED', 'MINIMAL', 'LOW', 'MEDIUM', 'HIGH', 'XHIGH']`
  - `types.Part.from_bytes`: `True`
- **Offline pytest suite**: **`19 passed in 2.85s`** across 5 modules:
  - `test_ingestion_and_revisions.py` (4 passed)
  - `test_live_stream_and_launcher.py` (4 passed)
  - `test_privacy_and_audio.py` (4 passed)
  - `test_summarization_and_grounding.py` (5 passed)
  - `test_task_review_and_exports.py` (2 passed)
- **Live Uvicorn smoke check**:
  - `GET /health` -> `200 OK` (`{"status":"ok","model":"gemini-4-hydrogen","live_streaming":true}`)
  - `GET /openapi.json` -> `200 OK` (**19 HTTP routes** registered + `WS /api/v1/meetings/{meeting_id}/stream`)
  - Verified structured JSONL startup/request logs emitted without PII or raw bodies.

## 2026-12-22 — Nothing-Inspired Industrial Frontend & Backend Contract Sync
- **Backend enhancements**:
  - Added `.ogg` (`audio/ogg`) support to `ALLOWED_AUDIO_MIME` in `meeting_service.py` and `live_stream_service.py`.
  - Added `GET /api/v1/meetings/{meeting_id}/privacy-audit` returning non-PII `PrivacyAuditEventOut` rows (retained after meeting purge).
  - Updated `test_privacy_and_audio.py` with `test_ogg_upload_and_privacy_audit_endpoint`.
- **Frontend console (`frontend/`)**:
  - Built Vite + React 19 + TypeScript (strict) SPA with custom Nothing-inspired industrial CSS tokens (`tokens.css`, `global.css`), light mode default (`#F7F7F7`/`#FFFFFF`) + toggleable dark mode (`#0A0A0A`/`#141414`), 1px hairlines, subtle dot-matrix textures, LED status dots, tabular `JetBrains Mono`, and restrained signal red (`#D71921`/`#E11D2A`).
  - Wired typed API client (`src/api/client.ts`) across all 20 REST endpoints + 3 ingestion modes (Transcript with `en+te` hint & sample presets, Audio Upload with purge status, Live Mic `MediaRecorder` streaming 8s chunks + `Ctrl+Shift+M` shortcut), Pre-Summary Transcript Editor (revisions + global speaker rename + evidence jump highlight), Grounded Summary & Draft Task Verification Console (conditional gate, ambiguity flags, immutable AI draft audit diff modal, 5 export adapters), and Privacy & Audit Drawer.
  - Added `docs/FRONTEND_DESIGN_SYSTEM.md`, `docs/adr/0006-nothing-industrial-frontend-architecture.md`, and updated `docs/TECH_STACK_JUSTIFICATION.md` & `README.md`.
- **Full-Stack Verification Results**:
  - Frontend build (`npm.cmd run build` — `tsc --noEmit && vite build`): **0 errors**, built in **5.02s** (`index.html` 1.43 kB, CSS 13.04 kB, JS 278.61 kB).
  - Backend `pytest`: **`20 passed in 2.98s`** (all 5 modules including `.ogg` and `/privacy-audit`).
  - Full-stack smoke check:
    - Backend `/health` -> `{"status":"ok","model":"gemini-4-hydrogen","live_streaming":true}`
    - Backend `/openapi.json` -> `HAS_PRIVACY_AUDIT_ROUTE: True`
    - Frontend preview (`http://127.0.0.1:4173/`) -> `HTTP 200`, `1428` bytes, `id="root"` present.

## 2026-12-22 — Single-URL Browser App, Zero-Key Live Speech, & Error Diagnosis Fix
- **Root causes diagnosed from `backend/logs/app.jsonl`**:
  1. `.env` still held placeholder `GEMINI_API_KEY=your_gemini_api_key_here`, causing Google `ClientError` (`HTTP 502` on live chunks).
  2. FastAPI (`:8000`) did not serve `frontend/dist`, requiring two terminals (`:8000` + `:5173`), and the shortcut launched a console daemon rather than opening the browser.
- **Fixes implemented**:
  - `backend/app/main.py`: explicitly loads repo-root `.env` and serves `frontend/dist` directly at `http://127.0.0.1:8000/` (SPA fallback + `/assets` mount).
  - `backend/app/config.py`, `security.py`, `routes/health.py`, `gemini_service.py`: detects placeholder keys (`gemini_configured: false`), returns clear `HTTP 503` guidance instead of opaque `502`, supports safe `X-Gemini-Api-Key` / `X-Gemini-Model` overrides (redacted from logs), and adds explicit `offline_demo=true` heuristic grounded extraction (`offline-heuristic-demo`).
  - `frontend/src/components/SettingsModal.tsx` & `HeaderBar.tsx`: in-browser `API CONFIG` modal (`sessionStorage` key/model override + Offline Demo toggle).
  - `frontend/src/components/ConsentIngestionPanel.tsx` & `App.tsx`: added **Browser Speech API** default live engine (`en-IN` / `te-IN` / `en-US`) working zero-key in Chrome/Edge alongside **Backend Audio Chunks**.
  - `scripts/launch_minimote.ps1` & `scripts/install_shortcut.ps1`: one-click launcher starts FastAPI if stopped and opens `http://127.0.0.1:8000` in the default browser (`CTRL+ALT+M`).
- **Verification**:
  - Frontend build (`npm.cmd run build`): **0 errors**, built in **6.33s**.
  - Backend `pytest`: **`24 passed in 3.50s`** (added `test_spa_and_offline_mode.py`).
  - Single-URL Uvicorn smoke check: `GET /health` `200 OK` (`gemini_configured: false`), `GET /` `200 OK`.

## 2026-12-22 — Live `.env` Pickup, 404 Model Fallback, & Full E2E Debugging Pass
- **Backend improvements**:
  - `backend/app/config.py`: replaced eager `load_dotenv` caching with live `dotenv_values` fallback (`os.environ` wins for tests; editing `.env` takes effect immediately without restarting Uvicorn).
  - `backend/app/services/gemini_service.py`: added automatic 404 fallback (`gemini-4-hydrogen` -> `GEMINI_FALLBACK_MODEL=gemini-2.5-flash`) for both summarization and audio transcription, returning the actual model used.
- **Frontend polish**:
  - `frontend/src/App.tsx`: auto-enables Local Demo Mode when no API key is set on first visit (eliminating red error banners out of the box), wraps all task/privacy actions in `try/catch/finally`.
  - `frontend/src/components/ConsentIngestionPanel.tsx` & `SettingsModal.tsx`: resets consent switch when switching sessions, shows clear audio-tab guidance when unconfigured, adds `CLEAR KEY` and API-key link hint.
- **Launcher**: Added `-Restart` switch to `scripts/launch_minimote.ps1` to cleanly restart any existing server on port `8000`.
- **Verification**:
  - Frontend build (`npm.cmd run build`): **0 errors**, built in **6.27s** (`assets/index-Ca-8kgyO.js`, `assets/index-3gBL5Gbj.css`).
  - Backend `pytest`: **`26 passed in 30.33s`** (including `test_gemini_404_falls_back_to_gemini_2_5_flash` and `test_audio_upload_with_placeholder_key_returns_clear_503`).
  - Live HTTP E2E debugging pass against Uvicorn on `:8000`: **all checks passed** (`/health`, `/` + both built JS/CSS assets, `POST /meetings`, `POST /transcript`, `PATCH /segments/seg-1`, `PATCH /speakers/rename`, placeholder-key `503`, `offline_demo` summarize, `confirm`, `audit`, `markdown`/`ical`/`todo_json` exports, `privacy-audit`, `DELETE /meetings/{id}` purge).

## 2026-12-22 — Default Model Switched to Gemini 3.8 Live (`gemini-3.8-live`)
- Updated `GEMINI_MODEL` and `GEMINI_AUDIO_MODEL` to `gemini-3.8-live` in `.env`, `.env.example`, and `backend/app/config.py` (keeping `GEMINI_FALLBACK_MODEL=gemini-2.5-flash` and leaving `GEMINI_API_KEY` untouched).
- Updated `backend/app/services/meeting_service.py` to record the active `meta["model_name"]` on `ai_draft_created` audit events instead of a hardcoded model string.
- Updated `backend/app/main.py`, `backend/app/launcher/cli.py`, `frontend/src/App.tsx`, `frontend/src/components/SettingsModal.tsx` (added `gemini-3.8-live` quick-pick), and `frontend/src/components/SummaryAndTasksConsole.tsx`.
- Updated `backend/tests/conftest.py` and `backend/tests/test_spa_and_offline_mode.py` (`gemini-3.8-live` -> `gemini-2.5-flash` 404 fallback test).
- **Verification**: Frontend build **0 errors** (`5.19s`, `assets/index-D0Q8znBJ.js`), backend `pytest` **`26 passed in 23.51s`**.

## 2026-12-22 — Adopted Exact Uploaded MeetMind Frontend & Design Language
- Replaced `frontend/src/` with the exact uploaded MeetMind files (`LandingView`, `DashboardView`, `AnalyzeView`, `MeetingDetailView`, `TasksView`, `DecisionMemoryView`, `PrivacyModal`, `TopNav`, `Icons`, `samples`, `meetingLogic`, `storage`) and Warm Espresso (`#2A1C14`) / Cream (`#F4EFE6`) / Terracotta (`#A63A2B`) / `DotGothic16` + `DM Sans` + `IBM Plex Mono` + `Noto Sans Telugu` design system (`index.css`, Tailwind CSS v4).
- Deleted unused Google Drive/Firebase/AI-Studio export files (`DriveExportView.tsx`, `src/services/googleAuth.ts`, `src/services/googleDrive.ts`, `src/utils/downloadFrontendZip.ts`) and removed unused npm packages (`express`, `firebase`, `jszip`, `tsx`, `@google/genai`, `dotenv`).
- Added `backend/app/routes/meetmind_compat.py` (`/api/health`, `/api/analyze`, `/api/transcribe`, `/api/followup`) without modifying or disturbing any existing `/api/v1/*` routes, SQLite schema, live streaming routes, or Windows launcher.
- Wired `sessionStorage` Gemini API key/model override (`gemini-3.8-live` / `gemini-2.5-flash`) cleanly inside `PrivacyModal.tsx` and attached optional `X-Gemini-Api-Key` / `X-Gemini-Model` headers on `/api/analyze`, `/api/transcribe`, and `/api/followup`. Added `Ctrl+Shift+M` shortcut to open `AnalyzeView`.
- **Verification**:
  - `npm.cmd install`: 0 vulnerabilities.
  - `npm.cmd run build` (`tsc --noEmit && vite build`): **0 errors**, built in **5.50s** (`dist/assets/index-Co3Iw_H-.css` 43.60 kB, `dist/assets/index-ANJigmrz.js` 364.82 kB).
  - Backend `pytest`: **30 passed** across 7 modules (29 in full run + updated `test_spa_root_serves_built_frontend` -> `6 passed in 6.03s` in `test_spa_and_offline_mode.py`).

## 2026-12-22 — Rebrand to Minimote, Sessions Archive, Google Calendar Auto-Sync, & Relation Live Mic
- Rebranded `MeetMind` / `MEETMIND (AI)` to **`Minimote`** / **`MINIMOTE`** across `index.html`, `TopNav.tsx`, `LandingView.tsx`, `samples.ts`, `meetingLogic.ts`, `meetingLogic.test.ts`, `TasksView.tsx` (`minimote-tasks.csv`), and `storage.ts` (`minimote_meetings_v1` with legacy fallback).
- Upgraded `DecisionMemoryView.tsx` into **`SESSIONS`** (renamed nav item & header, added searchable **Previous Sessions** archive card list above the Decision Register & Open Proposals).
- Added **Google Calendar link & auto-sync** (`src/utils/googleCalendar.ts`, `src/components/GoogleCalendarModal.tsx`, buttons in `TasksView.tsx` and `MeetingDetailView.tsx`, per-task quick-add Calendar links, optional OAuth Bearer API push + Quick-Link/`.ics` fallback, auto-sync toggle triggered on task approval/update in `App.tsx`).
- Added bottom-right tablet/pill-shaped **`Relation`** live microphone button (`src/components/RelationMicWidget.tsx`) using Browser Web Speech API (`en-IN` / `te-IN` / `en-US`) — NOT a chatbot, pure live voice transcription strip with pulsing indicator.
- Pressing **`Enter`** during live recording (both in `Relation` and in `AnalyzeView`'s own live recorder) stops the mic cleanly, flushes any interim text, and automatically opens the **Transcript Editor** (`inputTab='text'`, `editorMode='lines'`) populated with the captured transcript.
- **Verification**:
  - `npm.cmd run build` (`tsc --noEmit && vite build`): **0 errors**, built in **4.69s** (`dist/assets/index-kqoi8oAT.css` 47.19 kB, `dist/assets/index-CaH0aiWX.js` 386.60 kB).
  - Backend `pytest`: **30/30 passed** (`test_spa_and_offline_mode.py` re-run after rebuild: `6 passed in 5.07s`).

## 2026-12-22 — Switched to Gemini 3.5 Flash (`gemini-3.5-flash`), Hardened Speech Recording & Added Summary TTS
- **Root causes diagnosed live against user's real `GEMINI_API_KEY`**:
  - `gemini-3.8-live` returned `404` on `generate_content`.
  - Previous fallback `gemini-2.5-flash` returned `404 NOT_FOUND ("no longer available to new users. Please update your code to use models/gemini-3.5-flash-lite")`.
- **Backend fixes**:
  - Updated `.env`, `.env.example`, `backend/app/config.py`, `main.py`, `cli.py` to `GEMINI_MODEL=gemini-3.5-flash`, `GEMINI_AUDIO_MODEL=gemini-3.5-flash`, `GEMINI_FALLBACK_MODEL=gemini-3.5-flash-lite`, `GEMINI_THINKING_EXTRACTION=medium`, `GEMINI_THINKING_FAST=low` (left `GEMINI_API_KEY` untouched).
  - Hardened `gemini_service.py`: added `45000ms` HTTP timeout, `_should_fallback_model` on `404/429/503/504` (removed `404/504` from retry loop for fast failover), `_clean_mime_type` stripping `;codecs=...` params before `Part.from_bytes`, and flat `SimpleAudioTranscriptionOutput` schema with text fallback parsing.
  - Updated `meetmind_compat.py` to strip MIME codec suffixes and use `_should_fallback_model`.
- **Frontend speech upgrades**:
  - Upgraded `RelationMicWidget.tsx` with live `AudioContext` mic level meter, **Live + Gemini Backup** parallel `MediaRecorder` mode (automatically falls back to `/api/transcribe` if browser speech returns empty), and **Gemini Audio (`gemini-3.5-flash`)** mode for best Telugu-English accuracy.
  - Added **Listen / Stop** speech synthesis (`window.speechSynthesis`) button on the Executive Summary card in `MeetingDetailView.tsx`.
  - Updated `PrivacyModal.tsx` model selector pills (`gemini-3.5-flash`, `gemini-3.5-flash-lite`, `gemini-3.8-live`).
- **Verification**:
  - Frontend build (`npm.cmd run build`): **0 errors**, built in **6.10s** (`dist/assets/index-BO13oqz9.css` 47.65 kB, `dist/assets/index-dnxuFMmm.js` 392.96 kB).
  - Backend `pytest`: **`31 passed in 29.77s`** (including `test_gemini_404_falls_back_to_gemini_3_5_flash_lite` and `test_clean_mime_type_strips_codec_params`).
  - **Live API verification** (real `GEMINI_API_KEY`):
    - `gemini_service.analyze_transcript_with_gemini` (Tenglish input): `LIVE_ANALYZE_OK model=gemini-3.5-flash-lite` (auto-fell back from `gemini-3.5-flash` timeout), extracted `Share API docs | owner=Revanth | deadline=repu 5 PM | segs=['seg-1']`.
    - `gemini_service.transcribe_and_diarize_audio` (`audio/wav;codecs=pcm`): `LIVE_AUDIO_OK segments=1`.
