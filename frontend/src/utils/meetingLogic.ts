import type {
  DashboardMetrics,
  DecisionStatus,
  FollowUpTone,
  MeetingDecision,
  MeetingRecord,
  MeetingTask,
  RawAnalysisResponse,
  TaskPriority,
  TranscriptLine,
} from '../types/meeting';

export const NOT_ASSIGNED = 'Not Assigned';
export const NO_DEADLINE = 'No Deadline Specified';
export const NEEDS_REVIEW = 'Needs Review';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SPEAKER_LINE_RE =
  /^(?:\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s*)?([A-Za-z][A-Za-z0-9\s._-]{0,28}|[\u0C00-\u0C7F]{2,20}):\s+(.+)$/;

const VAGUE_OWNERS = new Set([
  '',
  'unknown',
  'unassigned',
  'none',
  'n/a',
  'na',
  'tbd',
  'someone',
  'somebody',
  'team',
  'everyone',
  'anyone',
  'not assigned',
  'not specified',
  'unclear',
  'needs review',
]);

const VAGUE_DEADLINES = new Set([
  '',
  'unknown',
  'none',
  'n/a',
  'na',
  'tbd',
  'not set',
  'not specified',
  'no deadline',
  'no deadline specified',
  'soon',
  'later',
  'asap',
  'eventually',
  'next time',
  'unclear',
]);

export function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function normalizeOwner(raw: unknown): {
  value: string;
  needsReview: boolean;
} {
  const cleaned = cleanText(raw);
  const lower = cleaned.toLowerCase();
  if (!cleaned || VAGUE_OWNERS.has(lower)) {
    return { value: NOT_ASSIGNED, needsReview: true };
  }
  return { value: cleaned, needsReview: false };
}

export function normalizeDeadline(
  rawDeadline: unknown,
  rawIso?: unknown
): {
  deadline: string;
  deadlineIso?: string;
  needsReview: boolean;
} {
  const cleaned = cleanText(rawDeadline);
  const lower = cleaned.toLowerCase();
  const isoCandidate = cleanText(rawIso);
  const validIso =
    isoCandidate && ISO_DATE_RE.test(isoCandidate) && isValidDateStr(isoCandidate)
      ? isoCandidate
      : undefined;

  if (validIso) {
    return {
      deadline: cleaned || validIso,
      deadlineIso: validIso,
      needsReview: false,
    };
  }

  if (!cleaned || VAGUE_DEADLINES.has(lower)) {
    return {
      deadline: NO_DEADLINE,
      deadlineIso: undefined,
      needsReview: false,
    };
  }

  // Relative or ambiguous date phrasing (e.g., "Friday", "Saturday", "Next week")
  if (lower === 'needs review') {
    return {
      deadline: NEEDS_REVIEW,
      deadlineIso: undefined,
      needsReview: true,
    };
  }

  return {
    deadline: cleaned,
    deadlineIso: undefined,
    needsReview: true,
  };
}

function isValidDateStr(iso: string): boolean {
  const parsed = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return false;
  const [y, m, d] = iso.split('-').map(Number);
  return (
    parsed.getFullYear() === y &&
    parsed.getMonth() + 1 === m &&
    parsed.getDate() === d
  );
}

/**
 * Parses a raw meeting transcript into structured lines with stable IDs.
 * Supports speaker-labeled dialogue ("Rahul: ...") and plain prose paragraphs.
 */
export function parseTranscriptLines(raw: string): TranscriptLine[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  const blocks = trimmed
    .split(/\r?\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  const lines: TranscriptLine[] = [];
  let idx = 1;

  for (const block of blocks) {
    const match = block.match(SPEAKER_LINE_RE);
    if (match) {
      const [, timestamp, speaker, text] = match;
      lines.push({
        id: `s${idx++}`,
        speaker: speaker.trim(),
        text: text.trim(),
        timestamp: timestamp || undefined,
      });
    } else {
      // Split long prose paragraphs into individual sentences for precise quote linking
      const sentences = block
        .split(/(?<=[.!?।])\s+(?=[A-Z\u0C00-\u0C7F0-9"'])/)
        .map((s) => s.trim())
        .filter(Boolean);
      for (const sentence of sentences) {
        lines.push({
          id: `s${idx++}`,
          speaker: 'Transcript',
          text: sentence,
        });
      }
    }
  }

  return lines;
}

/**
 * Converts structured TranscriptLine[] back to editable raw text.
 */
export function serializeTranscriptLines(lines: TranscriptLine[]): string {
  return lines
    .map((line) => {
      const ts = line.timestamp ? `[${line.timestamp}] ` : '';
      if (!line.speaker || line.speaker === 'Transcript') {
        return `${ts}${line.text}`;
      }
      return `${ts}${line.speaker}: ${line.text}`;
    })
    .join('\n\n');
}

/**
 * Renames a speaker label globally across transcript lines AND any matching task owners.
 */
export function renameSpeakerGlobally(
  transcript: TranscriptLine[],
  tasks: MeetingTask[],
  oldName: string,
  newName: string
): { transcript: TranscriptLine[]; tasks: MeetingTask[] } {
  const target = oldName.trim().toLowerCase();
  const replacement = newName.trim();
  if (!target || !replacement) {
    return { transcript, tasks };
  }

  const nextTranscript = transcript.map((line) =>
    line.speaker.trim().toLowerCase() === target
      ? { ...line, speaker: replacement }
      : line
  );

  const nextTasks = tasks.map((task) =>
    task.owner.trim().toLowerCase() === target
      ? {
          ...task,
          owner: replacement,
          ownerNeedsReview: false,
          updatedAt: new Date().toISOString(),
        }
      : task
  );

  return { transcript: nextTranscript, tasks: nextTasks };
}

/**
 * Returns unique non-generic speaker labels present in a transcript.
 */
export function getUniqueSpeakers(transcript: TranscriptLine[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const line of transcript) {
    const label = line.speaker.trim();
    if (!label || label === 'Transcript') continue;
    const key = label.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(label);
    }
  }
  return result;
}

/**
 * Matches a verbatim quote back to the best transcript line ID.
 */
export function findBestSourceSentenceId(
  transcript: TranscriptLine[],
  quote: string,
  hintId?: string
): string {
  if (hintId && transcript.some((l) => l.id === hintId)) {
    return hintId;
  }
  const needle = quote.trim().toLowerCase().replace(/["'“”]/g, '');
  if (!needle) return '';

  // Exact substring match first
  const exact = transcript.find((line) => {
    const hay = line.text.toLowerCase().replace(/["'“”]/g, '');
    return hay.includes(needle) || needle.includes(hay);
  });
  if (exact) return exact.id;

  // Token overlap fallback
  const needleTokens = new Set(
    needle.split(/\W+/).filter((t) => t.length > 2)
  );
  if (needleTokens.size === 0) return '';

  let bestId = '';
  let bestScore = 0;
  for (const line of transcript) {
    const hayTokens = line.text
      .toLowerCase()
      .split(/\W+/)
      .filter((t) => t.length > 2);
    if (hayTokens.length === 0) continue;
    let hits = 0;
    for (const token of hayTokens) {
      if (needleTokens.has(token)) hits += 1;
    }
    const score = hits / needleTokens.size;
    if (score > bestScore && score >= 0.45) {
      bestScore = score;
      bestId = line.id;
    }
  }
  return bestId;
}

function normalizePriority(raw: unknown): TaskPriority {
  const val = cleanText(raw).toLowerCase();
  if (val === 'high' || val === 'urgent') return 'high';
  if (val === 'low') return 'low';
  return 'medium';
}

/**
 * Validates and normalizes untrusted AI analysis JSON into safe domain records.
 * Enforces anti-hallucination fallbacks ("Not Assigned", "No Deadline Specified").
 */
export function normalizeAnalysisPayload(
  raw: RawAnalysisResponse,
  meetingId: string,
  transcript: TranscriptLine[],
  nowIso: string = new Date().toISOString()
): Pick<
  MeetingRecord,
  | 'executiveSummary'
  | 'mainTopics'
  | 'keyDiscussionPoints'
  | 'decisions'
  | 'suggestions'
  | 'scheduledEvents'
  | 'unresolvedQuestions'
  | 'risksAndBlockers'
  | 'nextSteps'
  | 'reviewItems'
  | 'tasks'
> {
  const toCleanList = (arr: unknown): string[] =>
    Array.isArray(arr)
      ? arr.map((item) => cleanText(item)).filter(Boolean)
      : [];

  const decisions: MeetingDecision[] = (
    Array.isArray(raw.confirmedDecisions) ? raw.confirmedDecisions : []
  )
    .map((d, index) => {
      const text = cleanText(d?.text);
      if (!text) return null;
      const sourceQuote = cleanText(d?.sourceQuote);
      const sourceSentenceId = findBestSourceSentenceId(
        transcript,
        sourceQuote,
        cleanText(d?.sourceSentenceId)
      );
      return {
        id: `${meetingId}_d${index + 1}`,
        meetingId,
        text,
        status: 'confirmed' as DecisionStatus,
        peopleInvolved: toCleanList(d?.peopleInvolved),
        sourceSentenceId,
        sourceQuote,
        createdAt: nowIso,
      };
    })
    .filter((item): item is MeetingDecision => item !== null);

  const scheduledEvents = (
    Array.isArray(raw.scheduledEvents) ? raw.scheduledEvents : []
  )
    .map((ev, index) => {
      const title = cleanText(ev?.title);
      if (!title) return null;
      const sourceQuote = cleanText(ev?.sourceQuote);
      return {
        id: `${meetingId}_ev${index + 1}`,
        title,
        dateText: cleanText(ev?.dateText) || 'Date Not Specified',
        sourceQuote,
        sourceSentenceId: findBestSourceSentenceId(
          transcript,
          sourceQuote,
          cleanText(ev?.sourceSentenceId)
        ),
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  const tasks: MeetingTask[] = (Array.isArray(raw.tasks) ? raw.tasks : [])
    .map((t, index) => {
      const description = cleanText(t?.description);
      const sourceQuote = cleanText(t?.sourceQuote);
      // Strict anti-hallucination rule: require both a description and supporting evidence
      if (!description || !sourceQuote) return null;

      const ownerNorm = normalizeOwner(t?.owner);
      const deadlineNorm = normalizeDeadline(t?.deadline, t?.deadlineIso);
      const sourceSentenceId = findBestSourceSentenceId(
        transcript,
        sourceQuote,
        cleanText(t?.sourceSentenceId)
      );

      const ownerNeedsReview =
        ownerNorm.needsReview || Boolean(t?.ownerNeedsReview);
      const deadlineNeedsReview =
        deadlineNorm.needsReview || Boolean(t?.deadlineNeedsReview);
      const needsReview =
        Boolean(t?.needsReview) ||
        ownerNeedsReview ||
        deadlineNeedsReview ||
        !sourceSentenceId;

      const reasons: string[] = [];
      if (cleanText(t?.reviewReason)) reasons.push(cleanText(t?.reviewReason));
      if (ownerNorm.value === NOT_ASSIGNED) reasons.push('Owner not clearly stated');
      if (deadlineNorm.deadlineIso === undefined && deadlineNorm.deadline !== NO_DEADLINE) {
        reasons.push('Relative date needs calendar confirmation');
      }
      if (!sourceSentenceId) reasons.push('Quote needs manual line verification');

      return {
        id: `${meetingId}_t${index + 1}`,
        meetingId,
        description,
        owner: ownerNorm.value,
        deadline: deadlineNorm.deadline,
        deadlineIso: deadlineNorm.deadlineIso,
        ownerNeedsReview,
        deadlineNeedsReview,
        priority: normalizePriority(t?.priority),
        priorityBasis: cleanText(t?.priorityBasis),
        status: 'draft',
        approved: false,
        sourceSentenceId,
        sourceQuote,
        needsReview,
        reviewReason: reasons.length > 0 ? reasons.join(' · ') : undefined,
        createdAt: nowIso,
        updatedAt: nowIso,
      } as MeetingTask;
    })
    .filter((item): item is MeetingTask => item !== null);

  const reviewItems = (
    Array.isArray(raw.itemsRequiringReview) ? raw.itemsRequiringReview : []
  )
    .map((item, index) => {
      const label = cleanText(item?.item);
      if (!label) return null;
      return {
        id: `${meetingId}_rev${index + 1}`,
        item: label,
        reason: cleanText(item?.reason) || 'Requires human confirmation',
        sourceQuote: cleanText(item?.sourceQuote),
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  return {
    executiveSummary:
      cleanText(raw.executiveSummary) ||
      'No executive summary was returned for this transcript.',
    mainTopics: toCleanList(raw.mainTopics),
    keyDiscussionPoints: toCleanList(raw.keyDiscussionPoints),
    decisions,
    suggestions: toCleanList(raw.suggestions),
    scheduledEvents,
    unresolvedQuestions: toCleanList(raw.unresolvedQuestions),
    risksAndBlockers: toCleanList(raw.risksAndBlockers),
    nextSteps: toCleanList(raw.nextSteps),
    reviewItems,
    tasks,
  };
}

/**
 * Only marks a task overdue when it has a valid unambiguous YYYY-MM-DD deadline
 * strictly earlier than today (local date) and is not completed or rejected.
 */
export function isTaskOverdue(
  task: Pick<MeetingTask, 'deadlineIso' | 'status'>,
  referenceDate: Date = new Date()
): boolean {
  if (task.status === 'completed' || task.status === 'rejected') return false;
  if (!task.deadlineIso || !ISO_DATE_RE.test(task.deadlineIso)) return false;

  const todayStr = `${referenceDate.getFullYear()}-${String(
    referenceDate.getMonth() + 1
  ).padStart(2, '0')}-${String(referenceDate.getDate()).padStart(2, '0')}`;

  return task.deadlineIso < todayStr;
}

export function isTaskUnassigned(task: Pick<MeetingTask, 'owner'>): boolean {
  const lower = task.owner.trim().toLowerCase();
  return !lower || VAGUE_OWNERS.has(lower);
}

/**
 * Computes real-time dashboard analytics exclusively from actual stored records.
 */
export function computeDashboardMetrics(
  meetings: MeetingRecord[],
  referenceDate: Date = new Date()
): DashboardMetrics {
  const allTasks = meetings.flatMap((m) => m.tasks);
  const allDecisions = meetings.flatMap((m) => m.decisions);

  const rejectedTasks = allTasks.filter((t) => t.status === 'rejected').length;
  const draftTasks = allTasks.filter((t) => t.status === 'draft').length;
  const pendingTasks = allTasks.filter((t) => t.status === 'pending').length;
  const inProgressTasks = allTasks.filter(
    (t) => t.status === 'in_progress'
  ).length;
  const completedTasks = allTasks.filter((t) => t.status === 'completed').length;
  const approvedTasks = allTasks.filter(
    (t) => t.approved && t.status !== 'rejected'
  ).length;
  const overdueTasks = allTasks.filter((t) =>
    isTaskOverdue(t, referenceDate)
  ).length;
  const unassignedTasks = allTasks.filter(
    (t) => t.status !== 'rejected' && isTaskUnassigned(t)
  ).length;
  const needsReviewTasks = allTasks.filter(
    (t) =>
      t.status !== 'rejected' &&
      (t.status === 'draft' || t.needsReview || t.deadlineNeedsReview || t.ownerNeedsReview)
  ).length;

  const activeTotal = allTasks.length - rejectedTasks;
  const completionRate =
    approvedTasks > 0 ? Math.round((completedTasks / approvedTasks) * 100) : 0;

  return {
    totalMeetings: meetings.length,
    totalTasks: activeTotal,
    approvedTasks,
    draftTasks,
    pendingTasks,
    inProgressTasks,
    completedTasks,
    rejectedTasks,
    overdueTasks,
    unassignedTasks,
    needsReviewTasks,
    completionRate,
    totalDecisions: allDecisions.length,
    confirmedDecisions: allDecisions.filter((d) => d.status === 'confirmed')
      .length,
  };
}

/**
 * Generates a deterministic follow-up message from strictly approved meeting outcomes.
 * Unapproved draft or rejected tasks are never listed as confirmed commitments.
 */
export function buildFollowUpText(
  meeting: MeetingRecord,
  tone: FollowUpTone = 'professional'
): string {
  const approvedTasks = meeting.tasks.filter(
    (t) => t.approved && t.status !== 'rejected'
  );
  const assignedTasks = approvedTasks.filter((t) => !isTaskUnassigned(t));
  const unassignedTasks = approvedTasks.filter((t) => isTaskUnassigned(t));
  const confirmedDecisions = meeting.decisions.filter(
    (d) => d.status === 'confirmed'
  );

  const greeting =
    tone === 'friendly'
      ? 'Hi everyone,'
      : tone === 'concise'
      ? 'Team — quick recap:'
      : 'Dear Team,';

  const intro =
    tone === 'friendly'
      ? `Thanks for joining "${meeting.title}" (${meeting.date}). Here is a quick wrap-up of what we confirmed and what happens next:`
      : tone === 'concise'
      ? `Recap of "${meeting.title}" (${meeting.date}):`
      : `Thank you for participating in "${meeting.title}" held on ${meeting.date}. Below is a verified summary of confirmed outcomes and approved action items.`;

  const lines: string[] = [greeting, '', intro, ''];

  lines.push('SUMMARY');
  lines.push(meeting.executiveSummary);
  lines.push('');

  if (confirmedDecisions.length > 0) {
    lines.push('CONFIRMED DECISIONS');
    confirmedDecisions.forEach((d, i) => {
      lines.push(`${i + 1}. ${d.text}`);
    });
    lines.push('');
  }

  if (assignedTasks.length > 0) {
    lines.push('APPROVED ACTION ITEMS');
    assignedTasks.forEach((t, i) => {
      const deadlinePart =
        t.deadline === NO_DEADLINE ? 'No deadline specified' : t.deadline;
      lines.push(`${i + 1}. ${t.description} — Owner: ${t.owner} | Due: ${deadlinePart}`);
    });
    lines.push('');
  } else if (approvedTasks.length === 0) {
    lines.push('APPROVED ACTION ITEMS');
    lines.push('No tasks have been approved yet. Pending drafts are still under review.');
    lines.push('');
  }

  if (unassignedTasks.length > 0) {
    lines.push('NEEDS OWNER CLARIFICATION');
    unassignedTasks.forEach((t, i) => {
      const deadlinePart =
        t.deadline === NO_DEADLINE ? 'No deadline specified' : t.deadline;
      lines.push(`${i + 1}. ${t.description} (Owner: Not Assigned | Due: ${deadlinePart})`);
    });
    lines.push('');
  }

  if (meeting.scheduledEvents.length > 0) {
    lines.push('SCHEDULED NEXT MEETING / EVENTS');
    meeting.scheduledEvents.forEach((ev) => {
      lines.push(`- ${ev.title}: ${ev.dateText}`);
    });
    lines.push('');
  }

  const signOff =
    tone === 'friendly'
      ? 'Please reply if anything needs updating!\nBest,'
      : tone === 'concise'
      ? 'Reply with any corrections.'
      : 'Please reply if any owner, deadline, or decision requires correction.\n\nBest regards,';

  lines.push(signOff);
  return lines.join('\n').trim();
}

/**
 * Formats a clean downloadable plain-text meeting intelligence report.
 */
export function formatMeetingReport(meeting: MeetingRecord): string {
  const sections: string[] = [
    'MiniMote — VERIFIED MEETING REPORT',
    '======================================',
    `Title: ${meeting.title}`,
    `Date: ${meeting.date}`,
    meeting.team ? `Team / Project: ${meeting.team}` : '',
    meeting.participants.length > 0
      ? `Participants: ${meeting.participants.join(', ')}`
      : '',
    `Source: ${meeting.isDemo ? 'Demo Sample Data' : 'Live Meeting Analysis'}`,
    '',
    '1. EXECUTIVE SUMMARY',
    '--------------------',
    meeting.executiveSummary,
    '',
  ].filter((line, idx, arr) => {
    if (line !== '') return true;
    return arr[idx - 1] !== '';
  });

  if (meeting.mainTopics.length > 0) {
    sections.push('2. MAIN TOPICS', '--------------');
    meeting.mainTopics.forEach((t) => sections.push(`- ${t}`));
    sections.push('');
  }

  if (meeting.keyDiscussionPoints.length > 0) {
    sections.push('3. KEY DISCUSSION POINTS', '------------------------');
    meeting.keyDiscussionPoints.forEach((p) => sections.push(`- ${p}`));
    sections.push('');
  }

  sections.push('4. CONFIRMED DECISIONS', '----------------------');
  if (meeting.decisions.length > 0) {
    meeting.decisions.forEach((d, i) => {
      sections.push(`${i + 1}. [${d.status.toUpperCase()}] ${d.text}`);
      if (d.sourceQuote) sections.push(`   Evidence: "${d.sourceQuote}"`);
    });
  } else {
    sections.push('No confirmed decisions recorded.');
  }
  sections.push('');

  if (meeting.suggestions.length > 0) {
    sections.push('5. SUGGESTIONS & PROPOSALS (NOT CONFIRMED)', '------------------------------------------');
    meeting.suggestions.forEach((s) => sections.push(`- ${s}`));
    sections.push('');
  }

  if (meeting.scheduledEvents.length > 0) {
    sections.push('6. SCHEDULED EVENTS', '-------------------');
    meeting.scheduledEvents.forEach((ev) => {
      sections.push(`- ${ev.title} (${ev.dateText})`);
      if (ev.sourceQuote) sections.push(`  Evidence: "${ev.sourceQuote}"`);
    });
    sections.push('');
  }

  sections.push('7. ACTION ITEMS & EVIDENCE', '--------------------------');
  const nonRejected = meeting.tasks.filter((t) => t.status !== 'rejected');
  if (nonRejected.length > 0) {
    nonRejected.forEach((t, i) => {
      const approval = t.approved ? 'APPROVED' : 'DRAFT / NEEDS REVIEW';
      sections.push(
        `${i + 1}. ${t.description} [${approval} | ${t.status.toUpperCase()}]`
      );
      sections.push(
        `   Owner: ${t.owner} | Deadline: ${t.deadline} | Priority: ${t.priority.toUpperCase()}`
      );
      sections.push(`   Evidence: "${t.sourceQuote}"`);
    });
  } else {
    sections.push('No active tasks extracted.');
  }
  sections.push('');

  if (meeting.unresolvedQuestions.length > 0) {
    sections.push('8. UNRESOLVED QUESTIONS', '-----------------------');
    meeting.unresolvedQuestions.forEach((q) => sections.push(`- ${q}`));
    sections.push('');
  }

  if (meeting.risksAndBlockers.length > 0) {
    sections.push('9. RISKS & BLOCKERS', '-------------------');
    meeting.risksAndBlockers.forEach((r) => sections.push(`- ${r}`));
    sections.push('');
  }

  if (meeting.nextSteps.length > 0) {
    sections.push('10. NEXT STEPS', '--------------');
    meeting.nextSteps.forEach((n) => sections.push(`- ${n}`));
    sections.push('');
  }

  sections.push('ORIGINAL TRANSCRIPT', '-------------------', meeting.rawTranscript);
  return sections.join('\n');
}

/**
 * Generates a concise, scannable Markdown short-notes file from an analyzed meeting.
 */
export function formatShortNotes(meeting: MeetingRecord): string {
  const platformLabelMap: Record<string, string> = {
    zoom: 'Zoom',
    google_meet: 'Google Meet',
    teams: 'Microsoft Teams',
    browser_mic: 'Live Mic Recording',
    other: 'Uploaded Recording',
  };
  const sourceLabel = meeting.recordingPlatform
    ? platformLabelMap[meeting.recordingPlatform] || 'Recording'
    : meeting.sourceMode === 'audio'
    ? 'Recording'
    : 'Transcript';

  const lines: string[] = [
    `# ${meeting.title} — Short Notes`,
    '',
    `- **Date:** ${meeting.date}`,
    `- **Source:** ${sourceLabel}${meeting.mediaFileName ? ` (${meeting.mediaFileName})` : ''}`,
    meeting.team ? `- **Team:** ${meeting.team}` : '',
    meeting.participants.length > 0
      ? `- **Participants:** ${meeting.participants.join(', ')}`
      : '',
    meeting.audioDeleted ? `- **Privacy:** Raw recording deleted after processing` : '',
    '',
    '## Quick Summary',
    meeting.executiveSummary,
    '',
  ].filter((line, idx, arr) => line !== '' || arr[idx - 1] !== '');

  if (meeting.keyDiscussionPoints.length > 0) {
    lines.push('## Key Highlights');
    meeting.keyDiscussionPoints.forEach((p) => lines.push(`- ${p}`));
    lines.push('');
  }

  lines.push('## Confirmed Decisions');
  if (meeting.decisions.length > 0) {
    meeting.decisions.forEach((d) => lines.push(`- ${d.text}`));
  } else {
    lines.push('- No confirmed decisions recorded.');
  }
  lines.push('');

  if (meeting.suggestions.length > 0) {
    lines.push('## Suggestions & Proposals (Not Confirmed)');
    meeting.suggestions.forEach((s) => lines.push(`- ${s}`));
    lines.push('');
  }

  if (meeting.scheduledEvents.length > 0) {
    lines.push('## Scheduled Events');
    meeting.scheduledEvents.forEach((ev) => lines.push(`- **${ev.title}:** ${ev.dateText}`));
    lines.push('');
  }

  lines.push('## Action Items (Task Board Snapshot)');
  const active = meeting.tasks.filter((t) => t.status !== 'rejected');
  if (active.length > 0) {
    active.forEach((t) => {
      const check = t.status === 'completed' ? 'x' : ' ';
      const state = t.approved ? t.status.replace('_', ' ').toUpperCase() : 'DRAFT / NEEDS REVIEW';
      lines.push(
        `- [${check}] **${t.description}** — Owner: ${t.owner} | Due: ${t.deadline} | *${state}*`
      );
      if (t.sourceQuote) {
        lines.push(`  > "${t.sourceQuote}"`);
      }
    });
  } else {
    lines.push('- No action items extracted.');
  }
  lines.push('');

  if (meeting.unresolvedQuestions.length > 0) {
    lines.push('## Open Questions');
    meeting.unresolvedQuestions.forEach((q) => lines.push(`- ${q}`));
    lines.push('');
  }

  return lines.join('\n').trim() + '\n';
}

/**
 * Generates a clean downloadable speaker-labeled transcript text file.
 */
export function formatTranscriptFile(meeting: MeetingRecord): string {
  const header = [
    `${meeting.title} — Transcript`,
    `Date: ${meeting.date}`,
    meeting.participants.length > 0
      ? `Participants: ${meeting.participants.join(', ')}`
      : '',
    '----------------------------------------',
    '',
  ].filter(Boolean);

  const body =
    meeting.transcript.length > 0
      ? meeting.transcript.map((l) => {
          const ts = l.timestamp ? `[${l.timestamp}] ` : '';
          return l.speaker && l.speaker !== 'Transcript'
            ? `${ts}${l.speaker}: ${l.text}`
            : `${ts}${l.text}`;
        })
      : [meeting.rawTranscript];

  return [...header, ...body].join('\n\n') + '\n';
}

/**
 * Exports tasks as a Notion-ready Markdown checklist.
 */
export function formatTasksMarkdown(
  tasks: Array<MeetingTask & { meetingTitle?: string }>
): string {
  const lines = ['# MiniMote — Action Items Checklist', ''];
  for (const t of tasks) {
    const check = t.status === 'completed' ? 'x' : ' ';
    const owner = t.owner === NOT_ASSIGNED ? '**Not Assigned**' : t.owner;
    const due = t.deadline === NO_DEADLINE ? 'No Deadline Specified' : t.deadline;
    const meetingSuffix = t.meetingTitle ? ` · ${t.meetingTitle}` : '';
    lines.push(`- [${check}] ${t.description} — Owner: ${owner} | Due: ${due}${meetingSuffix}`);
    if (t.sourceQuote) {
      lines.push(`  > "${t.sourceQuote}"`);
    }
  }
  return lines.join('\n');
}

/**
 * Exports tasks safely as CSV with quote escaping.
 */
export function formatTasksCsv(
  tasks: Array<MeetingTask & { meetingTitle?: string }>
): string {
  const esc = (val: string) => `"${val.replace(/"/g, '""')}"`;
  const header = [
    'Description',
    'Owner',
    'Deadline',
    'Priority',
    'Status',
    'Approved',
    'Meeting',
    'Source Quote',
  ].join(',');
  const rows = tasks.map((t) =>
    [
      esc(t.description),
      esc(t.owner),
      esc(t.deadline),
      esc(t.priority),
      esc(t.status),
      esc(t.approved ? 'Yes' : 'No'),
      esc(t.meetingTitle || ''),
      esc(t.sourceQuote),
    ].join(',')
  );
  return [header, ...rows].join('\n');
}
