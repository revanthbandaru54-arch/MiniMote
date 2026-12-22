import { useEffect, useRef, useState } from 'react';

export interface ScrollState {
  scrollY: number;
  progress: number;
  isScrolled: boolean;
  direction: 'up' | 'down';
  reducedMotion: boolean;
}

const DEFAULT_SCROLL_STATE: ScrollState = {
  scrollY: 0,
  progress: 0,
  isScrolled: false,
  direction: 'down',
  reducedMotion: false,
};

function getReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function useScrollState(): ScrollState {
  const [state, setState] = useState<ScrollState>(() => ({
    ...DEFAULT_SCROLL_STATE,
    reducedMotion: getReducedMotion(),
  }));

  const lastYRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const lastCommittedRef = useRef({
    scrollY: 0,
    progressRounded: 0,
    isScrolled: false,
    showTop: false,
    direction: 'down' as 'up' | 'down',
    reducedMotion: getReducedMotion(),
  });

  useEffect(() => {
    const root = document.documentElement;
    const motionQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;

    const applyAndCommit = () => {
      rafRef.current = null;
      const reduced = Boolean(motionQuery?.matches);
      const y = Math.max(0, window.scrollY || window.pageYOffset || 0);
      const docHeight = document.documentElement.scrollHeight;
      const winHeight = window.innerHeight || 1;
      const maxScroll = Math.max(0, docHeight - winHeight);
      const progress = maxScroll > 0 ? Math.min(1, Math.max(0, y / maxScroll)) : 0;
      const heroProgress = Math.min(1, Math.max(0, y / 600));

      // Drive GPU-composited parallax directly via CSS variables (no React re-render per frame)
      if (reduced) {
        root.style.setProperty('--scroll-y', '0px');
        root.style.setProperty('--scroll-hero', '0');
      } else {
        root.style.setProperty('--scroll-y', `${y.toFixed(1)}px`);
        root.style.setProperty('--scroll-hero', heroProgress.toFixed(4));
      }
      root.style.setProperty('--scroll-progress', progress.toFixed(4));

      const prevY = lastYRef.current;
      const delta = y - prevY;
      let direction = lastCommittedRef.current.direction;
      if (delta > 3) direction = 'down';
      else if (delta < -3) direction = 'up';
      lastYRef.current = y;

      const isScrolled = y > 24;
      const showTop = y > 360;
      const progressRounded = Math.round(progress * 100) / 100;
      const prev = lastCommittedRef.current;

      if (
        prev.isScrolled !== isScrolled ||
        prev.showTop !== showTop ||
        prev.direction !== direction ||
        prev.progressRounded !== progressRounded ||
        prev.reducedMotion !== reduced
      ) {
        lastCommittedRef.current = {
          scrollY: y,
          progressRounded,
          isScrolled,
          showTop,
          direction,
          reducedMotion: reduced,
        };
        setState({
          scrollY: y,
          progress,
          isScrolled,
          direction,
          reducedMotion: reduced,
        });
      }
    };

    const scheduleUpdate = () => {
      if (rafRef.current !== null) return;
      rafRef.current = window.requestAnimationFrame(applyAndCommit);
    };

    // Initialize immediately on mount
    applyAndCommit();

    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', scheduleUpdate, { passive: true });
    if (motionQuery) {
      motionQuery.addEventListener?.('change', scheduleUpdate);
    }

    return () => {
      window.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', scheduleUpdate);
      if (motionQuery) {
        motionQuery.removeEventListener?.('change', scheduleUpdate);
      }
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  return state;
}
