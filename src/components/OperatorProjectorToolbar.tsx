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
      className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3"
    >
      {/* Left: Projector Window Lifecycle + Connection Status */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onOpenProjector}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#D6B56D] text-slate-950 rounded-lg hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0"
        >
          <Monitor className="w-3.5 h-3.5" />
          <span>{lang === 'ar' ? 'فتح البروجكتور' : 'Open Projector'}</span>
        </button>

        <button
          type="button"
          onClick={onFullscreenProjector}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#1C2B50] hover:bg-slate-700 border border-[rgba(214,181,109,0.18)] text-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Maximize2 className="w-3.5 h-3.5 text-[#D6B56D]" />
          <span>{lang === 'ar' ? 'ملء الشاشة' : 'Fullscreen'}</span>
        </button>

        <button
          type="button"
          onClick={onCloseProjector}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#101A38] hover:bg-red-500/15 border border-[rgba(214,181,109,0.18)] hover:border-red-500/40 text-slate-300 hover:text-red-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <MonitorOff className="w-3.5 h-3.5" />
          <span>{lang === 'ar' ? 'إغلاق الشاشة' : 'Close Projector'}</span>
        </button>

        <span className="text-xs text-slate-400 tabular-nums px-2 whitespace-nowrap shrink-0">
          {lang === 'ar' ? 'شاشات متصلة:' : 'Projectors:'}{' '}
          <strong className="text-slate-100 font-mono-tabular">{state.connectedProjectors}</strong>
        </span>
      </div>

      {/* Center: Slide Navigation & Go Live */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onPrev}
          className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium bg-[#1C2B50] hover:bg-slate-700 border border-[rgba(214,181,109,0.18)] text-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          {lang === 'ar' ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
          <span>{lang === 'ar' ? 'السابق' : 'Previous'}</span>
        </button>

        <span className="text-xs font-mono-tabular text-slate-300 px-1.5 whitespace-nowrap shrink-0">
          {state.slides.length > 0 ? `${state.currentSlideIndex + 1} / ${state.slides.length}` : '0 / 0'}
        </span>

        <button
          type="button"
          onClick={onNext}
          className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium bg-[#1C2B50] hover:bg-slate-700 border border-[rgba(214,181,109,0.18)] text-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <span>{lang === 'ar' ? 'التالي' : 'Next'}</span>
          {lang === 'ar' ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        </button>

        {hasPreview && onSendPreviewLive && (
          <button
            type="button"
            onClick={onSendPreviewLive}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-emerald-500 text-slate-950 hover:bg-emerald-400 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'إرسال المعاينة للبث' : 'Go Live'}</span>
          </button>
        )}
      </div>

      {/* Right: Black, Clear Text, Freeze, Hide/Show */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onUpdateControls({ isBlackScreen: !state.isBlackScreen })}
          className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
            state.isBlackScreen
              ? 'bg-red-500/20 border-red-400 text-red-200'
              : 'bg-[#101A38] border-[rgba(214,181,109,0.18)] text-slate-300 hover:text-white'
          }`}
        >
          <Square className="w-3.5 h-3.5" />
          <span>{lang === 'ar' ? 'شاشة سوداء' : 'Black'}</span>
        </button>

        <button
          type="button"
          onClick={() => onUpdateControls({ isBlankScreen: !state.isBlankScreen })}
          className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
            state.isBlankScreen
              ? 'bg-amber-500/20 border-amber-400 text-amber-200'
              : 'bg-[#101A38] border-[rgba(214,181,109,0.18)] text-slate-300 hover:text-white'
          }`}
        >
          <Eraser className="w-3.5 h-3.5" />
          <span>{lang === 'ar' ? 'مسح النص' : 'Clear'}</span>
        </button>

        <button
          type="button"
          onClick={() => onUpdateControls({ isFrozen: !state.isFrozen })}
          className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
            state.isFrozen
              ? 'bg-sky-500/20 border-sky-400 text-sky-200'
              : 'bg-[#101A38] border-[rgba(214,181,109,0.18)] text-slate-300 hover:text-white'
          }`}
        >
          <Snowflake className="w-3.5 h-3.5" />
          <span>{lang === 'ar' ? (state.isFrozen ? 'إلغاء التجميد' : 'تجميد الشاشة') : state.isFrozen ? 'Unfreeze' : 'Freeze'}</span>
        </button>

        <button
          type="button"
          onClick={() => onUpdateControls({ isPresenting: !state.isPresenting })}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-slate-300 hover:text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          {state.isPresenting ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          <span>{state.isPresenting ? (lang === 'ar' ? 'إخفاء' : 'Hide') : lang === 'ar' ? 'إظهار' : 'Show'}</span>
        </button>
      </div>
    </div>
  );
};
