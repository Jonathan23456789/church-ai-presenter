import React, { useState } from 'react';
import {
  Check,
  Edit3,
  Eraser,
  Eye,
  EyeOff,
  Play,
  Snowflake,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { SlideCanvas } from './SlideCanvas';
import { ServicePlaylistPanel } from './ServicePlaylistPanel';
import { ServiceFlowPanel } from './ServiceFlowPanel';
import { LiveVideoRemoteStrip } from './LiveVideoRemoteStrip';
import { LiveBeacon, PrevNextPager } from './ui/MotionPrimitives';
import { useSequentialNavigation } from '../hooks/useSequentialNavigation';
import { useToast } from './ui/ToastProvider';
import type {
  PresentationState,
  ServicePlaylistItem,
  UILanguage,
} from '../shared/types';

interface DashboardViewProps {
  lang: UILanguage;
  state: PresentationState;
  onNext: () => void;
  onPrev: () => void;
  onGoto: (index: number) => void;
  onUpdateControls: (updates: Record<string, unknown>) => void;
  onConfirmSuggestion: (id: string) => void;
  onDismissSuggestion: (id: string) => void;
  onControlVideo: (cmd: {
    playing?: boolean;
    seekToSec?: number;
    volume?: number;
    muted?: boolean;
    loop?: boolean;
  }) => void;
  onGotoPreview: (index: number) => void;
  onSendPreviewLive: () => void;
  onClearPreview: () => void;
  onAddPlaylistCue?: (cue: Omit<ServicePlaylistItem, 'id' | 'addedAt'>) => void;
  onActivatePlaylistCue: (cueId: string, target: 'live' | 'preview') => void;
  onMovePlaylistCue: (cueId: string, direction: 'up' | 'down') => void;
  onDuplicatePlaylistCue?: (cueId: string) => void;
  onToggleSkipPlaylistCue?: (cueId: string) => void;
  onRemovePlaylistCue: (cueId: string) => void;
  onClearPlaylist: () => void;
  onOpenEditor?: (target: 'live' | 'preview') => void;
  onOpenAiAssistant: () => void;
  onRefreshState?: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  lang,
  state,
  onNext,
  onPrev,
  onGoto,
  onUpdateControls,
  onConfirmSuggestion,
  onDismissSuggestion,
  onControlVideo,
  onGotoPreview,
  onSendPreviewLive,
  onClearPreview,
  onActivatePlaylistCue,
  onMovePlaylistCue,
  onDuplicatePlaylistCue,
  onToggleSkipPlaylistCue,
  onRemovePlaylistCue,
  onClearPlaylist,
  onOpenEditor,
  onOpenAiAssistant,
  onRefreshState,
}) => {
  const isAr = lang === 'ar';
  const { pushToast } = useToast();
  const [displayTab, setDisplayTab] = useState<'program' | 'preview'>('program');

  const currentSlide = state.slides[state.currentSlideIndex];
  const preview = state.preview;
  const previewSlide = preview?.slides[preview.currentSlideIndex];
  const hasPreview = Boolean(preview && preview.slides.length > 0);
  const showingPreview = displayTab === 'preview';

  const activeDeckSlides = showingPreview ? preview?.slides || [] : state.slides;
  const activeDeckIndex = showingPreview ? preview?.currentSlideIndex || 0 : state.currentSlideIndex;
  const canStepPrev = activeDeckSlides.length > 0 && activeDeckIndex > 0;
  const canStepNext = activeDeckSlides.length > 0 && activeDeckIndex < activeDeckSlides.length - 1;

  const handleStepPrev = () => {
    if (showingPreview) {
      if (preview && preview.currentSlideIndex > 0) {
        onGotoPreview(preview.currentSlideIndex - 1);
      }
    } else {
      onPrev();
    }
  };

  const handleStepNext = () => {
    if (showingPreview) {
      if (preview && preview.currentSlideIndex < preview.slides.length - 1) {
        onGotoPreview(preview.currentSlideIndex + 1);
      }
    } else {
      onNext();
    }
  };

  const { swipeHandlers } = useSequentialNavigation({
    enabled: activeDeckSlides.length > 1,
    canPrev: canStepPrev,
    canNext: canStepNext,
    onPrev: handleStepPrev,
    onNext: handleStepNext,
    dir: isAr ? 'rtl' : 'ltr',
  });

  const editableSlide = showingPreview ? previewSlide : currentSlide;
  const isSlideTextEditable = Boolean(
    editableSlide &&
      (editableSlide.itemType === 'bible' ||
        editableSlide.itemType === 'hymn' ||
        editableSlide.itemType === 'custom' ||
        editableSlide.itemType === 'audio')
  );

  return (
    <div className="space-y-5" data-testid="direct-control-workspace">
      {/* Primary Split: Consolidated Main Display Area (7 cols) | Meeting Program List (5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* ONE MAIN DISPLAY AREA with Preview | Program Switcher */}
        <section
          data-testid={showingPreview ? 'preview-monitor' : 'live-monitor'}
          className={`lg:col-span-7 studio-surface rounded-2xl p-4 sm:p-5 flex flex-col gap-4 transition-colors ${
            !showingPreview && state.isPresenting && !state.isBlackScreen
              ? 'border-[color-mix(in_srgb,var(--semantic-live)_35%,var(--border-hairline))]'
              : ''
          }`}
        >
          {/* Top Bar: Preview | Program Switcher + Title + Edit + Go Live */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              {/* Preview | Program Segmented Switcher */}
              <div
                role="tablist"
                aria-label={isAr ? 'تبديل شاشة العرض' : 'Display output switcher'}
                className="inline-flex items-center gap-1 p-1 rounded-xl studio-well shrink-0"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={displayTab === 'preview'}
                  data-testid="main-display-tab-preview"
                  onClick={() => setDisplayTab('preview')}
                  className={`inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    displayTab === 'preview'
                      ? 'bg-[var(--accent-secondary-solid)] text-white shadow-[var(--shadow-sm)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{isAr ? 'المعاينة' : 'Preview'}</span>
                  {hasPreview && displayTab !== 'preview' && (
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--semantic-success)]" aria-hidden="true" />
                  )}
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={displayTab === 'program'}
                  data-testid="main-display-tab-program"
                  onClick={() => setDisplayTab('program')}
                  className={`inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    displayTab === 'program'
                      ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] shadow-[var(--shadow-sm)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <LiveBeacon active={state.isPresenting && !state.isBlackScreen} />
                  <span>{isAr ? 'البث المباشر' : 'Program'}</span>
                </button>
              </div>

              <div className="min-w-0">
                <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                  {showingPreview
                    ? preview
                      ? preview.activeTitle
                      : isAr
                      ? 'لا توجد شريحة في المعاينة'
                      : 'No Preview Staged'
                    : state.activeTitle}
                </div>
                <div className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                  {activeDeckSlides.length > 0
                    ? `${activeDeckIndex + 1} / ${activeDeckSlides.length}`
                    : '0 / 0'}
                  {!showingPreview && state.isFrozen && ` · ${isAr ? 'مجمدة' : 'Frozen'}`}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {isSlideTextEditable && onOpenEditor && (
                <button
                  type="button"
                  onClick={() => onOpenEditor(showingPreview ? 'preview' : 'live')}
                  className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 min-h-[38px] text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                  <span>{isAr ? 'تعديل النص' : 'Edit Text'}</span>
                </button>
              )}

              {showingPreview && hasPreview && (
                <button
                  type="button"
                  onClick={onClearPreview}
                  className="studio-btn-secondary px-3 min-h-[38px] text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
                >
                  {isAr ? 'إفراغ' : 'Clear'}
                </button>
              )}

              {hasPreview && (
                <button
                  type="button"
                  data-testid="direct-go-live-btn"
                  onClick={() => {
                    onSendPreviewLive();
                    setDisplayTab('program');
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 min-h-[38px] text-xs font-semibold bg-[var(--semantic-success)] text-white hover:opacity-90 rounded-lg transition-opacity whitespace-nowrap cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{isAr ? 'إرسال للبث المباشر' : 'Go Live'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Single Unified Stage Canvas (supports touch swipe + keyboard arrow navigation) */}
          <div
            {...swipeHandlers}
            className={`aspect-video w-full rounded-xl overflow-hidden border flex items-center justify-center touch-pan-y select-none ${
              showingPreview && !previewSlide
                ? 'border-[var(--border-hairline)] bg-[var(--bg-surface-subtle)]'
                : 'border-[var(--border-strong)] bg-[#0B0D10]'
            }`}
          >
            {showingPreview ? (
              preview && previewSlide ? (
                <SlideCanvas
                  slide={previewSlide}
                  slideIndex={preview.currentSlideIndex}
                  theme={state.theme}
                  isPresenting
                  isBlackScreen={false}
                  isBlankScreen={false}
                  compact
                />
              ) : (
                <div className="text-center px-6 space-y-2 max-w-sm">
                  <Eye className="w-6 h-6 text-[var(--text-muted)] mx-auto" />
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    {isAr
                      ? 'اختر أي فقرة من برنامج الاجتماع أو المكتبة للمعاينة والتأكد قبل عرضها على البروجكتور.'
                      : 'Stage any item from the Program List, Bible, Hymns, or Library to review before going live.'}
                  </p>
                </div>
              )
            ) : (
              <SlideCanvas
                slide={currentSlide}
                slideIndex={state.currentSlideIndex}
                theme={state.theme}
                isPresenting={state.isPresenting}
                isBlackScreen={state.isBlackScreen}
                isBlankScreen={state.isBlankScreen}
                videoControl={state.videoControl}
                compact
                isFrozen={state.isFrozen}
              />
            )}
          </div>

          {/* Video/Audio Playback Controls (when live item is video/audio) */}
          {!showingPreview && (state.activeItemType === 'video' || state.activeItemType === 'audio') && (
            <LiveVideoRemoteStrip
              lang={lang}
              videoControl={state.videoControl}
              isAudio={state.activeItemType === 'audio'}
              onControl={onControlVideo}
            />
          )}

          {/* Slide Navigation + 4 Simplified Display Utility Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <PrevNextPager
              lang={lang}
              canPrev={canStepPrev}
              canNext={canStepNext}
              onPrev={handleStepPrev}
              onNext={handleStepNext}
              currentLabel={
                activeDeckSlides.length > 0 ? `${activeDeckIndex + 1} / ${activeDeckSlides.length}` : '0 / 0'
              }
              prevTestId="display-prev-slide"
              nextTestId="display-next-slide"
            />

            {/* 4 Clean Output Utility Controls: Black Screen, Clear Text, Freeze, Hide/Show */}
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={isAr ? 'أدوات الشاشة' : 'Display utilities'}>
              <button
                type="button"
                data-testid="utility-black-screen"
                title={isAr ? 'تعتيم شاشة الجمهور باللون الأسود فوراً' : 'Immediately turn audience output black'}
                onClick={() => onUpdateControls({ isBlackScreen: !state.isBlackScreen })}
                className={`inline-flex items-center gap-1.5 px-3 min-h-[42px] text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                  state.isBlackScreen
                    ? 'bg-[var(--semantic-danger-solid)] border-[var(--semantic-danger-solid)] text-white'
                    : 'bg-[color-mix(in_srgb,var(--semantic-danger)_8%,var(--bg-surface-subtle))] border-[color-mix(in_srgb,var(--semantic-danger)_35%,var(--border-hairline))] text-[var(--semantic-danger)] hover:bg-[color-mix(in_srgb,var(--semantic-danger)_14%,transparent)]'
                }`}
              >
                <Square className="w-3.5 h-3.5" />
                <span>{isAr ? 'شاشة سوداء' : 'Black Screen'}</span>
              </button>

              <button
                type="button"
                data-testid="utility-clear-text"
                title={isAr ? 'مسح النص مع إبقاء الخلفية ظاهرة' : 'Clear text while keeping slide background'}
                onClick={() => onUpdateControls({ isBlankScreen: !state.isBlankScreen })}
                className={`inline-flex items-center gap-1.5 px-3 min-h-[42px] text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                  state.isBlankScreen
                    ? 'bg-[color-mix(in_srgb,var(--semantic-warning)_16%,transparent)] border-[var(--semantic-warning)] text-[var(--semantic-warning)] font-semibold'
                    : 'studio-btn-secondary'
                }`}
              >
                <Eraser className="w-3.5 h-3.5" />
                <span>{isAr ? 'مسح النص' : 'Clear Text'}</span>
              </button>

              <button
                type="button"
                data-testid="utility-freeze-screen"
                title={isAr ? 'تجميد الشاشة الحالية أثناء التنقل' : 'Freeze audience output while browsing'}
                onClick={() => onUpdateControls({ isFrozen: !state.isFrozen })}
                className={`inline-flex items-center gap-1.5 px-3 min-h-[42px] text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                  state.isFrozen
                    ? 'bg-[color-mix(in_srgb,var(--accent-secondary)_16%,transparent)] border-[var(--accent-secondary)] text-[var(--accent-secondary)] font-semibold'
                    : 'studio-btn-secondary'
                }`}
              >
                <Snowflake className="w-3.5 h-3.5" />
                <span>{isAr ? (state.isFrozen ? 'إلغاء التجميد' : 'تجميد') : state.isFrozen ? 'Unfreeze' : 'Freeze'}</span>
              </button>

              <button
                type="button"
                data-testid="utility-toggle-visibility"
                title={isAr ? 'إخفاء أو إظهار عرض الشرائح' : 'Hide or show active presentation'}
                onClick={() => onUpdateControls({ isPresenting: !state.isPresenting })}
                className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 min-h-[42px] text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
              >
                {state.isPresenting ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{state.isPresenting ? (isAr ? 'إخفاء' : 'Hide') : isAr ? 'إظهار' : 'Show'}</span>
              </button>
            </div>
          </div>

          {/* Active Deck Slide Chips for Quick 1-Tap Jump */}
          {activeDeckSlides.length > 1 && (
            <div className="pt-2 border-t border-[var(--border-hairline)]">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                {activeDeckSlides.map((sl, idx) => {
                  const active = idx === activeDeckIndex;
                  return (
                    <button
                      key={sl.id}
                      type="button"
                      onClick={() => (showingPreview ? onGotoPreview(idx) : onGoto(idx))}
                      className={`px-3 min-h-[36px] text-xs rounded-lg border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                        active
                          ? showingPreview
                            ? 'bg-[color-mix(in_srgb,var(--accent-secondary)_14%,transparent)] border-[var(--accent-secondary)] text-[var(--accent-secondary)] font-semibold'
                            : 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--accent-ink)] font-semibold'
                          : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {sl.label || `#${idx + 1}`}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* Meeting Program List */}
        <div className="lg:col-span-5">
          <ServicePlaylistPanel
            lang={lang}
            items={state.servicePlaylist || []}
            activeCueId={state.activeCueId}
            onActivateCue={onActivatePlaylistCue}
            onMoveCue={onMovePlaylistCue}
            onDuplicateCue={onDuplicatePlaylistCue}
            onToggleSkipCue={onToggleSkipPlaylistCue}
            onRemoveCue={onRemovePlaylistCue}
            onClearAll={onClearPlaylist}
          />
        </div>
      </div>

      {/* Live Service Flow: Timeline, Speaker Handoff, Discreet Cues, Emergency Controls & Autosaved Live Notes */}
      <ServiceFlowPanel
        lang={lang}
        state={state}
        onRefreshState={onRefreshState || (() => {})}
      />

      {/* Integrated AI Service Assistant Strip & Actionable Pending Confirmations */}
      <section className="studio-surface rounded-2xl p-4 space-y-3" data-testid="direct-ai-strip">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Sparkles className="w-4 h-4 text-[var(--accent-ink)] shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                {isAr ? 'مساعد الخدمة الذكي' : 'AI Service Assistant'}
              </div>
              <div className="text-[11px] text-[var(--text-secondary)] truncate">
                {state.pendingSuggestions.length > 0
                  ? isAr
                    ? `${state.pendingSuggestions.length} اقتراح بانتظار موافقتك قبل العرض`
                    : `${state.pendingSuggestions.length} suggestion(s) awaiting operator confirmation`
                  : isAr
                  ? 'افتح المساعد الذكي لتجهيز الشرائح أو البحث عن الآيات والترانيم وخطة الاجتماع.'
                  : 'Open the AI Service Assistant to find passages, hymns, or prepare service decks.'}
              </div>
            </div>
          </div>

          <button
            type="button"
            data-testid="direct-open-ai-assistant"
            onClick={onOpenAiAssistant}
            className="studio-btn-secondary inline-flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-xl text-xs font-semibold text-[var(--accent-ink)] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{isAr ? 'فتح المساعد الذكي' : 'Open AI Assistant'}</span>
          </button>
        </div>

        {state.pendingSuggestions.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-[var(--border-hairline)]">
            {state.pendingSuggestions.map((sug) => (
              <div
                key={sug.id}
                className="bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-xl p-3.5 flex flex-col justify-between gap-2.5"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)] mb-1">
                    <span>
                      {sug.intent} · {Math.round(sug.confidence * 100)}%
                    </span>
                    <span className="font-mono-tabular font-semibold text-[var(--accent-ink)]">
                      {sug.referenceLabel}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-primary)] mb-0.5">“{sug.transcript}”</p>
                  <p className="text-[11px] text-[var(--text-secondary)]">{sug.reason}</p>
                </div>
                <div className="flex items-center gap-2 pt-2 border-t border-[var(--border-hairline)]">
                  <button
                    type="button"
                    onClick={() => {
                      onConfirmSuggestion(sug.id);
                      pushToast(isAr ? 'تم تنفيذ الاقتراح' : 'Suggestion applied', 'success');
                    }}
                    className="studio-btn-primary inline-flex items-center gap-1.5 px-3 min-h-[38px] text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{isAr ? 'تأكيد وعرض' : 'Confirm'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDismissSuggestion(sug.id)}
                    className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 min-h-[38px] text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>{isAr ? 'تجاهل' : 'Dismiss'}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
