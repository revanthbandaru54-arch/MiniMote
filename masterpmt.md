You are a senior backend and AI systems engineer building the backend web application for an **AI-Powered Meeting Summarization and Task Management System** (`IGNITE 2026 — Problem Statement 10`), powered by **Google's Gemini 4 Hydrogen (`gemini-4-hydrogen`)**.

### Scope & Constraints
- **Build the BACKEND WEB APPLICATION ONLY.** Do NOT build frontend UI pages, templates, or client-side styling right now. Provide a clean, well-structured backend service (API routes, schemas, service layer, background/privacy jobs, persistence, and tests) that a future frontend can consume.
- **Primary LLM:** Use `gemini-4-hydrogen` via the Gemini API (`@google/genai` or `google-genai` SDK) with structured JSON outputs and appropriate thinking levels (`medium` or `high` for extraction/grounding; `low` for fast classification/formatting where suitable).

### Core Domain & Conceptual Vision
Meetings fail when decisions are forgotten, owners/deadlines are vague or invented, code-mixed speech (especially **Telugu + English** / Tenglish) and accents are mangled, speaker identity is lost, or confidential recordings linger insecurely.

Your backend must enforce these core principles:
1. **Phased & Modular Ingestion:**
   - Support **text transcripts** first (including speaker-labeled transcripts like AMI Meeting Corpus format) as a first-class workflow.
   - Support **audio uploads** through a modular ASR + speaker diarization stage that produces a **editable draft transcript** with speaker tags and timestamps/segment IDs.
   - Allow users to **update/correct the transcript** (fixing Telugu/English code-switching, names, or speaker labels) and re-run or update downstream summarization/tasks cleanly while tracking revision history.
2. **Grounded, Draft-First Task & Summary Generation:**
   - Generate a concise, high-signal meeting summary (e.g., ~5-line executive summary plus key decisions) strictly grounded in the provided transcript.
   - Extract action items as **`draft` tasks** (never auto-finalized without user confirmation).
   - **No hallucinated tasks or guessed owners/deadlines:**
     - Every task MUST include exact **evidence grounding** (e.g., `source_segment_ids` and a verbatim `evidence_quote` from the transcript).
     - If no owner is explicitly stated or agreed upon, set `owner` to `null` / `"Owner: not assigned"` and flag `needs_owner_input: true`.
     - If no deadline is stated or clear, set `deadline` to `null` and flag `needs_deadline_input: true` (do not invent dates unless grounded in explicit meeting context, and even then mark confidence/ambiguity clearly).
   - Support a **human review/confirmation step** where users can confirm, edit owner/deadline, reject/delete invented or non-actionable items, or add missed tasks—and persist auditability between AI draft vs. confirmed task.
3. **Confidentiality, Consent & Ephemeral Audio Lifecycle:**
   - Require an explicit `consent_confirmed: true` flag before accepting/processing meeting recordings.
   - Scope data access cleanly, avoid logging raw sensitive transcript/audio contents in application logs, and implement a **privacy/retention lifecycle** that deletes raw audio files after transcription/summarization (and supports explicit meeting/recording purge endpoints).
4. **Actionable Downstream Readiness:**
   - Structure confirmed tasks cleanly so they can be exported or pushed to external to-do lists or calendar reminders via clean service/webhook adapters (stubbed/extensible without requiring frontend code).

### Required Backend Deliverables
1. **Architecture Overview:** Concise explanation of data flow, state transitions (e.g., `uploaded -> transcribed/reviewed -> summarized_draft -> tasks_confirmed -> purged`), grounding verification, and privacy lifecycle.
2. **Data Models / Database Schema:** Meetings, participants/speakers, transcript segments (with revisions), summaries, draft/confirmed tasks (with evidence links and ambiguity flags), and consent/retention audit metadata.
3. **REST API Specification & Implementation:** Clean endpoints for creating a meeting with consent, submitting text or uploading audio, editing a transcript, generating summary + draft tasks via `gemini-4-hydrogen`, confirming/updating tasks, and deleting recordings/data.
4. **Gemini 4 Hydrogen Integration Layer:** Concrete implementation using `gemini-4-hydrogen` with strict JSON schemas, system instructions preventing invented tasks/owners/deadlines, and post-generation validation that verifies evidence quotes/segments exist in the transcript.
5. **Testing & Sample Payloads:** Unit/integration tests and sample requests (including a mixed Telugu-English meeting snippet and a meeting with ambiguous `"someone should do this soon"` phrasing) demonstrating how the system behaves.



# Antigravity Master Prompt — Backend & AI Pipeline for Problem Statement 10 (No Frontend)

Build a **backend-only, API-first AI Meeting Notetaker & Conditional Task Engine** in **Python (FastAPI)** powered by the **Gemini API** (`google-genai` SDK). Do **not** build any frontend, UI, HTML/CSS templates, or client dashboard. The system must act like the backend of a physical/always-ready meeting recorder (Wispr Flow Notetaker style) with **Pixel Recorder-grade transcript structure** (speaker turns, timestamps, verbatim/code-mixed accuracy, post-edit re-analysis) and **conditional to-do extraction** (only generate tasks when actually required by the meeting, with draft confirmation, transcript quote links, and explicit missing-owner/deadline handling).

## Target Environment & Scope
- **Runtime**: Windows 11 / Ubuntu 26.04 compatible Python 3.11+ service (optimized to run cleanly on a local machine with an RTX GPU / CUDA if available, with CPU fallback).
- **Primary LLM**: Gemini API via `GEMINI_API_KEY` (use structured JSON outputs / Pydantic schemas).
- **Deliverable**: A clean modular repository under `backend/` (no `frontend/` directory). Include a `README.md`, `.env.example`, `pytest` unit/integration tests, and an OpenAPI spec (`/docs`).

## Core Functional Requirements

### 1. Consent & Session Lifecycle (Privacy-First)
- Every meeting session requires explicit `consent_confirmed: true` before audio ingestion or recording starts; reject with `400/403` otherwise.
- Store metadata and transcripts in **SQLite** (via SQLAlchemy) with an abstraction layer so it can swap to PostgreSQL.
- **Retention / Auto-delete policy**: Support `delete_audio_after_processing: true` (default). Once transcription + diarization finishes (or on `/sessions/{id}/purge-audio`), delete raw audio files from disk and mark `audio_purged: true`.

### 2. Pixel-Recorder-Style Ingestion & Transcription Pipeline
Support **both**:
- **Text transcript ingestion** (`POST /meetings/text`, e.g., AMI Meeting Corpus or code-mixed Telugu-English transcripts) for fast testing.
- **Audio ingestion** (`POST /meetings/audio` for `.wav`, `.mp3`, `.m4a`, `.webm` + optional WebSocket/chunked upload endpoint `WS /meetings/{id}/stream` for physical-recorder chunk buffering).
- **Speech-to-Text**:
  - Primary/local option: `faster-whisper` (with Telugu + English code-mixing support and word/segment timestamps) **and/or** Gemini audio multimodal fallback when configured via `STT_PROVIDER=whisper|gemini`.
- **Speaker Diarization**:
  - Pluggable diarizer interface (`PyannoteDiarizer` using `pyannote.audio` when `HF_TOKEN` is set, plus `EnergyFallbackDiarizer` / `PassthroughDiarizer` for offline/no-token runs).
  - Merge diarization turns with transcript segments into a **Pixel Recorder-style segment schema**:
    - `segment_id`, `speaker_label` (`Speaker 1`, `Speaker 2`, ...), `start_sec`, `end_sec`, `text`, `edited_text` (nullable), `confidence`.
- **Speaker Renaming & Transcript Correction**:
  - `PATCH /meetings/{id}/speakers` to map `Speaker 1` -> actual name globally across segments and task owners.
  - `PATCH /meetings/{id}/segments/{segment_id}` to let users fix accents, noise, or Telugu-English errors **before** running/re-running analysis.

### 3. Gemini API Analysis & Conditional To-Do Engine
Implement `POST /meetings/{id}/analyze` (and `POST /meetings/{id}/reanalyze` after transcript edits):
- **Summary**: Concise 5-line executive summary + key decisions list.
- **Conditional To-Do Gate (`tasks_required: bool`)**:
  - Explicitly evaluate whether actionable commitments, owners, or follow-ups actually exist.
  - If the meeting is purely informational/status/brainstorming with no real action items, return `tasks_required: false` and `tasks: []` — **never invent filler tasks**.
- **Anti-Hallucination & Grounding**:
  - Every task must include `segment_id` and `source_quote` (exact verbatim substring from the transcript segment; validate in Python and flag `grounding_verified: false` if Gemini alters it).
  - If no owner is stated, set `owner: null`, `owner_status: "not_assigned"`, and add `"Owner: not assigned"` to `needs_user_input`.
  - If no deadline is stated, set `deadline: null` and add `"Deadline: not set"` to `needs_user_input`.
- **Draft Confirmation Workflow (Notion To-Do Mode Backend)**:
  - Tasks start in `status: "draft"`.
  - Endpoints:
    - `GET /meetings/{id}/tasks` (filter by `status`, `owner_status`, `needs_input`)
    - `PATCH /tasks/{task_id}` (edit title, owner, deadline, status: `draft` | `approved` | `todo` | `done` | `rejected`)
    - `POST /meetings/{id}/tasks/approve-all`
    - `GET /meetings/{id}/tasks/export?format=markdown|csv|json` (Notion-style `- [ ]` checklist export)

### 4. Gemini API Configuration & Resilience
- Use `google-genai` client with configurable model names via env vars:
  - `GEMINI_ANALYSIS_MODEL` (default `gemini-2.5-flash`)
  - `GEMINI_AUDIO_MODEL` (default `gemini-2.5-flash`)
- Enforce strict Pydantic `response_schema` JSON output, retry with exponential backoff on rate limits/transient errors, and log token/latency metrics per call.
- Never hardcode API keys; redact sensitive transcript snippets from default info logs.

## Suggested Repository Structure
```text
backend/
├── app/
│   ├── main.py
│   ├── config.py
│   ├── db.py
│   ├── models.py
│   ├── schemas.py
│   ├── routers/
│   │   ├── meetings.py
│   │   └── tasks.py
│   └── services/
│       ├── audio_store.py
│       ├── stt.py
│       ├── diarization.py
│       ├── gemini_analyzer.py
│       └── exporters.py
├── tests/
│   ├── test_text_analysis.py
│   ├── test_conditional_todos.py
│   ├── test_edit_and_reanalyze.py
│   └── test_privacy_purge.py
├── .env.example
├── pyproject.toml
└── README.md

