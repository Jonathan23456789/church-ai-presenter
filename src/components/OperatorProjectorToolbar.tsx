import React from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eraser,
  Eye,
  EyeOff,
  Maximize2,
  Monitor,
  MonitorOff,
  Play,
  Snowflake,
  Square,
} from 'lucide-react';
import type { PresentationState, UILanguage } from '../shared/types';

interface OperatorProjectorToolbarProps {
  lang: UILanguage;
  state: PresentationState;
  onOpenProjector: () => void;
  onCloseProjector: () => void;
  onFullscreenProjector: () => void;
  onPrev: () => void;
  onNext: () => void;
  onUpdateControls: (updates: Record<string, unknown>) => void;
  onSendPreviewLive?: () => void;
}

export const OperatorProjectorToolbar: React.FC<OperatorProjectorToolbarProps> = ({
  lang,
  state,
  onOpenProjector,
  onCloseProjector,
  onFullscreenProjector,
  onPrev,
  onNext,
  onUpdateControls,
  onSendPreviewLive,
}) => {
  const hasPreview = Boolean(state.preview && state.preview.slides.length > 0);

  return (
    <div
      data-testid="operator-projector-toolbar"
      className="studio-surface rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3"
    >
      {/* Projector Window Lifecycle + Connection Status */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onOpenProjector}
          className="studio-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Monitor className="w-3.5 h-3.5" />
          <span>{lang === 'ar' ? 'فتح البروجكتور' : 'Open Projector'}</span>
        </button>

        <button
          type="button"
          onClick={onFullscreenProjector}
          className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Maximize2 className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
          <span>{lang === 'ar' ? 'ملء الشاشة' : 'Fullscreen'}</span>
        </button>

        <button
          type="button"
          onClick={onCloseProjector}
          className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg hover:border-[var(--semantic-danger)] hover:text-[var(--semantic-danger)] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <MonitorOff className="w-3.5 h-3.5" />
          <span>{lang === 'ar' ? 'إغلاق الشاشة' : 'Close Projector'}</span>
        </button>

        <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] tabular-nums px-2 whitespace-nowrap shrink-0">
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              state.connectedProjectors > 0 ? 'bg-[var(--semantic-success)]' : 'bg-[var(--text-muted)]'
            }`}
          />
          <span>{lang === 'ar' ? 'شاشات متصلة:' : 'Projectors:'}</span>
          <strong className="text-[var(--text-primary)] font-mono-tabular">{state.connectedProjectors}</strong>
        </span>
      </div>

      <span className="hidden xl:block w-px h-6 bg-[var(--border-hairline)] shrink-0" aria-hidden="true" />

      {/* Slide Navigation & Go Live */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onPrev}
          className="studio-btn-secondary inline-flex items-center gap-1 px-3 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
        >
          {lang === 'ar' ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
          <span>{lang === 'ar' ? 'السابق' : 'Previous'}</span>
        </button>

        <span className="text-xs font-mono-tabular text-[var(--text-secondary)] px-1.5 whitespace-nowrap shrink-0">
          {state.slides.length > 0 ? `${state.currentSlideIndex + 1} / ${state.slides.length}` : '0 / 0'}
        </span>

        <button
          type="button"
          onClick={onNext}
          className="studio-btn-secondary inline-flex items-center gap-1 px-3 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span>{lang === 'ar' ? 'التالي' : 'Next'}</span>
          {lang === 'ar' ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        </button>

        {hasPreview && onSendPreviewLive && (
          <button
            type="button"
            onClick={onSendPreviewLive}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[var(--semantic-success)] text-white hover:opacity-90 rounded-lg transition-all active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'إرسال المعاينة للبث' : 'Go Live'}</span>
          </button>
        )}
      </div>

      <span className="hidden xl:block w-px h-6 bg-[var(--border-hairline)] shrink-0" aria-hidden="true" />

      {/* Output Overrides: Black, Clear Text, Freeze, Hide/Show */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => onUpdateControls({ isBlackScreen: !state.isBlackScreen })}
          className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            state.isBlackScreen
              ? 'bg-[color-mix(in_srgb,var(--semantic-danger)_14%,transparent)] border-[var(--semantic-danger)] text-[var(--semantic-danger)] font-semibold'
              : 'studio-btn-secondary'
          }`}
        >
          <Square className="w-3.5 h-3.5" />
          <span>{lang === 'ar' ? 'شاشة سوداء' : 'Black'}</span>
        </button>

        <button
          type="button"
          onClick={() => onUpdateControls({ isBlankScreen: !state.isBlankScreen })}
          className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            state.isBlankScreen
              ? 'bg-[color-mix(in_srgb,var(--semantic-warning)_16%,transparent)] border-[var(--semantic-warning)] text-[var(--semantic-warning)] font-semibold'
              : 'studio-btn-secondary'
          }`}
        >
          <Eraser className="w-3.5 h-3.5" />
          <span>{lang === 'ar' ? 'مسح النص' : 'Clear'}</span>
        </button>

        <button
          type="button"
          onClick={() => onUpdateControls({ isFrozen: !state.isFrozen })}
          className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            state.isFrozen
              ? 'bg-[color-mix(in_srgb,var(--accent-secondary)_16%,transparent)] border-[var(--accent-secondary)] text-[var(--accent-secondary)] font-semibold'
              : 'studio-btn-secondary'
          }`}
        >
          <Snowflake className="w-3.5 h-3.5" />
          <span>{lang === 'ar' ? (state.isFrozen ? 'إلغاء التجميد' : 'تجميد الشاشة') : state.isFrozen ? 'Unfreeze' : 'Freeze'}</span>
        </button>

        <button
          type="button"
          onClick={() => onUpdateControls({ isPresenting: !state.isPresenting })}
          className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
        >
          {state.isPresenting ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          <span>{state.isPresenting ? (lang === 'ar' ? 'إخفاء' : 'Hide') : lang === 'ar' ? 'إظهار' : 'Show'}</span>
        </button>
      </div>
    </div>
  );
};
