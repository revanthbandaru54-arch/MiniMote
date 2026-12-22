import { useState } from 'react';
import { Menu, X } from 'lucide-react';
import type { AppView } from '../types/meeting';

interface TopNavProps {
  currentView: AppView;
  onNavigate: (view: AppView) => void;
  onOpenPrivacy: () => void;
  isScrolled?: boolean;
  scrollProgress?: number;
}

const NAV_ITEMS: Array<{ id: AppView; label: string }> = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'analyze', label: 'Analyze' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'memory', label: 'Sessions' },
];

export function TopNav({
  currentView,
  onNavigate,
  onOpenPrivacy,
  isScrolled = false,
  scrollProgress = 0,
}: TopNavProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleSelect = (view: AppView) => {
    onNavigate(view);
    setMobileOpen(false);
  };

  return (
    <header
      className={`sticky top-0 z-40 px-4 pb-2 bg-gradient-to-b from-[#F4EFE6]/95 via-[#F4EFE6]/70 to-transparent transition-all duration-300 no-print ${
        isScrolled ? 'pt-2' : 'pt-3 sm:pt-4'
      }`}
    >
      <div
        className={`relative overflow-hidden mx-auto max-w-[920px] glass-nav rounded-2xl px-4 sm:px-5 flex items-center justify-between gap-6 transition-all duration-300 ${
          isScrolled ? 'h-12 glass-nav-scrolled' : 'h-14'
        }`}
      >
        {/* Zone 1: Single-line dot-matrix wordmark */}
        <button
          type="button"
          onClick={() => handleSelect('landing')}
          className="font-dot text-[17px] tracking-[0.06em] text-[#2A1C14] hover:opacity-75 transition-opacity whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A1C14] rounded-md px-1"
          aria-label="MiniMote Home"
        >
          MiniMote
        </button>

        {/* Zone 2: 4 concise single-line text links */}
        <nav
          className="hidden md:flex items-center gap-6"
          aria-label="Primary navigation"
        >
          {NAV_ITEMS.map((item) => {
            const active =
              currentView === item.id ||
              (item.id === 'dashboard' && currentView === 'meeting');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`relative text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A1C14] rounded ${
                  active
                    ? 'text-[#2A1C14]'
                    : 'text-neutral-500 hover:text-[#2A1C14]'
                }`}
              >
                {item.label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 right-0 -bottom-0.5 h-[1.5px] bg-[#2A1C14]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="hidden md:flex items-center shrink-0">
          <button
            type="button"
            onClick={() => handleSelect('analyze')}
            className="px-4 py-1.5 rounded-lg bg-[#2A1C14] text-white text-[12px] font-mono tracking-wider hover:bg-neutral-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A1C14] focus-visible:ring-offset-2"
          >
            New Meeting
          </button>
        </div>

        {/* Mobile menu trigger */}
        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          className="md:hidden p-2 rounded-lg text-[#2A1C14] hover:bg-black/5 transition-colors cursor-pointer"
          aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={mobileOpen}
        >
          {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>

        {/* Terracotta live scroll progress bar */}
        <span
          aria-hidden="true"
          className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#A63A2B] pointer-events-none"
          style={{
            transform: `scaleX(${Math.min(1, Math.max(0, scrollProgress))})`,
            transformOrigin: 'left center',
            opacity: scrollProgress > 0.005 ? 0.9 : 0,
            transition: 'opacity 200ms ease',
          }}
        />
      </div>

      {/* Mobile slide-down drawer */}
      {mobileOpen && (
        <div className="md:hidden mx-auto max-w-[920px] mt-2 glass-hero-card rounded-2xl p-3 flex flex-col gap-1">
          {NAV_ITEMS.map((item) => {
            const active = currentView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`w-full text-left px-4 py-3 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#2A1C14] text-white'
                    : 'text-[#2A1C14] hover:bg-black/5'
                }`}
              >
                {item.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              onOpenPrivacy();
            }}
            className="w-full text-left px-4 py-3 rounded-xl text-sm font-medium text-neutral-600 hover:bg-black/5 transition-colors cursor-pointer border-t border-black/10 mt-1"
          >
            Privacy & Data Controls
          </button>
        </div>
      )}
    </header>
  );
}
