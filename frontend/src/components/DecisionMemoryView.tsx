import { useMemo, useState } from 'react';
import { ArrowRight, Link2, Mic, Search, Trash2 } from 'lucide-react';
import type { DecisionStatus, MeetingRecord } from '../types/meeting';

interface DecisionMemoryViewProps {
  meetings: MeetingRecord[];
  onUpdateDecisionStatus: (
    meetingId: string,
    decisionId: string,
    status: DecisionStatus
  ) => void;
  onSelectMeeting: (meetingId: string, highlightSentenceId?: string) => void;
}

export function DecisionMemoryView({
  meetings,
  onUpdateDecisionStatus,
  onSelectMeeting,
}: DecisionMemoryViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | DecisionStatus>('all');

  const filteredMeetings = useMemo(() => {
    const q = search.trim().toLowerCase();
    const sorted = [...meetings].sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt)
    );
    if (!q) return sorted;
    return sorted.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        m.date.toLowerCase().includes(q) ||
        (m.team || '').toLowerCase().includes(q) ||
        m.participants.join(' ').toLowerCase().includes(q) ||
        m.executiveSummary.toLowerCase().includes(q) ||
        m.rawTranscript.toLowerCase().includes(q)
    );
  }, [meetings, search]);

  const records = useMemo(() => {
    return meetings.flatMap((m) =>
      m.decisions.map((d) => ({
        ...d,
        meetingTitle: m.title,
        meetingDate: m.date,
        isDemo: m.isDemo,
      }))
    );
  }, [meetings]);

  const proposals = useMemo(() => {
    return meetings.flatMap((m) =>
      m.suggestions.map((text, idx) => ({
        id: `${m.id}_sug_${idx}`,
        meetingId: m.id,
        meetingTitle: m.title,
        meetingDate: m.date,
        text,
      }))
    );
  }, [meetings]);

  const filteredDecisions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((d) => {
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (
        q &&
        !(
          d.text.toLowerCase().includes(q) ||
          d.meetingTitle.toLowerCase().includes(q) ||
          d.sourceQuote.toLowerCase().includes(q) ||
          d.peopleInvolved.join(' ').toLowerCase().includes(q)
        )
      ) {
        return false;
      }
      return true;
    });
  }, [records, search, statusFilter]);

  const filteredProposals = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return proposals;
    return proposals.filter(
      (p) =>
        p.text.toLowerCase().includes(q) ||
        p.meetingTitle.toLowerCase().includes(q)
    );
  }, [proposals, search]);

  return (
    <main className="mx-auto max-w-[1200px] px-4 sm:px-6 pt-8 pb-24">
      <div className="pb-6 border-b border-black/10">
        <p className="font-mono text-[11px] tracking-[0.14em] text-neutral-500">
          RECORDED ARCHIVE &amp; MEMORY
        </p>
        <h1 className="font-dot text-[30px] sm:text-[36px] text-[#2A1C14] leading-tight mt-1">
          SESSIONS
        </h1>
        <p className="text-sm text-neutral-600 mt-1">
          All previous sessions, recorded transcripts, and searchable decision memory.
        </p>
      </div>

      {/* Search & Filter */}
      <section className="glass-shell rounded-3xl p-4 sm:p-5 mt-6 flex flex-col md:flex-row gap-3 md:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search sessions, decisions, quotes, or participants…"
            aria-label="Search sessions"
            className="w-full h-10 rounded-xl bg-white/90 border border-black/12 pl-9 pr-3 text-xs text-[#2A1C14] focus:outline-none focus:ring-2 focus:ring-[#2A1C14]"
          />
        </div>

        <div className="flex flex-wrap gap-1.5" role="tablist">
          {(['all', 'confirmed', 'proposed', 'revisited', 'superseded'] as const).map(
            (st) => (
              <button
                key={st}
                type="button"
                role="tab"
                aria-selected={statusFilter === st}
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-lg text-xs font-mono capitalize cursor-pointer ${
                  statusFilter === st
                    ? 'bg-[#2A1C14] text-white'
                    : 'bg-black/[0.045] text-neutral-600 hover:text-[#2A1C14]'
                }`}
              >
                {st}
              </button>
            )
          )}
        </div>
      </section>

      {/* Previous Sessions Archive */}
      <section className="glass-hero-card rounded-3xl mt-6 p-6">
        <h2 className="font-mono text-[11px] tracking-[0.14em] text-[#2A1C14] pb-4 border-b border-black/10">
          PREVIOUS SESSIONS ({filteredMeetings.length})
        </h2>

        {filteredMeetings.length === 0 ? (
          <div className="py-10 text-center">
            <p className="font-dot text-xl text-[#2A1C14]">NO RECORDED SESSIONS</p>
            <p className="text-xs text-neutral-500 mt-2 max-w-md mx-auto">
              Use <span className="font-mono">Analyze</span> or tap the bottom-right{' '}
              <span className="font-mono">Relation</span> mic button to capture your
              first live session.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-black/8">
            {filteredMeetings.map((m) => {
              const activeTaskCount = m.tasks.filter(
                (t) => t.status !== 'rejected'
              ).length;
              return (
                <div
                  key={m.id}
                  className="py-5 flex flex-col md:flex-row md:items-start justify-between gap-4"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[15px] font-bold text-[#2A1C14]">
                        {m.title}
                      </p>
                      <span className="px-2 py-0.5 rounded-md bg-black/[0.06] font-mono text-[10px] uppercase text-[#463325]">
                        {m.sourceMode === 'audio' ? (
                          <span className="inline-flex items-center gap-1">
                            <Mic className="w-2.5 h-2.5" /> Audio
                          </span>
                        ) : m.sourceMode === 'file' ? (
                          'File'
                        ) : (
                          'Transcript'
                        )}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-black/[0.06] font-mono text-[10px] uppercase text-[#463325]">
                        {m.language}
                      </span>
                      {m.audioDeleted && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#A63A2B]/10 font-mono text-[10px] text-[#A63A2B]">
                          <Trash2 className="w-2.5 h-2.5" /> Audio Deleted
                        </span>
                      )}
                      {m.isDemo && (
                        <span className="px-2 py-0.5 rounded-md border border-black/15 font-mono text-[10px] text-neutral-500">
                          DEMO
                        </span>
                      )}
                    </div>

                    <p className="font-mono text-[11px] text-neutral-500 mt-1 tabular-nums">
                      {m.date} · {m.transcript.length} lines · {m.decisions.length}{' '}
                      decisions · {activeTaskCount} tasks
                      {m.participants.length > 0
                        ? ` · ${m.participants.slice(0, 4).join(', ')}`
                        : ''}
                    </p>

                    {m.executiveSummary && (
                      <p className="mt-2 text-xs text-neutral-600 line-clamp-2 leading-relaxed">
                        {m.executiveSummary}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectMeeting(m.id)}
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-[#2A1C14] hover:bg-neutral-800 text-white text-[11px] font-mono tracking-wide cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    Open Session
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Confirmed Decision Register */}
      <section className="glass-shell rounded-3xl mt-6 p-6">
        <h2 className="font-mono text-[11px] tracking-[0.14em] text-[#2A1C14] pb-4 border-b border-black/10">
          DECISION REGISTER ({filteredDecisions.length})
        </h2>

        {filteredDecisions.length === 0 ? (
          <div className="py-10 text-center">
            <p className="font-dot text-xl text-[#2A1C14]">NO DECISIONS FOUND</p>
            <p className="text-xs text-neutral-500 mt-2 max-w-md mx-auto">
              Save and analyze a session to build a searchable record of confirmed
              decisions.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-black/8">
            {filteredDecisions.map((d) => (
              <div
                key={d.id}
                className="py-5 flex flex-col md:flex-row md:items-start justify-between gap-4"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-semibold text-[#2A1C14]">
                    {d.text}
                  </p>
                  <p className="font-mono text-[11px] text-neutral-500 mt-1 tabular-nums">
                    {d.meetingTitle} · {d.meetingDate}
                    {d.isDemo ? ' · DEMO DATA' : ''}
                    {d.peopleInvolved.length > 0
                      ? ` · Involved: ${d.peopleInvolved.join(', ')}`
                      : ''}
                  </p>
                  {d.sourceQuote && (
                    <p className="mt-2.5 text-xs italic text-neutral-600 bg-black/[0.035] rounded-xl px-3 py-2">
                      &ldquo;{d.sourceQuote}&rdquo;
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <select
                    aria-label={`Decision status for ${d.text}`}
                    value={d.status}
                    onChange={(e) =>
                      onUpdateDecisionStatus(
                        d.meetingId,
                        d.id,
                        e.target.value as DecisionStatus
                      )
                    }
                    className="h-8 rounded-lg border border-black/15 bg-white px-2.5 text-[11px] font-mono text-[#2A1C14]"
                  >
                    <option value="confirmed">Confirmed</option>
                    <option value="proposed">Proposed</option>
                    <option value="revisited">Revisited</option>
                    <option value="superseded">Superseded</option>
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      onSelectMeeting(d.meetingId, d.sourceSentenceId)
                    }
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-black/15 bg-white/85 hover:bg-white text-[11px] font-mono text-[#2A1C14] cursor-pointer whitespace-nowrap"
                  >
                    <Link2 className="w-3 h-3" />
                    Transcript
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Separate Proposals / Unconfirmed Discussion Memory */}
      {filteredProposals.length > 0 && (
        <section className="glass-shell rounded-3xl mt-6 p-6">
          <h2 className="font-mono text-[11px] tracking-[0.14em] text-neutral-500 pb-4 border-b border-black/10">
            OPEN SUGGESTIONS &amp; PROPOSALS (NOT CONFIRMED DECISIONS)
          </h2>
          <div className="divide-y divide-black/8">
            {filteredProposals.map((p) => (
              <div key={p.id} className="py-3.5 flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm text-neutral-700">{p.text}</p>
                  <p className="font-mono text-[10px] text-neutral-500 mt-1">
                    {p.meetingTitle} · {p.meetingDate}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectMeeting(p.meetingId)}
                  className="text-[11px] font-mono text-[#2A1C14] underline underline-offset-4 cursor-pointer shrink-0"
                >
                  Open
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
