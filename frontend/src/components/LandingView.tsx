import { useEffect, useRef, useState } from 'react';
import {
  FileCheck2,
  Languages,
  ShieldCheck,
  ChevronDown,
  ArrowRight,
  Mic,
  CheckSquare,
  Search,
} from 'lucide-react';
import type { AppView, SummaryLanguage } from '../types/meeting';
import {
  AcousticGridMotif,
  DotFolderGlyph,
  MiniCompanionPreview,
  MiniTransparentModule,
  TransparentUnitIllustration,
} from './Icons';
import { ScrollReveal } from './ScrollReveal';

interface LandingViewProps {
  preferredLanguage: SummaryLanguage;
  onChangeLanguage: (lang: SummaryLanguage) => void;
  onNavigate: (view: AppView) => void;
  onOpenSampleDemo: () => void;
  onOpenPrivacy: () => void;
}

const LANGUAGE_LABELS: Record<SummaryLanguage, string> = {
  en: 'ENGLISH',
  'en-te': 'EN + TE MIX',
  te: 'TELUGU',
};

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function LandingView({
  preferredLanguage,
  onChangeLanguage,
  onNavigate,
  onOpenSampleDemo,
  onOpenPrivacy,
}: LandingViewProps) {
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const heroSectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const section = heroSectionRef.current;
    if (!section) return;

    const motionQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    let rafId: number | null = null;

    const applyProgress = () => {
      rafId = null;
      const reduced = Boolean(motionQuery?.matches);
      const isDesktop = window.innerWidth >= 1024;

      if (reduced || !isDesktop) {
        section.style.setProperty('--hero-pull', '1');
        section.style.setProperty('--card-center', '1');
        section.style.setProperty('--card-w1', '1');
        section.style.setProperty('--card-w2', '1');
        section.style.setProperty('--card-w3', '1');
        section.style.setProperty('--hero-cue', '1');
        section.dataset.heroCenter = 'visible';
        section.dataset.heroCards = 'visible';
        return;
      }

      const travel = Math.max(420, section.offsetHeight - window.innerHeight);
      const p = clamp01(window.scrollY / travel);

      const pull = smoothstep(0, 0.52, p);
      const centerCard = smoothstep(0.03, 0.48, p);
      const w1 = smoothstep(0.22, 0.56, p);
      const w2 = smoothstep(0.36, 0.7, p);
      const w3 = smoothstep(0.5, 0.84, p);
      const cue = smoothstep(0.01, 0.14, p);

      section.style.setProperty('--hero-pull', pull.toFixed(4));
      section.style.setProperty('--card-center', centerCard.toFixed(4));
      section.style.setProperty('--card-w1', w1.toFixed(4));
      section.style.setProperty('--card-w2', w2.toFixed(4));
      section.style.setProperty('--card-w3', w3.toFixed(4));
      section.style.setProperty('--hero-cue', cue.toFixed(4));
      section.dataset.heroCenter = p > 0.05 ? 'visible' : 'hidden';
      section.dataset.heroCards = p > 0.24 ? 'visible' : 'hidden';
    };

    const schedule = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(applyProgress);
    };

    applyProgress();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    motionQuery?.addEventListener?.('change', schedule);

    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      motionQuery?.removeEventListener?.('change', schedule);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, []);

  return (
    <main className="px-4 sm:px-6 lg:px-8 pb-20">
      {/* Spatial Nothing.tech Hero Stage matching the reference composition */}
      <section
        ref={heroSectionRef}
        data-hero-center="hidden"
        data-hero-cards="hidden"
        className="hero-runway mx-auto max-w-[1360px] lg:min-h-[185vh] relative"
        aria-label="MiniMote product overview"
      >
        <div className="lg:sticky lg:top-16 lg:min-h-[calc(100vh-4rem)] pt-8 sm:pt-12 pb-16 relative">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start relative">
          {/* Left flanking desktop modules */}
          <div className="hidden lg:flex lg:col-span-3 flex-col gap-10 pt-2">
            <div className="flex items-start gap-8">
              <button
                type="button"
                onClick={onOpenPrivacy}
                className="hero-card-left hero-card-w1 group flex flex-col items-center gap-2 text-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A1C14] rounded-2xl p-2"
              >
                <span className="transition-transform duration-200 group-hover:-translate-y-1">
                  <DotFolderGlyph pattern="specs" className="w-[74px] h-[62px] drop-shadow-sm" />
                </span>
                <span className="text-[15px] text-[#2A1C14] font-medium">Privacy</span>
                <span className="font-mono text-[10px] tracking-[0.14em] text-neutral-500">
                  VERIFIED
                </span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('analyze')}
                className="hero-card-left hero-card-w2 group flex flex-col items-center gap-2 text-center mt-14 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A1C14] rounded-2xl p-2"
              >
                <span className="w-16 h-16 rounded-2xl glass-shell flex items-center justify-center transition-transform duration-200 group-hover:-translate-y-1">
                  <AcousticGridMotif className="w-12 h-12" />
                </span>
                <span className="text-[15px] text-[#2A1C14] font-medium">Capture</span>
              </button>
            </div>

            {/* Bottom-left hardware card echoing "True mastery" dark card */}
            <div className="flex items-end gap-5 mt-4">
              <button
                type="button"
                onClick={() => onNavigate('memory')}
                className="hero-card-left hero-card-w3 group flex flex-col items-center gap-2 shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A1C14] rounded-2xl p-1"
              >
                <span className="w-[74px] h-[74px] rounded-2xl bg-white border border-black/10 p-2 shadow-sm flex items-center justify-center transition-transform duration-200 group-hover:-translate-y-1">
                  <DotFolderGlyph pattern="memory" className="w-12 h-10" />
                </span>
                <span className="text-[13px] text-[#2A1C14]">Memory</span>
              </button>

              <button
                type="button"
                onClick={onOpenSampleDemo}
                className="hero-card-left hero-card-w3 group flex-1 text-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A1C14] rounded-2xl"
              >
                <div className="hardware-dark rounded-2xl p-5 aspect-square flex flex-col items-center justify-center transition-transform duration-200 group-hover:-translate-y-1 poly-surface">
                  <TransparentUnitIllustration className="w-28 h-28" />
                </div>
                <p className="text-[15px] text-[#2A1C14] mt-3 font-medium">
                  Live sample
                </p>
              </button>
            </div>
          </div>

          {/* Center Focal Stage: Monochrome Acoustic Core + Floating Frosted Card */}
          <div className="lg:col-span-6 flex flex-col items-center relative">
            {/* Subtle centered dot-matrix core emerging above the frosted glass card */}
            <div className="relative flex flex-col items-center justify-center w-full mb-[-34px] z-0 pointer-events-none select-none hero-stage-core">
              <div className="w-56 h-56 sm:w-64 sm:h-64 flex items-center justify-center">
                <AcousticGridMotif className="w-full h-full opacity-95" />
              </div>
            </div>

            {/* Central Frosted Transparent Card mirroring the screenshot's EAR card */}
            <div className="relative z-10 w-full max-w-[560px] glass-hero-card rounded-[28px] p-6 sm:p-8 poly-surface hero-stage-card">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h1 className="font-dot text-[32px] sm:text-[38px] leading-none text-[#2A1C14] tracking-[0.04em]">
                    MiniMote
                  </h1>
                  <p className="text-[15px] text-neutral-600 mt-2">
                    Turn conversations into verified actions.
                  </p>

                  {/* 3 Monochrome Hardware Spec Rows */}
                  <ul className="mt-6 space-y-2.5 font-mono text-[11px] sm:text-[12px] tracking-[0.08em] text-[#2A1C14]">
                    <li className="flex items-center gap-2.5">
                      <FileCheck2 className="w-3.5 h-3.5 shrink-0 text-neutral-700" aria-hidden="true" />
                      <span>EVIDENCE-BACKED TASK EXTRACTION</span>
                    </li>
                    <li className="flex items-center gap-2.5">
                      <Languages className="w-3.5 h-3.5 shrink-0 text-neutral-700" aria-hidden="true" />
                      <span>ENGLISH &amp; TELUGU-ENGLISH READY</span>
                    </li>
                    <li className="flex items-center gap-2.5">
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-neutral-700" aria-hidden="true" />
                      <span>ZERO RAW AUDIO RETENTION</span>
                    </li>
                  </ul>
                </div>

                {/* Right transparent hardware unit thumbnail */}
                <div className="hidden sm:flex shrink-0 items-center justify-center pt-1">
                  <MiniTransparentModule className="w-[88px] h-[88px] drop-shadow-md" />
                </div>
              </div>

              {/* Frosted Language Selector (matching "BLACK v" selector bar) */}
              <div className="relative mt-7">
                <button
                  type="button"
                  onClick={() => setLangMenuOpen((v) => !v)}
                  className="w-full h-12 rounded-xl bg-black/[0.045] hover:bg-black/[0.075] border border-black/[0.06] flex items-center justify-center gap-2 font-mono text-[12px] tracking-[0.14em] text-[#2A1C14] transition-colors cursor-pointer"
                  aria-haspopup="listbox"
                  aria-expanded={langMenuOpen}
                >
                  <span>{LANGUAGE_LABELS[preferredLanguage]}</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-150 ${
                      langMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {langMenuOpen && (
                  <div
                    role="listbox"
                    aria-label="Output language preference"
                    className="absolute left-0 right-0 mt-1.5 glass-hero-card rounded-xl p-1.5 z-30 shadow-xl"
                  >
                    {(['en', 'en-te', 'te'] as SummaryLanguage[]).map((code) => (
                      <button
                        key={code}
                        type="button"
                        role="option"
                        aria-selected={preferredLanguage === code}
                        onClick={() => {
                          onChangeLanguage(code);
                          setLangMenuOpen(false);
                        }}
                        className={`w-full text-center py-2.5 rounded-lg font-mono text-[11px] tracking-[0.14em] transition-colors cursor-pointer ${
                          preferredLanguage === code
                            ? 'bg-[#2A1C14] text-white'
                            : 'text-[#2A1C14] hover:bg-black/5'
                        }`}
                      >
                        {LANGUAGE_LABELS[code]}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Primary Solid Obsidian Action Button */}
              <button
                type="button"
                onClick={() => onNavigate('dashboard')}
                className="w-full h-12 mt-2.5 rounded-xl bg-[#2A1C14] hover:bg-neutral-800 text-white font-mono text-[12px] tracking-[0.14em] flex items-center justify-center gap-2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A1C14] focus-visible:ring-offset-2"
              >
                <span>LAUNCH WORKSPACE</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>

              {/* Quiet secondary action link */}
              <div className="mt-4 flex items-center justify-center gap-4 text-[12px] text-neutral-600">
                <button
                  type="button"
                  onClick={onOpenSampleDemo}
                  className="hover:text-[#2A1C14] underline underline-offset-4 cursor-pointer"
                >
                  Inspect sample meeting
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => onNavigate('analyze')}
                  className="hover:text-[#2A1C14] underline underline-offset-4 cursor-pointer"
                >
                  Paste or record audio
                </button>
              </div>
            </div>
          </div>

          {/* Right flanking desktop modules */}
          <div className="hidden lg:flex lg:col-span-3 flex-col items-end gap-12 pt-2">
            {/* Top-right visual card echoing "All music, no noise" */}
            <button
              type="button"
              onClick={() => onNavigate('analyze')}
              className="hero-card-right hero-card-w1 group flex flex-col items-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A1C14] rounded-2xl"
            >
              <div className="w-44 h-44 rounded-3xl hardware-dark p-4 flex flex-col justify-between transition-transform duration-200 group-hover:-translate-y-1 poly-surface">
                <div className="flex items-center justify-between font-mono text-[9px] text-neutral-200 tracking-wider">
                  <span>TRANSCRIBE</span>
                  <span className="w-2 h-2 rounded-full bg-[#A63A2B]" aria-hidden="true" />
                </div>
                <div className="grid grid-cols-6 gap-1.5 my-auto px-1">
                  {Array.from({ length: 18 }).map((_, i) => (
                    <span
                      key={i}
                      className="w-2.5 h-2.5 rounded-full"
                      style={{
                        backgroundColor:
                          i === 8 || i === 9 ? '#FFFFFF' : 'rgba(255,255,255,0.22)',
                      }}
                    />
                  ))}
                </div>
                <div className="font-mono text-[9px] text-neutral-200 flex justify-between">
                  <span>EN / TE</span>
                  <span>WAV · MP3</span>
                </div>
              </div>
              <span className="text-[15px] text-[#2A1C14] mt-3 font-medium">
                All clarity, no noise
              </span>
            </button>

            {/* Bottom-right companion preview + folder */}
            <div className="flex items-end gap-6 mt-2">
              <button
                type="button"
                onClick={() => onNavigate('tasks')}
                className="hero-card-right hero-card-w2 group flex flex-col items-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A1C14] rounded-2xl p-1"
              >
                <span className="w-24 h-28 rounded-2xl glass-shell p-2 flex items-center justify-center transition-transform duration-200 group-hover:-translate-y-1">
                  <MiniCompanionPreview className="w-full h-full" />
                </span>
                <span className="text-[14px] text-[#2A1C14] font-medium">Task Board</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('dashboard')}
                className="hero-card-right hero-card-w3 group flex flex-col items-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A1C14] rounded-2xl p-1"
              >
                <span className="w-20 h-20 rounded-2xl glass-shell flex items-center justify-center transition-transform duration-200 group-hover:-translate-y-1">
                  <DotFolderGlyph pattern="audio" className="w-12 h-10" />
                </span>
                <span className="text-[14px] text-[#2A1C14] text-center leading-tight">
                  Never miss a{' '}
                  <br />
                  commitment
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* Subtle scroll cue positioned below the large initial core */}
        <div
          aria-hidden="true"
          className="hidden lg:flex flex-col items-center gap-1 absolute bottom-8 left-1/2 -translate-x-1/2 font-mono text-[10px] tracking-[0.18em] text-neutral-500 hero-scroll-cue select-none pointer-events-none"
        >
          <span>SCROLL TO EXPLORE</span>
          <ChevronDown className="w-3.5 h-3.5 animate-bounce" />
        </div>
        </div>
      </section>

      {/* Before → After Transformation Showcase */}
      <section className="mx-auto max-w-[1160px] pt-10 pb-16 border-t border-black/10">
        <ScrollReveal variant="fade-up">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
            <div>
              <p className="font-mono text-[11px] tracking-[0.14em] text-neutral-500">
                TRANSFORMATION
              </p>
              <h2 className="font-dot text-[26px] sm:text-[32px] text-[#2A1C14] mt-1">
                RAW SPEECH TO VERIFIED ACTION
              </h2>
            </div>
            <button
              type="button"
              onClick={onOpenSampleDemo}
              className="inline-flex items-center gap-2 font-mono text-[12px] tracking-wider text-[#2A1C14] hover:opacity-70 transition-opacity cursor-pointer whitespace-nowrap self-start md:self-auto"
            >
              <span>Open full sample analysis</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </ScrollReveal>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
          {/* Raw transcript input side */}
          <ScrollReveal variant="fade-left" className="h-full">
          <div className="glass-shell rounded-3xl p-6 sm:p-7 flex flex-col justify-between h-full">
            <div>
              <div className="flex items-center justify-between text-[11px] font-mono text-neutral-500 pb-4 border-b border-black/8">
                <span>INPUT · UNSTRUCTURED TRANSCRIPT</span>
                <span>EN</span>
              </div>
              <div className="mt-5 space-y-3.5 text-[14px] leading-relaxed text-neutral-700 font-mono">
                <p>
                  &ldquo;Rahul said that he would complete the frontend dashboard by
                  Friday.&rdquo;
                </p>
                <p>
                  &ldquo;The team decided to conduct the next review meeting on
                  Monday.&rdquo;
                </p>
                <p>
                  &ldquo;The testing responsibility has not yet been assigned.&rdquo;
                </p>
              </div>
            </div>
            <p className="mt-6 text-xs text-neutral-500">
              Demo sample from Student Project Development Meeting
            </p>
          </div>
          </ScrollReveal>

          {/* Structured verified outcome side */}
          <ScrollReveal variant="fade-right" delayMs={100} className="h-full">
          <div className="hardware-dark rounded-3xl p-6 sm:p-7 flex flex-col justify-between poly-surface h-full">
            <div>
              <div className="flex items-center justify-between text-[11px] font-mono text-neutral-400 pb-4 border-b border-white/10">
                <span>OUTPUT · EVIDENCE-BACKED</span>
                <span>VERIFIED</span>
              </div>

              <div className="mt-5 divide-y divide-white/10 text-sm">
                <div className="py-3 flex items-start justify-between gap-4">
                  <div>
                    <p className="font-medium text-white">Complete the frontend dashboard</p>
                    <p className="font-mono text-[11px] text-neutral-400 mt-1">
                      Speaker: Rahul · Due: Friday (review date)
                    </p>
                  </div>
                  <span className="font-mono text-[10px] text-neutral-300 shrink-0 mt-1">
                    TASK
                  </span>
                </div>

                <div className="py-3 flex items-start justify-between gap-4">
                  <div>
                    <p className="font-medium text-white">Next review meeting</p>
                    <p className="font-mono text-[11px] text-neutral-400 mt-1">
                      Scheduled: Monday · Separated from deadlines
                    </p>
                  </div>
                  <span className="font-mono text-[10px] text-neutral-300 shrink-0 mt-1">
                    DECISION
                  </span>
                </div>

                <div className="py-3 flex items-start justify-between gap-4">
                  <div>
                    <p className="font-medium text-white">Test application before submission</p>
                    <p className="font-mono text-[11px] text-[#E5967B] mt-1">
                      Speaker: Not Assigned · No Deadline Specified
                    </p>
                  </div>
                  <span className="font-mono text-[10px] text-[#E5967B] shrink-0 mt-1">
                    FLAGGED
                  </span>
                </div>
              </div>
            </div>
            <p className="mt-5 text-xs text-neutral-400">
              Every task links verbatim to its source sentence before approval.
            </p>
          </div>
          </ScrollReveal>
        </div>
      </section>

      {/* How It Works — 4 Step Pipeline */}
      <section className="mx-auto max-w-[1160px] pt-10 pb-14 border-t border-black/10">
        <ScrollReveal variant="fade-up">
          <p className="font-mono text-[11px] tracking-[0.14em] text-neutral-500">
            WORKFLOW
          </p>
          <h2 className="font-dot text-[26px] sm:text-[32px] text-[#2A1C14] mt-1 mb-8">
            FOUR-STAGE INTELLIGENCE PIPELINE
          </h2>
        </ScrollReveal>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {[
            {
              step: '01',
              icon: Mic,
              title: 'Consent & Capture',
              body: 'Paste transcripts, upload files, or record audio with participant consent. Raw audio is discarded right after transcription.',
            },
            {
              step: '02',
              icon: Languages,
              title: 'Editable Transcript',
              body: 'Correct English or Telugu-English speech errors and rename Speaker 1 globally across lines and speakers before analysis.',
            },
            {
              step: '03',
              icon: CheckSquare,
              title: 'Draft Review Board',
              body: 'AI extracts tasks with verbatim quotes. Unclear speakers become Not Assigned; drafts never turn into commitments unapproved.',
            },
            {
              step: '04',
              icon: Search,
              title: 'Sessions',
              body: 'Search confirmed decisions across saved meetings, track progress, generate follow-ups, and export clean reports.',
            },
          ].map((item, idx) => {
            const Icon = item.icon;
            return (
              <ScrollReveal key={item.step} variant="fade-up" delayMs={idx * 90} className="h-full">
              <div
                className="glass-shell rounded-2xl p-5 flex flex-col justify-between h-full"
              >
                <div>
                  <div className="flex items-center justify-between text-neutral-500 mb-4">
                    <span className="font-mono text-xs tabular-nums">{item.step}</span>
                    <Icon className="w-4 h-4 text-[#2A1C14]" aria-hidden="true" />
                  </div>
                  <h3 className="text-[16px] font-semibold text-[#2A1C14]">
                    {item.title}
                  </h3>
                  <p className="text-[13px] text-neutral-600 leading-relaxed mt-2">
                    {item.body}
                  </p>
                </div>
              </div>
              </ScrollReveal>
            );
          })}
        </div>
      </section>

      {/* Quiet Footer with Honest Privacy Disclosure */}
      <ScrollReveal variant="fade-up">
      <footer className="mx-auto max-w-[1160px] pt-8 border-t border-black/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-neutral-500">
        <p>
          MiniMote · Meetings are stored locally in your browser. Transcripts are
          analyzed transiently server-side without retention.
        </p>
        <button
          type="button"
          onClick={onOpenPrivacy}
          className="font-mono text-[11px] text-[#2A1C14] hover:underline underline-offset-4 cursor-pointer self-start sm:self-auto"
        >
          Privacy & Data Controls
        </button>
      </footer>
      </ScrollReveal>
    </main>
  );
}
