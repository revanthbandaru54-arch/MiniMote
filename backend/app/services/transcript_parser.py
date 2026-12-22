import re

from app.schemas import TranscriptSegmentIn

_BRACKET_RANGE_RE = re.compile(
    r"^\s*\[(?P<start>\d{1,2}:\d{2}(?::\d{2})?)\s*[-–]\s*(?P<end>\d{1,2}:\d{2}(?::\d{2})?)\]\s*"
    r"(?P<speaker>[^:\n]{1,64}):\s*(?P<text>.+?)\s*$"
)
_LEADING_TS_RE = re.compile(
    r"^\s*(?P<start>\d{1,2}:\d{2}(?::\d{2})?)\s+(?P<speaker>[^:\n]{1,64}):\s*(?P<text>.+?)\s*$"
)
_PLAIN_SPEAKER_RE = re.compile(
    r"^\s*(?P<speaker>[A-Za-z0-9_.\- ]{1,64}):\s*(?P<text>.+?)\s*$"
)


def _timestamp_to_seconds(ts: str) -> float:
    parts = [int(p) for p in ts.strip().split(":")]
    if len(parts) == 3:
        return float(parts[0] * 3600 + parts[1] * 60 + parts[2])
    if len(parts) == 2:
        return float(parts[0] * 60 + parts[1])
    return float(parts[0])


def parse_ami_or_plain_text(raw_text: str) -> list[TranscriptSegmentIn]:
    """Parse AMI Meeting Corpus or plain speaker-labeled transcript text."""
    segments: list[TranscriptSegmentIn] = []
    for raw_line in raw_text.splitlines():
        line = raw_line.strip()
        if not line:
            continue

        match = _BRACKET_RANGE_RE.match(line)
        if match:
            idx = len(segments) + 1
            segments.append(
                TranscriptSegmentIn(
                    segment_id=f"seg-{idx}",
                    speaker_label=match.group("speaker").strip(),
                    start_sec=_timestamp_to_seconds(match.group("start")),
                    end_sec=_timestamp_to_seconds(match.group("end")),
                    text=match.group("text").strip(),
                )
            )
            continue

        match = _LEADING_TS_RE.match(line)
        if match:
            idx = len(segments) + 1
            segments.append(
                TranscriptSegmentIn(
                    segment_id=f"seg-{idx}",
                    speaker_label=match.group("speaker").strip(),
                    start_sec=_timestamp_to_seconds(match.group("start")),
                    text=match.group("text").strip(),
                )
            )
            continue

        match = _PLAIN_SPEAKER_RE.match(line)
        if match:
            idx = len(segments) + 1
            segments.append(
                TranscriptSegmentIn(
                    segment_id=f"seg-{idx}",
                    speaker_label=match.group("speaker").strip(),
                    text=match.group("text").strip(),
                )
            )
            continue

        # Multi-line continuation of the previous segment or fallback Speaker 1
        if segments:
            prev = segments[-1]
            segments[-1] = prev.model_copy(update={"text": f"{prev.text} {line}".strip()})
        else:
            segments.append(
                TranscriptSegmentIn(
                    segment_id="seg-1",
                    speaker_label="Speaker 1",
                    text=line,
                )
            )

    return segments
