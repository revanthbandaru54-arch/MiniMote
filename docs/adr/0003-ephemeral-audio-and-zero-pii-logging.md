# ADR 0003: Ephemeral Audio Processing & Zero-PII Structured Logging

- **Status**: Accepted
- **Date**: 2026-12-22

## Context
Meeting recordings contain sensitive discussions and personal voices. Retaining raw audio files on disk, uploading them to long-lived remote file stores, or dumping transcript excerpts into application logs creates severe confidentiality risks.

## Decision
1. Enforce explicit `consent_confirmed: true` on the meeting before accepting any audio upload (`HTTP 400` otherwise).
2. Store uploaded audio exclusively in a per-request scoped temporary directory (`tempfile.mkdtemp(prefix="minimote_audio_")`) with a 20 MB cap.
3. Default ASR provider (`GeminiInlineAudioProvider`) sends bytes inline via `types.Part.from_bytes` so zero audio persists in Google's remote Files API.
4. Unconditionally unlink the temp file and remove the temp directory inside a `finally` block (whether transcription succeeds or fails), setting `audio_deleted=True` and recording a `PrivacyAuditEvent`.
5. Implement a custom `PrivacyRedactingFilter` + JSONL formatter writing to `logs/app.jsonl` and `logs/audit.jsonl` that strips transcript text, quotes, API keys, authorization headers, and `minimote_audio_*` paths.

## Alternatives Considered
- **Gemini Files API upload**: Rejected because remote files linger until manually deleted or expired.
- **Plain-text request logging**: Rejected because accidental exception formatting or debug logs could leak raw meeting text.

## Consequences
- Verifiable zero-retention audio pipeline and PII-safe observability logs.
- Optional Whisper/pyannote HTTP adapters can still plug into the exact same scoped temp-file lifecycle without weakening cleanup guarantees.
