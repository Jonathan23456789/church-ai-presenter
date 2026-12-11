import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  ListPlus,
  Mic,
  MicOff,
  Monitor,
  Music,
  Pause,
  Play,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { SlideCanvas } from './SlideCanvas';
import { OperatorProjectorToolbar } from './OperatorProjectorToolbar';
import { ServicePlaylistPanel } from './ServicePlaylistPanel';
import { LiveVideoRemoteStrip } from './LiveVideoRemoteStrip';
import { openStageWindow } from '../hooks/usePresentationSync';
import { computeLiveTimerDisplaySec, formatMinutesSeconds } from '../shared/servicePlannerUtils';
import { TRANSITION_PRESETS } from '../shared/slideTransitions';
import { useT } from '../i18n';
import { LiveBeacon } from './ui/MotionPrimitives';
import { useToast } from './ui/ToastProvider';
import type {
  BibleTranslationCode,
  BibleVerse,
  CalendarEvent,
  Hymn,
  PresentationState,
  ServicePlaylistItem,
  UILanguage,
} from '../shared/types';

interface DashboardViewProps {
  lang: UILanguage;
  state: PresentationState;
  defaultTranslation: BibleTranslationCode;
  onNext: () => void;
  onPrev: () => void;
  onGoto: (index: number) => void;
  onUpdateControls: (updates: Record<string, unknown>) => void;
  onConfirmSuggestion: (id: string) => void;
  onDismissSuggestion: (id: string) => void;
  onPresentBibleVerse: (verse: BibleVerse) => void;
  onPreviewBibleVerse: (verse: BibleVerse) => void;
  onPresentHymn: (hymn: Hymn) => void;
  onPreviewHymn: (hymn: Hymn) => void;
  onOpenProjector: () => void;
  onCloseProjector: () => void;
  onFullscreenProjector: () => void;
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
  onAddPlaylistCue: (cue: Omit<ServicePlaylistItem, 'id' | 'addedAt'>) => void;
  onActivatePlaylistCue: (cueId: string, target: 'live' | 'preview') => void;
  onMovePlaylistCue: (cueId: string, direction: 'up' | 'down') => void;
  onRemovePlaylistCue: (cueId: string) => void;
  onClearPlaylist: () => void;
  onNavigateTab: (tab: 'bible' | 'hymns' | 'voice' | 'remote' | 'presentation') => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  lang,
  state,
  defaultTranslation,
  onNext,
  onPrev,
  onGoto,
  onUpdateControls,
  onConfirmSuggestion,
  onDismissSuggestion,
  onPresentBibleVerse,
  onPreviewBibleVerse,
  onPresentHymn,
  onPreviewHymn,
  onOpenProjector,
  onCloseProjector,
  onFullscreenProjector,
  onControlVideo,
  onGotoPreview,
  onSendPreviewLive,
  onClearPreview,
  onAddPlaylistCue,
  onActivatePlaylistCue,
  onMovePlaylistCue,
  onRemovePlaylistCue,
  onClearPlaylist,
  onNavigateTab,
}) => {
  const t = useT(lang);
  const { pushToast } = useToast();
  const [quickQuery, setQuickQuery] = useState('');
  const [bibleHits, setBibleHits] = useState<BibleVerse[]>([]);
  const [hymnHits, setHymnHits] = useState<Hymn[]>([]);
  const [searching, setSearching] = useState(false);
  const [upcomingEvents, setUpcomingEvents] = useState<CalendarEvent[]>([]);
  const [stageNoteDraft, setStageNoteDraft] = useState('');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    fetch('/api/calendar/upcoming?limit=4')
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => setUpcomingEvents(Array.isArray(data) ? data : []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, []);

  const currentSlide = state.slides[state.currentSlideIndex];
  const preview = state.preview;
  const previewSlide = preview?.slides[preview.currentSlideIndex];
  const stageTimer = state.stageDisplay?.timer;
  const timerInfo = stageTimer ? computeLiveTimerDisplaySec(stageTimer, nowMs) : null;

  const handleStageTimer = async (action: 'start' | 'pause' | 'reset') => {
    await fetch('/api/stage/timer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });
  };

  const handleSendStageNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const note = stageNoteDraft;
    await fetch('/api/stage/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operatorNotes: note }),
    });
    setStageNoteDraft('');
    pushToast(
      note.trim()
        ? lang === 'ar'
          ? 'تم إرسال الملاحظة إلى شاشة المنصة'
          : 'Note sent to Stage Display'
        : lang === 'ar'
        ? 'تم مسح ملاحظة المنصة'
        : 'Stage note cleared',
      'info'
    );
  };

  const handleQuickSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = quickQuery.trim();
    if (!q) return;
    setSearching(true);
    try {
      const [bRes, hRes] = await Promise.all([
        fetch(`/api/bible/search?q=${encodeURIComponent(q)}&translation=${defaultTranslation}&limit=6`),
        fetch(`/api/hymns?q=${encodeURIComponent(q)}`),
      ]);
      if (bRes.ok) {
        const bData = await bRes.json();
        setBibleHits(bData.verses || []);
      }
      if (hRes.ok) {
        const hData = await hRes.json();
        setHymnHits((hData || []).slice(0, 5));
      }
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Persistent Operator Projector Toolbar */}
      <OperatorProjectorToolbar
        lang={lang}
        state={state}
        onOpenProjector={onOpenProjector}
        onCloseProjector={onCloseProjector}
        onFullscreenProjector={onFullscreenProjector}
        onPrev={onPrev}
        onNext={onNext}
        onUpdateControls={onUpdateControls}
        onSendPreviewLive={onSendPreviewLive}
      />

      {/* Dual Stage Monitors: LIVE Output vs PREVIEW (Next) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* LIVE Monitor (6 cols) */}
        <section
          data-testid="live-monitor"
          className={`lg:col-span-6 studio-surface rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-3.5 transition-colors ${
            state.isPresenting && !state.isBlackScreen
              ? 'border-[color-mix(in_srgb,var(--semantic-live)_35%,var(--border-hairline))]'
              : ''
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <LiveBeacon active={state.isPresenting && !state.isBlackScreen} />
                <span className="text-xs font-bold tracking-tight text-[var(--semantic-live)]">
                  {lang === 'ar' ? 'البث المباشر' : 'Live Output'}
                </span>
                {state.isFrozen && (
                  <span className="text-[11px] font-semibold text-[var(--accent-secondary)]">
                    · {lang === 'ar' ? 'مجمدة' : 'Frozen'}
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5 truncate">
                {state.activeTitle} ·{' '}
                <span className="font-mono-tabular text-[var(--text-muted)]">
                  {state.slides.length > 0 ? `${state.currentSlideIndex + 1}/${state.slides.length}` : '0/0'}
                </span>
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onNavigateTab('presentation')}
                className="studio-btn-secondary px-2.5 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
              >
                {lang === 'ar' ? 'الثيمات والخطوط' : 'Themes & Style'}
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('voice')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  state.isMicListening
                    ? 'bg-[color-mix(in_srgb,var(--semantic-success)_14%,transparent)] border-[var(--semantic-success)] text-[var(--semantic-success)]'
                    : 'studio-btn-secondary text-[var(--text-secondary)]'
                }`}
              >
                {state.isMicListening ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                <span>{state.isMicListening ? t.status.micListening : t.status.micMuted}</span>
              </button>
            </div>
          </div>

          <div className="aspect-video w-full rounded-xl overflow-hidden border border-[var(--border-strong)] bg-[#0B0D10]">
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
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)] text-[11px]">
            <span className="text-[var(--text-muted)]">
              {lang === 'ar' ? 'الانتقال:' : 'Transition:'}{' '}
              <strong className="text-[var(--text-primary)]">{state.theme.transitionType}</strong>{' '}
              <span className="font-mono-tabular text-[var(--text-muted)]">
                (
                {state.theme.transitionType === 'none' || state.theme.transitionType === 'instant'
                  ? '0ms'
                  : `${state.theme.fadeDurationMs}ms`}
                )
              </span>
            </span>
            <div className="inline-flex flex-wrap items-center gap-0.5 p-0.5 rounded-lg studio-well">
              {TRANSITION_PRESETS.map((tp) => {
                const active = state.theme.transitionPreset === tp.id;
                return (
                  <button
                    key={tp.id}
                    type="button"
                    onClick={() => onUpdateControls({ transitionPreset: tp.id })}
                    className={`px-2 py-1 rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-[var(--bg-surface)] text-[var(--accent-ink)] font-semibold shadow-[var(--shadow-sm)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {lang === 'ar' ? tp.nameAr.replace(/^(الوضع|وضع)\s+/, '') : tp.nameEn.replace(' Mode', '')}
                  </button>
                );
              })}
            </div>
          </div>

          {(state.activeItemType === 'video' || state.activeItemType === 'audio') && (
            <LiveVideoRemoteStrip
              lang={lang}
              videoControl={state.videoControl}
              isAudio={state.activeItemType === 'audio'}
              onControl={onControlVideo}
            />
          )}
        </section>

        {/* PREVIEW Monitor (6 cols) */}
        <section
          data-testid="preview-monitor"
          className="lg:col-span-6 studio-surface rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-3.5"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="text-xs font-bold tracking-tight text-[var(--accent-ink)]">
                {lang === 'ar' ? 'المعاينة والتحضير' : 'Preview Next'}
              </span>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5 truncate">
                {preview
                  ? `${preview.activeTitle} · ${preview.currentSlideIndex + 1}/${preview.slides.length}`
                  : lang === 'ar'
                  ? 'اختر آية أو ترنيمة أو وسيطاً للمعاينة قبل البث'
                  : 'Stage any hymn, verse, image, video, or slide before going live'}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {preview && (
                <>
                  <button
                    type="button"
                    onClick={onClearPreview}
                    className="studio-btn-secondary px-2.5 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    {lang === 'ar' ? 'إفراغ' : 'Clear'}
                  </button>
                  <button
                    type="button"
                    onClick={onSendPreviewLive}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[var(--semantic-success)] text-white hover:opacity-90 rounded-lg transition-all active:scale-[0.98] whitespace-nowrap cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'عرض على البروجكتور' : 'Go Live'}</span>
                  </button>
                </>
              )}
            </div>
          </div>

          <div
            className={`aspect-video w-full rounded-xl overflow-hidden border flex items-center justify-center ${
              preview && previewSlide
                ? 'border-[var(--border-strong)] bg-[#0B0D10]'
                : 'border-[var(--border-hairline)] bg-[var(--bg-surface-subtle)]'
            }`}
          >
            {preview && previewSlide ? (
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
              <div className="text-center px-6 space-y-2">
                <Eye className="w-6 h-6 text-[var(--text-muted)] mx-auto" />
                <p className="text-xs text-[var(--text-secondary)] max-w-sm mx-auto leading-relaxed">
                  {lang === 'ar'
                    ? 'شاشة التحضير المستقلة — يمكنك تصفح وتجهيز المحتوى التالي بدون مقاطعة البروجكتور.'
                    : 'Independent Preview monitor — prepare and navigate upcoming slides without disrupting live projection.'}
                </p>
              </div>
            )}
          </div>

          {preview && preview.slides.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pt-1">
              <button
                type="button"
                disabled={preview.currentSlideIndex <= 0}
                onClick={() => onGotoPreview(preview.currentSlideIndex - 1)}
                aria-label="Previous preview slide"
                className="studio-btn-secondary p-1.5 rounded-lg disabled:opacity-40 shrink-0 cursor-pointer"
              >
                {lang === 'ar' ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
              </button>
              <div className="flex-1 flex items-center gap-1 overflow-x-auto">
                {preview.slides.map((ps, pIdx) => (
                  <button
                    key={ps.id}
                    type="button"
                    onClick={() => onGotoPreview(pIdx)}
                    className={`px-2 py-1 text-[11px] rounded-md border whitespace-nowrap shrink-0 cursor-pointer ${
                      pIdx === preview.currentSlideIndex
                        ? 'bg-[color-mix(in_srgb,var(--semantic-success)_14%,transparent)] border-[var(--semantic-success)] text-[var(--semantic-success)] font-semibold'
                        : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {ps.label || `#${pIdx + 1}`}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={preview.currentSlideIndex >= preview.slides.length - 1}
                onClick={() => onGotoPreview(preview.currentSlideIndex + 1)}
                aria-label="Next preview slide"
                className="studio-btn-secondary p-1.5 rounded-lg disabled:opacity-40 shrink-0 cursor-pointer"
              >
                {lang === 'ar' ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Middle Workspace: Quick Search & Active Deck (7 cols) | Service Playlist (5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <section className="lg:col-span-7 studio-surface rounded-2xl p-5 flex flex-col">
          <h2 className="text-sm font-semibold text-[var(--text-primary)] mb-3">{t.dashboard.quickSearch}</h2>
          <form onSubmit={handleQuickSearch} className="flex gap-2 mb-4">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[var(--text-muted)] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
              <input
                type="text"
                value={quickQuery}
                onChange={(e) => setQuickQuery(e.target.value)}
                placeholder={t.dashboard.quickSearchPlaceholder}
                aria-label={t.dashboard.quickSearch}
                className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] focus:border-[var(--accent-primary)] focus:outline-none rounded-lg ps-9 pe-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
              />
            </div>
            <button
              type="submit"
              disabled={searching}
              className="studio-btn-secondary px-4 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t.actions.search}
            </button>
            {(bibleHits.length > 0 || hymnHits.length > 0) && (
              <button
                type="button"
                onClick={() => {
                  setBibleHits([]);
                  setHymnHits([]);
                  setQuickQuery('');
                }}
                className="studio-btn-secondary px-3 py-2 text-xs rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
              >
                {lang === 'ar' ? 'مسح' : 'Clear'}
              </button>
            )}
          </form>

          <div className="flex-1 overflow-y-auto space-y-3 max-h-[320px] pe-1">
            {bibleHits.length === 0 && hymnHits.length === 0 ? (
              <div>
                <h3 className="text-xs font-medium text-[var(--text-muted)] mb-2">{t.dashboard.slideDeck}</h3>
                <div className="space-y-1.5">
                  {state.slides.map((slide, idx) => {
                    const active = idx === state.currentSlideIndex;
                    return (
                      <button
                        key={slide.id}
                        type="button"
                        onClick={() => onGoto(idx)}
                        className={`w-full text-start px-3 py-2.5 rounded-xl border text-xs transition-colors cursor-pointer ${
                          active
                            ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--text-primary)]'
                            : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-0.5">
                          <span className={`font-medium truncate ${active ? 'text-[var(--accent-ink)]' : ''}`}>
                            {slide.subtitle || slide.title}
                          </span>
                          <span className="font-mono-tabular text-[11px] text-[var(--text-muted)] shrink-0">
                            #{idx + 1}
                          </span>
                        </div>
                        <p className="text-[var(--text-secondary)] line-clamp-1">{slide.body}</p>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {bibleHits.length > 0 && (
                  <div>
                    <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] mb-2">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <BookOpen className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                        {lang === 'ar' ? 'نتائج الكتاب المقدس' : 'Scripture Matches'}
                      </span>
                      <button
                        type="button"
                        onClick={() => onNavigateTab('bible')}
                        className="text-[var(--accent-ink)] hover:underline cursor-pointer"
                      >
                        {lang === 'ar' ? 'فتح المكتبة' : 'Open Bible'}
                      </button>
                    </div>
                    <div className="space-y-2">
                      {bibleHits.map((v) => {
                        const refLabel = `${lang === 'ar' ? v.book_name_ar : v.book_name_en} ${v.chapter}:${v.verse}`;
                        return (
                          <div
                            key={`${v.translation_code}-${v.book_code}-${v.chapter}-${v.verse}`}
                            className="p-2.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] flex items-start justify-between gap-2"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-semibold text-[var(--accent-ink)] tabular-nums">
                                {refLabel}
                              </div>
                              <p className="text-xs text-[var(--text-secondary)] line-clamp-2 mt-0.5">{v.text}</p>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => onPreviewBibleVerse(v)}
                                title={lang === 'ar' ? 'تحضير في المعاينة' : 'Stage in Preview'}
                                className="p-1.5 bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-primary)] hover:border-[var(--semantic-success)] rounded-md transition-colors cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onAddPlaylistCue({
                                    itemType: 'bible',
                                    title: refLabel,
                                    subtitle: v.translation_code,
                                    bibleRef: {
                                      translation: v.translation_code as BibleTranslationCode,
                                      bookCode: v.book_code,
                                      chapter: v.chapter,
                                      verseStart: v.verse,
                                      verseEnd: v.verse,
                                    },
                                  });
                                  pushToast(
                                    lang === 'ar' ? `تمت إضافة "${refLabel}" لقائمة الخدمة` : `Added "${refLabel}" to playlist`,
                                    'success'
                                  );
                                }}
                                title={lang === 'ar' ? 'إضافة لبرنامج الاجتماع' : 'Add to Playlist'}
                                className="p-1.5 bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-primary)] hover:border-[var(--accent-primary)] rounded-md transition-colors cursor-pointer"
                              >
                                <ListPlus className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onPresentBibleVerse(v)}
                                className="studio-btn-primary px-2.5 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap cursor-pointer"
                              >
                                {t.actions.present}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {hymnHits.length > 0 && (
                  <div>
                    <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] mb-2">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <Music className="w-3.5 h-3.5 text-[var(--semantic-success)]" />
                        {lang === 'ar' ? 'نتائج الترانيم' : 'Hymn Matches'}
                      </span>
                      <button
                        type="button"
                        onClick={() => onNavigateTab('hymns')}
                        className="text-[var(--accent-ink)] hover:underline cursor-pointer"
                      >
                        {lang === 'ar' ? 'فتح الترانيم' : 'Open Hymns'}
                      </button>
                    </div>
                    <div className="space-y-2">
                      {hymnHits.map((h) => (
                        <div
                          key={h.id}
                          className="p-2.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-medium text-[var(--text-primary)] truncate">{h.title}</div>
                            <div className="text-[11px] text-[var(--text-muted)]">
                              {h.language.toUpperCase()} · {h.category} · {h.slides?.length || 0}{' '}
                              {lang === 'ar' ? 'شرائح' : 'slides'}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => onPreviewHymn(h)}
                              title={lang === 'ar' ? 'تحضير في المعاينة' : 'Stage in Preview'}
                              className="p-1.5 bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-primary)] hover:border-[var(--semantic-success)] rounded-md transition-colors cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onAddPlaylistCue({
                                  itemType: 'hymn',
                                  title: h.title,
                                  subtitle: `${h.category} · ${h.slides?.length || 0} slides`,
                                  hymnId: h.id,
                                });
                                pushToast(
                                  lang === 'ar' ? `تمت إضافة "${h.title}" لقائمة الخدمة` : `Added "${h.title}" to playlist`,
                                  'success'
                                );
                              }}
                              title={lang === 'ar' ? 'إضافة لبرنامج الاجتماع' : 'Add to Playlist'}
                              className="p-1.5 bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-primary)] hover:border-[var(--accent-primary)] rounded-md transition-colors cursor-pointer"
                            >
                              <ListPlus className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onPresentHymn(h)}
                              className="studio-btn-primary px-2.5 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap cursor-pointer"
                            >
                              {t.actions.present}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        <div className="lg:col-span-5">
          <ServicePlaylistPanel
            lang={lang}
            items={state.servicePlaylist || []}
            onActivateCue={onActivatePlaylistCue}
            onMoveCue={onMovePlaylistCue}
            onRemoveCue={onRemovePlaylistCue}
            onClearAll={onClearPlaylist}
          />
        </div>
      </div>

      {/* Pending AI Suggestions Queue */}
      <section className="studio-surface rounded-2xl p-5">
        <div className="flex items-center justify-between gap-4 mb-3">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">{t.dashboard.pendingApprovals}</h2>
          <button
            type="button"
            onClick={() => onNavigateTab('voice')}
            className="text-xs font-medium text-[var(--accent-ink)] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            {lang === 'ar' ? 'لوحة المساعد الصوتي' : 'Open AI Voice Console'}
          </button>
        </div>

        {state.pendingSuggestions.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] py-2">{t.dashboard.noPending}</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {state.pendingSuggestions.map((sug) => (
              <div
                key={sug.id}
                className="bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-xl p-4 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-muted)] mb-1.5">
                    <span>
                      {sug.intent} · {Math.round(sug.confidence * 100)}%
                    </span>
                    <span className="font-mono-tabular font-semibold text-[var(--accent-ink)]">
                      {sug.referenceLabel}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-primary)] mb-1">“{sug.transcript}”</p>
                  <p className="text-xs text-[var(--text-secondary)]">{sug.reason}</p>
                </div>
                <div className="flex items-center gap-2 pt-2.5 border-t border-[var(--border-hairline)]">
                  <button
                    type="button"
                    onClick={() => {
                      onConfirmSuggestion(sug.id);
                      pushToast(lang === 'ar' ? 'تم تنفيذ الاقتراح' : 'Suggestion applied', 'success');
                    }}
                    className="studio-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{t.actions.confirm}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDismissSuggestion(sug.id)}
                    className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>{t.actions.dismiss}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Stage Display Quick Strip & Upcoming Calendar Events */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-6 studio-surface rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[var(--accent-ink)]" />
              <span className="text-xs font-bold text-[var(--text-primary)]">
                {lang === 'ar' ? 'شاشة المنصة ومؤقت الخدمة' : 'Stage Display & Service Timer'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => openStageWindow()}
              className="studio-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold text-xs cursor-pointer"
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'فتح شاشة المنصة (/stage)' : 'Open Stage (/stage)'}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 studio-well rounded-xl px-3.5 py-2.5">
            <span
              className={`text-xl font-bold font-mono-tabular ${
                timerInfo?.isOvertime ? 'text-[var(--semantic-danger)]' : 'text-[var(--accent-ink)]'
              }`}
            >
              {timerInfo ? formatMinutesSeconds(timerInfo.displaySec) : '30:00'}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleStageTimer(stageTimer?.running ? 'pause' : 'start')}
                className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer"
              >
                {stageTimer?.running ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                <span>{stageTimer?.running ? (lang === 'ar' ? 'إيقاف' : 'Pause') : lang === 'ar' ? 'بدء' : 'Start'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleStageTimer('reset')}
                className="studio-btn-secondary p-1.5 rounded-lg text-[var(--text-secondary)] cursor-pointer"
                aria-label="Reset Stage Timer"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            </div>
          </div>

          <form onSubmit={handleSendStageNote} className="flex gap-2">
            <input
              type="text"
              value={stageNoteDraft}
              onChange={(e) => setStageNoteDraft(e.target.value)}
              placeholder={
                state.stageDisplay?.operatorNotes
                  ? `${lang === 'ar' ? 'الملاحظة الحالية:' : 'Current:'} ${state.stageDisplay.operatorNotes}`
                  : lang === 'ar'
                  ? 'إرسال ملاحظة سريعة للمنصة فقط...'
                  : 'Send private note to Stage Display...'
              }
              className="flex-1 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] focus:border-[var(--accent-primary)] focus:outline-none rounded-lg px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
            <button
              type="submit"
              className="studio-btn-secondary px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--accent-ink)] hover:border-[var(--accent-primary)] cursor-pointer"
            >
              {lang === 'ar' ? 'إرسال' : 'Send'}
            </button>
          </form>
        </section>

        <section className="lg:col-span-6 studio-surface rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[var(--accent-ink)]" />
              <span className="text-xs font-bold text-[var(--text-primary)]">
                {lang === 'ar' ? 'المناسبات الكنسية القادمة' : 'Upcoming Church Events'}
              </span>
            </div>
            <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">{upcomingEvents.length}</span>
          </div>

          {upcomingEvents.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-4 text-center">
              {lang === 'ar' ? 'لا توجد مناسبات قادمة مجدولة' : 'No upcoming events scheduled'}
            </p>
          ) : (
            <div className="space-y-2">
              {upcomingEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-[var(--text-primary)] truncate">{ev.title}</div>
                    <div className="text-[11px] text-[var(--text-secondary)] truncate">{ev.location}</div>
                  </div>
                  <span className="font-mono-tabular text-[11px] font-medium text-[var(--accent-ink)] shrink-0">
                    {ev.event_date} · {ev.start_time}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
