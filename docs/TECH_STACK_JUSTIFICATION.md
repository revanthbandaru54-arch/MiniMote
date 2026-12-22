# Tech Stack & Library Justification

Every tool and library in **MiniMote** was chosen intentionally for reliability, maintainability, privacy safety, rapid hackathon iteration, and production upgradeability.

## Summary Matrix

| Layer | Chosen Tool / Library | Rejected Alternatives | Primary Justification |
| :--- | :--- | :--- | :--- |
| Runtime & Env | **Python 3.14 + `uv`** | `pip` + `venv`, Node.js/TypeScript | Native AI/ML ecosystem alignment (Whisper/pyannote compatibility); `uv` resolves and installs environments 10× faster and manages local Python versions cleanly on Windows. |
| Web Framework | **FastAPI** | Flask, Django REST Framework | Automatic OpenAPI/Swagger (`/docs`), native async file uploads, strict type-driven request validation, clean dependency injection for workspace scoping & DB sessions. |
| ASGI Server | **Uvicorn** | Gunicorn (Windows incompatible), Hypercorn | First-class FastAPI server, fast startup, reliable reload mode on Windows 11 and Linux. |
| Schema & Validation | **Pydantic v2** | Marshmallow, dataclasses, raw dicts | Rust-backed validation, native JSON Schema generation for Gemini `response_schema`, `@computed_field` for `owner_display` (`"Owner: not assigned"`) and `needs_user_input`. |
| ORM & Persistence | **SQLAlchemy 2.0 + SQLite (WAL)** | Raw `sqlite3`, MongoDB, required PostgreSQL | Zero-config local SQLite for instant hackathon setup while enforcing strict relational integrity (`FOREIGN KEY` cascade) and offering a 1-line `DATABASE_URL` swap to PostgreSQL. |
| Primary LLM SDK | **`google-genai` (`gemini-4-hydrogen`)** | Legacy `google-generativeai`, raw REST calls | Official current SDK supporting structured `response_schema`, `ThinkingConfig` (`high` vs `low` thinking levels), and inline `Part.from_bytes` audio (zero remote retention). |
| HTTP Client | **`httpx`** | `requests`, `urllib` | Modern sync/async HTTP client used both for optional Whisper/pyannote/webhook adapters and FastAPI's built-in `TestClient`. |
| Multipart Uploads | **`python-multipart`** | Custom stream parser | Standard Starlette/FastAPI requirement for safe streaming `UploadFile` handling with bounded chunk reads. |
| Env Config | **`python-dotenv`** | `pydantic-settings` (extra dep), hardcoded configs | Lightweight `.env` loader paired with dynamic `get_settings()` so pytest `monkeypatch.setenv` works cleanly without cache staleness. |
| Structured Logging | **Python stdlib `logging` + JSONL formatter** | `structlog`, `loguru`, plain text logs | Zero extra dependency; guarantees custom `PrivacyRedactingFilter` scrubs transcript text, quotes, temp paths, and API keys before emitting to stdout or `logs/*.jsonl`. |
| Downstream Exporters | **Zero-dep stdlib (`csv`, `json`, RFC-5545 `.ics`) + `httpx` webhook** | `icalendar`, Celery, third-party Notion SDK | Keeps footprint minimal, produces clean standards-compliant `.ics`/CSV/Markdown/JSON payloads immediately, and avoids credential lock-in before frontend/integration setup. |
| Global Shortcut Trigger | **Win32 `RegisterHotKey` via stdlib `ctypes` + PowerShell `.lnk` installer** | `keyboard`, `pynput`, Electron | Zero extra dependencies, no admin rights required, does not hook arbitrary typing, clean `WM_HOTKEY` dispatch with `MOD_NOREPEAT`. |
| Live Audio Chunking | **Stdlib `wave` + `io.BytesIO` + FastAPI WebSocket / HTTP chunking** | Writing rolling `.wav` files to disk, Electron MediaRecorder | Keeps client audio strictly in memory; supports both persistent full-duplex `WS /stream` and simple `POST /stream/chunk`; optional `sounddevice` + `numpy` lazy-loaded only for live mic capture. |
| Frontend Web Console | **Vite + React 19 + TypeScript + Custom CSS Tokens + `lucide-react`** | Next.js, Tailwind/MUI/Chakra SaaS kits | Zero-bloat SPA wired directly to FastAPI OpenAPI contracts; pure CSS tokens give exact control over Nothing-inspired 1px hairlines, dot-matrix micro-textures, signal-red restraint, and crisp light/dark switching. |
| Test Framework | **`pytest`** | `unittest` | Expressive fixtures (`tmp_path`, `monkeypatch`), clean offline mocking of LLM/ASR calls, crisp failure diffs. |

---

## Detailed Rationale & Trade-Offs

### 1. Python 3.14 + `uv`
- **Why**: Python is the canonical ecosystem for ASR (`faster-whisper`), diarization (`pyannote.audio`), and Gemini SDK integrations. On this Windows machine, `uv` avoids the broken Windows Store `python.exe` stub and creates reproducible virtual environments in milliseconds.
- **Trade-off**: Some bleeding-edge C-extension ML wheels lag on Python 3.14; therefore heavy optional ML deps (`faster-whisper`, `pyannote.audio`) are isolated behind HTTP provider interfaces rather than bundled into `backend/requirements.txt`.

### 2. FastAPI + Pydantic v2
- **Why**: Because there is **no frontend yet**, OpenAPI (`/docs`) serves as the live interactive contract for reviewers and future UI developers. Pydantic v2 enforces locked JSON contracts at API boundaries and feeds `response_schema` directly to Gemini.
- **Trade-off**: Requires explicit schema maintenance when fields evolve, which pays off by eliminating runtime shape drift.

### 3. SQLAlchemy 2.0 + SQLite (WAL mode)
- **Why**: Modeling immutable transcript revisions, speaker participants, summary versions, draft/confirmed tasks, task audit trails, and privacy compliance events requires genuine relational foreign keys and cascading deletes (especially for `DELETE /api/v1/meetings/{id}` purge semantics). SQLite with `WAL` mode gives zero-config local reliability while keeping `DATABASE_URL` portable to PostgreSQL.
- **Trade-off**: SQLite allows a single writer at a time—completely sufficient for hackathon/local API workloads; swapping to PostgreSQL handles multi-node production concurrency.

### 4. `google-genai` + `gemini-4-hydrogen` (with Thinking Levels)
- **Why**: `gemini-4-hydrogen` excels at multilingual/code-mixed comprehension (Telugu + English / Tenglish) and careful reasoning under strict anti-hallucination rules. Separating thinking levels lets the system allocate deep reasoning (`high`) to extraction/grounding and low latency (`low`) to fast classification/triage.
- **Rejected**: Legacy `google-generativeai` SDK (deprecated), unguided free-text prompting (prone to hallucinated tasks/owners).
- **Trade-off**: Higher thinking levels add latency on extraction; mitigated via configurable `GEMINI_THINKING_EXTRACTION` env var and exponential-backoff retries.

### 5. Privacy-Redacted Stdlib JSONL Logging
- **Why**: Meeting transcripts are highly confidential. Standard access/debug loggers routinely dump request payloads or tracebacks containing raw transcript snippets or temp audio filenames. Our custom `PrivacyRedactingFilter` strips sensitive keys and `minimote_audio_*` paths at the logging layer before anything reaches disk (`logs/app.jsonl`, `logs/audit.jsonl`) or stdout.
- **Trade-off**: Debugging a specific hallucination requires inspecting database records or reproducing with sample fixtures rather than grepping raw logs—an intentional privacy-by-design trade-off.
