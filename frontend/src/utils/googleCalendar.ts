import type { MeetingTask } from '../types/meeting';

export interface GoogleCalendarConfig {
  linked: boolean;
  email: string;
  accessToken: string;
  autoSync: boolean;
  lastSyncedAt?: string;
  syncedTaskIds: string[];
}

const GCAL_STORAGE_KEY = 'minimote_gcal_config_v1';

const DEFAULT_CONFIG: GoogleCalendarConfig = {
  linked: false,
  email: '',
  accessToken: '',
  autoSync: true,
  syncedTaskIds: [],
};

export function loadGoogleCalendarConfig(): GoogleCalendarConfig {
  try {
    const raw = localStorage.getItem(GCAL_STORAGE_KEY);
    if (!raw) return DEFAULT_CONFIG;
    const parsed = JSON.parse(raw) as Partial<GoogleCalendarConfig>;
    return {
      linked: Boolean(parsed.linked),
      email: parsed.email || '',
      accessToken: parsed.accessToken || '',
      autoSync: parsed.autoSync !== undefined ? Boolean(parsed.autoSync) : true,
      lastSyncedAt: parsed.lastSyncedAt,
      syncedTaskIds: Array.isArray(parsed.syncedTaskIds)
        ? parsed.syncedTaskIds
        : [],
    };
  } catch {
    return DEFAULT_CONFIG;
  }
}

export function saveGoogleCalendarConfig(config: GoogleCalendarConfig): void {
  try {
    localStorage.setItem(GCAL_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

function getDateParts(deadlineIso?: string): { start: string; end: string; isoStart: string; isoEnd: string } {
  const base =
    deadlineIso && /^\d{4}-\d{2}-\d{2}$/.test(deadlineIso)
      ? new Date(`${deadlineIso}T00:00:00`)
      : new Date(Date.now() + 24 * 60 * 60 * 1000);
  const next = new Date(base.getTime() + 24 * 60 * 60 * 1000);
  const fmtIso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
  const isoStart = fmtIso(base);
  const isoEnd = fmtIso(next);
  return {
    start: isoStart.replace(/-/g, ''),
    end: isoEnd.replace(/-/g, ''),
    isoStart,
    isoEnd,
  };
}

export function buildGoogleCalendarEventUrl(
  task: MeetingTask,
  meetingTitle?: string
): string {
  const { start, end } = getDateParts(task.deadlineIso);
  const details = [
    meetingTitle ? `Session: ${meetingTitle}` : '',
    `Owner: ${task.owner}`,
    `Deadline: ${task.deadline}`,
    `Status: ${task.status}`,
    task.sourceQuote ? `Evidence: "${task.sourceQuote}"` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `[MiniMote] ${task.description}`,
    details,
    dates: `${start}/${end}`,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function escapeIcs(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

export function buildIcsCalendarFile(
  tasks: MeetingTask[],
  meetingTitle = 'MiniMote Tasks'
): string {
  const stamp = new Date()
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//MiniMote//Google Calendar Sync//EN',
    'CALSCALE:GREGORIAN',
  ];

  for (const task of tasks) {
    const { start, end } = getDateParts(task.deadlineIso);
    const desc = [
      `Owner: ${task.owner}`,
      `Deadline: ${task.deadline}`,
      `Meeting: ${meetingTitle}`,
      task.sourceQuote ? `Quote: ${task.sourceQuote}` : '',
    ]
      .filter(Boolean)
      .join(' | ');
    lines.push(
      'BEGIN:VEVENT',
      `UID:${task.id}@minimote.local`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${start}`,
      `DTEND;VALUE=DATE:${end}`,
      `SUMMARY:${escapeIcs(`[MiniMote] ${task.description}`)}`,
      `DESCRIPTION:${escapeIcs(desc)}`,
      'END:VEVENT'
    );
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function downloadIcsFile(
  tasks: MeetingTask[],
  meetingTitle = 'MiniMote Tasks'
): void {
  const content = buildIcsCalendarFile(tasks, meetingTitle);
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${meetingTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-calendar.ics`;
  a.click();
  URL.revokeObjectURL(url);
}

export interface CalendarSyncResult {
  syncedCount: number;
  mode: 'api' | 'quick_link';
  updatedConfig: GoogleCalendarConfig;
  firstEventUrl?: string;
  errors: string[];
}

export async function syncTasksToGoogleCalendar(
  tasks: MeetingTask[],
  meetingTitle: string,
  config: GoogleCalendarConfig
): Promise<CalendarSyncResult> {
  const active = tasks.filter((t) => t.status !== 'rejected');
  if (active.length === 0) {
    return {
      syncedCount: 0,
      mode: config.accessToken.trim() ? 'api' : 'quick_link',
      updatedConfig: config,
      errors: [],
    };
  }

  const syncedSet = new Set(config.syncedTaskIds);
  const errors: string[] = [];
  let syncedCount = 0;

  if (config.accessToken.trim()) {
    for (const task of active) {
      const { isoStart, isoEnd } = getDateParts(task.deadlineIso);
      try {
        const res = await fetch(
          'https://www.googleapis.com/calendar/v3/calendars/primary/events',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${config.accessToken.trim()}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              summary: `[MiniMote] ${task.description}`,
              description: [
                `Session: ${meetingTitle}`,
                `Owner: ${task.owner}`,
                `Deadline: ${task.deadline}`,
                task.sourceQuote ? `Evidence: "${task.sourceQuote}"` : '',
              ]
                .filter(Boolean)
                .join('\n'),
              start: { date: isoStart },
              end: { date: isoEnd },
            }),
          }
        );
        if (!res.ok) {
          errors.push(`HTTP ${res.status} on "${task.description}"`);
        } else {
          syncedSet.add(task.id);
          syncedCount += 1;
        }
      } catch {
        errors.push(`Network error on "${task.description}"`);
      }
    }
    const updatedConfig: GoogleCalendarConfig = {
      ...config,
      lastSyncedAt: new Date().toISOString(),
      syncedTaskIds: Array.from(syncedSet),
    };
    saveGoogleCalendarConfig(updatedConfig);
    return { syncedCount, mode: 'api', updatedConfig, errors };
  }

  // Quick-Sync mode (no OAuth token needed — uses instant Google Calendar links & .ics)
  active.forEach((t) => syncedSet.add(t.id));
  const updatedConfig: GoogleCalendarConfig = {
    ...config,
    lastSyncedAt: new Date().toISOString(),
    syncedTaskIds: Array.from(syncedSet),
  };
  saveGoogleCalendarConfig(updatedConfig);
  return {
    syncedCount: active.length,
    mode: 'quick_link',
    updatedConfig,
    firstEventUrl: buildGoogleCalendarEventUrl(active[0], meetingTitle),
    errors: [],
  };
}
