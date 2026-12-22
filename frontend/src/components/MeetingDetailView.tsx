import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  Edit3,
  Link2,
  Loader2,
  Printer,
  ShieldCheck,
  Trash2,
  X,
  AlertCircle,
  Calendar,
  UserX,
  Users,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  FollowUpTone,
  MeetingRecord,
  MeetingTask,
  TaskPriority,
  TaskStatus,
} from '../types/meeting';
import {
  NO_DEADLINE,
  NOT_ASSIGNED,
  buildFollowUpText,
  formatMeetingReport,
  formatShortNotes,
  formatTranscriptFile,
  getUniqueSpeakers,
  isTaskOverdue,
  isTaskUnassigned,
  renameSpeakerGlobally,
} from '../utils/meetingLogic';

interface MeetingDetailViewProps {
  meeting: MeetingRecord;
  initialHighlightId?: string;
  calendarLinked?: boolean;
  calendarAutoSync?: boolean;
  onOpenCalendarModal?: () => void;
  onBack: () => void;
  onUpdateMeeting: (updated: MeetingRecord) => void;
  onDeleteMeeting: (meetingId: string) => void;
  onToast: (message: string) => void;
}

type DetailTab = 'tasks' | 'summary' | 'followup';

export function MeetingDetailView({
  meeting,
  initialHighlightId,
  calendarLinked,
  calendarAutoSync,
  onOpenCalendarModal,
  onBack,
  onUpdateMeeting,
  onDeleteMeeting,
  onToast,
}: MeetingDetailViewProps) {
  const [activeTab, setActiveTab] = useState<DetailTab>('tasks');
  const [highlightedLineId, setHighlightedLineId] = useState<string>(
    initialHighlightId || ''
  );
  const [editingTaskId, setEditingTaskId] = useState<string>('');
  const [editDraft, setEditDraft] = useState<Partial<MeetingTask>>({});
  const [editingMeta, setEditingMeta] = useState(false);
  const [metaTitle, setMetaTitle] = useState(meeting.title);
  const [metaDate, setMetaDate] = useState(meeting.date);
  const [metaTeam, setMetaTeam] = useState(meeting.team || '');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const toggleSpeakSummary = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onToast('Speech synthesis is not supported in this browser.');
      return;
    }
    if (isSpeaking) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      return;
    }
    const textParts = [meeting.executiveSummary];
    if (meeting.decisions.length > 0) {
      textParts.push(
        `Confirmed decisions: ${meeting.decisions.map((d) => d.text).join('. ')}`
      );
    }
    const utter = new SpeechSynthesisUtterance(textParts.join('. '));
    utter.lang = meeting.language === 'te' ? 'te-IN' : 'en-IN';
    utter.rate = 1.0;
    utter.onend = () => setIsSpeaking(false);
    utter.onerror = () => setIsSpeaking(false);
    window.speechSynthesis.cancel();
    setIsSpeaking(true);
    window.speechSynthesis.speak(utter);
  };

  // Follow-up generator state
  const [tone, setTone] = useState<FollowUpTone>('professional');
  const [followUpText, setFollowUpText] = useState(
    meeting.followUpMessage || buildFollowUpText(meeting, 'professional')
  );
  const [followUpDirty, setFollowUpDirty] = useState(false);
  const [isGeneratingFollowUp, setIsGeneratingFollowUp] = useState(false);
  const [followUpError, setFollowUpError] = useState('');

  // Quick speaker rename state inside detail view
  const [speakerFrom, setSpeakerFrom] = useState('');
  const [speakerTo, setSpeakerTo] = useState('');

  const transcriptScrollRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const scrollTranscriptToLine = (lineId: string) => {
    const container = transcriptScrollRef.current;
    const target = lineRefs.current[lineId];
    if (!container || !target) return;
    const containerRect = container.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const nextTop =
      container.scrollTop +
      (targetRect.top - containerRect.top) -
      container.clientHeight / 2 +
      target.clientHeight / 2;
    container.scrollTo({
      top: Math.max(0, nextTop),
      behavior: 'smooth',
    });
  };

  useEffect(() => {
    setMetaTitle(meeting.title);
    setMetaDate(meeting.date);
    setMetaTeam(meeting.team || '');
  }, [meeting.id, meeting.title, meeting.date, meeting.team]);

  useEffect(() => {
    if (initialHighlightId) {
      setHighlightedLineId(initialHighlightId);
      setTimeout(() => {
        scrollTranscriptToLine(initialHighlightId);
      }, 100);
    }
  }, [initialHighlightId]);

  const jumpToSource = (sentenceId: string, quote?: string) => {
    let targetId = sentenceId;
    if (!targetId && quote) {
      const q = quote.toLowerCase();
      const found = meeting.transcript.find(
        (l) => l.text.toLowerCase().includes(q) || q.includes(l.text.toLowerCase())
      );
      if (found) targetId = found.id;
    }
    if (!targetId) {
      onToast('Exact line link not found; inspect the transcript panel manually.');
      return;
    }
    setHighlightedLineId(targetId);
    scrollTranscriptToLine(targetId);
  };

  const updateTask = (taskId: string, patch: Partial<MeetingTask>) => {
    const nowIso = new Date().toISOString();
    const nextTasks = meeting.tasks.map((t) =>
      t.id === taskId ? { ...t, ...patch, updatedAt: nowIso } : t
    );
    onUpdateMeeting({ ...meeting, tasks: nextTasks, updatedAt: nowIso });
  };

  const deleteTask = (taskId: string) => {
    const nextTasks = meeting.tasks.filter((t) => t.id !== taskId);
    onUpdateMeeting({
      ...meeting,
      tasks: nextTasks,
      updatedAt: new Date().toISOString(),
    });
    onToast('Task removed.');
  };

  const startEditingTask = (task: MeetingTask) => {
    setEditingTaskId(task.id);
    setEditDraft({
      description: task.description,
      owner: task.owner,
      deadline: task.deadline,
      deadlineIso: task.deadlineIso || '',
      priority: task.priority,
      status: task.status,
    });
  };

  const saveTaskEdit = (taskId: string) => {
    const ownerVal = (editDraft.owner || '').trim() || NOT_ASSIGNED;
    const deadlineVal = (editDraft.deadline || '').trim() || NO_DEADLINE;
    const isoVal = (editDraft.deadlineIso || '').trim() || undefined;
    const ownerUnassigned = ownerVal.toLowerCase() === NOT_ASSIGNED.toLowerCase();
    const deadlineMissing = deadlineVal.toLowerCase() === NO_DEADLINE.toLowerCase();

    updateTask(taskId, {
      description: (editDraft.description || '').trim() || 'Untitled task',
      owner: ownerVal,
      ownerNeedsReview: ownerUnassigned,
      deadline: isoVal && deadlineMissing ? isoVal : deadlineVal,
      deadlineIso: isoVal,
      deadlineNeedsReview: !isoVal && !deadlineMissing,
      priority: (editDraft.priority || 'medium') as TaskPriority,
      status: (editDraft.status || 'pending') as TaskStatus,
      needsReview: ownerUnassigned || (!isoVal && !deadlineMissing),
    });
    setEditingTaskId('');
    setEditDraft({});
    onToast('Task updated.');
  };

  const handleSaveMeta = () => {
    if (!metaTitle.trim()) return;
    onUpdateMeeting({
      ...meeting,
      title: metaTitle.trim(),
      date: metaDate,
      team: metaTeam.trim() || undefined,
      updatedAt: new Date().toISOString(),
    });
    setEditingMeta(false);
    onToast('Meeting details saved.');
  };

  const handleGlobalSpeakerRename = () => {
    if (!speakerFrom || !speakerTo.trim()) return;
    const renamed = renameSpeakerGlobally(
      meeting.transcript,
      meeting.tasks,
      speakerFrom,
      speakerTo.trim()
    );
    const updatedRaw = renamed.transcript
      .map((l) =>
        l.speaker === 'Transcript' ? l.text : `${l.speaker}: ${l.text}`
      )
      .join('\n\n');
    onUpdateMeeting({
      ...meeting,
      transcript: renamed.transcript,
      tasks: renamed.tasks,
      rawTranscript: updatedRaw,
      updatedAt: new Date().toISOString(),
    });
    onToast(`Renamed "${speakerFrom}" to "${speakerTo.trim()}" across transcript and tasks.`);
    setSpeakerFrom('');
    setSpeakerTo('');
  };

  const handleCopySummary = async () => {
    try {
      await navigator.clipboard.writeText(formatMeetingReport(meeting));
      onToast('Full meeting summary copied to clipboard.');
    } catch {
      onToast('Unable to copy automatically — use Download Report instead.');
    }
  };

  const handleDownloadReport = () => {
    const content = formatMeetingReport(meeting);
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${meeting.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-report.txt`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('Full report downloaded (.txt).');
  };

  const handleDownloadShortNotes = () => {
    const content = formatShortNotes(meeting);
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${meeting.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-short-notes.md`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('Short notes file downloaded (.md).');
  };

  const handleDownloadTranscript = () => {
    const content = formatTranscriptFile(meeting);
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${meeting.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-transcript.txt`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('Transcript file downloaded (.txt).');
  };

  const handleGenerateFollowUpOffline = (nextTone: FollowUpTone) => {
    setTone(nextTone);
    setFollowUpError('');
    setFollowUpDirty(false);
    const text = buildFollowUpText(meeting, nextTone);
    setFollowUpText(text);
    onUpdateMeeting({
      ...meeting,
      followUpMessage: text,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleGenerateFollowUpAI = async () => {
    setFollowUpError('');
    setIsGeneratingFollowUp(true);
    try {
      const overrideKey = sessionStorage.getItem('minimote-gemini-key')?.trim();
      const overrideModel = sessionStorage.getItem('minimote-gemini-model')?.trim();
      const reqHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      if (overrideKey) reqHeaders['X-Gemini-Api-Key'] = overrideKey;
      if (overrideModel) reqHeaders['X-Gemini-Model'] = overrideModel;
      const response = await fetch('/api/followup', {
        method: 'POST',
        headers: reqHeaders,
        body: JSON.stringify({
          meeting,
          tone,
          language: meeting.language,
        }),
      });
      const data = (await response.json()) as { message?: string; error?: string };
      if (!response.ok || !data.message) {
        setFollowUpError(
          data.error || 'Could not generate AI follow-up. Using local draft instead.'
        );
        return;
      }
      setFollowUpText(data.message);
      onUpdateMeeting({
        ...meeting,
        followUpMessage: data.message,
        updatedAt: new Date().toISOString(),
      });
      onToast('AI follow-up message generated from approved outcomes.');
    } catch {
      setFollowUpError('Network error while generating follow-up message.');
    } finally {
      setIsGeneratingFollowUp(false);
    }
  };

  const handleCopyFollowUp = async () => {
    try {
      await navigator.clipboard.writeText(followUpText);
      onToast('Follow-up message copied.');
    } catch {
      onToast('Copy failed — select text manually or download.');
    }
  };

  const handleDownloadFollowUp = () => {
    const blob = new Blob([followUpText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${meeting.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-followup.txt`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('Follow-up message downloaded.');
  };

  const speakers = getUniqueSpeakers(meeting.transcript);
  const draftCount = meeting.tasks.filter((t) => t.status === 'draft').length;
  const approvedCount = meeting.tasks.filter(
    (t) => t.approved && t.status !== 'rejected'
  ).length;
  const activeTasks = meeting.tasks.filter((t) => t.status !== 'rejected');
  const rejectedTasks = meeting.tasks.filter((t) => t.status === 'rejected');

  return (
    <main className="mx-auto max-w-[1320px] px-4 sm:px-6 pt-6 pb-20">
      {/* Top Action Bar */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 pb-6 border-b border-black/10">
        <div className="min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 font-mono text-[11px] text-neutral-600 hover:text-[#2A1C14] mb-2 cursor-pointer no-print"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Dashboard
          </button>

          {editingMeta ? (
            <div className="flex flex-wrap items-center gap-2 mt-1">
              <input
                type="text"
                value={metaTitle}
                onChange={(e) => setMetaTitle(e.target.value)}
                aria-label="Meeting title"
                className="h-9 rounded-lg border border-black/20 bg-white px-3 text-sm font-medium text-[#2A1C14]"
              />
              <input
                type="date"
                value={metaDate}
                onChange={(e) => setMetaDate(e.target.value)}
                aria-label="Meeting date"
                className="h-9 rounded-lg border border-black/20 bg-white px-2.5 text-xs font-mono"
              />
              <input
                type="text"
                value={metaTeam}
                onChange={(e) => setMetaTeam(e.target.value)}
                placeholder="Team"
                aria-label="Team name"
                className="h-9 rounded-lg border border-black/20 bg-white px-2.5 text-xs"
              />
              <button
                type="button"
                onClick={handleSaveMeta}
                className="h-9 px-3 rounded-lg bg-[#2A1C14] text-white text-xs font-mono cursor-pointer"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => setEditingMeta(false)}
                className="h-9 px-3 rounded-lg border border-black/15 bg-white text-xs font-mono cursor-pointer"
              >
                Cancel
              </button>
            </div>
          ) : (
            <>
              <h1 className="font-dot text-[26px] sm:text-[34px] text-[#2A1C14] leading-tight">
                {meeting.title}
              </h1>
              <p className="text-xs text-neutral-600 mt-1.5 font-mono tabular-nums">
                {meeting.date}
                {meeting.team ? ` · ${meeting.team}` : ''}
                {meeting.recordingPlatform
                  ? ` · ${meeting.recordingPlatform.replace('_', ' ').toUpperCase()}`
                  : ''}{' '}
                · {meeting.isDemo ? 'DEMO SAMPLE DATA' : 'LIVE AI ANALYSIS'}
                {meeting.audioDeleted ? ' · RECORDING DELETED' : ''}
              </p>
            </>
          )}
        </div>

        {/* Export / Management Actions */}
        <div className="flex flex-wrap items-center gap-2 shrink-0 no-print">
          <button
            type="button"
            onClick={() => setEditingMeta(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-black/15 bg-white/80 hover:bg-white text-xs font-mono text-[#2A1C14] cursor-pointer"
          >
            <Edit3 className="w-3.5 h-3.5" />
            Edit Info
          </button>
          <button
            type="button"
            onClick={handleDownloadShortNotes}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#2A1C14] hover:bg-neutral-800 text-xs font-mono text-white cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Short Notes .md
          </button>
          <button
            type="button"
            onClick={handleDownloadReport}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-black/15 bg-white/80 hover:bg-white text-xs font-mono text-[#2A1C14] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Report .txt
          </button>
          <button
            type="button"
            onClick={handleCopySummary}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-black/15 bg-white/80 hover:bg-white text-xs font-mono text-[#2A1C14] cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            Copy
          </button>
          {onOpenCalendarModal && (
            <button
              type="button"
              onClick={onOpenCalendarModal}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-mono cursor-pointer ${
                calendarLinked
                  ? 'border-[#2A1C14]/35 bg-[#2A1C14]/8 text-[#1E130D]'
                  : 'border-black/15 bg-white/80 hover:bg-white text-[#2A1C14]'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              {calendarLinked
                ? calendarAutoSync
                  ? 'Calendar Auto-Sync'
                  : 'Sync Calendar'
                : 'Google Calendar'}
            </button>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-black/15 bg-white/80 hover:bg-white text-xs font-mono text-[#2A1C14] cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            PDF
          </button>
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            aria-label="Delete meeting"
            className="p-2 rounded-xl border border-[#A63A2B]/30 bg-white/80 hover:bg-[#A63A2B]/10 text-[#A63A2B] cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Delete confirmation banner */}
      {confirmDelete && (
        <div
          role="alertdialog"
          aria-label="Confirm delete meeting"
          className="mt-4 rounded-2xl border border-[#A63A2B]/40 bg-[#A63A2B]/5 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print"
        >
          <p className="text-xs font-medium text-[#2A1C14]">
            Delete &ldquo;{meeting.title}&rdquo; and all its extracted tasks and
            decisions from local storage?
          </p>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="px-3 py-1.5 rounded-lg border border-black/15 bg-white text-xs font-mono cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => onDeleteMeeting(meeting.id)}
              className="px-3 py-1.5 rounded-lg bg-[#A63A2B] text-white text-xs font-mono cursor-pointer"
            >
              Confirm Delete
            </button>
          </div>
        </div>
      )}

      {/* Two-Column Wispr Flow Split: Transcript Evidence Left | Structured Outcomes Right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mt-6 items-start">
        {/* LEFT: Interactive Source Transcript Panel */}
        <aside className="lg:col-span-5 glass-shell rounded-3xl p-5 lg:sticky lg:top-20">
          <div className="flex items-center justify-between pb-3 border-b border-black/10">
            <div>
              <h2 className="font-mono text-[11px] tracking-[0.14em] text-[#2A1C14]">
                SOURCE TRANSCRIPT
              </h2>
              <p className="text-[11px] text-neutral-500 mt-0.5">
                Click any task or decision quote to highlight the exact sentence.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="font-mono text-[10px] text-neutral-500 tabular-nums">
                {meeting.transcript.length} lines
              </span>
              <button
                type="button"
                onClick={handleDownloadTranscript}
                aria-label="Download transcript file"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-black/12 bg-white/75 hover:bg-white font-mono text-[10px] text-[#2A1C14] cursor-pointer no-print"
              >
                <Download className="w-3 h-3" />
                .txt
              </button>
            </div>
          </div>

          {meeting.audioDeleted && (
            <div className="mt-3 flex items-center gap-2 text-[11px] font-mono text-[#2A1C14] bg-white/80 rounded-xl px-3 py-2 border border-black/10">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>Raw audio deleted after transcription</span>
            </div>
          )}

          {/* Global Speaker Rename inline helper */}
          {speakers.length > 0 && (
            <div className="mt-3 p-3 rounded-xl bg-black/[0.035] border border-black/8 flex flex-wrap items-center gap-2 no-print">
              <Users className="w-3.5 h-3.5 text-neutral-600 shrink-0" />
              <select
                aria-label="Speaker to rename"
                value={speakerFrom}
                onChange={(e) => setSpeakerFrom(e.target.value)}
                className="h-7 rounded-md border border-black/12 bg-white px-2 text-[11px] font-mono"
              >
                <option value="">Rename speaker…</option>
                {speakers.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={speakerTo}
                onChange={(e) => setSpeakerTo(e.target.value)}
                placeholder="New name"
                aria-label="Replacement speaker name"
                className="h-7 w-28 rounded-md border border-black/12 bg-white px-2 text-[11px]"
              />
              <button
                type="button"
                onClick={handleGlobalSpeakerRename}
                disabled={!speakerFrom || !speakerTo.trim()}
                className="h-7 px-2.5 rounded-md bg-[#2A1C14] disabled:bg-neutral-300 text-white font-mono text-[10px] cursor-pointer"
              >
                Apply
              </button>
            </div>
          )}

          <div
            ref={transcriptScrollRef}
            className="mt-4 space-y-2 max-h-[540px] overflow-y-auto pr-1"
          >
            {meeting.transcript.map((line) => {
              const isHighlighted = highlightedLineId === line.id;
              return (
                <div
                  key={line.id}
                  ref={(el) => {
                    lineRefs.current[line.id] = el;
                  }}
                  data-sentence-id={line.id}
                  className={`rounded-xl px-3.5 py-2.5 transition-all text-[13px] leading-relaxed ${
                    isHighlighted
                      ? 'highlight-quote text-[#2A1C14] font-medium'
                      : 'hover:bg-black/[0.03] text-neutral-700'
                  }`}
                >
                  <div className="flex items-center gap-2 font-mono text-[10px] text-neutral-500 mb-0.5">
                    <span>{line.id}</span>
                    {line.timestamp && <span>{line.timestamp}</span>}
                    {line.speaker !== 'Transcript' && (
                      <span className="text-[#2A1C14] font-semibold">
                        {line.speaker}
                      </span>
                    )}
                    {isHighlighted && (
                      <span className="ml-auto text-[#2A1C14] font-semibold">
                        MATCHED EVIDENCE
                      </span>
                    )}
                  </div>
                  <p>{line.text}</p>
                </div>
              );
            })}
          </div>
        </aside>

        {/* RIGHT: Structured Outcomes & Draft Review Workspace */}
        <section className="lg:col-span-7 space-y-5">
          {/* Segmented View Switcher */}
          <div className="inline-flex flex-wrap p-1 rounded-2xl glass-shell gap-1 no-print" role="tablist">
            {[
              { id: 'tasks' as DetailTab, label: `Action Items (${activeTasks.length})` },
              { id: 'summary' as DetailTab, label: 'Summary & Decisions' },
              { id: 'followup' as DetailTab, label: 'Follow-Up Message' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => {
                  setActiveTab(tab.id);
                  if (tab.id === 'followup' && !followUpDirty) {
                    setFollowUpText(buildFollowUpText(meeting, tone));
                  }
                }}
                className={`px-4 py-2 rounded-xl text-xs font-mono transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === tab.id
                    ? 'bg-[#2A1C14] text-white'
                    : 'text-neutral-600 hover:text-[#2A1C14]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* TAB 1: ACTION ITEMS (Notion-Style Draft Review & Task Board) */}
          {activeTab === 'tasks' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-neutral-600 px-1 tabular-nums">
                <span>
                  {approvedCount} Approved · {draftCount} Draft / Needs Review
                </span>
                {draftCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const nowIso = new Date().toISOString();
                      const nextTasks = meeting.tasks.map((t) =>
                        t.status === 'draft'
                          ? { ...t, approved: true, status: 'pending' as TaskStatus, updatedAt: nowIso }
                          : t
                      );
                      onUpdateMeeting({ ...meeting, tasks: nextTasks, updatedAt: nowIso });
                      onToast(`Approved all ${draftCount} draft tasks.`);
                    }}
                    className="underline underline-offset-4 text-[#2A1C14] cursor-pointer"
                  >
                    Approve all drafts
                  </button>
                )}
              </div>

              {activeTasks.length === 0 ? (
                <div className="glass-shell rounded-3xl p-8 text-center text-sm text-neutral-600">
                  No active tasks in this meeting.
                </div>
              ) : (
                activeTasks.map((task) => {
                  const unassigned = isTaskUnassigned(task);
                  const overdue = isTaskOverdue(task);
                  const isEditing = editingTaskId === task.id;
                  const deadlineMissing = task.deadline === NO_DEADLINE;

                  return (
                    <article
                      key={task.id}
                      className="glass-hero-card rounded-2xl p-5 transition-shadow"
                    >
                      {isEditing ? (
                        <div className="space-y-3">
                          <label className="block text-[11px] font-mono text-neutral-500">
                            Task Description
                            <textarea
                              rows={2}
                              value={editDraft.description || ''}
                              onChange={(e) =>
                                setEditDraft((prev) => ({
                                  ...prev,
                                  description: e.target.value,
                                }))
                              }
                              className="w-full mt-1 rounded-xl border border-black/15 bg-white p-2.5 text-sm text-[#2A1C14]"
                            />
                          </label>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <label className="block text-[11px] font-mono text-neutral-500">
                              Speaker
                              <input
                                type="text"
                                value={editDraft.owner || ''}
                                onChange={(e) =>
                                  setEditDraft((prev) => ({
                                    ...prev,
                                    owner: e.target.value,
                                  }))
                                }
                                placeholder="Not Assigned"
                                className="w-full mt-1 h-9 rounded-lg border border-black/15 bg-white px-2.5 text-xs text-[#2A1C14]"
                              />
                            </label>
                            <label className="block text-[11px] font-mono text-neutral-500">
                              Deadline Label
                              <input
                                type="text"
                                value={editDraft.deadline || ''}
                                onChange={(e) =>
                                  setEditDraft((prev) => ({
                                    ...prev,
                                    deadline: e.target.value,
                                  }))
                                }
                                placeholder="Friday / No Deadline Specified"
                                className="w-full mt-1 h-9 rounded-lg border border-black/15 bg-white px-2.5 text-xs text-[#2A1C14]"
                              />
                            </label>
                            <label className="block text-[11px] font-mono text-neutral-500">
                              Exact Calendar Date (optional)
                              <input
                                type="date"
                                value={editDraft.deadlineIso || ''}
                                onChange={(e) =>
                                  setEditDraft((prev) => ({
                                    ...prev,
                                    deadlineIso: e.target.value,
                                  }))
                                }
                                className="w-full mt-1 h-9 rounded-lg border border-black/15 bg-white px-2.5 text-xs font-mono text-[#2A1C14]"
                              />
                            </label>
                            <div className="grid grid-cols-2 gap-2">
                              <label className="block text-[11px] font-mono text-neutral-500">
                                Priority
                                <select
                                  value={editDraft.priority || 'medium'}
                                  onChange={(e) =>
                                    setEditDraft((prev) => ({
                                      ...prev,
                                      priority: e.target.value as TaskPriority,
                                    }))
                                  }
                                  className="w-full mt-1 h-9 rounded-lg border border-black/15 bg-white px-2 text-xs text-[#2A1C14]"
                                >
                                  <option value="high">High</option>
                                  <option value="medium">Medium</option>
                                  <option value="low">Low</option>
                                </select>
                              </label>
                              <label className="block text-[11px] font-mono text-neutral-500">
                                Status
                                <select
                                  value={editDraft.status || 'pending'}
                                  onChange={(e) =>
                                    setEditDraft((prev) => ({
                                      ...prev,
                                      status: e.target.value as TaskStatus,
                                    }))
                                  }
                                  className="w-full mt-1 h-9 rounded-lg border border-black/15 bg-white px-2 text-xs text-[#2A1C14]"
                                >
                                  <option value="draft">Draft</option>
                                  <option value="pending">Pending</option>
                                  <option value="in_progress">In Progress</option>
                                  <option value="completed">Completed</option>
                                </select>
                              </label>
                            </div>
                          </div>
                          <div className="flex items-center justify-end gap-2 pt-2">
                            <button
                              type="button"
                              onClick={() => setEditingTaskId('')}
                              className="px-3 py-1.5 rounded-lg border border-black/15 bg-white text-xs font-mono cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => saveTaskEdit(task.id)}
                              className="px-4 py-1.5 rounded-lg bg-[#2A1C14] text-white text-xs font-mono cursor-pointer"
                            >
                              Save Changes
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-start gap-3">
                            {/* Completion checkbox for approved tasks */}
                            {task.approved ? (
                              <input
                                type="checkbox"
                                checked={task.status === 'completed'}
                                onChange={(e) =>
                                  updateTask(task.id, {
                                    status: e.target.checked ? 'completed' : 'pending',
                                  })
                                }
                                aria-label={`Mark "${task.description}" complete`}
                                className="mt-1 w-4 h-4 accent-[#2A1C14] shrink-0 cursor-pointer"
                              />
                            ) : (
                              <span
                                aria-hidden="true"
                                className="mt-1.5 w-3.5 h-3.5 rounded border border-dashed border-neutral-500 shrink-0"
                              />
                            )}

                            <div className="flex-1 min-w-0">
                              <p
                                className={`text-[15px] font-semibold leading-snug ${
                                  task.status === 'completed'
                                    ? 'line-through text-neutral-400'
                                    : 'text-[#2A1C14]'
                                }`}
                              >
                                {task.description}
                              </p>

                              {/* Clean inline metadata row (zero candy pills!) */}
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 text-xs font-mono">
                                <button
                                  type="button"
                                  onClick={() => startEditingTask(task)}
                                  className={`inline-flex items-center gap-1 cursor-pointer hover:underline underline-offset-4 ${
                                    unassigned ? 'text-[#A63A2B] font-semibold' : 'text-neutral-700'
                                  }`}
                                >
                                  {unassigned && <UserX className="w-3 h-3" />}
                                  Speaker: {task.owner}
                                </button>
                                <span aria-hidden="true" className="text-neutral-300">
                                  ·
                                </span>
                                <button
                                  type="button"
                                  onClick={() => startEditingTask(task)}
                                  className={`inline-flex items-center gap-1 cursor-pointer hover:underline underline-offset-4 ${
                                    overdue
                                      ? 'text-[#A63A2B] font-semibold'
                                      : task.deadlineNeedsReview || deadlineMissing
                                      ? 'text-neutral-600'
                                      : 'text-neutral-700'
                                  }`}
                                >
                                  <Calendar className="w-3 h-3" />
                                  Due: {task.deadline}
                                  {overdue ? ' (OVERDUE)' : ''}
                                </button>
                                <span aria-hidden="true" className="text-neutral-300">
                                  ·
                                </span>
                                <span className="text-neutral-500 uppercase">
                                  {task.priority}
                                </span>
                                <span aria-hidden="true" className="text-neutral-300">
                                  ·
                                </span>
                                <span className="text-neutral-700 uppercase">
                                  {task.approved ? task.status.replace('_', ' ') : 'DRAFT / NEEDS REVIEW'}
                                </span>
                              </div>

                              {task.reviewReason && (
                                <p className="mt-2 text-[11px] text-neutral-600 flex items-center gap-1.5">
                                  <AlertCircle className="w-3 h-3 text-[#A63A2B] shrink-0" />
                                  <span>{task.reviewReason}</span>
                                </p>
                              )}

                              {task.priorityBasis && (
                                <p className="mt-1 text-[11px] text-neutral-500">
                                  Priority basis: {task.priorityBasis}
                                </p>
                              )}

                              {/* Clickable Verbatim Source Quote Link */}
                              <button
                                type="button"
                                onClick={() =>
                                  jumpToSource(task.sourceSentenceId, task.sourceQuote)
                                }
                                className="mt-3 w-full text-left rounded-xl bg-black/[0.04] hover:bg-black/[0.075] px-3 py-2 text-xs text-neutral-700 flex items-start gap-2 transition-colors cursor-pointer"
                              >
                                <Link2 className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#2A1C14]" />
                                <span className="italic">
                                  &ldquo;{task.sourceQuote}&rdquo;
                                </span>
                              </button>
                            </div>
                          </div>

                          {/* Actions Strip */}
                          <div className="mt-4 pt-3 border-t border-black/8 flex flex-wrap items-center justify-between gap-2 no-print">
                            <div className="flex flex-wrap items-center gap-2">
                              {!task.approved ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      updateTask(task.id, {
                                        approved: true,
                                        status: 'pending',
                                      });
                                      onToast('Task approved and added to Task Board.');
                                    }}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2A1C14] text-white font-mono text-[11px] hover:bg-neutral-800 cursor-pointer"
                                  >
                                    <Check className="w-3 h-3" />
                                    Approve
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      updateTask(task.id, {
                                        approved: false,
                                        status: 'rejected',
                                      });
                                      onToast('Draft rejected.');
                                    }}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-black/15 bg-white text-[#2A1C14] font-mono text-[11px] hover:bg-neutral-100 cursor-pointer"
                                  >
                                    <X className="w-3 h-3" />
                                    Reject
                                  </button>
                                </>
                              ) : (
                                <select
                                  aria-label={`Change status for ${task.description}`}
                                  value={task.status}
                                  onChange={(e) =>
                                    updateTask(task.id, {
                                      status: e.target.value as TaskStatus,
                                    })
                                  }
                                  className="h-8 rounded-lg border border-black/15 bg-white px-2.5 text-[11px] font-mono text-[#2A1C14] cursor-pointer"
                                >
                                  <option value="pending">Pending</option>
                                  <option value="in_progress">In Progress</option>
                                  <option value="completed">Completed</option>
                                </select>
                              )}
                              <button
                                type="button"
                                onClick={() => startEditingTask(task)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-black/12 bg-white/75 hover:bg-white font-mono text-[11px] text-[#2A1C14] cursor-pointer"
                              >
                                <Edit3 className="w-3 h-3" />
                                Edit
                              </button>
                            </div>

                            <button
                              type="button"
                              onClick={() => deleteTask(task.id)}
                              aria-label={`Delete task ${task.description}`}
                              className="p-1.5 text-neutral-400 hover:text-[#A63A2B] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </>
                      )}
                    </article>
                  );
                })
              )}

              {rejectedTasks.length > 0 && (
                <div className="pt-2 text-xs text-neutral-500">
                  <p className="font-mono text-[10px] tracking-wider mb-2">
                    REJECTED DRAFTS ({rejectedTasks.length})
                  </p>
                  <div className="space-y-1.5">
                    {rejectedTasks.map((t) => (
                      <div
                        key={t.id}
                        className="flex items-center justify-between gap-3 rounded-xl bg-black/[0.03] px-3 py-2"
                      >
                        <span className="line-through truncate">{t.description}</span>
                        <button
                          type="button"
                          onClick={() =>
                            updateTask(t.id, { status: 'draft', approved: false })
                          }
                          className="font-mono text-[10px] text-[#2A1C14] underline cursor-pointer shrink-0"
                        >
                          Restore
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: SUMMARY & DECISIONS */}
          {activeTab === 'summary' && (
            <div className="space-y-5">
              <div className="glass-hero-card rounded-3xl p-6">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-mono text-[11px] tracking-[0.14em] text-neutral-500">
                    EXECUTIVE SUMMARY
                  </h2>
                  <button
                    type="button"
                    onClick={toggleSpeakSummary}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-mono cursor-pointer no-print ${
                      isSpeaking
                        ? 'bg-[#A63A2B] text-white border-[#A63A2B]'
                        : 'bg-white/80 hover:bg-white text-[#2A1C14] border-black/15'
                    }`}
                  >
                    {isSpeaking ? (
                      <>
                        <VolumeX className="w-3.5 h-3.5" />
                        Stop
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3.5 h-3.5" />
                        Listen
                      </>
                    )}
                  </button>
                </div>
                <p className="text-[15px] leading-relaxed text-[#2A1C14] mt-3">
                  {meeting.executiveSummary}
                </p>
              </div>

              <div className="glass-shell rounded-3xl p-6">
                <h2 className="font-mono text-[11px] tracking-[0.14em] text-[#2A1C14] mb-3">
                  CONFIRMED DECISIONS ({meeting.decisions.length})
                </h2>
                {meeting.decisions.length === 0 ? (
                  <p className="text-sm text-neutral-500">
                    No confirmed decisions were explicitly agreed upon in this transcript.
                  </p>
                ) : (
                  <div className="divide-y divide-black/8">
                    {meeting.decisions.map((d) => (
                      <div key={d.id} className="py-3">
                        <p className="text-sm font-medium text-[#2A1C14]">{d.text}</p>
                        {d.peopleInvolved.length > 0 && (
                          <p className="text-[11px] font-mono text-neutral-500 mt-1">
                            Involved: {d.peopleInvolved.join(', ')}
                          </p>
                        )}
                        {d.sourceQuote && (
                          <button
                            type="button"
                            onClick={() =>
                              jumpToSource(d.sourceSentenceId, d.sourceQuote)
                            }
                            className="mt-2 inline-flex items-start gap-1.5 text-xs italic text-neutral-600 hover:text-[#2A1C14] cursor-pointer text-left"
                          >
                            <Link2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>&ldquo;{d.sourceQuote}&rdquo;</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {meeting.scheduledEvents.length > 0 && (
                <div className="hardware-dark rounded-3xl p-6 poly-surface">
                  <h2 className="font-mono text-[11px] tracking-[0.14em] text-neutral-400 mb-3">
                    SCHEDULED EVENTS (SEPARATED FROM TASK DEADLINES)
                  </h2>
                  <div className="space-y-3">
                    {meeting.scheduledEvents.map((ev) => (
                      <div key={ev.id} className="border-t border-white/10 pt-3 first:border-0 first:pt-0">
                        <p className="text-sm font-medium text-white">{ev.title}</p>
                        <p className="font-mono text-xs text-neutral-300 mt-0.5">
                          {ev.dateText}
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            jumpToSource(ev.sourceSentenceId, ev.sourceQuote)
                          }
                          className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-neutral-400 hover:text-white cursor-pointer"
                        >
                          <Link2 className="w-3 h-3" />
                          <span>Inspect quote</span>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="glass-shell rounded-2xl p-5">
                  <h3 className="font-mono text-[11px] tracking-[0.12em] text-neutral-500 mb-2.5">
                    SUGGESTIONS / PROPOSALS
                  </h3>
                  {meeting.suggestions.length === 0 ? (
                    <p className="text-xs text-neutral-500">None recorded.</p>
                  ) : (
                    <ul className="space-y-2 text-xs text-neutral-700 leading-relaxed list-disc pl-4">
                      {meeting.suggestions.map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="glass-shell rounded-2xl p-5">
                  <h3 className="font-mono text-[11px] tracking-[0.12em] text-neutral-500 mb-2.5">
                    UNRESOLVED QUESTIONS
                  </h3>
                  {meeting.unresolvedQuestions.length === 0 ? (
                    <p className="text-xs text-neutral-500">None recorded.</p>
                  ) : (
                    <ul className="space-y-2 text-xs text-neutral-700 leading-relaxed list-disc pl-4">
                      {meeting.unresolvedQuestions.map((q, i) => (
                        <li key={i}>{q}</li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="glass-shell rounded-2xl p-5">
                  <h3 className="font-mono text-[11px] tracking-[0.12em] text-neutral-500 mb-2.5">
                    RISKS &amp; BLOCKERS
                  </h3>
                  {meeting.risksAndBlockers.length === 0 ? (
                    <p className="text-xs text-neutral-500">None identified.</p>
                  ) : (
                    <ul className="space-y-2 text-xs text-neutral-700 leading-relaxed list-disc pl-4">
                      {meeting.risksAndBlockers.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="glass-shell rounded-2xl p-5">
                  <h3 className="font-mono text-[11px] tracking-[0.12em] text-neutral-500 mb-2.5">
                    KEY DISCUSSION POINTS
                  </h3>
                  {meeting.keyDiscussionPoints.length === 0 ? (
                    <p className="text-xs text-neutral-500">None listed.</p>
                  ) : (
                    <ul className="space-y-2 text-xs text-neutral-700 leading-relaxed list-disc pl-4">
                      {meeting.keyDiscussionPoints.map((p, i) => (
                        <li key={i}>{p}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: FOLLOW-UP MESSAGE GENERATOR */}
          {activeTab === 'followup' && (
            <div className="glass-hero-card rounded-3xl p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="font-mono text-[11px] tracking-[0.14em] text-[#2A1C14]">
                    POST-MEETING FOLLOW-UP
                  </h2>
                  <p className="text-xs text-neutral-600 mt-0.5">
                    Includes only approved tasks and confirmed decisions. Unapproved
                    drafts are excluded.
                  </p>
                </div>
                <div className="inline-flex p-1 rounded-xl bg-black/[0.06] gap-1 shrink-0">
                  {(['professional', 'concise', 'friendly'] as FollowUpTone[]).map(
                    (t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => handleGenerateFollowUpOffline(t)}
                        className={`px-3 py-1 rounded-lg text-[11px] font-mono capitalize cursor-pointer ${
                          tone === t
                            ? 'bg-white text-[#2A1C14] shadow-sm'
                            : 'text-neutral-600'
                        }`}
                      >
                        {t}
                      </button>
                    )
                  )}
                </div>
              </div>

              <textarea
                rows={13}
                value={followUpText}
                onChange={(e) => {
                  setFollowUpText(e.target.value);
                  setFollowUpDirty(true);
                }}
                aria-label="Follow-up message editor"
                className="w-full rounded-2xl bg-white/90 border border-black/12 p-4 font-mono text-xs leading-relaxed text-[#2A1C14] focus:outline-none focus:ring-2 focus:ring-[#2A1C14]"
              />

              {followUpError && (
                <div
                  role="alert"
                  className="text-xs text-[#A63A2B] bg-[#A63A2B]/5 border border-[#A63A2B]/30 rounded-xl p-3 flex items-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{followUpError}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleGenerateFollowUpAI}
                  disabled={isGeneratingFollowUp}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-black/15 bg-white hover:bg-neutral-50 text-xs font-mono text-[#2A1C14] cursor-pointer disabled:opacity-50"
                >
                  {isGeneratingFollowUp ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  Polish with AI
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyFollowUp}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-black/15 bg-white hover:bg-neutral-50 text-xs font-mono text-[#2A1C14] cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Copy Message
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadFollowUp}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2A1C14] hover:bg-neutral-800 text-white text-xs font-mono cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download .txt
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
