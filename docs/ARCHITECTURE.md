# MiniMote Architecture Overview

## 1. Purpose & Design Goals
MiniMote is a **backend-only, API-first AI Meeting Summarization and Task Management System** (`IGNITE 2026 — Problem Statement 10`) powered by **Google Gemini 4 Hydrogen (`gemini-4-hydrogen`)**.

It enforces four core engineering invariants:
1. **Phased & Modular Ingestion**: Text transcripts (structured JSON and AMI Meeting Corpus plain text) and audio uploads (`.wav`, `.mp3`, `.m4a`, `.webm`) both normalize into Pixel-Recorder-style timestamped, speaker-labeled segments (`segment_id`, `speaker_label`, `start_sec`, `end_sec`, `confidence`, `text`).
2. **Immutable Revisions**: Every manual edit, single-segment fix (e.g., Telugu-English code-mixing correction), or global speaker rename writes a **new immutable `TranscriptRevision`** (`v1`, `v2`, ...) rather than overwriting history.
3. **Draft-First Grounded Extraction**: Action items are conditionally extracted (`tasks_required: bool`) as `draft` tasks—never auto-finalized. Every AI-extracted task must cite `source_segment_ids` and a verbatim `evidence_quote`, which a deterministic Python verifier checks after LLM generation.
4. **Privacy & Ephemeral Audio Lifecycle**: Explicit `consent_confirmed: true` is required before accepting audio. Temp audio files live inside a scoped temp directory deleted unconditionally in a `finally` block. Runtime logs redact sensitive transcript text, quotes, audio paths, and secrets.

---

## 2. State Machine & Meeting Lifecycle

```mermaid
stateDiagram-v2
    [*] --> created: POST /api/v1/meetings
    created --> uploaded: POST /audio (consent_confirmed=true)
    uploaded --> transcribed: ASR + Diarization (temp audio deleted in finally)
    created --> transcribed: POST /transcript (JSON or AMI plain text)
    transcribed --> reviewed: PUT /transcript | PATCH /segments/{id} | PATCH /speakers/rename
    transcribed --> summarized_draft: POST /summarize (gemini-4-hydrogen + grounding verifier)
    reviewed --> summarized_draft: POST /summarize | /reanalyze (preserves confirmed tasks)
    summarized_draft --> tasks_confirmed: Confirm / approve-all / manual add
    tasks_confirmed --> tasks_confirmed: POST /exports/{adapter}
    created --> purged: DELETE /api/v1/meetings/{id}
    transcribed --> purged: DELETE /api/v1/meetings/{id}
    reviewed --> purged: DELETE /api/v1/meetings/{id}
    summarized_draft --> purged: DELETE /api/v1/meetings/{id}
    tasks_confirmed --> purged: DELETE /api/v1/meetings/{id}
```

---

## 3. Data Flow

```mermaid
flowchart LR
    Client["Future Frontend / CLI / Physical Recorder"] -->|"X-Workspace-Id<br/>X-User-Id<br/>optional X-API-Key"| API["FastAPI App (routes/)"]

    API --> Sec["security.py (Workspace Scoping)"]
    API --> Log["logging_config.py (PII-Redacted JSONL)"]
    API --> Svc["meeting_service.py"]

    Svc --> Parser["transcript_parser.py (JSON / AMI Text)"]
    Svc --> ASR["gemini_service.py (Pluggable ASR + Diarizer)"]
    ASR -->|"Default"| GemAudio["GeminiInlineAudioProvider (bytes)"]
    ASR -->|"Optional"| Whisper["WhisperHTTPProvider + PyannoteHTTPDiarizer"]

    Svc --> GemLLM["gemini_service.py (gemini-4-hydrogen)<br/>thinking_level=high (extraction)<br/>thinking_level=low (triage)"]
    GemLLM --> Ground["grounding.py (Deterministic Post-Check)"]
    Ground --> DB["SQLAlchemy 2.0 ORM (8 Normalized Tables)"]

    Svc --> Exp["export_service.py<br/>(todo_json, markdown, csv, ical, webhook)"]
```

---

## 4. Workspace Isolation & Confidentiality
- Every `/api/v1/*` request resolves a `RequestContext(workspace_id, actor_id)` from `X-Workspace-Id` and `X-User-Id` headers.
- When `API_KEY` is configured in `.env`, requests must provide a matching `X-API-Key` or `Authorization: Bearer <token>` header (`HTTP 401` otherwise).
- All database queries filter by `(Meeting.id == meeting_id, Meeting.workspace_id == ctx.workspace_id)`. Accessing another workspace's meeting returns `HTTP 404` (avoiding existence leaks).

---

## 5. Grounding Verification & Ambiguity Enforcement
1. LLM outputs strict JSON conforming to `GeminiAnalysisOutput` (`executive_summary`, `decisions`, `tasks_required`, `no_tasks_reason`, `tasks[]`).
2. `grounding.resolve_owner(...)` maps missing/vague owners (`"someone"`, `"anyone"`, `"team"`, `"unknown"`, `"tbd"`, etc.) to `owner=None`, `needs_owner_input=True` (computed `owner_display="Owner: not assigned"`).
3. `grounding.resolve_deadline(...)` maps missing/vague deadlines (`"soon"`, `"later"`, `"eventually"`, `"asap"`, `"tarvata"`, `"chuddam"`, etc.) to `deadline=None`, `needs_deadline_input=True`, `deadline_confidence="none"`.
4. `grounding.verify_evidence_grounding(...)` checks:
   - Every referenced `source_segment_id` exists in the active `TranscriptRevision`.
   - Normalized `evidence_quote` is either an exact substring of the combined referenced segment text (`grounding_score=1.0`, `grounding_verified=True`) or achieves ≥ 0.75 token overlap (`grounding_verified=True`).
   - Otherwise flags `grounding_verified=False` without crashing so human reviewers see ungrounded claims immediately.
5. **Re-summarization Safety**: Calling `/summarize` or `/reanalyze` after editing a transcript creates a new `SummaryVersion`, **preserves** all `confirmed` / `todo` / `done` tasks untouched, and marks unconfirmed prior `draft` tasks as `superseded` (recording a `TaskAuditEvent`).

---

## 6. Privacy & Ephemeral Audio Lifecycle
- Audio uploads are rejected (`HTTP 400`) unless `meeting.consent_confirmed is True`.
- Uploaded bytes stream to a scoped temp directory created via `tempfile.mkdtemp(prefix="minimote_audio_")` with a 20 MB cap.
- `GeminiInlineAudioProvider` uses `types.Part.from_bytes(...)` — audio bytes never persist on Google's remote Files API.
- The `finally` block unconditionally unlinks the temp file and removes the temp directory (`shutil.rmtree(..., ignore_errors=True)`), recording `audio_deleted=True`, `audio_deleted_at`, and a `PrivacyAuditEvent(event_type="audio_deleted")`.
- `DELETE /api/v1/meetings/{id}` purges all transcript revisions, segments, participants, summaries, tasks, and task audit rows, sets `status="purged"`, and retains only a minimal non-PII `PrivacyAuditEvent(event_type="meeting_purged")` compliance record.

---

## 7. Global Shortcut Launcher & Live vs. Recorded Modes
- **Global Shortcut Trigger (`app/launcher/hotkey_daemon.py` + `scripts/install_shortcut.ps1`)**:
  - Registers a Windows global hotkey (default `Ctrl+Shift+M`) via stdlib `ctypes` Win32 `RegisterHotKey` with no extra packages or admin privileges.
  - **1st press**: Ensures FastAPI `/health` is up (auto-starting Uvicorn locally if needed), creates a consented meeting, starts in-memory WAV chunking, and streams chunks live.
  - **2nd press**: Stops capture cleanly, runs `gemini-4-hydrogen` summarization, and prints executive summary + draft tasks.
- **Live Meeting Mode**:
  - `WS /api/v1/meetings/{id}/stream` (full-duplex binary chunks + `ping`/`stop` control JSON with optional `auto_summarize`).
  - `POST /api/v1/meetings/{id}/stream/chunk` (stateless multipart chunk endpoint).
  - Every chunk is deleted in `finally` immediately after ASR + diarization, and new segments append into a new immutable `TranscriptRevision` (`source_type="live_stream"`).
- **Recorded Meeting Mode**:
  - `POST /api/v1/meetings/{id}/audio` or CLI `python -m app.launcher.cli record --file <path> --consent --summarize`.
