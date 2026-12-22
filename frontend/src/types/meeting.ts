export type SummaryLanguage = 'en' | 'te' | 'en-te';

export type TaskPriority = 'high' | 'medium' | 'low';

export type TaskStatus =
  | 'draft'
  | 'pending'
  | 'in_progress'
  | 'completed'
  | 'rejected';

export type DecisionStatus =
  | 'confirmed'
  | 'proposed'
  | 'revisited'
  | 'superseded';

export type FollowUpTone = 'professional' | 'concise' | 'friendly';

export type AppView =
  | 'landing'
  | 'dashboard'
  | 'analyze'
  | 'meeting'
  | 'tasks'
  | 'memory';

export interface TranscriptLine {
  id: string;
  speaker: string;
  text: string;
  timestamp?: string;
}

export interface MeetingTask {
  id: string;
  meetingId: string;
  description: string;
  owner: string; // "Not Assigned" when unclear
  deadline: string; // "No Deadline Specified" when missing
  deadlineIso?: string; // Valid YYYY-MM-DD only when unambiguous
  deadlineNeedsReview: boolean;
  ownerNeedsReview: boolean;
  priority: TaskPriority;
  priorityBasis: string;
  status: TaskStatus;
  approved: boolean;
  sourceSentenceId: string;
  sourceQuote: string;
  needsReview: boolean;
  reviewReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MeetingDecision {
  id: string;
  meetingId: string;
  text: string;
  status: DecisionStatus;
  peopleInvolved: string[];
  sourceSentenceId: string;
  sourceQuote: string;
  createdAt: string;
}

export interface ScheduledEvent {
  id: string;
  title: string;
  dateText: string;
  sourceQuote: string;
  sourceSentenceId: string;
}

export interface ReviewItem {
  id: string;
  item: string;
  reason: string;
  sourceQuote: string;
}

export type RecordingPlatform =
  | 'zoom'
  | 'google_meet'
  | 'teams'
  | 'browser_mic'
  | 'other';

export interface MeetingRecord {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  team?: string;
  participants: string[];
  language: SummaryLanguage;
  sourceMode: 'paste' | 'file' | 'audio';
  recordingPlatform?: RecordingPlatform;
  mediaFileName?: string;
  mediaKind?: 'audio' | 'video';
  audioDeleted?: boolean;
  isDemo: boolean;
  rawTranscript: string;
  transcript: TranscriptLine[];
  executiveSummary: string;
  mainTopics: string[];
  keyDiscussionPoints: string[];
  decisions: MeetingDecision[];
  suggestions: string[];
  scheduledEvents: ScheduledEvent[];
  unresolvedQuestions: string[];
  risksAndBlockers: string[];
  nextSteps: string[];
  reviewItems: ReviewItem[];
  tasks: MeetingTask[];
  followUpMessage?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RawAnalysisResponse {
  executiveSummary?: string;
  mainTopics?: string[];
  keyDiscussionPoints?: string[];
  confirmedDecisions?: Array<{
    text?: string;
    peopleInvolved?: string[];
    sourceSentenceId?: string;
    sourceQuote?: string;
  }>;
  suggestions?: string[];
  scheduledEvents?: Array<{
    title?: string;
    dateText?: string;
    sourceSentenceId?: string;
    sourceQuote?: string;
  }>;
  tasks?: Array<{
    description?: string;
    owner?: string;
    deadline?: string;
    deadlineIso?: string | null;
    ownerNeedsReview?: boolean;
    deadlineNeedsReview?: boolean;
    priority?: string;
    priorityBasis?: string;
    sourceSentenceId?: string;
    sourceQuote?: string;
    needsReview?: boolean;
    reviewReason?: string;
  }>;
  unresolvedQuestions?: string[];
  risksAndBlockers?: string[];
  nextSteps?: string[];
  itemsRequiringReview?: Array<{
    item?: string;
    reason?: string;
    sourceQuote?: string;
  }>;
}

export interface DashboardMetrics {
  totalMeetings: number;
  totalTasks: number;
  approvedTasks: number;
  draftTasks: number;
  pendingTasks: number;
  inProgressTasks: number;
  completedTasks: number;
  rejectedTasks: number;
  overdueTasks: number;
  unassignedTasks: number;
  needsReviewTasks: number;
  completionRate: number;
  totalDecisions: number;
  confirmedDecisions: number;
}
