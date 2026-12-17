import { useCallback, useEffect, useRef } from 'react';
import type { TouchEvent } from 'react';

function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  if (target.closest('[contenteditable="true"]')) return true;
  return false;
}

export interface UseSequentialNavigationOptions {
  enabled?: boolean;
  canPrev?: boolean;
  canNext?: boolean;
  onPrev: () => void;
  onNext: () => void;
  onActivate?: () => void;
  dir?: 'rtl' | 'ltr';
  /** Allow handling even while a modal dialog is open (e.g. a full-screen slide/media modal). Default false. */
  allowInsideDialog?: boolean;
  /** Minimum horizontal swipe distance in pixels. Default 42. */
  swipeThresholdPx?: number;
}

export function useSequentialNavigation({
  enabled = true,
  canPrev = true,
  canNext = true,
  onPrev,
  onNext,
  onActivate,
  dir,
  allowInsideDialog = false,
  swipeThresholdPx = 42,
}: UseSequentialNavigationOptions) {
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const resolveDir = useCallback((): 'rtl' | 'ltr' => {
    if (dir) return dir;
    if (typeof document !== 'undefined') {
      return document.documentElement.dir === 'ltr' ? 'ltr' : 'rtl';
    }
    return 'rtl';
  }, [dir]);

  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (isEditableTarget(e.target) || isEditableTarget(document.activeElement)) return;
      if (!allowInsideDialog && document.querySelector('[role="dialog"][aria-modal="true"]')) return;

      const activeDir = resolveDir();

      if (e.key === 'PageDown') {
        if (!canNext) return;
        e.preventDefault();
        onNext();
        return;
      }

      if (e.key === 'PageUp') {
        if (!canPrev) return;
        e.preventDefault();
        onPrev();
        return;
      }

      if (e.key === 'ArrowRight') {
        const goPrev = activeDir === 'rtl';
        if (goPrev ? !canPrev : !canNext) return;
        e.preventDefault();
        if (goPrev) onPrev();
        else onNext();
        return;
      }

      if (e.key === 'ArrowLeft') {
        const goNext = activeDir === 'rtl';
        if (goNext ? !canNext : !canPrev) return;
        e.preventDefault();
        if (goNext) onNext();
        else onPrev();
        return;
      }

      if ((e.key === 'Enter' || e.key === ' ') && onActivate) {
        const el = e.target instanceof HTMLElement ? e.target : null;
        // Let native buttons/links handle their own Enter/Space activation
        if (el && el.closest('button, a, summary, [role="button"], [role="tab"]')) return;
        e.preventDefault();
        onActivate();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [allowInsideDialog, canNext, canPrev, enabled, onActivate, onNext, onPrev, resolveDir]);

  const onTouchStart = useCallback((e: TouchEvent) => {
    if (!enabled || e.touches.length !== 1) return;
    if (isEditableTarget(e.target)) return;
    touchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
    };
  }, [enabled]);

  const onTouchEnd = useCallback(
    (e: TouchEvent) => {
      if (!enabled || !touchStartRef.current || e.changedTouches.length === 0) {
        touchStartRef.current = null;
        return;
      }
      const start = touchStartRef.current;
      touchStartRef.current = null;

      const dx = e.changedTouches[0].clientX - start.x;
      const dy = e.changedTouches[0].clientY - start.y;

      // Ignore primarily vertical scrolling gestures
      if (Math.abs(dx) < swipeThresholdPx || Math.abs(dx) < Math.abs(dy) * 1.25) return;

      const activeDir = resolveDir();
      // In LTR: swipe left (dx < 0) moves forward (next), swipe right moves back (prev)
      // In RTL: swipe right (dx > 0) moves forward (next), swipe left moves back (prev)
      const isNextSwipe = activeDir === 'rtl' ? dx > 0 : dx < 0;
      if (isNextSwipe) {
        if (canNext) onNext();
      } else {
        if (canPrev) onPrev();
      }
    },
    [canNext, canPrev, enabled, onNext, onPrev, resolveDir, swipeThresholdPx]
  );

  return {
    swipeHandlers: {
      onTouchStart,
      onTouchEnd,
    },
  };
}
