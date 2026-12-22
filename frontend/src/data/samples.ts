import type { MeetingRecord, SummaryLanguage } from '../types/meeting';
import { parseTranscriptLines } from '../utils/meetingLogic';

export const STUDENT_SAMPLE_TRANSCRIPT = `Today's project meeting started with a discussion about the development progress.

Rahul said that he would complete the frontend dashboard by Friday.

Priya agreed to prepare the project presentation by Saturday.

Arjun mentioned that the backend integration was facing some issues and said he would investigate the problem.

The team decided to conduct the next review meeting on Monday.

We also discussed improving the user interface and testing the application before submission.

The testing responsibility has not yet been assigned.`;

export const TENGLISH_SAMPLE_TRANSCRIPT = `[00:00] Speaker 1: Guys, hackathon submission tomorrow evening ki ready kavali. Progress enti?

[00:14] Speaker 2: Nenu audio transcription API route integrate chesthunnanu, tonight 9 PM lopu finish chesthanu.

[00:31] Speaker 3: Mana UI design final ga monochrome dot-matrix style lo lock cheddam ani team agree ayindi.

[00:46] Speaker 1: Pitch deck slides prepare cheyadam evaru tiskuntaru?

[00:54] Speaker 2: Adi inka decide avaledu, someone should handle the 5-slide backup deck soon.

[01:08] Speaker 1: Okay, final demo rehearsal tomorrow morning 10 AM ki pettukundam.`;

export interface SamplePreset {
  id: string;
  label: string;
  title: string;
  date: string;
  team: string;
  participants: string[];
  language: SummaryLanguage;
  transcript: string;
  description: string;
}

export const SAMPLE_PRESETS: SamplePreset[] = [
  {
    id: 'student_project',
    label: 'Student Project Meeting (EN)',
    title: 'Student Project Development Meeting',
    date: '2026-12-21',
    team: 'CS Capstone Team',
    participants: ['Rahul', 'Priya', 'Arjun'],
    language: 'en',
    transcript: STUDENT_SAMPLE_TRANSCRIPT,
    description:
      'Official sample demonstrating owner extraction, relative deadlines, scheduled review event separation, and unassigned testing task.',
  },
  {
    id: 'tenglish_hackathon',
    label: 'Hackathon Sync (TE + EN)',
    title: 'Telugu-English Hackathon Sync',
    date: '2026-12-21',
    team: 'MiniMote Builders',
    participants: ['Speaker 1', 'Speaker 2', 'Speaker 3'],
    language: 'en-te',
    transcript: TENGLISH_SAMPLE_TRANSCRIPT,
    description:
      'Code-mixed Telugu-English dialogue with Speaker 1/2/3 labels for testing global speaker renaming and vague owner handling.',
  },
];

export function createPreAnalyzedStudentDemo(): MeetingRecord {
  const now = new Date().toISOString();
  const meetingId = 'demo_student_project';
  const transcript = parseTranscriptLines(STUDENT_SAMPLE_TRANSCRIPT);

  return {
    id: meetingId,
    title: 'Student Project Development Meeting',
    date: '2026-12-21',
    team: 'CS Capstone Team',
    participants: ['Rahul', 'Priya', 'Arjun'],
    language: 'en',
    sourceMode: 'paste',
    isDemo: true,
    rawTranscript: STUDENT_SAMPLE_TRANSCRIPT,
    transcript,
    executiveSummary:
      'The team reviewed project development progress and confirmed task ownership for the frontend dashboard (Rahul, due Friday), presentation (Priya, due Saturday), and backend integration investigation (Arjun, no deadline specified). The team decided to hold the next review meeting on Monday. Testing before submission was identified as required work, though no owner has been assigned yet, and UI improvements were discussed without a confirmed commitment.',
    mainTopics: [
      'Development progress update',
      'Frontend dashboard and presentation deliverables',
      'Backend integration issues',
      'Next review meeting schedule',
      'UI refinement and pre-submission testing',
    ],
    keyDiscussionPoints: [
      'Development progress was reviewed across frontend, presentation, and backend tracks.',
      'Arjun flagged active backend integration issues that require investigation.',
      'The team discussed improving the user interface (no actionable commitment or owner assigned).',
      'Pre-submission testing is needed, but responsibility has not been assigned yet.',
    ],
    decisions: [
      {
        id: `${meetingId}_d1`,
        meetingId,
        text: 'Conduct the next review meeting on Monday.',
        status: 'confirmed',
        peopleInvolved: ['Team'],
        sourceSentenceId: transcript[4]?.id || 's5',
        sourceQuote:
          'The team decided to conduct the next review meeting on Monday.',
        createdAt: now,
      },
    ],
    suggestions: [
      'Improving the user interface was raised as a discussion point, without a confirmed owner or committed action.',
    ],
    scheduledEvents: [
      {
        id: `${meetingId}_ev1`,
        title: 'Next review meeting',
        dateText: 'Monday (scheduled meeting date — not a task deadline)',
        sourceSentenceId: transcript[4]?.id || 's5',
        sourceQuote:
          'The team decided to conduct the next review meeting on Monday.',
      },
    ],
    unresolvedQuestions: [
      'Who will take responsibility for testing the application before submission?',
      'What is causing the backend integration issues reported by Arjun?',
      'Which specific UI improvements should be prioritized before submission?',
    ],
    risksAndBlockers: [
      'Backend integration issues are unresolved and lack a target deadline.',
      'Application testing has no assigned owner.',
    ],
    nextSteps: [
      'Rahul to deliver the frontend dashboard by Friday.',
      'Priya to prepare the project presentation by Saturday.',
      'Arjun to investigate backend integration issues.',
      'Team to assign a testing owner and convene for the Monday review meeting.',
    ],
    reviewItems: [
      {
        id: `${meetingId}_rev1`,
        item: 'Confirm exact calendar dates for Friday, Saturday, and Monday',
        reason:
          'Transcript uses relative weekday names without explicitly confirming which calendar week.',
        sourceQuote:
          'Rahul said that he would complete the frontend dashboard by Friday.',
      },
      {
        id: `${meetingId}_rev2`,
        item: 'Assign owner for application testing',
        reason: 'Transcript explicitly states testing responsibility is unassigned.',
        sourceQuote: 'The testing responsibility has not yet been assigned.',
      },
    ],
    tasks: [
      {
        id: `${meetingId}_t1`,
        meetingId,
        description: 'Complete the frontend dashboard.',
        owner: 'Rahul',
        deadline: 'Friday',
        deadlineIso: undefined,
        ownerNeedsReview: false,
        deadlineNeedsReview: true,
        priority: 'high',
        priorityBasis: 'Core deliverable with explicit upcoming weekday commitment',
        status: 'pending',
        approved: true,
        sourceSentenceId: transcript[1]?.id || 's2',
        sourceQuote:
          'Rahul said that he would complete the frontend dashboard by Friday.',
        needsReview: true,
        reviewReason: 'Relative weekday "Friday" needs calendar confirmation',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: `${meetingId}_t2`,
        meetingId,
        description: 'Prepare the project presentation.',
        owner: 'Priya',
        deadline: 'Saturday',
        deadlineIso: undefined,
        ownerNeedsReview: false,
        deadlineNeedsReview: true,
        priority: 'medium',
        priorityBasis: 'Explicitly committed presentation deliverable',
        status: 'draft',
        approved: false,
        sourceSentenceId: transcript[2]?.id || 's3',
        sourceQuote:
          'Priya agreed to prepare the project presentation by Saturday.',
        needsReview: true,
        reviewReason: 'Relative weekday "Saturday" needs calendar confirmation',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: `${meetingId}_t3`,
        meetingId,
        description: 'Investigate backend integration issues.',
        owner: 'Arjun',
        deadline: 'No Deadline Specified',
        deadlineIso: undefined,
        ownerNeedsReview: false,
        deadlineNeedsReview: false,
        priority: 'high',
        priorityBasis: 'Active technical blocker affecting integration',
        status: 'in_progress',
        approved: true,
        sourceSentenceId: transcript[3]?.id || 's4',
        sourceQuote:
          'Arjun mentioned that the backend integration was facing some issues and said he would investigate the problem.',
        needsReview: false,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: `${meetingId}_t4`,
        meetingId,
        description: 'Test the application before submission.',
        owner: 'Not Assigned',
        deadline: 'No Deadline Specified',
        deadlineIso: undefined,
        ownerNeedsReview: true,
        deadlineNeedsReview: false,
        priority: 'high',
        priorityBasis: 'Required pre-submission check with no assigned owner',
        status: 'draft',
        approved: false,
        sourceSentenceId: transcript[6]?.id || 's7',
        sourceQuote:
          'We also discussed improving the user interface and testing the application before submission. The testing responsibility has not yet been assigned.',
        needsReview: true,
        reviewReason: 'Owner not assigned — manual assignment required',
        createdAt: now,
        updatedAt: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}
