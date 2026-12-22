# ADR 0004: Deterministic Grounding Verifier & Immutable Draft Audit Trail

- **Status**: Accepted
- **Date**: 2026-12-22

## Context
Even strong LLMs occasionally paraphrase quotes, assign tasks to `"someone"`, turn vague phrases like `"soon"` / `"tarvata chuddam"` into guessed dates, or invent filler tasks during informational meetings. Users also need confidence that correcting a transcript and re-running summarization will not overwrite tasks they already confirmed.

## Decision
1. **Conditional To-Do Gate**: Require `tasks_required: bool` and `no_tasks_reason: str | None` in Gemini's schema; informational meetings return `tasks: []`.
2. **Deterministic Post-Generation Validation (`grounding.py`)**:
   - Normalize vague/missing owners to `owner=None`, `needs_owner_input=True` (computed `owner_display="Owner: not assigned"`).
   - Normalize vague/missing deadlines to `deadline=None`, `needs_deadline_input=True`, `deadline_confidence="none"`.
   - Verify `source_segment_ids` exist in the active `TranscriptRevision` and check verbatim substring (score `1.0`) or ≥ 0.75 normalized token overlap. Flag `grounding_verified=False` without crashing when unverified.
3. **Human-in-the-Loop Audit Trail**:
   - AI tasks always start as `status="draft"` with an immutable `ai_draft_snapshot_json`.
   - Every edit, confirmation, rejection, rename propagation, or export appends a `TaskAuditEvent` with before/after snapshots and `actor_id`.
   - Re-summarizing preserves already `confirmed` / `todo` / `done` tasks untouched and marks prior unconfirmed `draft` tasks as `superseded`.

## Consequences
- Downstream exporters (`todo_json`, `markdown`, `csv`, `ical`, `webhook`) only export confirmed/todo/done tasks—never unverified AI drafts.
- Full traceability between original AI output and final human-approved action items.
