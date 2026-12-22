import { useState } from 'react';
import { Calendar, CheckCircle2, Download, ExternalLink, Unlink, X } from 'lucide-react';
import type { MeetingTask } from '../types/meeting';
import {
  buildGoogleCalendarEventUrl,
  downloadIcsFile,
  type GoogleCalendarConfig,
} from '../utils/googleCalendar';

interface GoogleCalendarModalProps {
  open: boolean;
  config: GoogleCalendarConfig;
  tasks: MeetingTask[];
  meetingTitle: string;
  onSaveConfig: (next: GoogleCalendarConfig) => void;
  onSyncNow: (overrideConfig?: GoogleCalendarConfig) => Promise<void>;
  onClose: () => void;
}

export function GoogleCalendarModal({
  open,
  config,
  tasks,
  meetingTitle,
  onSaveConfig,
  onSyncNow,
  onClose,
}: GoogleCalendarModalProps) {
  const [email, setEmail] = useState(config.email);
  const [accessToken, setAccessToken] = useState(config.accessToken);
  const [autoSync, setAutoSync] = useState(config.autoSync);
  const [syncing, setSyncing] = useState(false);

  if (!open) return null;

  const activeTasks = tasks.filter((t) => t.status !== 'rejected');

  const handleLinkAndSave = () => {
    const next: GoogleCalendarConfig = {
      ...config,
      linked: true,
      email: email.trim() || 'Connected Calendar',
      accessToken: accessToken.trim(),
      autoSync,
    };
    onSaveConfig(next);
  };

  const handleUnlink = () => {
    onSaveConfig({
      linked: false,
      email: '',
      accessToken: '',
      autoSync: false,
      syncedTaskIds: [],
    });
    setEmail('');
    setAccessToken('');
  };

  const handleSync = async () => {
    setSyncing(true);
    try {
      const next: GoogleCalendarConfig = {
        ...config,
        linked: true,
        email: email.trim() || config.email || 'Connected Calendar',
        accessToken: accessToken.trim(),
        autoSync,
      };
      onSaveConfig(next);
      await onSyncNow(next);
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gcal-modal-title"
    >
      <div className="glass-hero-card rounded-3xl w-full max-w-lg p-6 sm:p-7 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-black/10">
          <div>
            <p className="font-mono text-[11px] text-neutral-500 tracking-wider uppercase">
              Calendar Integration
            </p>
            <h2
              id="gcal-modal-title"
              className="font-dot text-2xl text-[#2A1C14] mt-1 flex items-center gap-2"
            >
              <Calendar className="w-5 h-5" />
              GOOGLE CALENDAR
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-black/5 text-neutral-700 cursor-pointer"
            aria-label="Close Google Calendar modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-black/[0.045] font-mono text-[11px]">
            <span className="inline-flex items-center gap-2">
              {config.linked ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-[#2A1C14]" />
              ) : (
                <span className="w-2 h-2 rounded-full bg-[#A63A2B]" />
              )}
              {config.linked ? `LINKED (${config.email})` : 'NOT LINKED'}
            </span>
            {config.lastSyncedAt && (
              <span className="text-neutral-500">
                Synced {new Date(config.lastSyncedAt).toLocaleTimeString()}
              </span>
            )}
          </div>

          <div>
            <label className="block font-mono text-[11px] text-neutral-600 uppercase tracking-wider mb-1">
              Google Calendar Account Email
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@gmail.com"
              className="w-full px-3 py-2 rounded-xl border border-black/15 bg-white/85 text-xs font-mono text-[#2A1C14] focus:outline-none focus:ring-2 focus:ring-[#2A1C14]"
            />
          </div>

          <div>
            <label className="block font-mono text-[11px] text-neutral-600 uppercase tracking-wider mb-1">
              OAuth Access Token (Optional — Direct Auto-Push)
            </label>
            <input
              type="password"
              value={accessToken}
              onChange={(e) => setAccessToken(e.target.value)}
              placeholder="ya29... (blank uses Quick-Link & .ics sync)"
              className="w-full px-3 py-2 rounded-xl border border-black/15 bg-white/85 text-xs font-mono text-[#2A1C14] focus:outline-none focus:ring-2 focus:ring-[#2A1C14]"
            />
          </div>

          <label className="flex items-start gap-3 p-3 rounded-xl border border-black/12 bg-white/60 cursor-pointer">
            <input
              type="checkbox"
              checked={autoSync}
              onChange={(e) => setAutoSync(e.target.checked)}
              className="mt-0.5 accent-[#2A1C14]"
            />
            <span className="text-xs text-[#2A1C14] leading-snug">
              <strong>Auto-update Google Calendar</strong> whenever a task is approved,
              updated, or given a deadline.
            </span>
          </label>

          <div className="flex flex-wrap gap-2 pt-2">
            <button
              type="button"
              onClick={handleLinkAndSave}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#2A1C14] hover:bg-neutral-800 text-white text-xs font-mono cursor-pointer"
            >
              <Calendar className="w-3.5 h-3.5" />
              {config.linked ? 'Save Settings' : 'Link Google Calendar'}
            </button>

            <button
              type="button"
              disabled={syncing || activeTasks.length === 0}
              onClick={handleSync}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-black/15 bg-white/85 hover:bg-white text-[#2A1C14] text-xs font-mono cursor-pointer disabled:opacity-50"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              {syncing ? 'Syncing…' : `Sync ${activeTasks.length} Tasks`}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-black/10">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={activeTasks.length === 0}
                onClick={() => downloadIcsFile(activeTasks, meetingTitle)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-black/15 bg-white/80 hover:bg-white text-[11px] font-mono text-[#2A1C14] cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3 h-3" />
                Download .ics
              </button>
              {activeTasks[0] && (
                <a
                  href={buildGoogleCalendarEventUrl(activeTasks[0], meetingTitle)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-black/15 bg-white/80 hover:bg-white text-[11px] font-mono text-[#2A1C14]"
                >
                  Open Calendar
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>

            {config.linked && (
              <button
                type="button"
                onClick={handleUnlink}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-mono text-[#A63A2B] hover:bg-[#A63A2B]/10 cursor-pointer"
              >
                <Unlink className="w-3 h-3" />
                Unlink
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
