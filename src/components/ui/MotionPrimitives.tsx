import React, { useEffect, useRef } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { LucideIcon } from 'lucide-react';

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
      className={`inline-flex flex-nowrap sm:flex-wrap items-center gap-1 p-1 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-sm)] max-w-full overflow-x-auto no-scrollbar ${className}`}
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
            className={`relative inline-flex items-center gap-1.5 px-3.5 py-2 text-xs rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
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
                className="absolute inset-0 rounded-lg bg-[var(--accent-primary)] shadow-[var(--shadow-sm)]"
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

export const AnimatedModal: React.FC<AnimatedModalProps> = ({
  open,
  onClose,
  ariaLabel,
  maxWidthClass = 'max-w-lg',
  alignTop = false,
  children,
}) => {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: EDITORIAL_EASE }}
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
          className={`fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex justify-center p-4 overflow-y-auto ${
            alignTop ? 'items-start md:pt-12' : 'items-center'
          }`}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6 }}
            transition={{ duration: 0.2, ease: EDITORIAL_EASE }}
            onClick={(e) => e.stopPropagation()}
            className={`w-full ${maxWidthClass} bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-2xl shadow-[var(--shadow-modal)] overflow-hidden`}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export const LiveBeacon: React.FC<{ active?: boolean }> = ({ active = true }) => (
  <span className="relative inline-flex w-2 h-2 shrink-0" aria-hidden="true">
    {active && (
      <span className="absolute inline-flex h-full w-full rounded-full bg-[var(--semantic-live)] opacity-75 animate-ping" />
    )}
    <span
      className={`relative inline-flex rounded-full h-2 w-2 ${
        active ? 'bg-[var(--semantic-live)]' : 'bg-[var(--text-muted)]'
      }`}
    />
  </span>
);
