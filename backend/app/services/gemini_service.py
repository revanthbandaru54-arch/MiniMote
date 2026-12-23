from abc import ABC, abstractmethod
from collections.abc import Callable
from pathlib import Path
import time
from typing import Any, TypeVar

from google import genai
from google.genai import types
import httpx

from pydantic import BaseModel

from app.config import get_settings, is_gemini_configured
from app.logging_config import log_app_event
from app.schemas import (
    ExtractedTaskSchema,
    GeminiAnalysisOutput,
    GeminiTriageOutput,
    TranscriptSegmentIn,
)
from app.services import transcript_parser

T = TypeVar("T")


class SimpleAudioSegment(BaseModel):
    speaker_label: str
    text: str


class SimpleAudioTranscriptionOutput(BaseModel):
    segments: list[SimpleAudioSegment]

ANALYSIS_SYSTEM_PROMPT = """You are a senior meeting summarization and grounded task-extraction assistant.
Transcripts may be in English, Telugu, or Telugu-English (Tenglish) code-mixed speech.

Follow these strict anti-hallucination rules:
1. Write a concise ~5-line executive_summary in clear English strictly grounded in the transcript.
2. List only explicit decisions made in the meeting under decisions (return [] if none).
3. Conditional To-Do Gate: Set tasks_required=true ONLY if concrete action items, commitments, or follow-ups actually exist. If the meeting is purely informational/status/brainstorming with no actionable commitments, set tasks_required=false, provide a brief no_tasks_reason, and return tasks=[]. NEVER invent filler tasks.
4. For every extracted task:
   - title: concise English action title.
   - owner: ONLY a name/speaker explicitly assigned or committed in the transcript. If unclear or generic (e.g., "someone", "team", "anyone"), output null.
   - deadline: ONLY an explicit or clearly contextual deadline stated in the transcript. If vague (e.g., "soon", "later", "tarvata", "chuddam") or missing, output null and set deadline_confidence="none".
   - source_segment_ids: exact segment IDs from the transcript (e.g., ["seg-1"]).
   - evidence_quote: exact verbatim substring copied from the referenced segment text.
5. Return valid JSON matching the requested schema.
"""

TRIAGE_SYSTEM_PROMPT = """You are a fast meeting triage classifier.
Detect languages present (e.g., ["en"], ["en", "te"]), whether Telugu-English code-mixing exists, and suggest a concise 3-6 word English title. Do not fabricate topics not present in the transcript.
"""

TRANSCRIBE_SYSTEM_PROMPT = """You are an accurate meeting transcription and speaker-diarization assistant.
Speech may be in English, Telugu, or Telugu-English (Tenglish) code-mixed phrasing.

Rules:
1. Return sequential segments with segment_id ("seg-1", "seg-2", ...), consistent speaker_label ("Speaker 1", "Speaker 2", ...), optional start_sec/end_sec, confidence (0.0-1.0), and faithful verbatim text preserving code-mixed Telugu-English phrasing.
2. Never fabricate speech not present in the audio.
3. If no intelligible speech is present, return segments=[].
"""


def _clean_mime_type(mime_type: str) -> str:
    base = (mime_type or "audio/webm").split(";", 1)[0].strip().lower()
    return base or "audio/webm"


def get_gemini_client(api_key_override: str | None = None) -> genai.Client:
    settings = get_settings()
    override = (api_key_override or "").strip()
    if override:
        effective_key = override
    elif is_gemini_configured(settings.gemini_api_key):
        effective_key = settings.gemini_api_key
    else:
        effective_key = settings.gemini_spare_api_key
    if not is_gemini_configured(effective_key):
        raise RuntimeError(
            "GEMINI_API_KEY is not configured (still placeholder). "
            "Add your key in .env or click API CONFIG in the browser header."
        )
    return genai.Client(
        api_key=effective_key,
        http_options=types.HttpOptions(timeout=45000),
    )


def _format_safe_gemini_error(exc: Exception) -> str:
    code = getattr(exc, "code", None) or getattr(exc, "status_code", None)
    status = getattr(exc, "status", None)
    msg = str(exc)
    if code == 400 and "api key" in msg.lower():
        return "Gemini API error (400): API key not valid. Check GEMINI_API_KEY in .env or Privacy settings."
    if code in (401, 403):
        return f"Gemini API error ({code}): API key rejected or lacks permission."
    if code == 404:
        return (
            "Gemini API error (404): Model not found or unavailable for this key. "
            "Try switching GEMINI_MODEL to gemini-3.5-flash-lite in Privacy settings or .env."
        )
    if code == 429:
        return "Gemini API error (429): Rate limit / quota exceeded. Retry shortly."
    if code == 504:
        return "Gemini API error (504): Request timed out. Try gemini-3.5-flash-lite for faster response."
    if code:
        label = f" ({status})" if status else ""
        return f"Gemini API error ({code}{label}). Check API key and model name."
    return f"Gemini provider error ({type(exc).__name__})."


def _resolve_thinking_level(level: str) -> types.ThinkingLevel:
    normalized = (level or "high").strip().upper()
    mapping = {
        "MINIMAL": types.ThinkingLevel.MINIMAL,
        "LOW": types.ThinkingLevel.LOW,
        "MEDIUM": types.ThinkingLevel.MEDIUM,
        "HIGH": types.ThinkingLevel.HIGH,
        "XHIGH": types.ThinkingLevel.XHIGH,
    }
    return mapping.get(normalized, types.ThinkingLevel.HIGH)


def _build_thinking_config(level: str) -> types.ThinkingConfig:
    return types.ThinkingConfig(thinking_level=_resolve_thinking_level(level))


def _extract_token_usage(response: Any) -> dict[str, int] | None:
    usage = getattr(response, "usage_metadata", None)
    if usage is None:
        return None
    result: dict[str, int] = {}
    for field in ("prompt_token_count", "candidates_token_count", "total_token_count"):
        val = getattr(usage, field, None)
        if isinstance(val, int):
            result[field] = val
    return result or None


def _is_model_not_found(exc: Exception) -> bool:
    code = getattr(exc, "code", None) or getattr(exc, "status_code", None)
    if code == 404:
        return True
    msg = str(exc).lower()
    return "404" in msg or "not found" in msg


def _should_fallback_model(exc: Exception) -> bool:
    code = getattr(exc, "code", None) or getattr(exc, "status_code", None)
    if code in (404, 429, 503, 504):
        return True
    msg = str(exc).lower()
    return any(
        tok in msg
        for tok in (
            "404",
            "not found",
            "deadline_exceeded",
            "504",
            "503",
            "unavailable",
            "rate limit",
            "resource_exhausted",
        )
    )


def _should_fallback_api_key(exc: Exception) -> bool:
    code = getattr(exc, "code", None) or getattr(exc, "status_code", None)
    if code in (401, 403, 429, 500, 502, 503, 504):
        return True
    msg = str(exc).lower()
    if code == 400 and ("api key" in msg or "invalid" in msg):
        return True
    return any(
        tok in msg
        for tok in (
            "api key",
            "api_key",
            "quota",
            "rate limit",
            "resource_exhausted",
            "permission_denied",
            "unauthenticated",
            "unavailable",
            "deadline_exceeded",
        )
    )


def _candidate_api_keys(api_key_override: str | None) -> list[str | None]:
    override = (api_key_override or "").strip()
    if override:
        return [override]
    settings = get_settings()
    candidates: list[str | None] = []
    if is_gemini_configured(settings.gemini_api_key):
        candidates.append(None)
    if (
        is_gemini_configured(settings.gemini_spare_api_key)
        and settings.gemini_spare_api_key != settings.gemini_api_key
    ):
        candidates.append(settings.gemini_spare_api_key)
    if not candidates:
        candidates.append(None)
    return candidates


def _invoke_with_model_and_key_fallback(
    invoke_for_client: Callable[[genai.Client, str], Any],
    *,
    primary_model: str,
    fallback_model: str | None,
    api_key_override: str | None = None,
    stage: str = "generate",
) -> tuple[Any, str]:
    candidates = _candidate_api_keys(api_key_override)
    last_exc: Exception | None = None

    for idx, key_arg in enumerate(candidates):
        has_next_key = idx + 1 < len(candidates)
        client = get_gemini_client(api_key_override=key_arg)
        active_model = primary_model

        try:
            response = _with_retry(
                lambda: invoke_for_client(client, active_model), max_attempts=2
            )
            return response, active_model
        except RuntimeError:
            raise
        except Exception as exc:
            last_exc = exc
            if (
                _should_fallback_model(exc)
                and fallback_model
                and active_model != fallback_model
            ):
                log_app_event(
                    "gemini_model_fallback",
                    level=30,
                    metadata={
                        "requested_model": active_model,
                        "fallback_model": fallback_model,
                        "stage": stage,
                    },
                )
                active_model = fallback_model
                try:
                    response = _with_retry(
                        lambda: invoke_for_client(client, active_model), max_attempts=2
                    )
                    return response, active_model
                except RuntimeError:
                    raise
                except Exception as fb_exc:
                    last_exc = fb_exc

            if has_next_key and last_exc is not None and _should_fallback_api_key(last_exc):
                log_app_event(
                    "gemini_api_key_fallback",
                    level=30,
                    metadata={"stage": stage, "using_spare_key": True},
                )
                continue

            assert last_exc is not None
            raise RuntimeError(_format_safe_gemini_error(last_exc)) from last_exc

    assert last_exc is not None
    raise RuntimeError(_format_safe_gemini_error(last_exc)) from last_exc


def _is_retryable_error(exc: Exception) -> bool:
    status = getattr(exc, "code", None) or getattr(exc, "status_code", None)
    if status in (404, 504):
        return False
    if status in (429, 500, 502, 503):
        return True
    message = str(exc).lower()
    return any(tok in message for tok in ("temporarily unavailable",))


def _with_retry(fn: Callable[[], T], max_attempts: int = 3, base_delay: float = 0.5) -> T:
    last_exc: Exception | None = None
    for attempt in range(1, max_attempts + 1):
        try:
            return fn()
        except Exception as exc:
            last_exc = exc
            if attempt >= max_attempts or not _is_retryable_error(exc):
                raise
            time.sleep(base_delay * (2 ** (attempt - 1)))
    assert last_exc is not None
    raise last_exc


def _format_transcript(segments: list[TranscriptSegmentIn]) -> str:
    lines: list[str] = []
    for idx, seg in enumerate(segments, start=1):
        seg_id = seg.segment_id or f"seg-{idx}"
        ts_prefix = ""
        if seg.start_sec is not None:
            end_part = f"-{seg.end_sec:.1f}s" if seg.end_sec is not None else ""
            ts_prefix = f" ({seg.start_sec:.1f}s{end_part})"
        lines.append(f"[{seg_id}]{ts_prefix} {seg.speaker_label}: {seg.text}")
    return "\n".join(lines)


def analyze_transcript_with_gemini(
    segments: list[TranscriptSegmentIn],
    thinking_level: str | None = None,
    *,
    api_key_override: str | None = None,
    model_override: str | None = None,
) -> tuple[GeminiAnalysisOutput, dict[str, Any]]:
    """Run Gemini 4 Hydrogen structured analysis with configurable thinking level."""
    settings = get_settings()
    resolved_level = (thinking_level or settings.gemini_thinking_extraction).strip().lower()
    model_name = (model_override or "").strip() or settings.gemini_model
    prompt = "Transcript:\n" + _format_transcript(segments)

    start_time = time.perf_counter()

    def _invoke(client: genai.Client, target_model: str) -> Any:
        return client.models.generate_content(
            model=target_model,
            contents=prompt,
            config=types.GenerateContentConfig(
                system_instruction=ANALYSIS_SYSTEM_PROMPT,
                response_mime_type="application/json",
                response_schema=GeminiAnalysisOutput,
                temperature=0.1,
                thinking_config=_build_thinking_config(resolved_level),
            ),
        )

    response, active_model = _invoke_with_model_and_key_fallback(
        _invoke,
        primary_model=model_name,
        fallback_model=settings.gemini_fallback_model,
        api_key_override=api_key_override,
        stage="analyze",
    )
    latency_ms = int((time.perf_counter() - start_time) * 1000)
    token_usage = _extract_token_usage(response)

    if isinstance(response.parsed, GeminiAnalysisOutput):
        parsed = response.parsed
    else:
        parsed = GeminiAnalysisOutput.model_validate_json(response.text)

    meta = {
        "model_name": active_model,
        "thinking_level": resolved_level,
        "latency_ms": latency_ms,
        "token_usage": token_usage,
    }
    log_app_event(
        "gemini_analysis_completed",
        metadata={
            "model_name": active_model,
            "thinking_level": resolved_level,
            "latency_ms": latency_ms,
            "segment_count": len(segments),
            "tasks_required": parsed.tasks_required,
            "task_count": len(parsed.tasks),
        },
    )
    return parsed, meta


def generate_followup_with_gemini(
    prompt: str,
    *,
    api_key_override: str | None = None,
    model_override: str | None = None,
) -> str:
    """Generate a follow-up message with automatic model and spare API key failover."""
    settings = get_settings()
    model_name = (model_override or "").strip() or settings.gemini_model
    response, _ = _invoke_with_model_and_key_fallback(
        lambda client, target_model: client.models.generate_content(
            model=target_model, contents=prompt
        ),
        primary_model=model_name,
        fallback_model=settings.gemini_fallback_model,
        api_key_override=api_key_override,
        stage="followup",
    )
    return (getattr(response, "text", None) or "").strip()


def classify_transcript_fast(
    segments: list[TranscriptSegmentIn],
) -> GeminiTriageOutput:
    """Fast classification/triage using low thinking level."""
    settings = get_settings()
    prompt = "Transcript:\n" + _format_transcript(segments)

    response, _ = _invoke_with_model_and_key_fallback(
        lambda client, target_model: client.models.generate_content(
            model=target_model,
            contents=prompt,
            config=types.GenerateContentConfig(
                system_instruction=TRIAGE_SYSTEM_PROMPT,
                response_mime_type="application/json",
                response_schema=GeminiTriageOutput,
                temperature=0.0,
                thinking_config=_build_thinking_config(settings.gemini_thinking_fast),
            ),
        ),
        primary_model=settings.gemini_model,
        fallback_model=settings.gemini_fallback_model,
        stage="triage",
    )
    if isinstance(response.parsed, GeminiTriageOutput):
        return response.parsed
    return GeminiTriageOutput.model_validate_json(response.text)


# ---------------------------------------------------------------------------
# Pluggable ASR & Diarization Interfaces
# ---------------------------------------------------------------------------
def analyze_transcript_offline_demo(
    segments: list[TranscriptSegmentIn],
) -> tuple[GeminiAnalysisOutput, dict[str, Any]]:
    """Explicit offline heuristic extractor for testing UI/flows without a Gemini API key."""
    start_time = time.perf_counter()
    decisions: list[str] = []
    tasks: list[ExtractedTaskSchema] = []

    decision_markers = ("decided", "agree", "agreed", "freeze", "prioritize")
    action_markers = (
        "will ",
        "cheyyali",
        "chestanu",
        "should ",
        "need to ",
        "prepare ",
        "share ",
        "update ",
        "check ",
        "tarvata",
    )
    deadline_hints = (
        ("tomorrow 5 pm", "Tomorrow 5 PM", "explicit"),
        ("repu 5 pm", "Tomorrow 5 PM", "explicit"),
        ("friday afternoon", "Friday afternoon", "explicit"),
        ("tonight", "Tonight", "contextual"),
        ("tomorrow", "Tomorrow", "explicit"),
        ("friday", "Friday", "explicit"),
        ("monday", "Monday", "explicit"),
        ("soon", None, "none"),
        ("later", None, "none"),
        ("tarvata", None, "none"),
    )

    summary_lines: list[str] = []
    for idx, seg in enumerate(segments, start=1):
        seg_id = seg.segment_id or f"seg-{idx}"
        text = seg.text.strip()
        lower = text.lower()
        if idx <= 5:
            summary_lines.append(f"{seg.speaker_label}: {text}")

        if any(m in lower for m in decision_markers):
            decisions.append(text)

        if any(m in lower for m in action_markers):
            owner: str | None = seg.speaker_label
            if any(v in lower for v in ("someone", "anyone", "somebody", "team")):
                owner = None
            elif "revanth" in lower:
                owner = "Revanth"

            deadline: str | None = None
            deadline_conf = "none"
            for marker, label, conf in deadline_hints:
                if marker in lower:
                    deadline = label
                    deadline_conf = conf
                    break

            title = text if len(text) <= 84 else text[:81].rstrip() + "..."
            tasks.append(
                ExtractedTaskSchema(
                    title=title,
                    owner=owner,
                    deadline=deadline,
                    deadline_confidence=deadline_conf,  # type: ignore[arg-type]
                    source_segment_ids=[seg_id],
                    evidence_quote=text,
                )
            )

    exec_summary = (
        "[Offline Demo Mode — heuristic extraction without Gemini API]\n"
        + "\n".join(summary_lines[:5])
    )
    latency_ms = int((time.perf_counter() - start_time) * 1000)
    output = GeminiAnalysisOutput(
        executive_summary=exec_summary.strip(),
        decisions=decisions,
        tasks_required=bool(tasks),
        no_tasks_reason=None if tasks else "No commitment phrases detected in transcript.",
        tasks=tasks,
    )
    meta = {
        "model_name": "offline-heuristic-demo",
        "thinking_level": "offline",
        "latency_ms": latency_ms,
        "token_usage": None,
    }
    return output, meta


class ASRProvider(ABC):
    @abstractmethod
    def transcribe(
        self,
        audio_path: Path,
        mime_type: str,
        *,
        api_key_override: str | None = None,
        model_override: str | None = None,
    ) -> list[TranscriptSegmentIn]:
        raise NotImplementedError


class DiarizerProvider(ABC):
    @abstractmethod
    def apply_diarization(
        self, audio_path: Path, segments: list[TranscriptSegmentIn]
    ) -> list[TranscriptSegmentIn]:
        raise NotImplementedError


class GeminiInlineAudioProvider(ASRProvider):
    """Inline bytes transcription (zero persistence on Gemini Files API)."""

    def transcribe(
        self,
        audio_path: Path,
        mime_type: str,
        *,
        api_key_override: str | None = None,
        model_override: str | None = None,
    ) -> list[TranscriptSegmentIn]:
        settings = get_settings()
        model_name = (model_override or "").strip() or settings.gemini_audio_model
        audio_bytes = audio_path.read_bytes()
        clean_mime = _clean_mime_type(mime_type)
        audio_part = types.Part.from_bytes(data=audio_bytes, mime_type=clean_mime)

        def _invoke_audio(client: genai.Client, target_model: str) -> Any:
            return client.models.generate_content(
                model=target_model,
                contents=[
                    audio_part,
                    "Transcribe this meeting audio verbatim into speaker-diarized segments. Preserve English and Telugu-English code-mixing.",
                ],
                config=types.GenerateContentConfig(
                    system_instruction=TRANSCRIBE_SYSTEM_PROMPT,
                    response_mime_type="application/json",
                    response_schema=SimpleAudioTranscriptionOutput,
                    temperature=0.0,
                    thinking_config=_build_thinking_config(settings.gemini_thinking_fast),
                ),
            )

        response, _ = _invoke_with_model_and_key_fallback(
            _invoke_audio,
            primary_model=model_name,
            fallback_model=settings.gemini_fallback_model,
            api_key_override=api_key_override,
            stage="audio_transcribe",
        )

        parsed_segments: list[TranscriptSegmentIn] = []
        if isinstance(response.parsed, SimpleAudioTranscriptionOutput):
            for idx, seg in enumerate(response.parsed.segments, start=1):
                if seg.text.strip():
                    parsed_segments.append(
                        TranscriptSegmentIn(
                            segment_id=f"seg-{idx}",
                            speaker_label=seg.speaker_label.strip() or "Speaker 1",
                            text=seg.text.strip(),
                        )
                    )
            return parsed_segments

        raw_text = (getattr(response, "text", None) or "").strip()
        if not raw_text:
            return []
        try:
            validated = SimpleAudioTranscriptionOutput.model_validate_json(raw_text)
            return [
                TranscriptSegmentIn(
                    segment_id=f"seg-{idx}",
                    speaker_label=seg.speaker_label.strip() or "Speaker 1",
                    text=seg.text.strip(),
                )
                for idx, seg in enumerate(validated.segments, start=1)
                if seg.text.strip()
            ]
        except Exception:
            return transcript_parser.parse_ami_or_plain_text(raw_text)


class WhisperHTTPProvider(ASRProvider):
    """External Whisper / faster-whisper HTTP endpoint adapter."""

    def __init__(self, endpoint_url: str, api_key: str | None = None) -> None:
        self.endpoint_url = endpoint_url
        self.api_key = api_key

    def transcribe(
        self,
        audio_path: Path,
        mime_type: str,
        *,
        api_key_override: str | None = None,
        model_override: str | None = None,
    ) -> list[TranscriptSegmentIn]:
        headers: dict[str, str] = {}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        with audio_path.open("rb") as audio_file:
            response = httpx.post(
                self.endpoint_url,
                headers=headers,
                files={"file": (f"audio{audio_path.suffix}", audio_file, mime_type)},
                timeout=120.0,
            )
        response.raise_for_status()
        payload = response.json()
        raw_segments = payload.get("segments") or payload.get("transcript")
        if isinstance(raw_segments, list):
            result: list[TranscriptSegmentIn] = []
            for idx, item in enumerate(raw_segments, start=1):
                if not isinstance(item, dict):
                    continue
                text = str(item.get("text", "")).strip()
                if not text:
                    continue
                result.append(
                    TranscriptSegmentIn(
                        segment_id=str(item.get("segment_id") or item.get("id") or f"seg-{idx}"),
                        speaker_label=str(
                            item.get("speaker_label") or item.get("speaker") or "Speaker 1"
                        ).strip(),
                        start_sec=item.get("start_sec") or item.get("start"),
                        end_sec=item.get("end_sec") or item.get("end"),
                        confidence=item.get("confidence"),
                        text=text,
                    )
                )
            return result
        raw_text = str(payload.get("text", "")).strip()
        if raw_text:
            return [TranscriptSegmentIn(segment_id="seg-1", speaker_label="Speaker 1", text=raw_text)]
        return []


class PassthroughDiarizer(DiarizerProvider):
    """Preserves speaker tags already emitted by the ASR provider."""

    def apply_diarization(
        self, audio_path: Path, segments: list[TranscriptSegmentIn]
    ) -> list[TranscriptSegmentIn]:
        return segments


class PyannoteHTTPDiarizer(DiarizerProvider):
    """Optional external pyannote.audio diarization HTTP adapter."""

    def __init__(self, endpoint_url: str, token: str | None = None) -> None:
        self.endpoint_url = endpoint_url
        self.token = token

    def apply_diarization(
        self, audio_path: Path, segments: list[TranscriptSegmentIn]
    ) -> list[TranscriptSegmentIn]:
        headers: dict[str, str] = {}
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        with audio_path.open("rb") as audio_file:
            response = httpx.post(
                self.endpoint_url,
                headers=headers,
                files={"file": (f"audio{audio_path.suffix}", audio_file, "application/octet-stream")},
                timeout=120.0,
            )
        response.raise_for_status()
        turns = response.json().get("turns", [])
        if not turns:
            return segments

        merged: list[TranscriptSegmentIn] = []
        for seg in segments:
            if seg.start_sec is None:
                merged.append(seg)
                continue
            mid = seg.start_sec if seg.end_sec is None else (seg.start_sec + seg.end_sec) / 2
            speaker = seg.speaker_label
            for turn in turns:
                if float(turn.get("start", 0.0)) <= mid <= float(turn.get("end", 0.0)):
                    speaker = str(turn.get("speaker") or speaker)
                    break
            merged.append(seg.model_copy(update={"speaker_label": speaker}))
        return merged


def get_asr_provider() -> ASRProvider:
    settings = get_settings()
    if (settings.stt_provider == "whisper" or settings.whisper_api_url) and settings.whisper_api_url:
        return WhisperHTTPProvider(settings.whisper_api_url, settings.whisper_api_key)
    return GeminiInlineAudioProvider()


def get_diarizer_provider() -> DiarizerProvider:
    settings = get_settings()
    if settings.pyannote_api_url and (settings.pyannote_api_key or settings.hf_token):
        return PyannoteHTTPDiarizer(
            settings.pyannote_api_url, settings.pyannote_api_key or settings.hf_token
        )
    return PassthroughDiarizer()


def transcribe_and_diarize_audio(
    audio_path: Path,
    mime_type: str,
    *,
    api_key_override: str | None = None,
    model_override: str | None = None,
) -> list[TranscriptSegmentIn]:
    """Run modular ASR + diarization stage on a scoped temp audio file."""
    asr = get_asr_provider()
    diarizer = get_diarizer_provider()
    raw_segments = asr.transcribe(
        audio_path,
        mime_type,
        api_key_override=api_key_override,
        model_override=model_override,
    )
    diarized = diarizer.apply_diarization(audio_path, raw_segments)
    normalized: list[TranscriptSegmentIn] = []
    for idx, seg in enumerate(diarized, start=1):
        normalized.append(
            seg.model_copy(
                update={
                    "segment_id": (seg.segment_id or f"seg-{idx}").strip(),
                    "speaker_label": (seg.speaker_label or "Speaker 1").strip(),
                    "text": seg.text.strip(),
                }
            )
        )
    return normalized
