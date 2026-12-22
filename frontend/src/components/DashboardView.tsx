import {
  ArrowRight,
  AlertCircle,
  Plus,
  ShieldCheck,
  Clock,
  CheckCircle2,
  UserX,
} from 'lucide-react';
import type { AppView, MeetingRecord } from '../types/meeting';
import {
  computeDashboardMetrics,
  isTaskOverdue,
  isTaskUnassigned,
} from '../utils/meetingLogic';

interface DashboardViewProps {
  meetings: MeetingRecord[];
  onNavigate: (view: AppView) => void;
  onSelectMeeting: (meetingId: string, highlightSentenceId?: string) => void;
  onOpenSampleDemo: () => void;
  onOpenPrivacy: () => void;
}

export function DashboardView({
  meetings,
  onNavigate,
  onSelectMeeting,
  onOpenSampleDemo,
  onOpenPrivacy,
}: DashboardViewProps) {
  const metrics = computeDashboardMetrics(meetings);
  const allTasks = meetings.flatMap((m) =>
    m.tasks.map((t) => ({ ...t, meetingTitle: m.title, meetingDate: m.date }))
  );

  const upcomingOrFlaggedTasks = allTasks
    .filter((t) => t.status !== 'completed' && t.status !== 'rejected')
    .sort((a, b) => {
      const aOverdue = isTaskOverdue(a) ? 0 : 1;
      const bOverdue = isTaskOverdue(b) ? 0 : 1;
      if (aOverdue !== bOverdue) return aOverdue - bOverdue;
      const aUn = isTaskUnassigned(a) ? 0 : 1;
      const bUn = isTaskUnassigned(b) ? 0 : 1;
      if (aUn !== bUn) return aUn - bUn;
      return (a.deadlineIso || '9999').localeCompare(b.deadlineIso || '9999');
    })
    .slice(0, 6);

  const recentDecisions = meetings
    .flatMap((m) =>
      m.decisions
        .filter((d) => d.status === 'confirmed')
        .map((d) => ({ ...d, meetingTitle: m.title, meetingDate: m.date }))
    )
    .slice(0, 5);

  const progressSegments = [
    { label: 'Completed', value: metrics.completedTasks, shade: 'bg-[#2A1C14]' },
    { label: 'In Progress', value: metrics.inProgressTasks, shade: 'bg-neutral-600' },
    { label: 'Pending', value: metrics.pendingTasks, shade: 'bg-neutral-400' },
    { label: 'Draft Review', value: metrics.draftTasks, shade: 'bg-neutral-300' },
  ];
  const segmentTotal = Math.max(
    1,
    progressSegments.reduce((sum, s) => sum + s.value, 0)
  );

  return (
    <main className="mx-auto max-w-[1200px] px-4 sm:px-6 pt-8 pb-20">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-black/10">
        <div>
          <p className="font-mono text-[11px] tracking-[0.14em] text-neutral-500">
            WORKSPACE OVERVIEW
          </p>
          <h1 className="font-dot text-[30px] sm:text-[36px] text-[#2A1C14] leading-tight mt-1">
            DASHBOARD
          </h1>
          <p className="text-sm text-neutral-600 mt-1">
            All metrics calculated live from your stored meetings ·{' '}
            <button
              type="button"
              onClick={onOpenPrivacy}
              className="underline underline-offset-4 hover:text-[#2A1C14] cursor-pointer"
            >
              Local browser storage
            </button>
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onOpenSampleDemo}
            className="px-4 py-2.5 rounded-xl border border-black/15 bg-white/75 hover:bg-white text-[#2A1C14] font-mono text-[11px] tracking-wider transition-colors cursor-pointer whitespace-nowrap"
          >
            Load Sample Demo
          </button>
          <button
            type="button"
            onClick={() => onNavigate('analyze')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#2A1C14] hover:bg-neutral-800 text-white font-mono text-[11px] tracking-wider transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Analyze Meeting
          </button>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <section
        className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-6"
        aria-label="Meeting and task statistics"
      >
        {[
          { label: 'Meetings', value: metrics.totalMeetings, sub: `${metrics.confirmedDecisions} confirmed decisions` },
          { label: 'Total Tasks', value: metrics.totalTasks, sub: `${metrics.approvedTasks} approved · ${metrics.draftTasks} drafts` },
          { label: 'Completed', value: metrics.completedTasks, sub: `${metrics.completionRate}% of approved tasks` },
          {
            label: 'Needs Attention',
            value: metrics.unassignedTasks + metrics.overdueTasks,
            sub: `${metrics.unassignedTasks} unassigned · ${metrics.overdueTasks} overdue`,
            alert: metrics.unassignedTasks > 0 || metrics.overdueTasks > 0,
          },
        ].map((kpi) => (
          <div key={kpi.label} className="glass-shell rounded-2xl p-5">
            <p className="font-mono text-[11px] tracking-wider text-neutral-500">
              {kpi.label.toUpperCase()}
            </p>
            <p
              className={`font-dot text-[38px] leading-none mt-2 tabular-nums ${
                kpi.alert ? 'text-[#A63A2B]' : 'text-[#2A1C14]'
              }`}
            >
              {String(kpi.value).padStart(2, '0')}
            </p>
            <p className="text-xs text-neutral-600 mt-2 tabular-nums">{kpi.sub}</p>
          </div>
        ))}
      </section>

      {/* Task Distribution Bar */}
      <section className="glass-shell rounded-3xl p-6 mt-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <h2 className="font-mono text-[12px] tracking-[0.12em] text-[#2A1C14]">
            TASK COMPLETION &amp; STATUS BREAKDOWN
          </h2>
          <span className="font-mono text-xs text-neutral-500 tabular-nums">
            {metrics.pendingTasks} Pending · {metrics.inProgressTasks} In Progress ·{' '}
            {metrics.completedTasks} Completed · {metrics.draftTasks} Draft
          </span>
        </div>

        <div
          className="h-6 rounded-xl bg-black/[0.06] overflow-hidden flex p-1 gap-1"
          role="img"
          aria-label={`Task breakdown: ${metrics.completedTasks} completed, ${metrics.inProgressTasks} in progress, ${metrics.pendingTasks} pending, ${metrics.draftTasks} draft`}
        >
          {metrics.totalTasks === 0 ? (
            <div className="w-full h-full flex items-center justify-center font-mono text-[10px] text-neutral-500">
              No tasks recorded yet
            </div>
          ) : (
            progressSegments.map(
              (seg) =>
                seg.value > 0 && (
                  <div
                    key={seg.label}
                    className={`${seg.shade} h-full rounded-md transition-all duration-300`}
                    style={{ width: `${(seg.value / segmentTotal) * 100}%` }}
                    title={`${seg.label}: ${seg.value}`}
                  />
                )
            )
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 text-xs">
          {progressSegments.map((seg) => (
            <div key={seg.label} className="flex items-center justify-between border-t border-black/8 pt-2.5">
              <span className="flex items-center gap-2 text-neutral-600">
                <span className={`w-2.5 h-2.5 rounded-sm ${seg.shade}`} aria-hidden="true" />
                {seg.label}
              </span>
              <span className="font-mono font-medium text-[#2A1C14] tabular-nums">
                {seg.value}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Empty State when no meetings exist */}
      {meetings.length === 0 ? (
        <section className="glass-hero-card rounded-3xl p-10 mt-6 text-center">
          <h2 className="font-dot text-2xl text-[#2A1C14]">NO MEETINGS YET</h2>
          <p className="text-sm text-neutral-600 max-w-md mx-auto mt-2">
            Paste a meeting transcript, upload an audio clip, or load the official
            sample meeting to see evidence-backed task extraction in action.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 mt-6">
            <button
              type="button"
              onClick={() => onNavigate('analyze')}
              className="px-5 py-2.5 rounded-xl bg-[#2A1C14] text-white font-mono text-xs tracking-wider cursor-pointer"
            >
              Analyze First Meeting
            </button>
            <button
              type="button"
              onClick={onOpenSampleDemo}
              className="px-5 py-2.5 rounded-xl border border-black/15 bg-white text-[#2A1C14] font-mono text-xs tracking-wider cursor-pointer"
            >
              Load Sample Demo
            </button>
          </div>
        </section>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mt-6 items-start">
          {/* Left Column: Recent Meetings */}
          <section className="lg:col-span-7 glass-shell rounded-3xl p-6">
            <div className="flex items-center justify-between pb-4 border-b border-black/10">
              <h2 className="font-mono text-[12px] tracking-[0.12em] text-[#2A1C14]">
                RECENT MEETINGS
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('analyze')}
                className="text-xs font-mono text-neutral-600 hover:text-[#2A1C14] cursor-pointer"
              >
                + New
              </button>
            </div>

            <div className="divide-y divide-black/8 mt-2">
              {meetings.map((m) => {
                const approvedCount = m.tasks.filter(
                  (t) => t.approved && t.status !== 'rejected'
                ).length;
                const draftCount = m.tasks.filter((t) => t.status === 'draft').length;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onSelectMeeting(m.id)}
                    className="w-full py-4 text-left flex items-start justify-between gap-4 hover:bg-black/[0.025] -mx-2 px-2 rounded-xl transition-colors cursor-pointer group"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[15px] font-semibold text-[#2A1C14] truncate">
                          {m.title}
                        </span>
                        <span className="font-mono text-[10px] text-neutral-500">
                          {m.isDemo ? '· DEMO DATA' : '· LIVE AI'}
                        </span>
                      </div>
                      <p className="text-xs text-neutral-500 mt-1 tabular-nums">
                        {m.date}
                        {m.team ? ` · ${m.team}` : ''} · {m.decisions.length}{' '}
                        {m.decisions.length === 1 ? 'decision' : 'decisions'} ·{' '}
                        {approvedCount} approved / {draftCount} draft
                      </p>
                      <p className="text-xs text-neutral-600 mt-1.5 line-clamp-2">
                        {m.executiveSummary}
                      </p>
                    </div>
                    <ArrowRight className="w-4 h-4 text-neutral-400 group-hover:text-[#2A1C14] group-hover:translate-x-0.5 transition-all shrink-0 mt-1" />
                  </button>
                );
              })}
            </div>
          </section>

          {/* Right Column: Action Queue & Decisions */}
          <div className="lg:col-span-5 flex flex-col gap-6">
            <section className="hardware-dark rounded-3xl p-6 poly-surface">
              <div className="flex items-center justify-between pb-4 border-b border-white/10">
                <h2 className="font-mono text-[12px] tracking-[0.12em] text-white">
                  PRIORITY &amp; UNASSIGNED QUEUE
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('tasks')}
                  className="text-xs font-mono text-neutral-400 hover:text-white cursor-pointer"
                >
                  View all
                </button>
              </div>

              {upcomingOrFlaggedTasks.length === 0 ? (
                <div className="py-8 text-center text-neutral-400 text-xs">
                  <CheckCircle2 className="w-5 h-5 mx-auto mb-2 text-neutral-500" />
                  All active tasks are resolved.
                </div>
              ) : (
                <div className="divide-y divide-white/10 mt-1">
                  {upcomingOrFlaggedTasks.map((t) => {
                    const unassigned = isTaskUnassigned(t);
                    const overdue = isTaskOverdue(t);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => onSelectMeeting(t.meetingId, t.sourceSentenceId)}
                        className="w-full py-3 text-left hover:bg-white/5 -mx-2 px-2 rounded-xl transition-colors cursor-pointer"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <p className="text-[13px] font-medium text-white leading-snug">
                            {t.description}
                          </p>
                          {overdue ? (
                            <AlertCircle className="w-3.5 h-3.5 text-[#E5967B] shrink-0 mt-0.5" aria-label="Overdue" />
                          ) : unassigned ? (
                            <UserX className="w-3.5 h-3.5 text-[#E5967B] shrink-0 mt-0.5" aria-label="Unassigned" />
                          ) : (
                            <Clock className="w-3.5 h-3.5 text-neutral-400 shrink-0 mt-0.5" aria-label="Pending" />
                          )}
                        </div>
                        <p
                          className={`font-mono text-[10px] mt-1 ${
                            overdue || unassigned ? 'text-[#EDAA92]' : 'text-neutral-400'
                          }`}
                        >
                          {t.owner} · {t.deadline}
                          {!t.approved ? ' · DRAFT' : ''}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="glass-shell rounded-3xl p-6">
              <div className="flex items-center justify-between pb-4 border-b border-black/10">
                <h2 className="font-mono text-[12px] tracking-[0.12em] text-[#2A1C14]">
                  RECENT DECISIONS
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('memory')}
                  className="text-xs font-mono text-neutral-500 hover:text-[#2A1C14] cursor-pointer"
                >
                  Open memory
                </button>
              </div>
              {recentDecisions.length === 0 ? (
                <p className="text-xs text-neutral-500 py-6 text-center">
                  No confirmed decisions recorded yet.
                </p>
              ) : (
                <div className="divide-y divide-black/8 mt-1">
                  {recentDecisions.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => onSelectMeeting(d.meetingId, d.sourceSentenceId)}
                      className="w-full py-3 text-left hover:bg-black/[0.025] -mx-2 px-2 rounded-xl transition-colors cursor-pointer"
                    >
                      <p className="text-[13px] font-medium text-[#2A1C14]">{d.text}</p>
                      <p className="font-mono text-[10px] text-neutral-500 mt-1">
                        {d.meetingTitle} · {d.meetingDate}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* Subtle honesty footer */}
      <div className="mt-8 flex items-center gap-2 text-xs text-neutral-500">
        <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>
          Data is stored locally in this browser. Sample meetings are explicitly tagged as
          DEMO DATA.
        </span>
      </div>
    </main>
  );
}
