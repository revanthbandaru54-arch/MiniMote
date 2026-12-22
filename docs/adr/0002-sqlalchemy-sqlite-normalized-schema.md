# ADR 0002: SQLAlchemy 2.0 ORM with Normalized SQLite Schema

- **Status**: Accepted
- **Date**: 2026-12-22

## Context
The backend needs zero-config local execution during the hackathon alongside strict relational integrity for meetings, participants, immutable transcript revisions, segments, summary versions, draft/confirmed tasks, task audit events, and privacy audit logs—plus a clean upgrade path to PostgreSQL.

## Decision
Use **SQLAlchemy 2.0 ORM** over **SQLite** (`WAL` mode + `PRAGMA foreign_keys=ON`) with 8 normalized tables:
`meetings`, `participants`, `transcript_revisions`, `transcript_segments`, `summary_versions`, `tasks`, `task_audit_events`, and `privacy_audit_events`.

Notably, `privacy_audit_events` does **not** carry a cascading foreign key to `meetings` so compliance records (`consent_recorded`, `audio_deleted`, `meeting_purged`) survive full content purges without retaining any PII or transcript text.

## Alternatives Considered
- **Single JSON blob per meeting (raw `sqlite3`)**: Rejected because querying/filtering tasks across revisions, auditing individual draft vs. confirmed changes, and enforcing cascade deletes on purge become fragile.
- **Mandatory PostgreSQL**: Rejected for local hackathon developer friction; `DATABASE_URL` allows swapping to PostgreSQL without rewriting ORM models.

## Consequences
- Fast, zero-config local setup with full relational auditability and clean purge semantics.
- Dynamic per-URL engine registry isolates `pytest` `tmp_path` databases cleanly.
