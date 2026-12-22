import { useCallback, useEffect, useRef, useState } from 'react';
import { CornerDownLeft, Loader2, Mic, Square, X } from 'lucide-react';

interface BrowserSpeechEvent {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [alt: number]: { transcript: string };
    };
  };
}

interface BrowserSpeechInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: BrowserSpeechEvent) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type RelationMode = 'hybrid' | 'gemini_audio';

function getSpeechCtor(): (new () => BrowserSpeechInstance) | null {
  const w = window as unknown as Record<string, unknown>;
  const ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  return typeof ctor === 'function'
    ? (ctor as new () => BrowserSpeechInstance)
    : null;
}

function formatTimer(seconds: number): string {
  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to encode audio recording.'));
    reader.readAsDataURL(blob);
  });
}

interface RelationMicWidgetProps {
  onCommitToEditor: (transcriptText: string) => void;
  onToast: (message: string) => void;
}

export function RelationMicWidget({
  onCommitToEditor,
  onToast,
}: RelationMicWidgetProps) {
  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [mode, setMode] = useState<RelationMode>(() =>
    getSpeechCtor() ? 'hybrid' : 'gemini_audio'
  );
  const [lines, setLines] = useState<string[]>([]);
  const [interimText, setInterimText] = useState('');
  const [lang, setLang] = useState('en-IN');
  const [speaker, setSpeaker] = useState('Speaker 1');
  const [seconds, setSeconds] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);

  const recognitionRef = useRef<BrowserSpeechInstance | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);

  const isListeningRef = useRef(false);
  const linesRef = useRef<string[]>([]);
  const interimRef = useRef('');
  const speakerRef = useRef(speaker);
  const timerRef = useRef<number | null>(null);
  const modeRef = useRef<RelationMode>(mode);

  useEffect(() => {
    speakerRef.current = speaker;
  }, [speaker]);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  const stopMeter = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const stopHardware = useCallback(async (): Promise<Blob | null> => {
    isListeningRef.current = false;

    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore stop race
      }
      recognitionRef.current = null;
    }

    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }

    stopMeter();

    const rec = mediaRecorderRef.current;
    let recordedBlob: Blob | null = null;
    if (rec && rec.state !== 'inactive') {
      recordedBlob = await new Promise<Blob | null>((resolve) => {
        rec.addEventListener(
          'stop',
          () => {
            const blob = new Blob(audioChunksRef.current, {
              type: rec.mimeType || 'audio/webm',
            });
            resolve(blob.size > 0 ? blob : null);
          },
          { once: true }
        );
        try {
          rec.stop();
        } catch {
          resolve(null);
        }
      });
    } else if (audioChunksRef.current.length > 0) {
      const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
      recordedBlob = blob.size > 0 ? blob : null;
    }
    mediaRecorderRef.current = null;

    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }

    setIsListening(false);
    return recordedBlob;
  }, [stopMeter]);

  const transcribeViaGemini = useCallback(
    async (blob: Blob): Promise<string | null> => {
      setIsTranscribing(true);
      try {
        const mediaBase64 = await blobToBase64(blob);
        const overrideKey = sessionStorage.getItem('minimote-gemini-key')?.trim();
        const overrideModel = sessionStorage.getItem('minimote-gemini-model')?.trim();
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (overrideKey) headers['X-Gemini-Api-Key'] = overrideKey;
        if (overrideModel) headers['X-Gemini-Model'] = overrideModel;

        const cleanMime = (blob.type || 'audio/webm').split(';')[0].trim().toLowerCase();
        const res = await fetch('/api/transcribe', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            mediaBase64,
            mimeType: cleanMime || 'audio/webm',
            fileName: 'relation-live.webm',
            language: lang === 'te-IN' ? 'te' : lang === 'en-US' ? 'en' : 'en-te',
            consentConfirmed: true,
            autoDelete: true,
          }),
        });
        const data = (await res.json()) as { transcript?: string; error?: string };
        if (!res.ok || !data.transcript) {
          onToast(data.error || 'Gemini audio transcription failed.');
          return null;
        }
        return data.transcript.trim();
      } catch {
        onToast('Network error sending audio to Gemini transcription.');
        return null;
      } finally {
        setIsTranscribing(false);
      }
    },
    [lang, onToast]
  );

  const commitAndOpenEditor = useCallback(async () => {
    const finalParts = [...linesRef.current];
    const trailing = interimRef.current.trim();
    if (trailing) {
      const label = speakerRef.current.trim() || 'Speaker 1';
      finalParts.push(`${label}: ${trailing}`);
    }
    const activeMode = modeRef.current;
    const blob = await stopHardware();
    const browserCombined = finalParts.join('\n').trim();

    linesRef.current = [];
    interimRef.current = '';
    audioChunksRef.current = [];
    setLines([]);
    setInterimText('');
    setSeconds(0);

    // If pure Gemini Audio mode OR browser speech missed speech, transcribe recorded audio with Gemini 3.5 Flash
    if ((activeMode === 'gemini_audio' || !browserCombined) && blob && blob.size > 500) {
      onToast('Transcribing live audio with Gemini 3.5 Flash…');
      const geminiText = await transcribeViaGemini(blob);
      if (geminiText) {
        onCommitToEditor(geminiText);
        return;
      }
    }

    if (!browserCombined) {
      onToast('No speech detected yet — speak clearly before pressing Enter.');
      return;
    }
    onCommitToEditor(browserCombined);
  }, [onCommitToEditor, onToast, stopHardware, transcribeViaGemini]);

  const startMeter = useCallback((stream: MediaStream) => {
    try {
      const ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      audioCtxRef.current = ctx;
      const data = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        if (!isListeningRef.current) return;
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) sum += data[i];
        const avg = sum / data.length;
        setAudioLevel(Math.min(100, Math.round((avg / 90) * 100)));
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      // meter is visual only
    }
  }, []);

  const startListening = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      onToast('Microphone API unavailable in this browser.');
      return;
    }

    linesRef.current = [];
    interimRef.current = '';
    audioChunksRef.current = [];
    setLines([]);
    setInterimText('');
    setSeconds(0);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const preferredType =
        typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      if (typeof MediaRecorder !== 'undefined') {
        const recorder = preferredType
          ? new MediaRecorder(stream, { mimeType: preferredType })
          : new MediaRecorder(stream);
        recorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
        };
        recorder.start(500);
        mediaRecorderRef.current = recorder;
      }

      isListeningRef.current = true;
      setIsListening(true);
      startMeter(stream);
      timerRef.current = window.setInterval(() => setSeconds((s) => s + 1), 1000);

      const Ctor = mode === 'hybrid' ? getSpeechCtor() : null;
      if (Ctor) {
        const rec = new Ctor();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = lang;

        rec.onresult = (ev) => {
          let interim = '';
          const newlyFinal: string[] = [];
          for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
            const res = ev.results[i];
            const phrase = res[0]?.transcript?.trim() ?? '';
            if (!phrase) continue;
            if (res.isFinal) {
              const label = speakerRef.current.trim() || 'Speaker 1';
              newlyFinal.push(`${label}: ${phrase}`);
            } else {
              interim += `${phrase} `;
            }
          }
          if (newlyFinal.length > 0) {
            linesRef.current = [...linesRef.current, ...newlyFinal];
            setLines([...linesRef.current]);
          }
          interimRef.current = interim.trim();
          setInterimText(interimRef.current);
        };

        rec.onerror = (ev) => {
          if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
            onToast('Browser speech interrupted — Gemini backup audio is still recording.');
          }
        };

        rec.onend = () => {
          if (isListeningRef.current && recognitionRef.current) {
            try {
              recognitionRef.current.start();
            } catch {
              // ignore restart race
            }
          }
        };

        recognitionRef.current = rec;
        try {
          rec.start();
        } catch {
          // backup MediaRecorder still runs cleanly
        }
      }

      onToast(
        mode === 'gemini_audio'
          ? 'Relation recording for Gemini 3.5 Flash — press Enter when done.'
          : 'Relation live mic active (with Gemini backup) — press Enter to open Transcript Editor.'
      );
    } catch {
      await stopHardware();
      onToast('Microphone permission denied. Allow mic access in your browser.');
    }
  }, [lang, mode, onToast, startMeter, stopHardware]);

  const cancelListening = async () => {
    await stopHardware();
    linesRef.current = [];
    interimRef.current = '';
    audioChunksRef.current = [];
    setLines([]);
    setInterimText('');
    setSeconds(0);
  };

  // Press Enter while recording live -> stop mic & open Transcript Editor automatically
  useEffect(() => {
    if (!isListening || isTranscribing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        tag === 'textarea' ||
        (tag === 'input' && target?.getAttribute('data-relation-speaker') !== 'true')
      ) {
        return;
      }
      e.preventDefault();
      void commitAndOpenEditor();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commitAndOpenEditor, isListening, isTranscribing]);

  useEffect(() => {
    return () => {
      void stopHardware();
    };
  }, [stopHardware]);

  return (
    <div className="fixed bottom-5 right-5 z-40 flex flex-col items-end gap-2.5 no-print">
      {/* Live voice transcript strip (NOT a chatbot) */}
      {(isListening || isTranscribing) && (
        <div className="glass-hero-card rounded-3xl w-[min(380px,calc(100vw-2.5rem))] p-4 shadow-2xl border border-black/15">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-black/10">
            <div className="flex items-center gap-2">
              {isTranscribing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1E130D]" />
              ) : (
                <span className="w-2.5 h-2.5 rounded-full bg-[#A63A2B] animate-pulse" />
              )}
              <span className="font-mono text-[11px] font-semibold tracking-wider text-[#1E130D]">
                {isTranscribing
                  ? 'TRANSCRIBING · GEMINI 3.5 FLASH'
                  : `RELATION LIVE · ${formatTimer(seconds)}`}
              </span>
            </div>
            {!isTranscribing && (
              <button
                type="button"
                onClick={() => void cancelListening()}
                className="p-1 rounded-lg hover:bg-black/5 text-neutral-600 cursor-pointer"
                aria-label="Cancel live recording"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Live mic level meter */}
          {isListening && (
            <div className="mt-2.5 h-1.5 w-full rounded-full bg-black/[0.08] overflow-hidden">
              <div
                className="h-full bg-[#A63A2B] transition-all duration-75"
                style={{ width: `${Math.max(4, audioLevel)}%` }}
              />
            </div>
          )}

          <div className="mt-2.5 grid grid-cols-3 gap-1.5">
            <input
              data-relation-speaker="true"
              value={speaker}
              onChange={(e) => setSpeaker(e.target.value)}
              placeholder="Speaker 1"
              aria-label="Live speaker label"
              className="h-8 px-2.5 rounded-lg bg-white/85 border border-black/12 text-[11px] font-mono text-[#1E130D] focus:outline-none focus:ring-1 focus:ring-[#1E130D]"
            />
            <select
              value={lang}
              disabled={isListening}
              onChange={(e) => setLang(e.target.value)}
              aria-label="Live transcription language"
              className="h-8 px-2 rounded-lg bg-white/85 border border-black/12 text-[11px] font-mono text-[#1E130D]"
            >
              <option value="en-IN">en-IN</option>
              <option value="te-IN">te-IN</option>
              <option value="en-US">en-US</option>
            </select>
            <select
              value={mode}
              disabled={isListening}
              onChange={(e) => setMode(e.target.value as RelationMode)}
              aria-label="Relation capture mode"
              className="h-8 px-1.5 rounded-lg bg-white/85 border border-black/12 text-[10px] font-mono text-[#1E130D]"
            >
              <option value="hybrid">Live+Backup</option>
              <option value="gemini_audio">Gemini 3.5</option>
            </select>
          </div>

          <div className="mt-2.5 max-h-36 overflow-y-auto rounded-xl bg-black/[0.04] p-2.5 space-y-1.5 text-xs text-[#1E130D] leading-relaxed">
            {isTranscribing ? (
              <p className="font-mono text-[11px] text-neutral-600">
                Processing audio with Gemini 3.5 Flash &amp; deleting raw audio…
              </p>
            ) : mode === 'gemini_audio' ? (
              <p className="font-mono text-[11px] text-neutral-600">
                Recording high-accuracy audio for Gemini 3.5 Flash (great for Telugu-English). Press <strong>Enter</strong> to transcribe &amp; open editor.
              </p>
            ) : lines.length === 0 && !interimText ? (
              <p className="font-mono text-[11px] text-neutral-500">
                Listening… speak naturally. Gemini backup audio is recording automatically.
              </p>
            ) : (
              <>
                {lines.map((line, i) => (
                  <p key={i} className="font-medium">
                    {line}
                  </p>
                ))}
                {interimText && (
                  <p className="italic text-neutral-600">{interimText}…</p>
                )}
              </>
            )}
          </div>

          {!isTranscribing && (
            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() => void commitAndOpenEditor()}
                className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-xl bg-[#2A1C14] hover:bg-neutral-800 text-white text-[11px] font-mono tracking-wide cursor-pointer"
              >
                <CornerDownLeft className="w-3.5 h-3.5" />
                Enter · Open Editor
              </button>
              <button
                type="button"
                onClick={() => void cancelListening()}
                className="inline-flex items-center justify-center h-9 px-3 rounded-xl border border-[#A63A2B]/35 text-[#A63A2B] hover:bg-[#A63A2B]/10 text-[11px] font-mono cursor-pointer"
                aria-label="Stop recording"
              >
                <Square className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Tablet / pill-shaped "Relation" live microphone button */}
      <button
        type="button"
        disabled={isTranscribing}
        onClick={() =>
          isListening ? void commitAndOpenEditor() : void startListening()
        }
        className={`inline-flex items-center gap-2.5 px-5 py-3 rounded-full font-mono text-xs font-semibold tracking-wider cursor-pointer transition-transform active:scale-95 disabled:opacity-70 ${
          isListening
            ? 'bg-[#A63A2B] text-white shadow-xl border border-white/25'
            : 'hardware-dark hover:scale-[1.03]'
        }`}
        aria-label={
          isListening
            ? 'Relation is recording live — press Enter or click to open Transcript Editor'
            : 'Start Relation live voice transcription'
        }
      >
        <span
          className={`w-2 h-2 rounded-full ${
            isListening ? 'bg-white animate-pulse' : 'bg-[#A63A2B]'
          }`}
        />
        {isTranscribing ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : (
          <Mic className="w-4 h-4" />
        )}
        <span>Relation</span>
      </button>
    </div>
  );
}
