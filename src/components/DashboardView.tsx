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
    await fetch('/api/stage/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operatorNotes: stageNoteDraft }),
    });
    setStageNoteDraft('');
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
          className="lg:col-span-6 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-4 flex flex-col justify-between gap-3"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-red-400">
                  {lang === 'ar' ? 'البث المباشر (LIVE)' : 'LIVE OUTPUT'}
                </span>
                {state.isFrozen && (
                  <span className="text-[11px] font-semibold text-sky-300">
                    · {lang === 'ar' ? 'الشاشة مجمدة' : 'FROZEN'}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-300 mt-0.5 truncate">
                {state.activeTitle} ·{' '}
                <span className="font-mono-tabular text-slate-400">
                  {state.currentSlideIndex + 1}/{state.slides.length}
                </span>
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onNavigateTab('presentation')}
                className="px-2.5 py-1.5 text-xs font-medium bg-[#101A38] border border-[rgba(214,181,109,0.18)] hover:border-[#D6B56D] text-slate-200 rounded-lg whitespace-nowrap"
              >
                {lang === 'ar' ? 'الثيمات والخطوط' : 'Themes & Style'}
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('voice')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  state.isMicListening
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-[#101A38] border-[rgba(214,181,109,0.18)] text-slate-300 hover:text-white'
                }`}
              >
                {state.isMicListening ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                <span>{state.isMicListening ? t.status.micListening : t.status.micMuted}</span>
              </button>
            </div>
          </div>

            <div className="aspect-video w-full rounded-lg overflow-hidden border border-white/15 bg-black">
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

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px]">
              <span className="text-slate-400">
                {lang === 'ar' ? 'الانتقال:' : 'Transition:'}{' '}
                <strong className="text-slate-200">{state.theme.transitionType}</strong>{' '}
                <span className="font-mono-tabular text-slate-400">
                  ({state.theme.transitionType === 'none' || state.theme.transitionType === 'instant' ? '0ms' : `${state.theme.fadeDurationMs}ms`})
                </span>
              </span>
              <div className="flex flex-wrap items-center gap-1">
                {TRANSITION_PRESETS.map((tp) => {
                  const active = state.theme.transitionPreset === tp.id;
                  return (
                    <button
                      key={tp.id}
                      type="button"
                      onClick={() => onUpdateControls({ transitionPreset: tp.id })}
                      className={`px-2 py-0.5 rounded border transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#D6B56D]/20 border-[#D6B56D] text-[#D6B56D] font-semibold'
                          : 'bg-[#101A38] border-[rgba(214,181,109,0.18)] text-slate-300 hover:border-white/25'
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
          className="lg:col-span-6 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-4 flex flex-col justify-between gap-3"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                {lang === 'ar' ? 'المعاينة والتحضير (PREVIEW)' : 'PREVIEW (NEXT)'}
              </span>
              <p className="text-xs text-slate-300 mt-0.5 truncate">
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
                    className="px-2.5 py-1.5 text-xs bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-slate-300 hover:text-white rounded-lg whitespace-nowrap"
                  >
                    {lang === 'ar' ? 'إفراغ' : 'Clear'}
                  </button>
                  <button
                    type="button"
                    onClick={onSendPreviewLive}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-500 text-slate-950 hover:bg-emerald-400 rounded-lg whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'عرض على البروجكتور' : 'Go Live'}</span>
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="aspect-video w-full rounded-lg overflow-hidden border border-[rgba(214,181,109,0.18)] bg-[#101A38] flex items-center justify-center">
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
              <div className="text-center px-6 space-y-1.5">
                <Eye className="w-6 h-6 text-slate-500 mx-auto" />
                <p className="text-xs text-slate-400">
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
                className="p-1.5 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded text-slate-200 disabled:opacity-40 shrink-0"
              >
                {lang === 'ar' ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
              </button>
              <div className="flex-1 flex items-center gap-1 overflow-x-auto">
                {preview.slides.map((ps, pIdx) => (
                  <button
                    key={ps.id}
                    type="button"
                    onClick={() => onGotoPreview(pIdx)}
                    className={`px-2 py-1 text-[11px] rounded border whitespace-nowrap shrink-0 ${
                      pIdx === preview.currentSlideIndex
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200 font-semibold'
                        : 'bg-[#101A38] border-[rgba(214,181,109,0.18)] text-slate-400 hover:text-slate-100'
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
                className="p-1.5 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded text-slate-200 disabled:opacity-40 shrink-0"
              >
                {lang === 'ar' ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Middle Workspace: Quick Search & Active Deck (7 cols) | Service Playlist (5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <section className="lg:col-span-7 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-5 flex flex-col">
          <h2 className="text-sm font-semibold text-slate-100 mb-3">{t.dashboard.quickSearch}</h2>
          <form onSubmit={handleQuickSearch} className="flex gap-2 mb-4">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
              <input
                type="text"
                value={quickQuery}
                onChange={(e) => setQuickQuery(e.target.value)}
                placeholder={t.dashboard.quickSearchPlaceholder}
                aria-label={t.dashboard.quickSearch}
                className="w-full bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg ps-9 pe-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#D6B56D]"
              />
            </div>
            <button
              type="submit"
              disabled={searching}
              className="px-4 py-2 text-xs font-medium bg-[#1C2B50] hover:bg-slate-700 border border-[rgba(214,181,109,0.18)] text-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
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
                className="px-3 py-2 text-xs bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-slate-300 rounded-lg whitespace-nowrap shrink-0"
              >
                {lang === 'ar' ? 'مسح' : 'Clear'}
              </button>
            )}
          </form>

          <div className="flex-1 overflow-y-auto space-y-3 max-h-[320px]">
            {bibleHits.length === 0 && hymnHits.length === 0 ? (
              <div>
                <h3 className="text-xs font-medium text-slate-400 mb-2">{t.dashboard.slideDeck}</h3>
                <div className="space-y-1.5">
                  {state.slides.map((slide, idx) => (
                    <button
                      key={slide.id}
                      type="button"
                      onClick={() => onGoto(idx)}
                      className={`w-full text-start px-3 py-2.5 rounded-lg border text-xs transition-colors ${
                        idx === state.currentSlideIndex
                          ? 'bg-[#D6B56D]/15 border-[#D6B56D]/50 text-amber-100'
                          : 'bg-[#101A38]/70 border-white/5 text-slate-300 hover:border-white/15'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-0.5">
                        <span className="font-medium truncate">{slide.subtitle || slide.title}</span>
                        <span className="font-mono-tabular text-[11px] text-slate-400 shrink-0">#{idx + 1}</span>
                      </div>
                      <p className="text-slate-400 line-clamp-1">{slide.body}</p>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {bibleHits.length > 0 && (
                  <div>
                    <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
                      <span className="inline-flex items-center gap-1.5">
                        <BookOpen className="w-3.5 h-3.5" />
                        {lang === 'ar' ? 'نتائج الكتاب المقدس' : 'Scripture Matches'}
                      </span>
                      <button
                        type="button"
                        onClick={() => onNavigateTab('bible')}
                        className="text-[#D6B56D] hover:underline"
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
                            className="p-2.5 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] flex items-start justify-between gap-2"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-medium text-[#D6B56D] tabular-nums">{refLabel}</div>
                              <p className="text-xs text-slate-300 line-clamp-2 mt-0.5">{v.text}</p>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => onPreviewBibleVerse(v)}
                                title={lang === 'ar' ? 'تحضير في المعاينة' : 'Stage in Preview'}
                                className="p-1.5 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] text-slate-200 hover:border-emerald-400 rounded-md"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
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
                                  })
                                }
                                title={lang === 'ar' ? 'إضافة لبرنامج الاجتماع' : 'Add to Playlist'}
                                className="p-1.5 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] text-slate-200 hover:border-[#D6B56D] rounded-md"
                              >
                                <ListPlus className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onPresentBibleVerse(v)}
                                className="px-2.5 py-1.5 text-xs font-medium bg-[#D6B56D] text-slate-950 rounded-md hover:bg-amber-400 whitespace-nowrap"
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
                    <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
                      <span className="inline-flex items-center gap-1.5">
                        <Music className="w-3.5 h-3.5" />
                        {lang === 'ar' ? 'نتائج الترانيم' : 'Hymn Matches'}
                      </span>
                      <button
                        type="button"
                        onClick={() => onNavigateTab('hymns')}
                        className="text-[#D6B56D] hover:underline"
                      >
                        {lang === 'ar' ? 'فتح الترانيم' : 'Open Hymns'}
                      </button>
                    </div>
                    <div className="space-y-2">
                      {hymnHits.map((h) => (
                        <div
                          key={h.id}
                          className="p-2.5 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-medium text-slate-100 truncate">{h.title}</div>
                            <div className="text-[11px] text-slate-400">
                              {h.language.toUpperCase()} · {h.category} · {h.slides?.length || 0}{' '}
                              {lang === 'ar' ? 'شرائح' : 'slides'}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => onPreviewHymn(h)}
                              title={lang === 'ar' ? 'تحضير في المعاينة' : 'Stage in Preview'}
                              className="p-1.5 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] text-slate-200 hover:border-emerald-400 rounded-md"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onAddPlaylistCue({
                                  itemType: 'hymn',
                                  title: h.title,
                                  subtitle: `${h.category} · ${h.slides?.length || 0} slides`,
                                  hymnId: h.id,
                                })
                              }
                              title={lang === 'ar' ? 'إضافة لبرنامج الاجتماع' : 'Add to Playlist'}
                              className="p-1.5 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] text-slate-200 hover:border-[#D6B56D] rounded-md"
                            >
                              <ListPlus className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onPresentHymn(h)}
                              className="px-2.5 py-1.5 text-xs font-medium bg-[#D6B56D] text-slate-950 rounded-md hover:bg-amber-400 whitespace-nowrap"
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
      <section className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-5">
        <div className="flex items-center justify-between gap-4 mb-3">
          <h2 className="text-sm font-semibold text-slate-100">{t.dashboard.pendingApprovals}</h2>
          <button
            type="button"
            onClick={() => onNavigateTab('voice')}
            className="text-xs font-medium text-[#D6B56D] hover:underline whitespace-nowrap shrink-0"
          >
            {lang === 'ar' ? 'لوحة المساعد الصوتي' : 'Open AI Voice Console'}
          </button>
        </div>

        {state.pendingSuggestions.length === 0 ? (
          <p className="text-xs text-slate-400 py-2">{t.dashboard.noPending}</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {state.pendingSuggestions.map((sug) => (
              <div
                key={sug.id}
                className="bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg p-4 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-400 mb-1.5">
                    <span>
                      {sug.intent} · {Math.round(sug.confidence * 100)}%
                    </span>
                    <span className="font-mono-tabular text-[#D6B56D]">{sug.referenceLabel}</span>
                  </div>
                  <p className="text-xs text-slate-300 mb-1">“{sug.transcript}”</p>
                  <p className="text-xs text-slate-400">{sug.reason}</p>
                </div>
                <div className="flex items-center gap-2 pt-2 border-t border-[rgba(214,181,109,0.18)]">
                  <button
                    type="button"
                    onClick={() => onConfirmSuggestion(sug.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#D6B56D] text-slate-950 rounded-md hover:bg-amber-400 whitespace-nowrap shrink-0"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{t.actions.confirm}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDismissSuggestion(sug.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1C2B50] text-slate-300 hover:text-white rounded-md border border-[rgba(214,181,109,0.18)] whitespace-nowrap shrink-0"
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
        <section className="lg:col-span-6 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#D6B56D]" />
              <span className="text-xs font-bold text-[#F8F7F2]">
                {lang === 'ar' ? 'شاشة المنصة ومؤقت الخدمة' : 'Stage Display & Service Timer'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => openStageWindow()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D6B56D] text-slate-950 font-semibold text-xs hover:bg-[#B8954E]"
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'فتح شاشة المنصة (/stage)' : 'Open Stage (/stage)'}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3.5 py-2.5">
            <span
              className={`text-xl font-bold font-mono-tabular ${
                timerInfo?.isOvertime ? 'text-[#E36B70]' : 'text-[#D6B56D]'
              }`}
            >
              {timerInfo ? formatMinutesSeconds(timerInfo.displaySec) : '30:00'}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleStageTimer(stageTimer?.running ? 'pause' : 'start')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-xs text-[#F8F7F2]"
              >
                {stageTimer?.running ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                <span>{stageTimer?.running ? (lang === 'ar' ? 'إيقاف' : 'Pause') : lang === 'ar' ? 'بدء' : 'Start'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleStageTimer('reset')}
                className="p-1.5 rounded bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-[#AAB4C9]"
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
              className="flex-1 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-1.5 text-xs text-[#F8F7F2]"
            />
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-xs text-[#D6B56D] hover:border-[#D6B56D]"
            >
              {lang === 'ar' ? 'إرسال' : 'Send'}
            </button>
          </form>
        </section>

        <section className="lg:col-span-6 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#D6B56D]" />
              <span className="text-xs font-bold text-[#F8F7F2]">
                {lang === 'ar' ? 'المناسبات الكنسية القادمة' : 'Upcoming Church Events'}
              </span>
            </div>
            <span className="text-[11px] font-mono-tabular text-[#8994AA]">{upcomingEvents.length}</span>
          </div>

          {upcomingEvents.length === 0 ? (
            <p className="text-xs text-[#8994AA] py-4 text-center">
              {lang === 'ar' ? 'لا توجد مناسبات قادمة مجدولة' : 'No upcoming events scheduled'}
            </p>
          ) : (
            <div className="space-y-2">
              {upcomingEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="px-3 py-2 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-[#F8F7F2] truncate">{ev.title}</div>
                    <div className="text-[11px] text-[#8994AA] truncate">{ev.location}</div>
                  </div>
                  <span className="font-mono-tabular text-[11px] text-[#D6B56D] shrink-0">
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
