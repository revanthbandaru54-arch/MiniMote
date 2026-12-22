import { useEffect, useRef, useState } from 'react';
import {
  FileText,
  Mic,
  Square,
  Upload,
  Pause,
  Play,
  AlertCircle,
  CheckCircle2,
  ShieldCheck,
  Users,
  ArrowRight,
  Loader2,
  Trash2,
  Film,
} from 'lucide-react';
import type {
  MeetingRecord,
  RawAnalysisResponse,
  RecordingPlatform,
  SummaryLanguage,
  TranscriptLine,
} from '../types/meeting';
import {
  getUniqueSpeakers,
  makeId,
  normalizeAnalysisPayload,
  parseTranscriptLines,
  renameSpeakerGlobally,
  serializeTranscriptLines,
} from '../utils/meetingLogic';
import { SAMPLE_PRESETS, type SamplePreset } from '../data/samples';

interface AnalyzeViewProps {
  defaultLanguage: SummaryLanguage;
  geminiConfigured: boolean | null;
  incomingLiveTranscript?: { id: number; text: string } | null;
  onConsumeLiveTranscript?: () => void;
  onMeetingCreated: (meeting: MeetingRecord) => void;
  onOpenSampleDemo: () => void;
}

type InputTab = 'text' | 'audio';
type EditorMode = 'raw' | 'lines';

const MAX_MEDIA_BYTES = 50 * 1024 * 1024;
const ALLOWED_MEDIA_EXT = /\.(mp4|mov|webm|mkv|mp3|wav|m4a|ogg)$/i;
const ALLOWED_TEXT_EXT = /\.(txt|md|vtt|srt)$/i;

function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read recording file.'));
    reader.readAsDataURL(blob);
  });
}

function detectPlatformFromName(name: string): RecordingPlatform | undefined {
  const lower = name.toLowerCase();
  if (lower.includes('zoom')) return 'zoom';
  if (lower.includes('meet') || lower.includes('gmt')) return 'google_meet';
  if (lower.includes('teams') || lower.includes('call')) return 'teams';
  return undefined;
}

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function AnalyzeView({
  defaultLanguage,
  geminiConfigured,
  incomingLiveTranscript,
  onConsumeLiveTranscript,
  onMeetingCreated,
  onOpenSampleDemo,
}: AnalyzeViewProps) {
  const [inputTab, setInputTab] = useState<InputTab>('audio');
  const [editorMode, setEditorMode] = useState<EditorMode>('raw');

  // Meeting metadata
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(todayIso());
  const [team, setTeam] = useState('');
  const [participantsText, setParticipantsText] = useState('');
  const [language, setLanguage] = useState<SummaryLanguage>(defaultLanguage);
  const [recordingPlatform, setRecordingPlatform] =
    useState<RecordingPlatform>('zoom');

  // Transcript state
  const [rawTranscript, setRawTranscript] = useState('');
  const [transcriptLines, setTranscriptLines] = useState<TranscriptLine[]>([]);
  const [sourceMode, setSourceMode] = useState<'paste' | 'file' | 'audio'>('paste');
  const [mediaFileName, setMediaFileName] = useState<string>('');
  const [mediaKind, setMediaKind] = useState<'audio' | 'video' | undefined>();

  // Speaker rename state
  const [renameTarget, setRenameTarget] = useState('');
  const [renameValue, setRenameValue] = useState('');

  // Consent, privacy & recording pipeline state
  const [consentChecked, setConsentChecked] = useState(false);
  const [autoDeleteRecording, setAutoDeleteRecording] = useState(true);
  const [autoAnalyzeAfterTranscribe, setAutoAnalyzeAfterTranscribe] =
    useState(true);
  const [isDragActive, setIsDragActive] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [audioDeletedBanner, setAudioDeletedBanner] = useState(false);
  const [audioStatusNote, setAudioStatusNote] = useState('');
  const [transcribeError, setTranscribeError] = useState('');

  // Analysis state
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisStep, setAnalysisStep] = useState('');
  const [formError, setFormError] = useState('');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const textInputRef = useRef<HTMLInputElement | null>(null);
  const forceOpenEditorRef = useRef(false);

  useEffect(() => {
    setLanguage(defaultLanguage);
  }, [defaultLanguage]);

  // Press Enter while AnalyzeView live recording is active -> stop & open Transcript Editor
  useEffect(() => {
    if (!isRecording) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) {
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'textarea' || tag === 'input') return;
      e.preventDefault();
      forceOpenEditorRef.current = true;
      const rec = mediaRecorderRef.current;
      if (rec && rec.state !== 'inactive') rec.stop();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isRecording]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  const syncLinesFromRaw = (text: string) => {
    setRawTranscript(text);
    setTranscriptLines(parseTranscriptLines(text));
  };

  // Auto-open Transcript Editor when Relation live mic commits a transcript
  useEffect(() => {
    if (!incomingLiveTranscript) return;
    if (incomingLiveTranscript.text.trim()) {
      syncLinesFromRaw(incomingLiveTranscript.text);
      setSourceMode('audio');
      setRecordingPlatform('browser_mic');
      setAudioDeletedBanner(true);
      setConsentChecked(true);
      if (!title.trim()) {
        setTitle(`Live Session (${date})`);
      }
      setAudioStatusNote(
        'Live transcript captured from Relation. Edit, rename speakers, or run Analyze now.'
      );
    }
    setEditorMode('lines');
    setInputTab('text');
    onConsumeLiveTranscript?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingLiveTranscript?.id]);

  const handleApplyPreset = (preset: SamplePreset) => {
    setTitle(preset.title);
    setDate(preset.date);
    setTeam(preset.team);
    setParticipantsText(preset.participants.join(', '));
    setLanguage(preset.language);
    setSourceMode('paste');
    setMediaFileName('');
    setMediaKind(undefined);
    setAudioDeletedBanner(false);
    setFormError('');
    setTranscribeError('');
    syncLinesFromRaw(preset.transcript);
    setInputTab('text');
    setEditorMode(preset.id === 'tenglish_hackathon' ? 'lines' : 'raw');
  };

  const handleTextFileUpload = async (file: File | undefined) => {
    if (!file) return;
    setFormError('');
    if (!ALLOWED_TEXT_EXT.test(file.name)) {
      setFormError('Unsupported transcript format. Upload .txt, .md, .vtt, or .srt.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setFormError('Transcript file exceeds 2 MB limit.');
      return;
    }
    const text = await file.text();
    if (!title.trim()) {
      setTitle(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '));
    }
    setSourceMode('file');
    syncLinesFromRaw(text);
  };

  const runAnalysisPipeline = async (opts: {
    effectiveTitle: string;
    effectiveRaw: string;
    effectiveLines: TranscriptLine[];
    effectiveSourceMode: 'paste' | 'file' | 'audio';
    effectivePlatform?: RecordingPlatform;
    effectiveFileName?: string;
    effectiveMediaKind?: 'audio' | 'video';
    effectiveAudioDeleted?: boolean;
  }) => {
    const participants = participantsText
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);

    setIsAnalyzing(true);
    setFormError('');
    setAnalysisStep('03 / Analyzing transcript & extracting evidence-backed tasks');

    try {
      const overrideKey = sessionStorage.getItem('minimote-gemini-key')?.trim();
      const overrideModel = sessionStorage.getItem('minimote-gemini-model')?.trim();
      const reqHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      if (overrideKey) reqHeaders['X-Gemini-Api-Key'] = overrideKey;
      if (overrideModel) reqHeaders['X-Gemini-Model'] = overrideModel;
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: reqHeaders,
        body: JSON.stringify({
          title: opts.effectiveTitle,
          date,
          participants,
          language,
          rawTranscript: opts.effectiveRaw,
          transcriptLines: opts.effectiveLines,
        }),
      });

      setAnalysisStep('04 / Building short note file & task board');

      const data = (await response.json()) as {
        analysis?: RawAnalysisResponse;
        error?: string;
      };

      if (!response.ok || !data.analysis) {
        setFormError(
          data.error ||
            'Live analysis failed. Check that GEMINI_API_KEY is configured in Settings > Secrets, or inspect the pre-analyzed demo.'
        );
        return false;
      }

      const meetingId = makeId('mtg');
      const nowIso = new Date().toISOString();
      const normalized = normalizeAnalysisPayload(
        data.analysis,
        meetingId,
        opts.effectiveLines,
        nowIso
      );

      const newMeeting: MeetingRecord = {
        id: meetingId,
        title: opts.effectiveTitle,
        date,
        team: team.trim() || undefined,
        participants,
        language,
        sourceMode: opts.effectiveSourceMode,
        recordingPlatform: opts.effectivePlatform,
        mediaFileName: opts.effectiveFileName,
        mediaKind: opts.effectiveMediaKind,
        audioDeleted: opts.effectiveAudioDeleted || undefined,
        isDemo: false,
        rawTranscript: opts.effectiveRaw,
        transcript: opts.effectiveLines,
        ...normalized,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      onMeetingCreated(newMeeting);
      return true;
    } catch {
      setFormError(
        'Could not reach the analysis server. Please check your connection and try again.'
      );
      return false;
    } finally {
      setIsAnalyzing(false);
      setAnalysisStep('');
    }
  };

  const sendRecordingForProcessing = async (
    blob: Blob,
    mimeType: string,
    fileName: string,
    platformOverride?: RecordingPlatform
  ) => {
    setTranscribeError('');
    setFormError('');
    setAudioDeletedBanner(false);
    const detectedPlatform =
      platformOverride || detectPlatformFromName(fileName) || recordingPlatform;
    const inferredTitle =
      title.trim() ||
      fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() ||
      `Meeting Recording (${date})`;

    setAudioStatusNote(
      `01 / Transcribing "${fileName}" (${formatFileSize(blob.size)}) & separating speakers…`
    );
    setIsTranscribing(true);

    try {
      const mediaBase64 = await blobToBase64(blob);
      const overrideKey = sessionStorage.getItem('minimote-gemini-key')?.trim();
      const overrideModel = sessionStorage.getItem('minimote-gemini-model')?.trim();
      const reqHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      if (overrideKey) reqHeaders['X-Gemini-Api-Key'] = overrideKey;
      if (overrideModel) reqHeaders['X-Gemini-Model'] = overrideModel;
      const response = await fetch('/api/transcribe', {
        method: 'POST',
        headers: reqHeaders,
        body: JSON.stringify({
          mediaBase64,
          mimeType: mimeType || 'audio/webm',
          fileName,
          language,
          consentConfirmed: true,
          autoDelete: autoDeleteRecording,
        }),
      });

      const payload = (await response.json()) as {
        transcript?: string;
        audioDeleted?: boolean;
        mediaKind?: 'audio' | 'video';
        error?: string;
      };

      if (!response.ok || !payload.transcript) {
        setTranscribeError(
          payload.error ||
            'Recording transcription failed. Check your connection and try again.'
        );
        setAudioStatusNote('');
        if (payload.audioDeleted) setAudioDeletedBanner(true);
        return;
      }

      const parsedLines = parseTranscriptLines(payload.transcript);
      syncLinesFromRaw(payload.transcript);
      setSourceMode('audio');
      setRecordingPlatform(detectedPlatform);
      setMediaFileName(fileName);
      setMediaKind(payload.mediaKind);
      setAudioDeletedBanner(Boolean(payload.audioDeleted));
      if (!title.trim()) {
        setTitle(inferredTitle);
      }

      // Clear local status before deciding whether to auto-analyze or let user edit first
      setIsTranscribing(false);
      const shouldForceEditor = forceOpenEditorRef.current;
      forceOpenEditorRef.current = false;

      if (autoAnalyzeAfterTranscribe && !shouldForceEditor) {
        setAudioStatusNote(
          payload.audioDeleted
            ? '02 / Transcript ready & raw recording deleted. Building short notes & task board…'
            : '02 / Transcript ready. Building short notes & task board…'
        );
        await runAnalysisPipeline({
          effectiveTitle: inferredTitle,
          effectiveRaw: payload.transcript,
          effectiveLines: parsedLines,
          effectiveSourceMode: 'audio',
          effectivePlatform: detectedPlatform,
          effectiveFileName: fileName,
          effectiveMediaKind: payload.mediaKind,
          effectiveAudioDeleted: Boolean(payload.audioDeleted),
        });
      } else {
        setAudioStatusNote(
          'Transcript ready. Review, fix Telugu-English words, or rename speakers before analyzing.'
        );
        setEditorMode('lines');
        setInputTab('text');
      }
    } catch {
      setTranscribeError(
        'Network error while uploading the recording to the server.'
      );
      setAudioStatusNote('');
    } finally {
      setIsTranscribing(false);
    }
  };

  const handleRecordingFile = async (file: File | undefined) => {
    if (!file) return;
    setTranscribeError('');
    if (!consentChecked) {
      setTranscribeError(
        'Confirm participant consent before uploading or processing a meeting recording.'
      );
      return;
    }
    if (!ALLOWED_MEDIA_EXT.test(file.name)) {
      setTranscribeError(
        'Unsupported file format. Upload a Zoom/Meet/Teams recording (.mp4, .mov, .webm, .mkv) or audio (.mp3, .wav, .m4a, .ogg).'
      );
      return;
    }
    if (file.size > MAX_MEDIA_BYTES) {
      setTranscribeError(
        'Recording exceeds the 50 MB direct upload limit. Export the audio track (.m4a or .mp3) for longer meetings.'
      );
      return;
    }
    await sendRecordingForProcessing(file, file.type, file.name);
  };

  const startRecording = async () => {
    setTranscribeError('');
    if (!consentChecked) {
      setTranscribeError('Confirm participant consent before starting recording.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setTranscribeError(
        'Browser microphone recording is unavailable here. Drop or upload a meeting recording file instead.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : '';
      const recorder = preferredType
        ? new MediaRecorder(stream, { mimeType: preferredType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        if (timerRef.current) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        setIsRecording(false);
        setIsPaused(false);
        if (blob.size > 0) {
          await sendRecordingForProcessing(
            blob,
            recorder.mimeType || 'audio/webm',
            `live-recording-${date}.webm`,
            'browser_mic'
          );
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(500);
      setIsRecording(true);
      setIsPaused(false);
      setRecordSeconds(0);
      setAudioStatusNote('Recording in progress. Raw audio will be deleted after processing.');
      timerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setTranscribeError(
        'Microphone permission was denied. Allow access in your browser or upload a recording file.'
      );
    }
  };

  const togglePauseRecording = () => {
    const rec = mediaRecorderRef.current;
    if (!rec) return;
    if (rec.state === 'recording') {
      rec.pause();
      setIsPaused(true);
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    } else if (rec.state === 'paused') {
      rec.resume();
      setIsPaused(false);
      timerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    }
  };

  const stopRecording = () => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    }
  };

  const handleRenameSpeaker = () => {
    if (!renameTarget || !renameValue.trim()) return;
    const renamed = renameSpeakerGlobally(
      transcriptLines,
      [],
      renameTarget,
      renameValue.trim()
    );
    setTranscriptLines(renamed.transcript);
    setRawTranscript(serializeTranscriptLines(renamed.transcript));
    setRenameTarget('');
    setRenameValue('');
  };

  const handleUpdateLineText = (lineId: string, nextText: string) => {
    const next = transcriptLines.map((l) =>
      l.id === lineId ? { ...l, text: nextText } : l
    );
    setTranscriptLines(next);
    setRawTranscript(serializeTranscriptLines(next));
  };

  const handleUpdateLineSpeaker = (lineId: string, nextSpeaker: string) => {
    const next = transcriptLines.map((l) =>
      l.id === lineId ? { ...l, speaker: nextSpeaker } : l
    );
    setTranscriptLines(next);
    setRawTranscript(serializeTranscriptLines(next));
  };

  const handleRemoveLine = (lineId: string) => {
    const next = transcriptLines.filter((l) => l.id !== lineId);
    setTranscriptLines(next);
    setRawTranscript(serializeTranscriptLines(next));
  };

  const handleAnalyze = async () => {
    setFormError('');
    const effectiveRaw = rawTranscript.trim();
    if (!effectiveRaw || effectiveRaw.length < 15) {
      setFormError(
        'Please upload a Zoom/Meet/Teams recording, paste a meeting transcript (at least 15 characters), or load one of the sample demos before analyzing.'
      );
      return;
    }

    const effectiveTitle = title.trim() || `Untitled Meeting (${date})`;
    const lines =
      transcriptLines.length > 0
        ? transcriptLines
        : parseTranscriptLines(effectiveRaw);

    await runAnalysisPipeline({
      effectiveTitle,
      effectiveRaw,
      effectiveLines: lines,
      effectiveSourceMode: sourceMode,
      effectivePlatform: sourceMode === 'audio' ? recordingPlatform : undefined,
      effectiveFileName: mediaFileName || undefined,
      effectiveMediaKind: mediaKind,
      effectiveAudioDeleted: audioDeletedBanner,
    });
  };

  const speakers = getUniqueSpeakers(transcriptLines);
  const formattedTimer = `${String(Math.floor(recordSeconds / 60)).padStart(
    2,
    '0'
  )}:${String(recordSeconds % 60).padStart(2, '0')}`;

  return (
    <main className="mx-auto max-w-[1200px] px-4 sm:px-6 pt-8 pb-20">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-black/10">
        <div>
          <p className="font-mono text-[11px] tracking-[0.14em] text-neutral-500">
            CAPTURE &amp; TRANSCRIPT STUDIO
          </p>
          <h1 className="font-dot text-[30px] sm:text-[36px] text-[#2A1C14] leading-tight mt-1">
            ANALYZE MEETING
          </h1>
          <p className="text-sm text-neutral-600 mt-1">
            Post a Zoom, Google Meet, or Teams recording to generate transcript, short
            notes, and task board.
          </p>
        </div>

        {/* Sample quick-load strip */}
        <div className="flex flex-wrap items-center gap-2">
          {SAMPLE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => handleApplyPreset(preset)}
              className="px-3.5 py-2 rounded-xl border border-black/15 bg-white/75 hover:bg-white font-mono text-[11px] text-[#2A1C14] transition-colors cursor-pointer whitespace-nowrap"
            >
              Load: {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* Privacy Audio Deleted confirmation banner */}
      {audioDeletedBanner && (
        <div
          className="mt-5 rounded-2xl glass-shell border border-black/20 px-4 py-3 flex items-center gap-2.5 text-xs text-[#2A1C14]"
          role="status"
        >
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span className="font-mono">
            PRIVACY VERIFIED — Raw recording deleted immediately after processing.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mt-6 items-start">
        {/* Left: Metadata & Input Mode */}
        <section className="lg:col-span-4 space-y-5">
          <div className="glass-shell rounded-3xl p-6 space-y-4">
            <h2 className="font-mono text-[11px] tracking-[0.14em] text-neutral-500">
              MEETING METADATA
            </h2>

            <div>
              <label
                htmlFor="meeting-title"
                className="block text-xs font-medium text-neutral-700 mb-1.5"
              >
                Meeting Title
              </label>
              <input
                id="meeting-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Student Project Development Meeting"
                className="w-full h-10 rounded-xl bg-white/85 border border-black/12 px-3 text-sm text-[#2A1C14] placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-[#2A1C14]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="meeting-date"
                  className="block text-xs font-medium text-neutral-700 mb-1.5"
                >
                  Meeting Date
                </label>
                <input
                  id="meeting-date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full h-10 rounded-xl bg-white/85 border border-black/12 px-2.5 text-xs font-mono text-[#2A1C14] focus:outline-none focus:ring-2 focus:ring-[#2A1C14]"
                />
              </div>

              <div>
                <label
                  htmlFor="meeting-language"
                  className="block text-xs font-medium text-neutral-700 mb-1.5"
                >
                  Output Language
                </label>
                <select
                  id="meeting-language"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as SummaryLanguage)}
                  className="w-full h-10 rounded-xl bg-white/85 border border-black/12 px-2.5 text-xs text-[#2A1C14] focus:outline-none focus:ring-2 focus:ring-[#2A1C14]"
                >
                  <option value="en">English</option>
                  <option value="en-te">Telugu + English Mix</option>
                  <option value="te">Telugu</option>
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="recording-platform"
                className="block text-xs font-medium text-neutral-700 mb-1.5"
              >
                Recording Source
              </label>
              <select
                id="recording-platform"
                value={recordingPlatform}
                onChange={(e) =>
                  setRecordingPlatform(e.target.value as RecordingPlatform)
                }
                className="w-full h-10 rounded-xl bg-white/85 border border-black/12 px-2.5 text-xs text-[#2A1C14] focus:outline-none focus:ring-2 focus:ring-[#2A1C14]"
              >
                <option value="zoom">Zoom</option>
                <option value="google_meet">Google Meet</option>
                <option value="teams">Microsoft Teams</option>
                <option value="browser_mic">Live Mic Recording</option>
                <option value="other">Other Audio / Video</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="meeting-team"
                className="block text-xs font-medium text-neutral-700 mb-1.5"
              >
                Team / Project (optional)
              </label>
              <input
                id="meeting-team"
                type="text"
                value={team}
                onChange={(e) => setTeam(e.target.value)}
                placeholder="e.g. CS Capstone Team"
                className="w-full h-10 rounded-xl bg-white/85 border border-black/12 px-3 text-sm text-[#2A1C14] placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-[#2A1C14]"
              />
            </div>

            <div>
              <label
                htmlFor="meeting-participants"
                className="block text-xs font-medium text-neutral-700 mb-1.5"
              >
                Participants (comma-separated)
              </label>
              <input
                id="meeting-participants"
                type="text"
                value={participantsText}
                onChange={(e) => setParticipantsText(e.target.value)}
                placeholder="Rahul, Priya, Arjun"
                className="w-full h-10 rounded-xl bg-white/85 border border-black/12 px-3 text-sm text-[#2A1C14] placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-[#2A1C14]"
              />
            </div>
          </div>

          {/* Speaker Renaming Module (Wispr / Diarization) */}
          {speakers.length > 0 && (
            <div className="glass-shell rounded-3xl p-5 space-y-3">
              <div className="flex items-center gap-2 text-[#2A1C14]">
                <Users className="w-4 h-4" />
                <h2 className="font-mono text-[11px] tracking-[0.12em]">
                  GLOBAL SPEAKER RENAME
                </h2>
              </div>
              <p className="text-xs text-neutral-600">
                Replace generic labels like <span className="font-mono">Speaker 1</span>{' '}
                across every transcript line at once.
              </p>
              <div className="grid grid-cols-1 gap-2">
                <select
                  aria-label="Select speaker to rename"
                  value={renameTarget}
                  onChange={(e) => setRenameTarget(e.target.value)}
                  className="w-full h-9 rounded-lg bg-white border border-black/12 px-2.5 text-xs font-mono text-[#2A1C14]"
                >
                  <option value="">Choose speaker…</option>
                  {speakers.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    placeholder="New name (e.g. Revanth)"
                    aria-label="New speaker name"
                    className="flex-1 h-9 rounded-lg bg-white border border-black/12 px-2.5 text-xs text-[#2A1C14]"
                  />
                  <button
                    type="button"
                    onClick={handleRenameSpeaker}
                    disabled={!renameTarget || !renameValue.trim()}
                    className="px-3 h-9 rounded-lg bg-[#2A1C14] disabled:bg-neutral-300 text-white font-mono text-[11px] cursor-pointer disabled:cursor-not-allowed"
                  >
                    Rename
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Honest AI availability card */}
          <div className="hardware-dark rounded-3xl p-5 text-xs text-neutral-300 space-y-2 poly-surface">
            <p className="font-mono text-[10px] tracking-[0.14em] text-neutral-400">
              RELIABILITY RULES
            </p>
            <p>
              No invented speakers or deadlines. Missing speakers default to{' '}
              <span className="text-white font-mono">Not Assigned</span>; vague dates
              remain <span className="text-white font-mono">No Deadline Specified</span>.
            </p>
            {geminiConfigured === false && (
              <p className="text-[#EDAA92] pt-1">
                Live server key is not currently set. You can inspect the pre-analyzed
                demo sample immediately.
              </p>
            )}
          </div>
        </section>

        {/* Right: Dual Input Editor (Recording Upload/Mic OR Transcript Paste/File) */}
        <section className="lg:col-span-8 glass-hero-card rounded-3xl p-5 sm:p-7">
          {/* Segmented Input Mode Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-black/10">
            <div className="inline-flex p-1 rounded-xl bg-black/[0.06] gap-1" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={inputTab === 'audio'}
                onClick={() => setInputTab('audio')}
                className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-lg text-xs font-mono transition-colors cursor-pointer whitespace-nowrap ${
                  inputTab === 'audio'
                    ? 'bg-white text-[#2A1C14] shadow-sm'
                    : 'text-neutral-600 hover:text-[#2A1C14]'
                }`}
              >
                <Film className="w-3.5 h-3.5" />
                Recording Upload
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inputTab === 'text'}
                onClick={() => setInputTab('text')}
                className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-lg text-xs font-mono transition-colors cursor-pointer whitespace-nowrap ${
                  inputTab === 'text'
                    ? 'bg-white text-[#2A1C14] shadow-sm'
                    : 'text-neutral-600 hover:text-[#2A1C14]'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                Transcript Editor
              </button>
            </div>

            {inputTab === 'text' && (
              <div className="flex items-center gap-2">
                <input
                  ref={textInputRef}
                  type="file"
                  accept=".txt,.md,.vtt,.srt"
                  className="sr-only"
                  onChange={(e) => handleTextFileUpload(e.target.files?.[0])}
                />
                <button
                  type="button"
                  onClick={() => textInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-black/15 bg-white/80 hover:bg-white text-xs font-mono text-[#2A1C14] cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Upload .txt
                </button>
                <div className="inline-flex p-0.5 rounded-lg bg-black/[0.06]">
                  <button
                    type="button"
                    onClick={() => setEditorMode('raw')}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-mono cursor-pointer ${
                      editorMode === 'raw' ? 'bg-white text-[#2A1C14] shadow-sm' : 'text-neutral-600'
                    }`}
                  >
                    Raw
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTranscriptLines(parseTranscriptLines(rawTranscript));
                      setEditorMode('lines');
                    }}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-mono cursor-pointer ${
                      editorMode === 'lines' ? 'bg-white text-[#2A1C14] shadow-sm' : 'text-neutral-600'
                    }`}
                  >
                    Lines
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* RECORDING UPLOAD / LIVE MIC PANEL */}
          {inputTab === 'audio' ? (
            <div className="mt-5 space-y-4">
              {/* Pre-Processing Consent Gate & Options */}
              <div className="p-4 rounded-2xl bg-white/85 border border-black/12 space-y-3">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={consentChecked}
                    onChange={(e) => setConsentChecked(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-[#2A1C14] cursor-pointer"
                  />
                  <div className="text-xs leading-relaxed">
                    <p className="font-semibold text-[#2A1C14]">
                      Participant Consent Confirmation (Required)
                    </p>
                    <p className="text-neutral-600 mt-0.5">
                      I confirm all Zoom, Google Meet, or Teams participants have
                      consented to processing this recording into a transcript, short
                      notes file, and task board.
                    </p>
                  </div>
                </label>

                <div className="pt-2.5 border-t border-black/8 flex flex-col sm:flex-row sm:items-center gap-3 text-xs text-neutral-700">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoAnalyzeAfterTranscribe}
                      onChange={(e) => setAutoAnalyzeAfterTranscribe(e.target.checked)}
                      className="w-3.5 h-3.5 accent-[#2A1C14] cursor-pointer"
                    />
                    <span>Auto-generate short notes &amp; task board right after</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoDeleteRecording}
                      onChange={(e) => setAutoDeleteRecording(e.target.checked)}
                      className="w-3.5 h-3.5 accent-[#2A1C14] cursor-pointer"
                    />
                    <span>Auto-delete raw recording</span>
                  </label>
                </div>
              </div>

              {/* Hardware Recorder & Drag-and-Drop Zone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragActive(true);
                }}
                onDragLeave={() => setIsDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragActive(false);
                  const dropped = e.dataTransfer.files?.[0];
                  void handleRecordingFile(dropped);
                }}
                className={`hardware-dark rounded-3xl p-6 sm:p-7 flex flex-col items-center text-center poly-surface transition-all ${
                  isDragActive ? 'ring-2 ring-white/80 scale-[1.01]' : ''
                }`}
              >
                <div className="flex items-center gap-2 font-mono text-[11px] tracking-[0.14em] text-neutral-300">
                  {isRecording && !isPaused ? (
                    <span className="w-2 h-2 rounded-full bg-[#A63A2B]" aria-hidden="true" />
                  ) : null}
                  <span>
                    {isTranscribing || isAnalyzing
                      ? 'PROCESSING MEETING RECORDING'
                      : isRecording
                      ? isPaused
                        ? 'RECORDING PAUSED'
                        : 'RECORDING LIVE'
                      : 'DROP ZOOM · MEET · TEAMS RECORDING'}
                  </span>
                </div>

                <p className="font-dot text-[46px] leading-none text-white mt-4 tabular-nums">
                  {isRecording ? formattedTimer : 'MP4 / M4A'}
                </p>

                {/* Monochrome/Brown Dot Waveform Indicator */}
                <div className="flex items-center justify-center gap-1.5 h-7 mt-4" aria-hidden="true">
                  {Array.from({ length: 16 }).map((_, i) => (
                    <span
                      key={i}
                      className="w-1 rounded-full transition-all duration-150"
                      style={{
                        height:
                          isRecording && !isPaused
                            ? `${8 + ((i * 7 + recordSeconds * 5) % 20)}px`
                            : isTranscribing || isAnalyzing
                            ? `${7 + ((i * 5) % 16)}px`
                            : '6px',
                        backgroundColor:
                          isRecording && !isPaused && i % 5 === 0
                            ? '#A63A2B'
                            : 'rgba(255,248,236,0.68)',
                      }}
                    />
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3 mt-6">
                  <input
                    ref={audioInputRef}
                    type="file"
                    accept=".mp4,.mov,.webm,.mkv,.mp3,.wav,.m4a,.ogg,video/*,audio/*"
                    className="sr-only"
                    onChange={(e) => {
                      const picked = e.target.files?.[0];
                      e.target.value = '';
                      void handleRecordingFile(picked);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => audioInputRef.current?.click()}
                    disabled={isRecording || isTranscribing || isAnalyzing}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white text-[#2A1C14] hover:bg-neutral-200 font-mono text-xs tracking-wider disabled:opacity-50 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Post Meeting Recording
                  </button>

                  {!isRecording ? (
                    <button
                      type="button"
                      onClick={startRecording}
                      disabled={isTranscribing || isAnalyzing}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-white/25 text-white hover:bg-white/10 font-mono text-xs disabled:opacity-50 cursor-pointer"
                    >
                      <Mic className="w-3.5 h-3.5" />
                      Record Live
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={togglePauseRecording}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-white/25 text-white hover:bg-white/10 font-mono text-xs cursor-pointer"
                      >
                        {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                        {isPaused ? 'Resume' : 'Pause'}
                      </button>
                      <button
                        type="button"
                        onClick={stopRecording}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#A63A2B] hover:bg-[#8A2D21] text-white font-mono text-xs cursor-pointer"
                      >
                        <Square className="w-3.5 h-3.5" />
                        Stop &amp; Process
                      </button>
                    </>
                  )}
                </div>

                <p className="text-[11px] text-neutral-300 mt-4">
                  Accepts .MP4, .MOV, .WEBM, .MKV, .MP3, .WAV, .M4A · Max 50 MB · Auto
                  speaker labels
                </p>
              </div>

              {(isTranscribing || isAnalyzing) && (
                <div className="flex items-center justify-center gap-2 text-xs font-mono text-[#2A1C14]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{analysisStep || audioStatusNote}</span>
                </div>
              )}

              {!isTranscribing && !isAnalyzing && audioStatusNote && (
                <div className="flex items-center gap-2 text-xs text-neutral-700 bg-white/75 rounded-xl p-3 border border-black/10">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{audioStatusNote}</span>
                </div>
              )}

              {transcribeError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-xl border border-[#A63A2B]/35 bg-[#A63A2B]/5 p-3.5 text-xs text-[#A63A2B]"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{transcribeError}</span>
                </div>
              )}
            </div>
          ) : (
            /* TEXT TRANSCRIPT PANEL */
            <div className="mt-5">
              {editorMode === 'raw' ? (
                <div>
                  <label htmlFor="raw-transcript" className="sr-only">
                    Meeting transcript
                  </label>
                  <textarea
                    id="raw-transcript"
                    rows={12}
                    value={rawTranscript}
                    onChange={(e) => syncLinesFromRaw(e.target.value)}
                    placeholder={`Paste your meeting transcript here (English, Telugu, or mixed Telugu-English).\n\nExample:\nRahul: I will complete the frontend dashboard by Friday.\nPriya: I'll prepare the presentation deck by Saturday.`}
                    className="w-full rounded-2xl bg-white/85 border border-black/12 p-4 font-mono text-[13px] leading-relaxed text-[#2A1C14] placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-[#2A1C14] resize-y min-h-[280px]"
                  />
                  <div className="flex items-center justify-between mt-2 text-[11px] font-mono text-neutral-500 tabular-nums">
                    <span>
                      {rawTranscript.trim().length} chars ·{' '}
                      {parseTranscriptLines(rawTranscript).length} indexed lines
                    </span>
                    {rawTranscript && (
                      <button
                        type="button"
                        onClick={() => syncLinesFromRaw('')}
                        className="hover:text-[#A63A2B] cursor-pointer"
                      >
                        Clear text
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                  {transcriptLines.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-black/15 p-10 text-center text-sm text-neutral-500">
                      No transcript lines yet. Switch to Raw to paste text or load a
                      sample meeting above.
                    </div>
                  ) : (
                    transcriptLines.map((line) => (
                      <div
                        key={line.id}
                        className="rounded-xl bg-white/85 border border-black/10 p-3 flex flex-col sm:flex-row sm:items-start gap-2.5"
                      >
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono text-[10px] text-neutral-400 w-7">
                            {line.id}
                          </span>
                          <input
                            type="text"
                            value={line.speaker}
                            onChange={(e) =>
                              handleUpdateLineSpeaker(line.id, e.target.value)
                            }
                            aria-label={`Speaker label for line ${line.id}`}
                            className="w-28 rounded-lg border border-black/10 bg-neutral-50 px-2 py-1 font-mono text-[11px] text-[#2A1C14]"
                          />
                        </div>
                        <textarea
                          rows={2}
                          value={line.text}
                          onChange={(e) => handleUpdateLineText(line.id, e.target.value)}
                          aria-label={`Transcript text for line ${line.id}`}
                          className="flex-1 rounded-lg border border-transparent focus:border-black/15 bg-transparent px-2 py-1 text-[13px] text-[#2A1C14] leading-snug resize-none focus:outline-none focus:bg-white"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveLine(line.id)}
                          aria-label={`Remove line ${line.id}`}
                          className="p-1.5 text-neutral-400 hover:text-[#A63A2B] cursor-pointer self-end sm:self-start"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}

          {/* Validation / API Error Banner */}
          {formError && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2.5 rounded-xl border border-[#A63A2B]/35 bg-[#A63A2B]/5 p-3.5 text-xs text-[#A63A2B]"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          {/* Processing Progress Indicator */}
          {isAnalyzing && inputTab === 'text' && (
            <div
              className="mt-5 rounded-xl border border-black/15 bg-white/85 p-3.5 flex items-center gap-3 font-mono text-xs text-[#2A1C14]"
              role="status"
            >
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>{analysisStep}</span>
            </div>
          )}

          {/* Primary Action Footer */}
          <div className="mt-6 pt-5 border-t border-black/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <button
              type="button"
              onClick={onOpenSampleDemo}
              className="text-xs font-mono text-neutral-600 hover:text-[#2A1C14] underline underline-offset-4 cursor-pointer text-left"
            >
              Preview pre-analyzed sample (demo data)
            </button>

            <button
              type="button"
              onClick={handleAnalyze}
              disabled={isAnalyzing || isTranscribing}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#2A1C14] hover:bg-neutral-800 disabled:bg-neutral-400 text-white font-mono text-xs tracking-[0.12em] transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>ANALYZING…</span>
                </>
              ) : (
                <>
                  <span>ANALYZE MEETING</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          </div>
        </section>
      </div>
    </main>
  );
}
