# ADR 0001: Gemini 4 Hydrogen (`gemini-4-hydrogen`) & Tiered Thinking Levels

- **Status**: Accepted
- **Date**: 2026-12-22

## Context
MiniMote must summarize code-mixed **Telugu + English (Tenglish)** meetings, accurately decide whether tasks actually exist (`tasks_required`), avoid inventing owners/deadlines, and verify verbatim transcript quotes—while also offering fast triage/classification endpoints.

## Decision
Use **Google's `gemini-4-hydrogen`** via the official **`google-genai`** Python SDK with strict Pydantic `response_schema` JSON outputs and tiered thinking levels:
- `GEMINI_THINKING_EXTRACTION=high` (configurable to `medium`/`low`) for executive summary, decision extraction, conditional to-do gating, and evidence quote alignment.
- `GEMINI_THINKING_FAST=low` for fast language/code-mixing classification and title suggestions.

## Alternatives Considered
- **Legacy `google-generativeai` SDK**: Rejected because it is deprecated and lacks unified `ThinkingConfig` / inline `Part.from_bytes` support.
- **Unstructured text output + regex parsing**: Rejected due to fragility on Telugu-English code-mixed text and high risk of malformed JSON or hallucinated fields.
- **Single fixed thinking level**: Rejected because deep extraction benefits from higher reasoning while triage should stay fast and inexpensive.

## Consequences
- Strong grounding discipline and lower rate of hallucinated owners/deadlines.
- Higher latency for extraction calls, handled with configurable env overrides, exponential-backoff retries, and latency/token metadata logging (without logging transcript bodies).
