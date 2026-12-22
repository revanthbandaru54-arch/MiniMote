import type { MeetingRecord } from '../types/meeting';
import { createPreAnalyzedStudentDemo } from '../data/samples';

const STORAGE_KEY = 'minimote_meetings_v1';
const LEGACY_STORAGE_KEY = 'meetmind_ai_meetings_v1';

export function loadMeetings(): MeetingRecord[] {
  try {
    const raw =
      window.localStorage.getItem(STORAGE_KEY) ||
      window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) {
      const seed = [createPreAnalyzedStudentDemo()];
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
      return seed;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed as MeetingRecord[];
  } catch {
    return [createPreAnalyzedStudentDemo()];
  }
}

export function saveMeetings(meetings: MeetingRecord[]): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(meetings));
    return true;
  } catch {
    return false;
  }
}

export function clearAllMeetingsStorage(): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([]));
  } catch {
    // ignore storage quota errors on clear
  }
}

export function resetToDemoMeetings(): MeetingRecord[] {
  const seed = [createPreAnalyzedStudentDemo()];
  saveMeetings(seed);
  return seed;
}
