import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFollowUpText,
  computeDashboardMetrics,
  findBestSourceSentenceId,
  formatMeetingReport,
  formatShortNotes,
  formatTasksCsv,
  formatTranscriptFile,
  isTaskOverdue,
  normalizeAnalysisPayload,
  normalizeDeadline,
  normalizeOwner,
  parseTranscriptLines,
  renameSpeakerGlobally,
  NOT_ASSIGNED,
  NO_DEADLINE,
} from './meetingLogic';
import { createPreAnalyzedStudentDemo, STUDENT_SAMPLE_TRANSCRIPT } from '../data/samples';

test('parseTranscriptLines splits speaker-labeled and plain prose transcripts', () => {
  const labeled = parseTranscriptLines(
    '[00:12] Speaker 1: Finish the API by Friday.\n[00:25] Speaker 2: Okay I will handle tests.'
  );
  assert.equal(labeled.length, 2);
  assert.equal(labeled[0].speaker, 'Speaker 1');
  assert.equal(labeled[0].timestamp, '00:12');
  assert.equal(labeled[0].text, 'Finish the API by Friday.');

  const prose = parseTranscriptLines(STUDENT_SAMPLE_TRANSCRIPT);
  assert.ok(prose.length >= 6);
  assert.equal(prose[0].id, 's1');
});

test('normalizeOwner enforces Not Assigned fallback for vague owners', () => {
  assert.deepEqual(normalizeOwner('Rahul'), { value: 'Rahul', needsReview: false });
  assert.deepEqual(normalizeOwner('someone'), { value: NOT_ASSIGNED, needsReview: true });
  assert.deepEqual(normalizeOwner(''), { value: NOT_ASSIGNED, needsReview: true });
  assert.deepEqual(normalizeOwner('TBD'), { value: NOT_ASSIGNED, needsReview: true });
});

test('normalizeDeadline keeps relative dates marked for review and avoids guessing', () => {
  const missing = normalizeDeadline('soon', null);
  assert.equal(missing.deadline, NO_DEADLINE);
  assert.equal(missing.deadlineIso, undefined);

  const relative = normalizeDeadline('Friday', null);
  assert.equal(relative.deadline, 'Friday');
  assert.equal(relative.deadlineIso, undefined);
  assert.equal(relative.needsReview, true);

  const exact = normalizeDeadline('Dec 25, 2026', '2026-12-25');
  assert.equal(exact.deadlineIso, '2026-12-25');
  assert.equal(exact.needsReview, false);
});

test('renameSpeakerGlobally updates both transcript lines and matching task owners', () => {
  const transcript = parseTranscriptLines(
    'Speaker 1: I will build the dashboard.\nSpeaker 2: Thanks Speaker 1.'
  );
  const demo = createPreAnalyzedStudentDemo();
  const tasks = [
    { ...demo.tasks[0], owner: 'Speaker 1' },
    { ...demo.tasks[1], owner: 'Priya' },
  ];
  const renamed = renameSpeakerGlobally(transcript, tasks, 'Speaker 1', 'Revanth');
  assert.equal(renamed.transcript[0].speaker, 'Revanth');
  assert.equal(renamed.transcript[1].speaker, 'Speaker 2');
  assert.equal(renamed.tasks[0].owner, 'Revanth');
  assert.equal(renamed.tasks[1].owner, 'Priya');
});

test('normalizeAnalysisPayload rejects tasks without verbatim evidence quote', () => {
  const transcript = parseTranscriptLines(STUDENT_SAMPLE_TRANSCRIPT);
  const normalized = normalizeAnalysisPayload(
    {
      executiveSummary: 'Summary text.',
      confirmedDecisions: [
        {
          text: 'Hold next review meeting on Monday.',
          peopleInvolved: ['Team'],
          sourceQuote: 'The team decided to conduct the next review meeting on Monday.',
        },
      ],
      tasks: [
        {
          description: 'Ghost task with no quote',
          owner: 'Rahul',
          deadline: 'Friday',
          sourceQuote: '',
        },
        {
          description: 'Test the application before submission.',
          owner: 'unknown',
          deadline: '',
          sourceQuote: 'The testing responsibility has not yet been assigned.',
        },
      ],
    },
    'm1',
    transcript
  );

  assert.equal(normalized.tasks.length, 1);
  assert.equal(normalized.tasks[0].owner, NOT_ASSIGNED);
  assert.equal(normalized.tasks[0].deadline, NO_DEADLINE);
  assert.equal(normalized.tasks[0].approved, false);
  assert.equal(normalized.tasks[0].status, 'draft');
  assert.ok(normalized.tasks[0].sourceSentenceId.length > 0);
});

test('isTaskOverdue only flags tasks with valid past ISO deadlines', () => {
  const ref = new Date('2026-12-22T12:00:00');
  assert.equal(isTaskOverdue({ deadlineIso: '2026-12-20', status: 'pending' }, ref), true);
  assert.equal(isTaskOverdue({ deadlineIso: '2026-12-20', status: 'completed' }, ref), false);
  assert.equal(isTaskOverdue({ deadlineIso: '2026-12-25', status: 'pending' }, ref), false);
  assert.equal(isTaskOverdue({ deadlineIso: undefined, status: 'pending' }, ref), false);
});

test('findBestSourceSentenceId matches exact quote accurately', () => {
  const transcript = parseTranscriptLines(STUDENT_SAMPLE_TRANSCRIPT);
  const id = findBestSourceSentenceId(
    transcript,
    'Priya agreed to prepare the project presentation by Saturday.'
  );
  assert.equal(id, transcript[2].id);
});

test('computeDashboardMetrics accurately reflects actual meeting data', () => {
  const demo = createPreAnalyzedStudentDemo();
  const metrics = computeDashboardMetrics([demo]);
  assert.equal(metrics.totalMeetings, 1);
  assert.equal(metrics.totalTasks, 4);
  assert.equal(metrics.approvedTasks, 2);
  assert.equal(metrics.draftTasks, 2);
  assert.equal(metrics.pendingTasks, 1);
  assert.equal(metrics.inProgressTasks, 1);
  assert.equal(metrics.unassignedTasks, 1);
  assert.equal(metrics.confirmedDecisions, 1);
});

test('buildFollowUpText excludes unapproved draft tasks from confirmed commitments', () => {
  const demo = createPreAnalyzedStudentDemo();
  const text = buildFollowUpText(demo, 'professional');
  assert.match(text, /Complete the frontend dashboard/);
  assert.match(text, /Investigate backend integration issues/);
  // Priya's presentation task is still a draft, so it must NOT appear as confirmed
  assert.doesNotMatch(text, /Prepare the project presentation/);
});

test('formatMeetingReport and formatTasksCsv produce valid outputs', () => {
  const demo = createPreAnalyzedStudentDemo();
  const report = formatMeetingReport(demo);
  assert.match(report, /MiniMote — VERIFIED MEETING REPORT/);
  assert.match(report, /The team decided to conduct the next review meeting on Monday/);

  const csv = formatTasksCsv(demo.tasks.map((t) => ({ ...t, meetingTitle: demo.title })));
  assert.match(csv, /^Description,Owner,Deadline/);
  assert.match(csv, /"Rahul"/);
});

test('formatShortNotes and formatTranscriptFile produce clean downloadable deliverables', () => {
  const demo = createPreAnalyzedStudentDemo();
  const shortNotes = formatShortNotes({
    ...demo,
    recordingPlatform: 'zoom',
    mediaFileName: 'weekly-sync.mp4',
    audioDeleted: true,
  });
  assert.match(shortNotes, /# Student Project Development Meeting — Short Notes/);
  assert.match(shortNotes, /Zoom \(weekly-sync\.mp4\)/);
  assert.match(shortNotes, /Raw recording deleted after processing/);
  assert.match(shortNotes, /## Confirmed Decisions/);
  assert.match(shortNotes, /## Action Items \(Task Board Snapshot\)/);

  const transcriptDoc = formatTranscriptFile(demo);
  assert.match(transcriptDoc, /Student Project Development Meeting — Transcript/);
  assert.match(transcriptDoc, /Priya agreed to prepare the project presentation by Saturday/);
});
