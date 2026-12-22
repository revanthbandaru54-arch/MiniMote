import { useMemo, useState } from 'react';
import {
  Search,
  Link2,
  Download,
  UserX,
  Calendar,
  Copy,
  Check,
} from 'lucide-react';
import type { MeetingRecord, MeetingTask, TaskStatus } from '../types/meeting';
import {
  formatTasksCsv,
  formatTasksMarkdown,
  isTaskOverdue,
  isTaskUnassigned,
} from '../utils/meetingLogic';
import {
  buildGoogleCalendarEventUrl,
  type GoogleCalendarConfig,
} from '../utils/googleCalendar';

interface TasksViewProps {
  meetings: MeetingRecord[];
  calendarConfig: GoogleCalendarConfig;
  onOpenCalendarModal: (meetingTitle?: string) => void;
  onUpdateTask: (meetingId: string, taskId: string, patch: Partial<MeetingTask>) => void;
  onSelectMeeting: (meetingId: string, highlightSentenceId?: string) => void;
  onToast: (message: string) => void;
}

type FilterBucket =
  | 'all'
  | 'approved'
  | 'draft'
  | 'pending'
  | 'in_progress'
  | 'completed'
  | 'unassigned'
  | 'overdue';

export function TasksView({
  meetings,
  calendarConfig,
  onOpenCalendarModal,
  onUpdateTask,
  onSelectMeeting,
  onToast,
}: TasksViewProps) {
  const [search, setSearch] = useState('');
  const [bucket, setBucket] = useState<FilterBucket>('all');
  const [meetingFilter, setMeetingFilter] = useState('all');
  const [ownerFilter, setOwnerFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'deadline' | 'priority' | 'recent'>('deadline');

  const allTasks = useMemo(
    () =>
      meetings.flatMap((m) =>
        m.tasks
          .filter((t) => t.status !== 'rejected')
          .map((t) => ({ ...t, meetingTitle: m.title, meetingDate: m.date }))
      ),
    [meetings]
  );

  const uniqueOwners = useMemo(() => {
    const set = new Set(allTasks.map((t) => t.owner));
    return Array.from(set).sort();
  }, [allTasks]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = allTasks.filter((t) => {
      if (meetingFilter !== 'all' && t.meetingId !== meetingFilter) return false;
      if (ownerFilter !== 'all' && t.owner !== ownerFilter) return false;
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (bucket === 'approved' && !t.approved) return false;
      if (bucket === 'draft' && t.status !== 'draft') return false;
      if (bucket === 'pending' && t.status !== 'pending') return false;
      if (bucket === 'in_progress' && t.status !== 'in_progress') return false;
      if (bucket === 'completed' && t.status !== 'completed') return false;
      if (bucket === 'unassigned' && !isTaskUnassigned(t)) return false;
      if (bucket === 'overdue' && !isTaskOverdue(t)) return false;
      if (
        q &&
        !(
          t.description.toLowerCase().includes(q) ||
          t.owner.toLowerCase().includes(q) ||
          t.meetingTitle.toLowerCase().includes(q) ||
          t.sourceQuote.toLowerCase().includes(q)
        )
      ) {
        return false;
      }
      return true;
    });

    const priorityRank = { high: 0, medium: 1, low: 2 };
    return [...list].sort((a, b) => {
      if (sortBy === 'priority') {
        return priorityRank[a.priority] - priorityRank[b.priority];
      }
      if (sortBy === 'recent') {
        return b.updatedAt.localeCompare(a.updatedAt);
      }
      return (a.deadlineIso || '9999').localeCompare(b.deadlineIso || '9999');
    });
  }, [allTasks, bucket, meetingFilter, ownerFilter, priorityFilter, search, sortBy]);

  const handleCopyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(formatTasksMarkdown(filtered));
      onToast('Copied filtered tasks as Markdown checklist.');
    } catch {
      onToast('Unable to copy automatically.');
    }
  };

  const handleDownloadCsv = () => {
    const csv = formatTasksCsv(filtered);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'minimote-tasks.csv';
    a.click();
    URL.revokeObjectURL(url);
    onToast('Exported filtered tasks to CSV.');
  };

  const buckets: Array<{ id: FilterBucket; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'approved', label: 'Approved' },
    { id: 'draft', label: 'Drafts' },
    { id: 'pending', label: 'Pending' },
    { id: 'in_progress', label: 'In Progress' },
    { id: 'completed', label: 'Completed' },
    { id: 'unassigned', label: 'Unassigned' },
    { id: 'overdue', label: 'Overdue' },
  ];

  return (
    <main className="mx-auto max-w-[1200px] px-4 sm:px-6 pt-8 pb-20">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-black/10">
        <div>
          <p className="font-mono text-[11px] tracking-[0.14em] text-neutral-500">
            CENTRAL ACTION BOARD
          </p>
          <h1 className="font-dot text-[30px] sm:text-[36px] text-[#2A1C14] leading-tight mt-1">
            TASK BOARD
          </h1>
          <p className="text-sm text-neutral-600 mt-1 tabular-nums">
            Showing {filtered.length} of {allTasks.length} active tasks across{' '}
            {meetings.length} meetings.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenCalendarModal('Minimote Tasks')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border font-mono text-[11px] cursor-pointer whitespace-nowrap ${
              calendarConfig.linked
                ? 'border-[#2A1C14]/35 bg-[#2A1C14]/8 text-[#1E130D]'
                : 'border-black/15 bg-white/80 hover:bg-white text-[#2A1C14]'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            {calendarConfig.linked
              ? calendarConfig.autoSync
                ? 'Calendar Auto-Sync ON'
                : 'Google Calendar Linked'
              : 'Link Google Calendar'}
          </button>
          <button
            type="button"
            onClick={handleCopyMarkdown}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-black/15 bg-white/80 hover:bg-white font-mono text-[11px] text-[#2A1C14] cursor-pointer whitespace-nowrap"
          >
            <Copy className="w-3.5 h-3.5" />
            Copy Markdown
          </button>
          <button
            type="button"
            onClick={handleDownloadCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#2A1C14] hover:bg-neutral-800 text-white font-mono text-[11px] cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <section className="glass-shell rounded-3xl p-4 sm:p-5 mt-6 space-y-4">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Task status filter">
          {buckets.map((b) => (
            <button
              key={b.id}
              type="button"
              role="tab"
              aria-selected={bucket === b.id}
              onClick={() => setBucket(b.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-mono transition-colors cursor-pointer whitespace-nowrap ${
                bucket === b.id
                  ? 'bg-[#2A1C14] text-white'
                  : 'bg-black/[0.045] text-neutral-600 hover:text-[#2A1C14]'
              }`}
            >
              {b.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="relative lg:col-span-2">
            <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tasks, owners, or quotes…"
              aria-label="Search tasks"
              className="w-full h-9 rounded-xl bg-white/90 border border-black/12 pl-9 pr-3 text-xs text-[#2A1C14] focus:outline-none focus:ring-2 focus:ring-[#2A1C14]"
            />
          </div>

          <select
            aria-label="Filter by meeting"
            value={meetingFilter}
            onChange={(e) => setMeetingFilter(e.target.value)}
            className="h-9 rounded-xl bg-white/90 border border-black/12 px-2.5 text-xs text-[#2A1C14]"
          >
            <option value="all">All meetings</option>
            {meetings.map((m) => (
              <option key={m.id} value={m.id}>
                {m.title}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by owner"
            value={ownerFilter}
            onChange={(e) => setOwnerFilter(e.target.value)}
            className="h-9 rounded-xl bg-white/90 border border-black/12 px-2.5 text-xs text-[#2A1C14]"
          >
            <option value="all">All owners</option>
            {uniqueOwners.map((owner) => (
              <option key={owner} value={owner}>
                {owner}
              </option>
            ))}
          </select>

          <div className="grid grid-cols-2 gap-2">
            <select
              aria-label="Filter by priority"
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className="h-9 rounded-xl bg-white/90 border border-black/12 px-2 text-xs text-[#2A1C14]"
            >
              <option value="all">Any priority</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
            <select
              aria-label="Sort tasks"
              value={sortBy}
              onChange={(e) =>
                setSortBy(e.target.value as 'deadline' | 'priority' | 'recent')
              }
              className="h-9 rounded-xl bg-white/90 border border-black/12 px-2 text-xs text-[#2A1C14]"
            >
              <option value="deadline">By due date</option>
              <option value="priority">By priority</option>
              <option value="recent">Recent</option>
            </select>
          </div>
        </div>
      </section>

      {/* Task Rows */}
      <section className="glass-hero-card rounded-3xl mt-6 overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center">
            <p className="font-dot text-xl text-[#2A1C14]">NO MATCHING TASKS</p>
            <p className="text-xs text-neutral-500 mt-1.5">
              Try clearing a filter or analyze a new meeting transcript.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-black/8">
            {filtered.map((t) => {
              const unassigned = isTaskUnassigned(t);
              const overdue = isTaskOverdue(t);
              return (
                <div
                  key={t.id}
                  className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-black/[0.02] transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    {t.approved ? (
                      <input
                        type="checkbox"
                        checked={t.status === 'completed'}
                        onChange={(e) =>
                          onUpdateTask(t.meetingId, t.id, {
                            status: e.target.checked ? 'completed' : 'pending',
                          })
                        }
                        aria-label={`Mark "${t.description}" complete`}
                        className="mt-1 w-4 h-4 accent-[#2A1C14] cursor-pointer shrink-0"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateTask(t.meetingId, t.id, {
                            approved: true,
                            status: 'pending',
                          });
                          onToast('Draft task approved.');
                        }}
                        title="Approve draft task"
                        aria-label={`Approve "${t.description}"`}
                        className="mt-0.5 w-5 h-5 rounded-md border border-black/25 bg-white hover:bg-[#2A1C14] hover:text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                      >
                        <Check className="w-3 h-3" />
                      </button>
                    )}

                    <div className="min-w-0">
                      <p
                        className={`text-sm font-semibold ${
                          t.status === 'completed'
                            ? 'line-through text-neutral-400'
                            : 'text-[#2A1C14]'
                        }`}
                      >
                        {t.description}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs font-mono">
                        <span
                          className={`inline-flex items-center gap-1 ${
                            unassigned ? 'text-[#A63A2B] font-semibold' : 'text-neutral-700'
                          }`}
                        >
                          {unassigned && <UserX className="w-3 h-3" />}
                          {t.owner}
                        </span>
                        <span aria-hidden="true" className="text-neutral-300">
                          ·
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 ${
                            overdue ? 'text-[#A63A2B] font-semibold' : 'text-neutral-600'
                          }`}
                        >
                          <Calendar className="w-3 h-3" />
                          {t.deadline}
                          {overdue ? ' (OVERDUE)' : ''}
                        </span>
                        <span aria-hidden="true" className="text-neutral-300">
                          ·
                        </span>
                        <span className="text-neutral-500 uppercase">{t.priority}</span>
                        <span aria-hidden="true" className="text-neutral-300">
                          ·
                        </span>
                        <span className="text-neutral-500 truncate max-w-[200px]">
                          {t.meetingTitle}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0 pl-7 lg:pl-0">
                    <select
                      aria-label={`Status for ${t.description}`}
                      value={t.status}
                      onChange={(e) => {
                        const next = e.target.value as TaskStatus;
                        onUpdateTask(t.meetingId, t.id, {
                          status: next,
                          approved: next !== 'draft',
                        });
                      }}
                      className="h-8 rounded-lg border border-black/15 bg-white px-2.5 text-[11px] font-mono text-[#2A1C14]"
                    >
                      <option value="draft">Draft</option>
                      <option value="pending">Pending</option>
                      <option value="in_progress">In Progress</option>
                      <option value="completed">Completed</option>
                    </select>

                    <a
                      href={buildGoogleCalendarEventUrl(t, t.meetingTitle)}
                      target="_blank"
                      rel="noreferrer"
                      title="Add this task to Google Calendar"
                      aria-label={`Add ${t.description} to Google Calendar`}
                      className="inline-flex items-center justify-center h-8 w-8 rounded-lg border border-black/15 bg-white/80 hover:bg-white text-[#2A1C14]"
                    >
                      <Calendar className="w-3.5 h-3.5" />
                    </a>

                    <button
                      type="button"
                      onClick={() =>
                        onSelectMeeting(t.meetingId, t.sourceSentenceId)
                      }
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-black/15 bg-white/80 hover:bg-white text-[11px] font-mono text-[#2A1C14] cursor-pointer whitespace-nowrap"
                    >
                      <Link2 className="w-3 h-3" />
                      Source
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}
