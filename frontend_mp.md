You are a senior frontend engineer and product designer building the **web frontend** for an **AI-Powered Meeting Summarization and Task Management System** (`IGNITE 2026 — Problem Statement 10`), backed by a REST API powered by **Gemini 4 Hydrogen (`gemini-4-hydrogen`)**.

### Aesthetic & Design Language (Nothing-Inspired Industrial Minimalism)
Design a high-craft, utilitarian, industrial-minimalist web interface inspired by **Nothing's** hardware/software design ethos—stripped of decorative clutter, glossy gradients, and generic SaaS tropes:
- **Color Palette & Contrast:**
  - Crisp light mode default (`#F7F7F7` / `#FFFFFF` ground, `#EFEFEF` surface panels, `#111111` primary ink, `#5A5A5A` secondary muted ink) with a toggleable dark mode (`#0A0A0A` ground, `#141414` surface panels, `#F5F5F5` primary ink, `#9A9A9A` secondary ink).
  - **1px hairline borders** (`#111111` at low/medium opacity or `#262626` in dark mode) defining modular cells and instrument-like panels.
  - **Signature Nothing accent restraint:** Use Nothing's iconic **signal red (`#D71921` / `#E11D2A`)** sparingly and purposefully—for live/recording/active states, unconfirmed ambiguity warnings (`needs_owner_input`, `needs_deadline_input`), or destructive purge actions—never as wall-to-wall background washes.
- **Typography & Dot-Matrix / Technical Details:**
  - Pair a clean neo-grotesque or geometric sans for UI readability (`Inter` or `Space Grotesk`) with a **tabular monospace** (`JetBrains Mono` or `IBM Plex Mono`) for timestamps, segment IDs (`[s1]`, `[s2]`), revision counters (`REV 02`), status badges, and metadata readouts.
  - Incorporate subtle **dot-matrix / LED-style status indicators** (e.g., tiny dotted status matrices, step-progress dots, or subtle dot-grid micro-textures on headers/cards) that feel like physical hardware indicators rather than loud ornamentation.
- **Motion & Tactile Feel:**
  - Snappy, mechanical, low-latency transitions (`120ms–180ms` cubic-bezier/ease-out)—like detented switches, crisp drawer/panel snaps, and clear state transitions (`CREATED -> TRANSCRIPT_READY -> DRAFT_GENERATED -> TASKS_CONFIRMED -> PURGED`).

### Core User Workflows & Functional Requirements (Mapped to Backend)
Build a cohesive, keyboard-friendly workspace that honors the backend's **human-in-the-loop, evidence-grounded, privacy-first** model:
1. **Consent-First Meeting Setup & Ingestion:**
   - Require an explicit **Recording / Processing Consent** toggle/checkbox before enabling audio upload or transcript processing.
   - Support **two ingestion modes**:
     - **Transcript Mode:** Paste or edit speaker-labeled segments (`segment_id`, `speaker`, `timestamp`, `text`) with a language hint defaulting to Telugu + English (`en+te`)—ideal for Tenglish meetings and AMI-style transcripts.
     - **Audio Upload Mode:** Upload meeting audio (`.wav`, `.mp3`, `.m4a`, `.webm`, `.ogg`) with clear feedback on transcription/diarization and **automatic or manual raw audio purge status** (`audio_stored: false`, `audio_purged_at`).
2. **Pre-Summary Transcript Editor (Code-Mixed / Diarization Fixes):**
   - Allow users to inspect and edit speakers, timestamps, and code-mixed Telugu + English text *before* running `gemini-4-hydrogen` extraction, incrementing transcript revision cleanly.
3. **Grounded Summary & Draft Task Review Console:**
   - Display the **executive summary lines** and **key decisions** clearly.
   - Present extracted tasks as **editable drafts** (never blindly final):
     - Show **evidence grounding** (`source_segment_ids` and verbatim `evidence_quote`) and highlight whether evidence is verified against the transcript.
     - Visually flag missing or ambiguous fields with clear prompts/inputs when `needs_owner_input` or `needs_deadline_input` is `true` (e.g., `"Owner: not assigned"`, `"Deadline: unspecified"`), rather than hiding ambiguity.
     - Let the user **confirm**, **edit owner/deadline/title**, **reject/remove** unwanted or inaccurate draft tasks, or **add a missed task** (requiring title + evidence quote), then submit confirmation to the backend.
4. **Privacy, Purge & Audit Trail Inspector:**
   - Provide a **Purge Recording** action (`DELETE /meetings/{id}/recording`) and a clean **Audit & State Log** view showing timestamps and workflow state transitions without exposing raw sensitive logs unnecessarily.

### Technical & Structural Expectations
- **Clean Architecture:** Organize into modular components, API client layer (typed against the backend's Pydantic schemas), state/draft management, and theme tokens.
- **Responsive & Accessible:** High-contrast legible text, clear focus rings, keyboard shortcuts where helpful, and responsive layout across desktop and mobile viewports.
- **Deliverables:**
  1. **Design System & Visual Tokens** (colors, typography scale, dot-matrix/hairline motifs, spacing, states).
  2. **Component & Screen Architecture** (layout hierarchy and interaction flows for consent/ingestion, transcript editor, draft task verification, and privacy/audit drawer).
  3. **Production Code** (complete, well-structured frontend implementation wired to the FastAPI backend endpoints).