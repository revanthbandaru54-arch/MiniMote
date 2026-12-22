import { useState } from 'react';
import { ShieldCheck, Trash2, RotateCcw, X, Lock, MicOff, HardDrive } from 'lucide-react';

interface PrivacyModalProps {
  open: boolean;
  meetingCount: number;
  geminiConfigured: boolean | null;
  onClose: () => void;
  onResetDemo: () => void;
  onClearAll: () => void;
}

export function PrivacyModal({
  open,
  meetingCount,
  geminiConfigured,
  onClose,
  onResetDemo,
  onClearAll,
}: PrivacyModalProps) {
  const [confirmClear, setConfirmClear] = useState(false);
  const [apiKeyOverride, setApiKeyOverride] = useState(
    () => sessionStorage.getItem('minimote-gemini-key') ?? ''
  );
  const [modelOverride, setModelOverride] = useState(
    () => sessionStorage.getItem('minimote-gemini-model') ?? 'gemini-3.5-flash'
  );
  const [savedKeyNote, setSavedKeyNote] = useState('');

  if (!open) return null;

  const saveApiOverride = () => {
    sessionStorage.setItem('minimote-gemini-key', apiKeyOverride.trim());
    sessionStorage.setItem('minimote-gemini-model', modelOverride.trim() || 'gemini-3.5-flash');
    setSavedKeyNote('Saved for this browser session.');
    window.setTimeout(() => setSavedKeyNote(''), 2500);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-modal-title"
    >
      <div className="glass-hero-card rounded-3xl w-full max-w-xl p-6 sm:p-7 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-black/10">
          <div>
            <p className="font-mono text-[11px] text-neutral-500 tracking-wider uppercase">
              Transparency & Controls
            </p>
            <h2
              id="privacy-modal-title"
              className="font-dot text-2xl text-[#2A1C14] mt-1"
            >
              PRIVACY & DATA
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              setConfirmClear(false);
              onClose();
            }}
            className="p-2 rounded-xl hover:bg-black/5 text-neutral-700 cursor-pointer"
            aria-label="Close privacy dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-4 mt-5 text-sm text-neutral-700 leading-relaxed">
          <div className="flex items-start gap-3 pb-4 border-b border-black/8">
            <HardDrive className="w-4 h-4 mt-1 shrink-0 text-[#2A1C14]" />
            <div>
              <p className="font-medium text-[#2A1C14]">Local browser storage only</p>
              <p className="text-neutral-600 mt-0.5">
                All meeting records, tasks, and decisions are saved locally in your
                browser&apos;s <span className="font-mono text-xs">localStorage</span>. Nothing
                is synced to a cloud database. Clearing browser data removes your
                meetings.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 pb-4 border-b border-black/8">
            <Lock className="w-4 h-4 mt-1 shrink-0 text-[#2A1C14]" />
            <div>
              <p className="font-medium text-[#2A1C14]">Transient server-side AI processing</p>
              <p className="text-neutral-600 mt-0.5">
                When you run live analysis or follow-up generation, transcript text is
                sent through this app&apos;s FastAPI backend (<span className="font-mono text-xs">gemini-3.5-flash</span> with <span className="font-mono text-xs">gemini-3.5-flash-lite</span> fallback) with ephemeral audio cleanup and redacted structured logs.{' '}
                {geminiConfigured === true
                  ? 'Live AI endpoint is configured.'
                  : geminiConfigured === false
                  ? 'Server AI key is not yet set; local demo analysis & sample inspection remain available.'
                  : ''}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 pb-4 border-b border-black/8">
            <MicOff className="w-4 h-4 mt-1 shrink-0 text-[#2A1C14]" />
            <div>
              <p className="font-medium text-[#2A1C14]">Consent gate & zero raw audio retention</p>
              <p className="text-neutral-600 mt-0.5">
                Audio recording and file upload require explicit participant consent
                before processing. Uploaded audio is processed in memory and discarded
                immediately after the transcript text is returned.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <ShieldCheck className="w-4 h-4 mt-1 shrink-0 text-[#2A1C14]" />
            <div>
              <p className="font-medium text-[#2A1C14]">Anti-hallucination verification</p>
              <p className="text-neutral-600 mt-0.5">
                Tasks start as Drafts requiring human review. Unclear owners default to{' '}
                <span className="font-mono text-xs">Not Assigned</span> and missing
                deadlines default to{' '}
                <span className="font-mono text-xs">No Deadline Specified</span>.
              </p>
            </div>
          </div>
        </div>

        {/* Optional Gemini API key override (sessionStorage only) */}
        <div className="mt-6 pt-5 border-t border-black/10 space-y-2.5">
          <p className="font-mono text-[11px] text-neutral-500 uppercase tracking-wider">
            Gemini API Config (Session Only — Never Logged)
          </p>
          <input
            type="password"
            value={apiKeyOverride}
            onChange={(e) => setApiKeyOverride(e.target.value)}
            placeholder="Paste GEMINI_API_KEY (optional if set in .env)"
            className="w-full px-3 py-2 rounded-xl border border-black/15 bg-white/80 text-xs font-mono text-[#2A1C14] focus:outline-none focus:ring-2 focus:ring-[#2A1C14]"
          />
          <div className="flex items-center gap-2 flex-wrap">
            {(['gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.8-live'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setModelOverride(m)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border transition-colors cursor-pointer ${
                  modelOverride === m
                    ? 'bg-[#2A1C14] text-white border-[#2A1C14]'
                    : 'bg-white/70 text-[#2A1C14] border-black/15 hover:bg-white'
                }`}
              >
                {m}
              </button>
            ))}
            <button
              type="button"
              onClick={saveApiOverride}
              className="ml-auto px-3 py-1 rounded-lg bg-[#2A1C14] text-white text-[11px] font-mono hover:bg-neutral-800 cursor-pointer"
            >
              Save
            </button>
          </div>
          {savedKeyNote && (
            <p className="font-mono text-[11px] text-[#5C4634]">{savedKeyNote}</p>
          )}
        </div>

        {/* Data management actions */}
        <div className="mt-6 pt-5 border-t border-black/10 space-y-3">
          <p className="font-mono text-[11px] text-neutral-500 tabular-nums">
            Currently stored in this browser: {meetingCount}{' '}
            {meetingCount === 1 ? 'meeting' : 'meetings'}
          </p>

          {!confirmClear ? (
            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={() => {
                  onResetDemo();
                  onClose();
                }}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-black/15 bg-white/70 hover:bg-white text-[#2A1C14] text-xs font-mono tracking-wide transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Demo Sample
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#A63A2B]/30 bg-white/70 hover:bg-[#A63A2B]/10 text-[#A63A2B] text-xs font-mono tracking-wide transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete All Local Data
              </button>
            </div>
          ) : (
            <div className="rounded-2xl border border-[#A63A2B]/35 bg-[#A63A2B]/5 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-[#2A1C14] font-medium">
                Permanently delete all {meetingCount} stored meetings from this browser?
              </p>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="px-3 py-1.5 rounded-lg border border-black/15 bg-white text-xs font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClearAll();
                    setConfirmClear(false);
                    onClose();
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#A63A2B] text-white text-xs font-medium cursor-pointer"
                >
                  Confirm Delete
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
