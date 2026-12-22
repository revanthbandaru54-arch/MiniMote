from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field, computed_field


# ---------------------------------------------------------------------------
# Transcript & Speaker Schemas
# ---------------------------------------------------------------------------
class TranscriptSegmentIn(BaseModel):
    segment_id: str | None = None
    speaker_label: str = Field(..., min_length=1)
    start_sec: float | None = None
    end_sec: float | None = None
    confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    text: str = Field(..., min_length=1)


class TranscriptSegmentOut(BaseModel):
    segment_id: str
    speaker_label: str
    start_sec: float | None = None
    end_sec: float | None = None
    confidence: float | None = None
    text: str


class ParticipantOut(BaseModel):
    speaker_label: str
    display_name: str
    role: str | None = None


class TranscriptRevisionOut(BaseModel):
    id: str
    version: int
    source_type: str
    edited_by: str
    edit_reason: str | None = None
    created_at: datetime
    segments: list[TranscriptSegmentOut]


# ---------------------------------------------------------------------------
# Meeting & Consent Schemas
# ---------------------------------------------------------------------------
class MeetingCreateRequest(BaseModel):
    title: str = Field(default="Untitled Meeting", min_length=1, max_length=256)
    consent_confirmed: bool = False
    delete_audio_after_processing: bool = True


class TranscriptIngestRequest(BaseModel):
    segments: list[TranscriptSegmentIn] | None = None
    raw_text: str | None = None
    source_type: Literal["text_json", "ami_text"] | None = None
    edit_reason: str | None = "Initial transcript ingestion"


class TranscriptEditRequest(BaseModel):
    segments: list[TranscriptSegmentIn] = Field(..., min_length=1)
    edit_reason: str | None = "Transcript correction"


class SegmentPatchRequest(BaseModel):
    text: str | None = None
    speaker_label: str | None = None
    edit_reason: str | None = "Segment correction"


class SpeakerRenameRequest(BaseModel):
    old_speaker: str = Field(..., min_length=1)
    new_speaker: str = Field(..., min_length=1)


class PrivacyStatusOut(BaseModel):
    consent_confirmed: bool
    consent_confirmed_at: datetime | None = None
    consent_confirmed_by: str | None = None
    delete_audio_after_processing: bool
    audio_received: bool
    audio_deleted: bool
    audio_deleted_at: datetime | None = None
    purged_at: datetime | None = None


class SummaryOut(BaseModel):
    id: str
    version: int
    transcript_revision_id: str | None = None
    executive_summary: str
    decisions: list[str]
    tasks_required: bool
    no_tasks_reason: str | None = None
    model_name: str
    thinking_level: str
    latency_ms: int | None = None
    token_usage: dict[str, Any] | None = None
    created_at: datetime


# ---------------------------------------------------------------------------
# Task & Audit Schemas
# ---------------------------------------------------------------------------
TaskStatus = Literal["draft", "confirmed", "todo", "done", "rejected", "superseded"]
TaskActionStatus = Literal["draft", "confirmed", "todo", "done", "rejected"]
DeadlineConfidence = Literal["explicit", "contextual", "none"]


class TaskOut(BaseModel):
    id: str
    meeting_id: str
    summary_version_id: str | None = None
    transcript_revision_id: str | None = None
    title: str
    owner: str | None = None
    deadline: str | None = None
    deadline_confidence: DeadlineConfidence = "none"
    needs_owner_input: bool
    needs_deadline_input: bool
    source_segment_ids: list[str]
    evidence_quote: str | None = None
    grounding_verified: bool
    grounding_score: float
    status: TaskStatus
    origin: Literal["ai_draft", "manual"]
    ai_draft_snapshot: dict[str, Any] | None = None
    confirmed_by: str | None = None
    confirmed_at: datetime | None = None
    created_at: datetime
    updated_at: datetime

    @computed_field
    @property
    def owner_display(self) -> str:
        return self.owner if self.owner else "Owner: not assigned"

    @computed_field
    @property
    def needs_user_input(self) -> list[str]:
        flags: list[str] = []
        if self.needs_owner_input:
            flags.append("Owner: not assigned")
        if self.needs_deadline_input:
            flags.append("Deadline: not set")
        return flags


class TaskCreateManualRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=512)
    owner: str | None = None
    deadline: str | None = None
    source_segment_ids: list[str] = Field(default_factory=list)
    evidence_quote: str | None = None


class TaskPatchRequest(BaseModel):
    title: str | None = None
    owner: str | None = None
    deadline: str | None = None
    status: TaskActionStatus | None = None
    clear_owner: bool = False
    clear_deadline: bool = False


class TaskAuditEventOut(BaseModel):
    id: str
    action: str
    actor_id: str
    before: dict[str, Any] | None = None
    after: dict[str, Any] | None = None
    created_at: datetime


class TaskAuditTrailOut(BaseModel):
    task_id: str
    origin: Literal["ai_draft", "manual"]
    ai_draft_snapshot: dict[str, Any] | None = None
    current_state: dict[str, Any]
    events: list[TaskAuditEventOut]


class SummarizeOptionsRequest(BaseModel):
    thinking_level: Literal["low", "medium", "high"] | None = None
    offline_demo: bool = False


class MeetingListItemOut(BaseModel):
    id: str
    workspace_id: str
    title: str
    status: str
    current_transcript_version: int
    current_summary_version: int
    consent_confirmed: bool
    audio_deleted: bool
    created_at: datetime
    updated_at: datetime


class MeetingDetailOut(BaseModel):
    id: str
    workspace_id: str
    created_by: str
    title: str
    status: str
    current_transcript_version: int
    current_summary_version: int
    privacy: PrivacyStatusOut
    participants: list[ParticipantOut]
    latest_transcript: TranscriptRevisionOut | None = None
    latest_summary: SummaryOut | None = None
    tasks: list[TaskOut]
    created_at: datetime
    updated_at: datetime


class AudioIngestResponse(BaseModel):
    meeting_id: str
    status: str
    audio_deleted: bool
    revision: TranscriptRevisionOut


class SummarizeResponse(BaseModel):
    meeting_id: str
    status: str
    summary: SummaryOut
    tasks: list[TaskOut]
    preserved_confirmed_count: int
    superseded_draft_count: int


class ExportRequest(BaseModel):
    webhook_url: str | None = None
    dry_run: bool = True
    include_done: bool = True


class ExportResultOut(BaseModel):
    meeting_id: str
    adapter: str
    exported_count: int
    dry_run: bool = False
    content_type: str
    payload: Any


class PurgeResponse(BaseModel):
    meeting_id: str
    status: str
    audio_deleted: bool
    purged_at: datetime | None = None


class PrivacyAuditEventOut(BaseModel):
    id: str
    meeting_id: str
    event_type: str
    actor_id: str
    metadata: dict[str, Any]
    created_at: datetime


# ---------------------------------------------------------------------------
# Internal Gemini response_schema Models
# ---------------------------------------------------------------------------
class ExtractedTaskSchema(BaseModel):
    title: str
    owner: str | None = None
    deadline: str | None = None
    deadline_confidence: DeadlineConfidence = "none"
    source_segment_ids: list[str]
    evidence_quote: str


class GeminiAnalysisOutput(BaseModel):
    executive_summary: str
    decisions: list[str]
    tasks_required: bool
    no_tasks_reason: str | None = None
    tasks: list[ExtractedTaskSchema]


class GeminiTriageOutput(BaseModel):
    detected_languages: list[str]
    has_code_mixing: bool
    suggested_title: str


class GeminiAudioTranscriptionOutput(BaseModel):
    segments: list[TranscriptSegmentIn]
