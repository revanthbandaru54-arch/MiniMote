# MiniMote — AI-Powered Meeting Summarization & Task Management System

**IGNITE 2026 — Problem Statement 10** (Full-Stack Web Application: **React 19 + TypeScript + Tailwind CSS v4 SPA** + **FastAPI** Backend powered by **Google Gemini `gemini-3.5-flash`** with automatic **`gemini-3.5-flash-lite`** failover).

Minimote provides a Warm Espresso web interface (`Landing`, `Dashboard`, `Analyze`, `Meeting Detail`, `Tasks`, `Sessions`, and the bottom-right **`Relation`** live mic pill) served directly by a workspace-scoped FastAPI backend with OpenAPI docs (`/docs`), immutable transcript revisions, deterministic quote grounding, conditional draft-task extraction, human-in-the-loop audit trails, ephemeral audio deletion, summary TTS playback, Google Calendar auto-sync, and pluggable downstream task exporters.

## System Design

```mermaid
flowchart TB
    subgraph Client["Client Surfaces"]
        SPA["React 19 SPA (Warm Espresso UI)<br/>Landing · Dashboard · Analyze · Detail · Tasks · Sessions"]
        Relation["Relation Live Mic Widget<br/>Web Speech API + MediaRecorder + Mic Level Meter"]
        TTS["Summary Speech Synthesis<br/>Browser Web Speech TTS"]
        Hotkey["Windows Hotkey Launcher<br/>Ctrl+Shift+M Win32 Daemon & CLI"]
    end

    subgraph API["FastAPI Server (Port 8000)"]
        StaticSPA["Static SPA Host (frontend/dist at /)"]
        CompatAPI["Frontend Compat API (/api/*)<br/>/health · /analyze · /transcribe · /followup"]
        CoreAPI["Workspace API (/api/v1/*)<br/>meetings · intelligence · tasks · stream · exports"]
        SecLog["security.py (Workspace & API Key)<br/>logging_config.py (PII-Redacted JSONL)"]
    end

    subgraph Services["Core Domain & AI Services"]
        Parser["transcript_parser.py<br/>JSON · AMI Text · Raw Tenglish"]
        LiveSvc["live_stream_service.py<br/>WS & HTTP Chunk Ingestion"]
        GemSvc["gemini_service.py<br/>gemini-3.5-flash -> gemini-3.5-flash-lite failover"]
        Ground["grounding.py<br/>Quote Overlap · Owner/Deadline Ambiguity Guards"]
        ExportSvc["export_service.py<br/>JSON · Markdown · CSV · iCal · Webhook"]
    end

    subgraph Storage["Persistence, Privacy & External Sync"]
        DB[("SQLite WAL / Postgres<br/>8 Normalized SQLAlchemy Tables")]
        TempAudio["Scoped Ephemeral Temp Dir<br/>Deleted in finally block"]
        GCal["Google Calendar Sync<br/>Auto-Sync Links & .ics Export"]
        OptASR["Optional Plug-in ASR/Diarizer<br/>Whisper HTTP + pyannote HTTP"]
    end

    SPA --> CompatAPI
    SPA --> CoreAPI
    SPA --> TTS
    SPA --> GCal
    Relation -->|"Live Speech + Audio Backup / Enter -> Editor"| CompatAPI
    Hotkey -->|"WS /stream & HTTP /audio"| CoreAPI
    StaticSPA -.->|"Serves built bundle"| SPA

    CompatAPI --> SecLog
    CoreAPI --> SecLog

    CompatAPI --> GemSvc
    CompatAPI --> Parser
    CompatAPI --> TempAudio

    CoreAPI --> Parser
    CoreAPI --> LiveSvc
    CoreAPI --> GemSvc
    CoreAPI --> ExportSvc

    LiveSvc --> TempAudio
    TempAudio --> GemSvc
    TempAudio -.-> OptASR

    GemSvc --> Ground
    Ground --> DB
    Parser --> DB
    ExportSvc --> GCal
```

For the meeting lifecycle state machine and the `Relation` live mic sequence diagram, see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Documentation & Engineering Justification Suite
- [Architecture Overview](docs/ARCHITECTURE.md) — Data flow, state machine, tenant scoping, grounding verifier, and privacy lifecycle.
- [Tech Stack Justification](docs/TECH_STACK_JUSTIFICATION.md) — Library-by-library rationale, rejected alternatives, and trade-offs.
- [Architecture Decision Records (ADRs)](docs/adr/) — Numbered ADRs covering LLM/thinking levels, persistence, privacy logging, and grounding/auditing.
- [Build Log](docs/BUILD_LOG.md) — Chronological implementation, installed versions, SDK checks, and verification results.

## Sample Payloads
- `samples/tenglish_meeting.json` — Mixed Telugu-English (Tenglish) meeting transcript.
- `samples/ambiguous_meeting.json` — Meeting with vague `"someone should do this soon"` and `"tarvata chuddam"` statements.
- `samples/ami_corpus_sample.txt` — Timestamped speaker-labeled AMI Meeting Corpus plain-text excerpt.

## Quickstart (PowerShell on Windows)

```powershell
# 1. Create virtual environment with uv (Python 3.14)
uv venv e:\Projects\MiniMote\backend\.venv --python 3.14

# 2. Install backend dependencies
uv pip install --python e:\Projects\MiniMote\backend\.venv\Scripts\python.exe -r e:\Projects\MiniMote\backend\requirements.txt

# 3. Copy env template and set your real GEMINI_API_KEY
Copy-Item e:\Projects\MiniMote\.env.example e:\Projects\MiniMote\.env

# 4. Run the FastAPI server (interactive OpenAPI docs at http://127.0.0.1:8000/docs)
cd e:\Projects\MiniMote\backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000

# 5. Run the full offline pytest test suite
e:\Projects\MiniMote\backend\.venv\Scripts\python.exe -m pytest e:\Projects\MiniMote\backend\tests -v
```

## Web Frontend (Warm Espresso Design System)

Built with **React 19 + TypeScript + Vite + Tailwind CSS v4** (`Plus Jakarta Sans`, `DotGothic16`, `IBM Plex Mono`, `Noto Sans Telugu`). Key views and capabilities:
- **Dashboard & Analyze**: Recent meetings overview and recorded/text meeting analysis.
- **Meeting Detail**: Segmented transcript editor, grounded summary, decisions, and **Summary Speech Synthesis** (`Listen` / `Stop`).
- **Tasks & Google Calendar**: Draft task review workflow with **Google Calendar link & auto-sync** modal and `.ics` export.
- **Sessions**: Previous recorded meetings, decisions, and searchable session memory.
- **`Relation` Live Mic Pill**: Tablet-shaped bottom-right mic widget combining Browser Web Speech API, parallel Gemini audio backup, and a live mic level meter — press **`Enter`** while recording to auto-open the updated Transcript Editor.

See [Frontend Design System](docs/FRONTEND_DESIGN_SYSTEM.md) and [ADR 0006](docs/adr/0006-nothing-industrial-frontend-architecture.md).

**One-Command Browser Launch** (serves the built React app + FastAPI backend together at **http://127.0.0.1:8000**):
```powershell
powershell -ExecutionPolicy Bypass -File e:\Projects\MiniMote\scripts\launch_minimote.ps1

# Or install a Desktop shortcut (Ctrl+Alt+M launches & opens the browser app)
powershell -ExecutionPolicy Bypass -File e:\Projects\MiniMote\scripts\install_shortcut.ps1
```

**Frontend Dev Mode (hot reload)**:
```powershell
cd e:\Projects\MiniMote\frontend
npm.cmd install        # first time only
npm.cmd run dev        # starts console at http://127.0.0.1:5173 (proxies /api to :8000)
npm.cmd run build      # strict TypeScript check + Vite production bundle (served by FastAPI at /)
```

## Live Transcription, Recorded Meetings, & Windows Global Shortcut

```powershell
cd e:\Projects\MiniMote\backend

# Optional: install live microphone capture deps (only needed for real mic recording)
uv pip install --python .\.venv\Scripts\python.exe sounddevice numpy

# 1. Start the Windows global hotkey daemon (press Ctrl+Shift+M to toggle LIVE transcription)
.\.venv\Scripts\python.exe -m app.launcher.cli daemon --hotkey ctrl+shift+m

# 2. Or create a Desktop shortcut (Ctrl+Alt+M launches the daemon)
powershell -ExecutionPolicy Bypass -File e:\Projects\MiniMote\scripts\install_shortcut.ps1

# 3. Start live transcription immediately (or simulate from a .wav file)
.\.venv\Scripts\python.exe -m app.launcher.cli live --title "Team Standup" --auto-summarize
.\.venv\Scripts\python.exe -m app.launcher.cli live --replay-wav path\to\meeting.wav --chunk-seconds 8

# 4. Transcribe & summarize a recorded meeting file (.wav, .mp3, .m4a, .webm)
.\.venv\Scripts\python.exe -m app.launcher.cli record --file path\to\recording.mp3 --consent --summarize
```

## Key API Endpoints

All `/api/v1/*` routes support `X-Workspace-Id` (tenant isolation) and `X-User-Id` (actor attribution), plus optional `X-API-Key` / `Authorization: Bearer <key>` when `API_KEY` is configured.

| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/health` | Health check and active Gemini model name |
| `POST` | `/api/v1/meetings` | Create meeting session with consent metadata |
| `GET` | `/api/v1/meetings` | List meetings scoped to current workspace |
| `GET` | `/api/v1/meetings/{id}` | Fetch meeting detail, latest transcript, summary, tasks, and privacy state |
| `POST` | `/api/v1/meetings/{id}/transcript` | Ingest JSON segments or AMI/plain-text transcript |
| `POST` | `/api/v1/meetings/{id}/audio` | Consent-gated recorded audio upload (`.wav/.mp3/.m4a/.webm`), pluggable ASR + diarization, guaranteed temp deletion |
| `POST` | `/api/v1/meetings/{id}/stream/chunk` | Live meeting HTTP chunk upload (ephemeral delete per chunk, appends segments as new revision) |
| `WS` | `/api/v1/meetings/{id}/stream` | Live meeting WebSocket stream (binary chunks -> real-time `"segments"` events + `stop`/`auto_summarize`) |
| `PUT` | `/api/v1/meetings/{id}/transcript` | Save full edited transcript as a new immutable revision |
| `PATCH` | `/api/v1/meetings/{id}/segments/{seg_id}` | Patch a single segment (creates new immutable revision) |
| `PATCH` | `/api/v1/meetings/{id}/speakers/rename` | Global speaker rename across transcript revision, participant, and active task owners |
| `GET` | `/api/v1/meetings/{id}/revisions` | Retrieve immutable transcript revision history |
| `POST` | `/api/v1/meetings/{id}/summarize` | Run `gemini-3.5-flash` (with `gemini-3.5-flash-lite` failover) analysis (executive summary, decisions, conditional grounded draft tasks) |
| `POST` | `/api/v1/meetings/{id}/reanalyze` | Re-run analysis after transcript edits (preserves confirmed tasks, supersedes old drafts) |
| `GET` | `/api/v1/meetings/{id}/tasks` | List/filter tasks (`status`, `needs_owner_input`, `needs_deadline_input`) |
| `POST` | `/api/v1/meetings/{id}/tasks` | Manually add a missed task |
| `PATCH` | `/api/v1/meetings/{id}/tasks/{task_id}` | Edit title, owner, deadline, or status |
| `POST` | `/api/v1/meetings/{id}/tasks/{task_id}/confirm` | Confirm a draft task (audit-logged) |
| `POST` | `/api/v1/meetings/{id}/tasks/{task_id}/reject` | Reject a draft/invented task (audit-logged) |
| `POST` | `/api/v1/meetings/{id}/tasks/approve-all` | Confirm all pending draft tasks in the meeting |
| `GET` | `/api/v1/meetings/{id}/tasks/{task_id}/audit` | Inspect immutable AI draft snapshot vs. current state + audit event log |
| `POST` | `/api/v1/meetings/{id}/exports/{adapter}` | Export confirmed tasks via `todo_json`, `markdown`, `csv`, `ical`, or `webhook` |
| `DELETE` | `/api/v1/meetings/{id}/recording` | Delete/purge recording metadata and mark audio deleted |
| `DELETE` | `/api/v1/meetings/{id}` | Full privacy purge of transcript, summaries, tasks, and participants |

### Frontend Compatibility Endpoints (`/api/*`)

| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Frontend health check, `geminiConfigured` flag, active & fallback model names |
| `POST` | `/api/analyze` | Analyze raw or segmented transcript into grounded summary, decisions, and draft tasks |
| `POST` | `/api/transcribe` | Consent-gated base64 audio/video transcription (`gemini-3.5-flash` -> `3.5-flash-lite`, temp file deleted in `finally`) |
| `POST` | `/api/followup` | Generate a tone-aware follow-up summary email draft from a meeting |
