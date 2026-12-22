import { ArrowUp } from 'lucide-react';

interface ScrollToTopButtonProps {
  visible: boolean;
  progress: number;
}

const RADIUS = 19;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export function ScrollToTopButton({ visible, progress }: ScrollToTopButtonProps) {
  const clamped = Math.min(1, Math.max(0, progress));
  const strokeDashoffset = CIRCUMFERENCE * (1 - clamped);

  const handleClick = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label="Scroll back to top"
      title="Back to top"
      className={`fixed bottom-5 left-5 z-40 w-11 h-11 rounded-full glass-nav flex items-center justify-center text-[#2A1C14] hover:text-[#A63A2B] transition-all duration-300 cursor-pointer no-print focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A1C14] ${
        visible
          ? 'opacity-100 scale-100 translate-y-0 pointer-events-auto'
          : 'opacity-0 scale-75 translate-y-3 pointer-events-none'
      }`}
    >
      <svg
        className="w-11 h-11 -rotate-90 absolute inset-0"
        viewBox="0 0 44 44"
        aria-hidden="true"
      >
        <circle
          cx="22"
          cy="22"
          r={RADIUS}
          fill="none"
          stroke="rgba(42, 28, 20, 0.1)"
          strokeWidth="2"
        />
        <circle
          cx="22"
          cy="22"
          r={RADIUS}
          fill="none"
          stroke="#A63A2B"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={strokeDashoffset}
          style={{ transition: 'stroke-dashoffset 120ms linear' }}
        />
      </svg>
      <ArrowUp className="w-4 h-4 relative z-10" aria-hidden="true" />
    </button>
  );
}
