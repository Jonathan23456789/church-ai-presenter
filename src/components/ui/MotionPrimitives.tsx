import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ChevronDown, ChevronLeft, ChevronRight, type LucideIcon } from 'lucide-react';

export const EDITORIAL_EASE = [0.16, 1, 0.3, 1] as const;

export const INDICATOR_SPRING = {
  type: 'spring' as const,
  stiffness: 480,
  damping: 38,
  mass: 0.75,
};

export interface TabOption<T extends string> {
  id: T;
  label: string;
  icon?: LucideIcon;
  testId?: string;
}

interface AnimatedTabBarProps<T extends string> {
  layoutId: string;
  tabs: Array<TabOption<T>>;
  activeId: T;
  onChange: (id: T) => void;
  className?: string;
}

export function AnimatedTabBar<T extends string>({
  layoutId,
  tabs,
  activeId,
  onChange,
  className = '',
}: AnimatedTabBarProps<T>) {
  const activeTabRef = useRef<HTMLButtonElement | null>(null);
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    const el = activeTabRef.current;
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: prefersReduced ? 'auto' : 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [activeId, prefersReduced]);

  return (
    <div
      role="tablist"
      className={`inline-flex flex-nowrap sm:flex-wrap items-center gap-0.5 p-1 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] max-w-full overflow-x-auto no-scrollbar ${className}`}
    >
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const active = activeId === tab.id;
        return (
          <button
            key={tab.id}
            ref={active ? activeTabRef : undefined}
            type="button"
            role="tab"
            aria-selected={active}
            data-testid={tab.testId}
            onClick={() => onChange(tab.id)}
            className={`relative inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-xs rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
              active
                ? 'text-[var(--accent-primary-fg)] font-semibold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-medium'
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={prefersReduced ? { duration: 0 } : INDICATOR_SPRING}
                aria-hidden="true"
                className="absolute inset-0 rounded-lg bg-gradient-to-r from-[var(--accent-primary)] to-[var(--accent-primary-hover)] border border-[color-mix(in_srgb,var(--accent-turquoise)_38%,transparent)] shadow-[var(--shadow-sm)]"
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {Icon && <Icon className="w-3.5 h-3.5 shrink-0" />}
              <span>{tab.label}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

interface SectionTransitionProps {
  transitionKey: string;
  children: React.ReactNode;
  className?: string;
}

export const SectionTransition: React.FC<SectionTransitionProps> = ({
  transitionKey,
  children,
  className = '',
}) => {
  const prefersReduced = useReducedMotion();
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={transitionKey}
        initial={prefersReduced ? false : { opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        exit={prefersReduced ? { opacity: 1 } : { opacity: 0, y: -3 }}
        transition={{ duration: prefersReduced ? 0 : 0.14, ease: EDITORIAL_EASE }}
        className={className}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
};

interface AnimatedModalProps {
  open: boolean;
  onClose: () => void;
  ariaLabel?: string;
  maxWidthClass?: string;
  alignTop?: boolean;
  children: React.ReactNode;
}

const openModalStack: symbol[] = [];

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export const AnimatedModal: React.FC<AnimatedModalProps> = ({
  open,
  onClose,
  ariaLabel,
  maxWidthClass = 'max-w-lg',
  alignTop = false,
  children,
}) => {
  const prefersReduced = useReducedMotion();
  const dialogPanelRef = useRef<HTMLDivElement | null>(null);
  const previousActiveRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const modalToken = Symbol('animated-modal');
    openModalStack.push(modalToken);
    previousActiveRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const focusTimer = window.setTimeout(() => {
      if (openModalStack[openModalStack.length - 1] !== modalToken) return;
      const panel = dialogPanelRef.current;
      if (!panel) return;
      if (panel.contains(document.activeElement)) return;
      const firstFocusable = panel.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
      if (firstFocusable) {
        firstFocusable.focus({ preventScroll: true });
      } else {
        panel.focus({ preventScroll: true });
      }
    }, 0);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (openModalStack[openModalStack.length - 1] !== modalToken) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab') {
        const panel = dialogPanelRef.current;
        if (!panel) return;
        const focusables = Array.from(
          panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
        ).filter((el) => el.offsetParent !== null || el === document.activeElement);
        if (focusables.length === 0) {
          e.preventDefault();
          panel.focus({ preventScroll: true });
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey) {
          if (!active || !panel.contains(active) || active === first) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (!active || !panel.contains(active) || active === last) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKeyDown);
      const idx = openModalStack.lastIndexOf(modalToken);
      if (idx !== -1) openModalStack.splice(idx, 1);
      const prev = previousActiveRef.current;
      previousActiveRef.current = null;
      if (prev && prev.isConnected && typeof prev.focus === 'function') {
        window.setTimeout(() => {
          if (prev.isConnected) prev.focus({ preventScroll: true });
        }, 0);
      }
    };
  }, [open]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={prefersReduced ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={prefersReduced ? { opacity: 0 } : { opacity: 0 }}
          transition={{ duration: prefersReduced ? 0 : 0.16, ease: EDITORIAL_EASE }}
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
          className={`fixed inset-0 z-50 bg-[#0F1B26]/68 backdrop-blur-xs flex justify-center p-4 overflow-y-auto ${
            alignTop ? 'items-start md:pt-12' : 'items-center'
          }`}
        >
          <motion.div
            ref={dialogPanelRef}
            tabIndex={-1}
            initial={prefersReduced ? false : { opacity: 0, scale: 0.975, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={prefersReduced ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: 4 }}
            transition={{ duration: prefersReduced ? 0 : 0.18, ease: EDITORIAL_EASE }}
            onClick={(e) => e.stopPropagation()}
            className={`w-full ${maxWidthClass} bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-2xl shadow-[var(--shadow-modal)] overflow-hidden focus:outline-none`}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

interface CollapsiblePanelProps {
  title: string;
  subtitle?: string;
  icon?: LucideIcon;
  defaultOpen?: boolean;
  open?: boolean;
  onToggle?: (nextOpen: boolean) => void;
  testId?: string;
  trailing?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export const CollapsiblePanel: React.FC<CollapsiblePanelProps> = ({
  title,
  subtitle,
  icon: Icon,
  defaultOpen = false,
  open: controlledOpen,
  onToggle,
  testId,
  trailing,
  children,
  className = '',
}) => {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const prefersReduced = useReducedMotion();

  const toggle = () => {
    const next = !isOpen;
    if (controlledOpen === undefined) setInternalOpen(next);
    onToggle?.(next);
  };

  return (
    <div className={`studio-surface rounded-xl overflow-hidden ${className}`}>
      <button
        type="button"
        data-testid={testId}
        aria-expanded={isOpen}
        onClick={toggle}
        className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 min-h-[42px] text-start hover:bg-[var(--bg-surface-subtle)]/70 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {Icon && <Icon className="w-4 h-4 text-[var(--accent-ink)] shrink-0" />}
          <div className="min-w-0">
            <div className="text-xs font-semibold text-[var(--text-primary)] truncate">{title}</div>
            {subtitle && (
              <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">{subtitle}</div>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {trailing}
          <ChevronDown
            className={`w-4 h-4 text-[var(--text-muted)] transition-transform duration-150 ${
              isOpen ? 'rotate-180' : ''
            }`}
          />
        </div>
      </button>

      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            initial={prefersReduced ? false : { height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={prefersReduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
            transition={{ duration: prefersReduced ? 0 : 0.18, ease: EDITORIAL_EASE }}
            className="overflow-hidden border-t border-[var(--border-hairline)]"
          >
            <div className="p-3.5">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

interface PrevNextPagerProps {
  lang: 'ar' | 'en';
  label?: string;
  currentLabel?: string;
  canPrev: boolean;
  canNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  prevLabel?: string;
  nextLabel?: string;
  prevTestId?: string;
  nextTestId?: string;
  compact?: boolean;
}

export const PrevNextPager: React.FC<PrevNextPagerProps> = ({
  lang,
  label,
  currentLabel,
  canPrev,
  canNext,
  onPrev,
  onNext,
  prevLabel,
  nextLabel,
  prevTestId,
  nextTestId,
  compact = false,
}) => {
  const isAr = lang === 'ar';
  return (
    <div className="inline-flex items-center gap-1.5">
      <button
        type="button"
        data-testid={prevTestId}
        disabled={!canPrev}
        onClick={onPrev}
        aria-label={prevLabel || (isAr ? 'السابق' : 'Previous')}
        className={`studio-btn-secondary inline-flex items-center justify-center gap-1 rounded-lg font-medium whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
          compact ? 'px-2.5 min-h-[38px] text-xs' : 'px-3.5 min-h-[44px] text-xs'
        }`}
      >
        {isAr ? <ChevronRight className="w-4 h-4 shrink-0" /> : <ChevronLeft className="w-4 h-4 shrink-0" />}
        <span>{prevLabel || (isAr ? 'السابق' : 'Prev')}</span>
      </button>

      {(label || currentLabel) && (
        <span className="px-2 text-xs font-mono-tabular text-[var(--text-secondary)] whitespace-nowrap">
          {label ? `${label} ` : ''}
          {currentLabel}
        </span>
      )}

      <button
        type="button"
        data-testid={nextTestId}
        disabled={!canNext}
        onClick={onNext}
        aria-label={nextLabel || (isAr ? 'التالي' : 'Next')}
        className={`studio-btn-secondary inline-flex items-center justify-center gap-1 rounded-lg font-medium whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
          compact ? 'px-2.5 min-h-[38px] text-xs' : 'px-3.5 min-h-[44px] text-xs'
        }`}
      >
        <span>{nextLabel || (isAr ? 'التالي' : 'Next')}</span>
        {isAr ? <ChevronLeft className="w-4 h-4 shrink-0" /> : <ChevronRight className="w-4 h-4 shrink-0" />}
      </button>
    </div>
  );
};

export const LiveBeacon: React.FC<{ active?: boolean }> = ({ active = true }) => {
  const prefersReduced = useReducedMotion();
  return (
    <span className="relative inline-flex w-2 h-2 shrink-0" aria-hidden="true">
      {active && !prefersReduced && (
        <span className="absolute inline-flex h-full w-full rounded-full bg-[var(--semantic-live)] opacity-75 animate-ping motion-reduce:hidden" />
      )}
      <span
        className={`relative inline-flex rounded-full h-2 w-2 ${
          active ? 'bg-[var(--semantic-live)]' : 'bg-[var(--text-muted)]'
        }`}
      />
    </span>
  );
};
