/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import type {
  AppView,
  DecisionStatus,
  MeetingRecord,
  MeetingTask,
  SummaryLanguage,
} from './types/meeting';
import {
  clearAllMeetingsStorage,
  loadMeetings,
  resetToDemoMeetings,
  saveMeetings,
} from './utils/storage';
import {
  loadGoogleCalendarConfig,
  saveGoogleCalendarConfig,
  syncTasksToGoogleCalendar,
  type GoogleCalendarConfig,
} from './utils/googleCalendar';
import { createPreAnalyzedStudentDemo } from './data/samples';
import { TopNav } from './components/TopNav';
import { LandingView } from './components/LandingView';
import { DashboardView } from './components/DashboardView';
import { AnalyzeView } from './components/AnalyzeView';
import { MeetingDetailView } from './components/MeetingDetailView';
import { TasksView } from './components/TasksView';
import { DecisionMemoryView } from './components/DecisionMemoryView';
import { PrivacyModal } from './components/PrivacyModal';
import { GoogleCalendarModal } from './components/GoogleCalendarModal';
import { RelationMicWidget } from './components/RelationMicWidget';
import { ScrollToTopButton } from './components/ScrollToTopButton';
import { useScrollState } from './hooks/useScrollEffects';

export default function App() {
  const scrollState = useScrollState();
  const [meetings, setMeetings] = useState<MeetingRecord[]>(() => loadMeetings());
  const [view, setView] = useState<AppView>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('autostart') === '1' ? 'dashboard' : 'landing';
  });
  const [selectedMeetingId, setSelectedMeetingId] = useState<string>('');
  const [highlightSentenceId, setHighlightSentenceId] = useState<string | undefined>();
  const [preferredLanguage, setPreferredLanguage] = useState<SummaryLanguage>('en');
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [geminiConfigured, setGeminiConfigured] = useState<boolean | null>(null);

  // Incoming live transcript from bottom-right "Relation" mic button
  const [incomingLiveTranscript, setIncomingLiveTranscript] = useState<{
    id: number;
    text: string;
  } | null>(null);

  // Google Calendar link & auto-sync state
  const [calendarConfig, setCalendarConfig] = useState<GoogleCalendarConfig>(() =>
    loadGoogleCalendarConfig()
  );
  const [calendarModalOpen, setCalendarModalOpen] = useState(false);
  const [calendarScopeTitle, setCalendarScopeTitle] = useState('MiniMote Tasks');

  useEffect(() => {
    saveMeetings(meetings);
  }, [meetings]);

  useEffect(() => {
    let active = true;
    fetch('/api/health')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { geminiConfigured?: boolean } | null) => {
        if (active && data) {
          setGeminiConfigured(Boolean(data.geminiConfigured));
        }
      })
      .catch(() => {
        if (active) setGeminiConfigured(null);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        setView('analyze');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(''), 3400);
    return () => window.clearTimeout(id);
  }, [toast]);

  const showToast = (message: string) => setToast(message);

  const handleNavigate = (nextView: AppView) => {
    setView(nextView);
    if (nextView !== 'meeting') {
      setHighlightSentenceId(undefined);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectMeeting = (meetingId: string, sentenceId?: string) => {
    setSelectedMeetingId(meetingId);
    setHighlightSentenceId(sentenceId);
    setView('meeting');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenSampleDemo = () => {
    const existing = meetings.find((m) => m.id === 'demo_student_project');
    if (existing) {
      handleSelectMeeting(existing.id);
      return;
    }
    const demo = createPreAnalyzedStudentDemo();
    setMeetings((prev) => [demo, ...prev]);
    showToast('Loaded pre-analyzed Student Project Development Meeting (demo data).');
    handleSelectMeeting(demo.id);
  };

  const handleMeetingCreated = (meeting: MeetingRecord) => {
    setMeetings((prev) => [meeting, ...prev]);
    showToast(`Analyzed "${meeting.title}". Review draft tasks before approving.`);
    handleSelectMeeting(meeting.id);
  };

  const handleUpdateMeeting = (updated: MeetingRecord) => {
    setMeetings((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
  };

  const handleDeleteMeeting = (meetingId: string) => {
    setMeetings((prev) => prev.filter((m) => m.id !== meetingId));
    setSelectedMeetingId('');
    setView('dashboard');
    showToast('Meeting deleted from local storage.');
  };

  const handleSaveCalendarConfig = (next: GoogleCalendarConfig) => {
    setCalendarConfig(next);
    saveGoogleCalendarConfig(next);
    showToast(
      next.linked
        ? `Google Calendar linked (${next.email}).`
        : 'Google Calendar unlinked.'
    );
  };

  const allActiveTasks = meetings.flatMap((m) =>
    m.tasks.filter((t) => t.status !== 'rejected')
  );

  const handleSyncCalendar = async (
    tasksToSync: MeetingTask[],
    meetingTitle: string,
    overrideConfig?: GoogleCalendarConfig
  ) => {
    const cfg = overrideConfig || calendarConfig;
    const result = await syncTasksToGoogleCalendar(tasksToSync, meetingTitle, cfg);
    setCalendarConfig(result.updatedConfig);
    if (result.errors.length > 0) {
      showToast(`Calendar sync: ${result.syncedCount} pushed, ${result.errors.length} failed.`);
    } else if (result.mode === 'api') {
      showToast(`Auto-synced ${result.syncedCount} task(s) to Google Calendar API.`);
    } else {
      showToast(`Marked ${result.syncedCount} task(s) ready for Google Calendar (.ics / Quick Link).`);
    }
  };

  const handleUpdateTask = (
    meetingId: string,
    taskId: string,
    patch: Partial<MeetingTask>
  ) => {
    const nowIso = new Date().toISOString();
    let updatedTaskForCal: MeetingTask | null = null;
    let meetingTitleForCal = 'MiniMote Tasks';

    setMeetings((prev) =>
      prev.map((m) => {
        if (m.id !== meetingId) return m;
        meetingTitleForCal = m.title;
        return {
          ...m,
          tasks: m.tasks.map((t) => {
            if (t.id !== taskId) return t;
            const nextTask = { ...t, ...patch, updatedAt: nowIso };
            updatedTaskForCal = nextTask;
            return nextTask;
          }),
          updatedAt: nowIso,
        };
      })
    );

    if (
      calendarConfig.linked &&
      calendarConfig.autoSync &&
      updatedTaskForCal &&
      (patch.approved || patch.deadline !== undefined || patch.status !== undefined)
    ) {
      void handleSyncCalendar([updatedTaskForCal], meetingTitleForCal);
    }
  };

  const handleUpdateDecisionStatus = (
    meetingId: string,
    decisionId: string,
    status: DecisionStatus
  ) => {
    const nowIso = new Date().toISOString();
    setMeetings((prev) =>
      prev.map((m) =>
        m.id !== meetingId
          ? m
          : {
              ...m,
              decisions: m.decisions.map((d) =>
                d.id === decisionId ? { ...d, status } : d
              ),
              updatedAt: nowIso,
            }
      )
    );
    showToast(`Decision marked as ${status}.`);
  };

  const handleLiveTranscriptToEditor = (transcriptText: string) => {
    setIncomingLiveTranscript({ id: Date.now(), text: transcriptText });
    setView('analyze');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleResetDemo = () => {
    const seed = resetToDemoMeetings();
    setMeetings(seed);
    setSelectedMeetingId(seed[0]?.id || '');
    showToast('Demo sample meeting restored.');
  };

  const handleClearAll = () => {
    clearAllMeetingsStorage();
    setMeetings([]);
    setSelectedMeetingId('');
    if (view === 'meeting') setView('dashboard');
    showToast('All local meeting data deleted.');
  };

  const selectedMeeting =
    meetings.find((m) => m.id === selectedMeetingId) || meetings[0];

  const calendarTasks =
    view === 'meeting' && selectedMeeting
      ? selectedMeeting.tasks
      : allActiveTasks;

  return (
    <div className="min-h-screen flex flex-col relative">
      <div className="scroll-bg-layer no-print" aria-hidden="true" />
      <div className="relative z-10 min-h-screen flex flex-col">
      <TopNav
        currentView={view}
        onNavigate={handleNavigate}
        onOpenPrivacy={() => setPrivacyOpen(true)}
        isScrolled={scrollState.isScrolled}
        scrollProgress={scrollState.progress}
      />

      <div key={view} className="flex-1 view-enter">
        {view === 'landing' && (
          <LandingView
            preferredLanguage={preferredLanguage}
            onChangeLanguage={setPreferredLanguage}
            onNavigate={handleNavigate}
            onOpenSampleDemo={handleOpenSampleDemo}
            onOpenPrivacy={() => setPrivacyOpen(true)}
          />
        )}

        {view === 'dashboard' && (
          <DashboardView
            meetings={meetings}
            onNavigate={handleNavigate}
            onSelectMeeting={handleSelectMeeting}
            onOpenSampleDemo={handleOpenSampleDemo}
            onOpenPrivacy={() => setPrivacyOpen(true)}
          />
        )}

        {view === 'analyze' && (
          <AnalyzeView
            defaultLanguage={preferredLanguage}
            geminiConfigured={geminiConfigured}
            incomingLiveTranscript={incomingLiveTranscript}
            onConsumeLiveTranscript={() => setIncomingLiveTranscript(null)}
            onMeetingCreated={handleMeetingCreated}
            onOpenSampleDemo={handleOpenSampleDemo}
          />
        )}

        {view === 'meeting' && selectedMeeting && (
          <MeetingDetailView
            meeting={selectedMeeting}
            initialHighlightId={highlightSentenceId}
            calendarLinked={calendarConfig.linked}
            calendarAutoSync={calendarConfig.autoSync}
            onOpenCalendarModal={() => {
              setCalendarScopeTitle(selectedMeeting.title);
              setCalendarModalOpen(true);
            }}
            onBack={() => handleNavigate('dashboard')}
            onUpdateMeeting={handleUpdateMeeting}
            onDeleteMeeting={handleDeleteMeeting}
            onToast={showToast}
          />
        )}

        {view === 'tasks' && (
          <TasksView
            meetings={meetings}
            calendarConfig={calendarConfig}
            onOpenCalendarModal={(title) => {
              setCalendarScopeTitle(title || 'MiniMote Tasks');
              setCalendarModalOpen(true);
            }}
            onUpdateTask={handleUpdateTask}
            onSelectMeeting={handleSelectMeeting}
            onToast={showToast}
          />
        )}

        {view === 'memory' && (
          <DecisionMemoryView
            meetings={meetings}
            onUpdateDecisionStatus={handleUpdateDecisionStatus}
            onSelectMeeting={handleSelectMeeting}
          />
        )}
      </div>

      {/* Bottom-left scroll-to-top button with circular progress indicator */}
      <ScrollToTopButton
        visible={scrollState.scrollY > 360}
        progress={scrollState.progress}
      />

      {/* Bottom-right tablet-shaped "Relation" live microphone widget */}
      <RelationMicWidget
        onCommitToEditor={handleLiveTranscriptToEditor}
        onToast={showToast}
      />

      {/* Google Calendar Link & Auto-Sync Modal */}
      <GoogleCalendarModal
        open={calendarModalOpen}
        config={calendarConfig}
        tasks={calendarTasks}
        meetingTitle={calendarScopeTitle}
        onSaveConfig={handleSaveCalendarConfig}
        onSyncNow={(override) =>
          handleSyncCalendar(calendarTasks, calendarScopeTitle, override)
        }
        onClose={() => setCalendarModalOpen(false)}
      />

      {/* Privacy & Data Modal */}
      <PrivacyModal
        open={privacyOpen}
        meetingCount={meetings.length}
        geminiConfigured={geminiConfigured}
        onClose={() => setPrivacyOpen(false)}
        onResetDemo={handleResetDemo}
        onClearAll={handleClearAll}
      />

      {/* Ephemeral Monochrome Toast Notification (positioned cleanly above Relation pill) */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 right-5 z-50 hardware-dark rounded-2xl px-4 py-3 text-xs font-mono text-white shadow-2xl max-w-sm no-print"
        >
          {toast}
        </div>
      )}
      </div>
    </div>
  );
}
