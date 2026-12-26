import React, { useState } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Eye,
  Film,
  Image as ImageIcon,
  ListPlus,
  MonitorPlay,
  Music,
  OctagonAlert,
  Play,
  Plus,
  Presentation,
  Save,
  Search,
  Volume2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { SlideCanvas } from './SlideCanvas';
import { OperatorProjectorToolbar } from './OperatorProjectorToolbar';
import { ServicePlaylistPanel } from './ServicePlaylistPanel';
import { LiveVideoRemoteStrip } from './LiveVideoRemoteStrip';
import { AnimatedModal, EDITORIAL_EASE, LiveBeacon } from './ui/MotionPrimitives';
import { QuickBiblePickerPanel } from './bible/QuickBiblePickerPanel';
import { useToast } from './ui/ToastProvider';
import type {
  BibleTranslationCode,
  BibleVerse,
  Hymn,
  MediaItem,
  PresentationState,
  ServicePlaylistItem,
  UILanguage,
} from '../shared/types';

interface QuickServiceWorkspaceProps {
  lang: UILanguage;
  state: PresentationState;
  defaultTranslation: BibleTranslationCode;
  onNext: () => void;
  onPrev: () => void;
  onGoto: (index: number) => void;
  onGotoPreview: (index: number) => void;
  onSendPreviewLive: () => void;
  onClearPreview: () => void;
  onUpdateControls: (updates: Record<string, unknown>) => void;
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
  onPresentVerse: (verse: BibleVerse) => void;
  onPreviewVerse: (verse: BibleVerse) => void;
  onPresentHymn: (hymn: Hymn) => void;
  onPreviewHymn: (hymn: Hymn) => void;
  onPresentMedia: (item: MediaItem) => void;
  onPreviewMedia: (item: MediaItem) => void;
  onPresentCustom: (slide: { title: string; subtitle?: string; body: string; secondaryBody?: string }) => void;
  onAddPlaylistCue: (cue: Omit<ServicePlaylistItem, 'id' | 'addedAt'>) => void;
  onActivatePlaylistCue: (cueId: string, target: 'live' | 'preview') => void;
  onMovePlaylistCue: (cueId: string, direction: 'up' | 'down') => void;
  onRemovePlaylistCue: (cueId: string) => void;
  onClearPlaylist: () => void;
  onEditLiveSlide: (slideIndex: number, patch: { title?: string; subtitle?: string; body?: string; secondaryBody?: string }) => void;
  onEditPreviewSlide: (slideIndex: number, patch: { title?: string; subtitle?: string; body?: string; secondaryBody?: string }) => void;
}

export const QuickServiceWorkspace: React.FC<QuickServiceWorkspaceProps> = ({
  lang,
  state,
  defaultTranslation,
  onNext,
  onPrev,
  onGoto,
  onGotoPreview,
  onSendPreviewLive,
  onClearPreview,
  onUpdateControls,
  onOpenProjector,
  onCloseProjector,
  onFullscreenProjector,
  onControlVideo,
  onPresentVerse,
  onPreviewVerse,
  onPresentHymn,
  onPreviewHymn,
  onPresentMedia,
  onPreviewMedia,
  onPresentCustom,
  onAddPlaylistCue,
  onActivatePlaylistCue,
  onMovePlaylistCue,
  onRemovePlaylistCue,
  onClearPlaylist,
  onEditLiveSlide,
  onEditPreviewSlide,
}) => {
  const { pushToast } = useToast();
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [bibleResults, setBibleResults] = useState<BibleVerse[]>([]);
  const [hymnResults, setHymnResults] = useState<Hymn[]>([]);
  const [mediaResults, setMediaResults] = useState<MediaItem[]>([]);

  // Inline slide text editor (supports either 'live' or 'preview')
  const [editTarget, setEditTarget] = useState<'live' | 'preview' | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftSubtitle, setDraftSubtitle] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [draftSecondary, setDraftSecondary] = useState('');

  // Quick announcement creator & Bible browser
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [showBibleBrowser, setShowBibleBrowser] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [customBody, setCustomBody] = useState('');

  const currentSlide = state.slides[state.currentSlideIndex];
  const preview = state.preview;
  const previewSlide = preview?.slides[preview.currentSlideIndex];

  const runSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    try {
      const res = await fetch(
        `/api/search/global?q=${encodeURIComponent(q)}&translation=${defaultTranslation}&limit=10`
      );
      if (res.ok) {
        const data = await res.json();
        setBibleResults(data.bible || []);
        setHymnResults(data.hymns || []);
        setMediaResults(data.media || []);
      }
    } finally {
      setSearching(false);
    }
  };

  const openEditor = (target: 'live' | 'preview') => {
    const s = target === 'live' ? currentSlide : previewSlide;
    if (!s) return;
    setEditTarget(target);
    setDraftTitle(s.title || '');
    setDraftSubtitle(s.subtitle || '');
    setDraftBody(s.body || '');
    setDraftSecondary(s.secondaryBody || '');
  };

  const saveEditor = (e: React.FormEvent) => {
    e.preventDefault();
    if (editTarget === 'live') {
      onEditLiveSlide(state.currentSlideIndex, {
        title: draftTitle,
        subtitle: draftSubtitle || undefined,
        body: draftBody,
        secondaryBody: draftSecondary || undefined,
      });
      pushToast(lang === 'ar' ? 'تم تطبيق التعديل على المباشر' : 'Live slide updated', 'success');
    } else if (editTarget === 'preview' && preview) {
      onEditPreviewSlide(preview.currentSlideIndex, {
        title: draftTitle,
        subtitle: draftSubtitle || undefined,
        body: draftBody,
        secondaryBody: draftSecondary || undefined,
      });
      pushToast(lang === 'ar' ? 'تم تطبيق التعديل على المعاينة' : 'Preview slide updated', 'success');
    }
    setEditTarget(null);
  };

  const mediaIcon = (type: MediaItem['media_type']) => {
    if (type === 'presentation') return <Presentation className="w-3.5 h-3.5 text-[var(--accent-ink)] shrink-0" />;
    if (type === 'video') return <Film className="w-3.5 h-3.5 text-[var(--semantic-success)] shrink-0" />;
    if (type === 'audio') return <Volume2 className="w-3.5 h-3.5 text-[var(--semantic-warning)] shrink-0" />;
    return <ImageIcon className="w-3.5 h-3.5 text-[var(--accent-secondary)] shrink-0" />;
  };

  return (
    <div className="space-y-4" data-testid="quick-service-workspace">
      {/* Main Projector & Emergency Transport Bar */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-0">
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
        </div>
        <button
          type="button"
          onClick={() => {
            onUpdateControls({ emergencyStop: true });
            pushToast(lang === 'ar' ? 'تم تفعيل الإيقاف الطارئ للشاشة' : 'Emergency screen stop activated', 'warning');
          }}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold bg-[var(--semantic-danger)] hover:opacity-90 text-white rounded-xl transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
        >
          <OctagonAlert className="w-4 h-4" />
          <span>{lang === 'ar' ? 'إيقاف طارئ' : 'Emergency Stop'}</span>
        </button>
      </div>

      {/* Dual Stage Monitors + Inline Edit Support */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* LIVE OUTPUT */}
        <section className="lg:col-span-6 studio-surface rounded-2xl p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <LiveBeacon active={state.isPresenting && !state.isBlackScreen} />
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--semantic-live)]">
                  {lang === 'ar' ? 'الشاشة المباشرة (LIVE)' : 'LIVE AUDIENCE'}
                </span>
              </div>
              <div className="text-xs text-[var(--text-secondary)] truncate mt-0.5 tabular-nums">
                {state.activeTitle} · {state.slides.length > 0 ? `${state.currentSlideIndex + 1}/${state.slides.length}` : '0/0'}
              </div>
            </div>
            {currentSlide &&
              (currentSlide.itemType === 'bible' ||
                currentSlide.itemType === 'hymn' ||
                currentSlide.itemType === 'custom' ||
                currentSlide.itemType === 'audio') && (
                <button
                  type="button"
                  onClick={() => openEditor('live')}
                  className="studio-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                  <span>{lang === 'ar' ? 'تعديل النص المباشر' : 'Edit Live Text'}</span>
                </button>
              )}
          </div>

          <div className="aspect-video w-full rounded-xl overflow-hidden border-2 border-[var(--border-strong)] bg-[var(--bg-monitor)]">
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

          {(state.activeItemType === 'video' || state.activeItemType === 'audio') && (
            <LiveVideoRemoteStrip
              lang={lang}
              videoControl={state.videoControl}
              isAudio={state.activeItemType === 'audio'}
              onControl={onControlVideo}
            />
          )}

          {state.slides.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pt-0.5">
              {state.slides.map((sl, idx) => (
                <button
                  key={sl.id}
                  type="button"
                  onClick={() => onGoto(idx)}
                  className={`px-2 py-1 text-[11px] rounded-md border whitespace-nowrap shrink-0 cursor-pointer ${
                    idx === state.currentSlideIndex
                      ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--accent-ink)] font-semibold'
                      : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {sl.label || `#${idx + 1}`}
                </button>
              ))}
            </div>
          )}
        </section>

        {/* PREVIEW (NEXT) */}
        <section className="lg:col-span-6 studio-surface rounded-2xl p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-bold uppercase tracking-wider text-[var(--semantic-success)]">
                {lang === 'ar' ? 'شاشة التحضير (PREVIEW)' : 'PREVIEW (NEXT)'}
              </div>
              <div className="text-xs text-[var(--text-secondary)] truncate mt-0.5 tabular-nums">
                {preview
                  ? `${preview.activeTitle} · ${preview.currentSlideIndex + 1}/${preview.slides.length}`
                  : lang === 'ar'
                  ? 'جهّز الترنيمة أو الآية أو الوسيط التالي'
                  : 'Stage any hymn, verse, or media item'}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {preview && previewSlide && (
                <>
                  {(previewSlide.itemType === 'bible' ||
                    previewSlide.itemType === 'hymn' ||
                    previewSlide.itemType === 'custom' ||
                    previewSlide.itemType === 'audio') && (
                    <button
                      type="button"
                      onClick={() => openEditor('preview')}
                      className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5 text-[var(--semantic-success)]" />
                      <span>{lang === 'ar' ? 'تعديل' : 'Edit'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onClearPreview}
                    className="studio-btn-secondary px-2.5 py-1.5 text-xs font-medium rounded-lg cursor-pointer"
                  >
                    {lang === 'ar' ? 'إفراغ' : 'Clear'}
                  </button>
                  <button
                    type="button"
                    onClick={onSendPreviewLive}
                    className="studio-btn-turquoise inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'بث مباشر' : 'Go Live'}</span>
                  </button>
                </>
              )}
            </div>
          </div>

          <div
            className={`aspect-video w-full rounded-xl overflow-hidden border-2 flex items-center justify-center ${
              preview && previewSlide
                ? 'border-[var(--accent-turquoise)] bg-[var(--bg-monitor)] shadow-[var(--glow-turquoise)]'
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
                <p className="text-xs text-[var(--text-secondary)]">
                  {lang === 'ar'
                    ? 'اختر أي عنصر من قائمة الاجتماع أو البحث بالأسفل للمعاينة قبل العرض.'
                    : 'Select any Service Cue or search result below to stage here first.'}
                </p>
              </div>
            )}
          </div>

          {preview && preview.slides.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pt-0.5">
              <button
                type="button"
                disabled={preview.currentSlideIndex <= 0}
                onClick={() => onGotoPreview(preview.currentSlideIndex - 1)}
                aria-label="Prev preview"
                className="studio-btn-secondary p-1 rounded-md disabled:opacity-40 shrink-0 cursor-pointer"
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
                aria-label="Next preview"
                className="studio-btn-secondary p-1 rounded-md disabled:opacity-40 shrink-0 cursor-pointer"
              >
                {lang === 'ar' ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Bottom Split: All-in-One Service Search & Builder (7 cols) | Live Service Order Queue (5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <section className="lg:col-span-7 studio-surface rounded-2xl p-4 sm:p-5 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {lang === 'ar'
                ? 'إضافة وتشغيل فوري للاجتماع (كتاب مقدس · ترانيم · وسائط)'
                : 'Quick Add & Switch (Bible · Hymns · PPTX · Media)'}
            </h2>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="quick-service-bible-browser-toggle"
                onClick={() => setShowBibleBrowser((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg cursor-pointer ${
                  showBibleBrowser ? 'studio-btn-primary' : 'studio-btn-secondary'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'تصفح الكتاب' : 'Browse Bible'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowCustomForm((v) => !v)}
                className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                <span>{lang === 'ar' ? 'إعلان سريع' : 'Quick Announcement'}</span>
              </button>
            </div>
          </div>

          {showBibleBrowser && (
            <div className="p-3.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)]">
              <QuickBiblePickerPanel
                lang={lang}
                defaultTranslation={defaultTranslation}
                onPresentVerse={onPresentVerse}
                onPreviewVerse={onPreviewVerse}
                onAddPlaylistCue={onAddPlaylistCue}
                testIdPrefix="qs-bible-nav"
              />
            </div>
          )}

          <AnimatePresence initial={false}>
            {showCustomForm && (
              <motion.form
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.18, ease: EDITORIAL_EASE }}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!customBody.trim()) return;
                  const title = customTitle.trim() || (lang === 'ar' ? 'إعلان كنيسة' : 'Announcement');
                  onAddPlaylistCue({
                    itemType: 'custom',
                    title,
                    customSlide: {
                      title,
                      body: customBody.trim(),
                    },
                  });
                  pushToast(lang === 'ar' ? 'تمت إضافة الإعلان لترتيب الخدمة' : 'Announcement queued', 'success');
                  setCustomTitle('');
                  setCustomBody('');
                  setShowCustomForm(false);
                }}
                className="overflow-hidden"
              >
                <div className="p-3.5 rounded-xl bg-[var(--accent-tint)] border border-[color-mix(in_srgb,var(--accent-primary)_40%,transparent)] space-y-2">
                  <input
                    type="text"
                    value={customTitle}
                    onChange={(e) => setCustomTitle(e.target.value)}
                    placeholder={lang === 'ar' ? 'عنوان الإعلان أو الفقرة...' : 'Cue title / Announcement header...'}
                    className="w-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] focus:border-[var(--accent-primary)] focus:outline-none rounded-lg px-3 py-1.5 text-xs text-[var(--text-primary)]"
                  />
                  <textarea
                    rows={2}
                    required
                    value={customBody}
                    onChange={(e) => setCustomBody(e.target.value)}
                    placeholder={lang === 'ar' ? 'نص الشريحة...' : 'Slide text...'}
                    className="w-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] focus:border-[var(--accent-primary)] focus:outline-none rounded-lg px-3 py-1.5 text-xs text-[var(--text-primary)]"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowCustomForm(false)}
                      className="px-3 py-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                    </button>
                    <button
                      type="button"
                      disabled={!customBody.trim()}
                      onClick={() => {
                        onPresentCustom({
                          title: customTitle.trim() || (lang === 'ar' ? 'إعلان كنيسة' : 'Announcement'),
                          body: customBody.trim(),
                        });
                        setShowCustomForm(false);
                      }}
                      className="studio-btn-secondary px-3 py-1 text-xs font-medium rounded-lg disabled:opacity-40 cursor-pointer"
                    >
                      {lang === 'ar' ? 'عرض مباشر' : 'Present Live'}
                    </button>
                    <button
                      type="submit"
                      className="studio-btn-primary px-3 py-1 text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      {lang === 'ar' ? 'إضافة لترتيب الاجتماع' : 'Add to Service Order'}
                    </button>
                  </div>
                </div>
              </motion.form>
            )}
          </AnimatePresence>

          <form onSubmit={runSearch} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[var(--text-muted)] absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  lang === 'ar'
                    ? 'ابحث عن آية (يوحنا 3:16)، ترنيمة، ملف PPTX، صورة، فيديو، أو صوت...'
                    : 'Search any verse (John 3:16), hymn, PPTX deck, image, video, or audio...'
                }
                className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] focus:border-[var(--accent-primary)] focus:outline-none rounded-lg ps-9 pe-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
              />
            </div>
            <button
              type="submit"
              disabled={searching}
              className="studio-btn-primary px-4 py-2 text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
            >
              {searching ? '...' : lang === 'ar' ? 'بحث' : 'Search'}
            </button>
          </form>

          <div className="max-h-[340px] overflow-y-auto space-y-2.5 pe-1">
            {bibleResults.length === 0 && hymnResults.length === 0 && mediaResults.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-6 text-center">
                {lang === 'ar'
                  ? 'ابحث لإضافة الترانيم والآيات والوسائط مباشرة إلى ترتيب الاجتماع أو عرضها بنقرة واحدة.'
                  : 'Search above to add verses, hymns, presentations, images, videos, or audio right into your Service Order.'}
              </p>
            ) : (
              <>
                {bibleResults.map((v) => {
                  const refLabel = `${lang === 'ar' ? v.book_name_ar : v.book_name_en} ${v.chapter}:${v.verse}`;
                  return (
                    <div
                      key={`qs-b-${v.translation_code}-${v.book_code}-${v.chapter}-${v.verse}`}
                      className="p-2.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <BookOpen className="w-3.5 h-3.5 text-[var(--accent-ink)] shrink-0" />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-[var(--accent-ink)] tabular-nums">{refLabel}</div>
                          <p className="text-[11px] text-[var(--text-secondary)] line-clamp-1">{v.text}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onPreviewVerse(v)}
                          title={lang === 'ar' ? 'معاينة' : 'Preview'}
                          className="p-1.5 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-md text-[var(--semantic-success)] hover:border-[var(--semantic-success)] cursor-pointer"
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
                            pushToast(lang === 'ar' ? `تمت إضافة "${refLabel}"` : `Added "${refLabel}"`, 'success');
                          }}
                          title={lang === 'ar' ? 'إضافة للقائمة' : 'Add to Service'}
                          className="p-1.5 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-md text-[var(--accent-ink)] hover:border-[var(--accent-primary)] cursor-pointer"
                        >
                          <ListPlus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onPresentVerse(v)}
                          className="studio-btn-primary px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer"
                        >
                          {lang === 'ar' ? 'عرض' : 'Live'}
                        </button>
                      </div>
                    </div>
                  );
                })}

                {hymnResults.map((h) => (
                  <div
                    key={`qs-h-${h.id}`}
                    className="p-2.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <Music className="w-3.5 h-3.5 text-[var(--semantic-success)] shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-[var(--text-primary)] truncate">{h.title}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {h.language.toUpperCase()} · {h.slides?.length || 0} {lang === 'ar' ? 'شرائح' : 'slides'}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onPreviewHymn(h)}
                        title={lang === 'ar' ? 'معاينة' : 'Preview'}
                        className="p-1.5 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-md text-[var(--semantic-success)] hover:border-[var(--semantic-success)] cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onAddPlaylistCue({
                            itemType: 'hymn',
                            title: h.title,
                            subtitle: h.category,
                            hymnId: h.id,
                          });
                          pushToast(lang === 'ar' ? `تمت إضافة "${h.title}"` : `Added "${h.title}"`, 'success');
                        }}
                        title={lang === 'ar' ? 'إضافة للقائمة' : 'Add to Service'}
                        className="p-1.5 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-md text-[var(--accent-ink)] hover:border-[var(--accent-primary)] cursor-pointer"
                      >
                        <ListPlus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onPresentHymn(h)}
                        className="studio-btn-primary px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer"
                      >
                        {lang === 'ar' ? 'عرض' : 'Live'}
                      </button>
                    </div>
                  </div>
                ))}

                {mediaResults.map((m) => (
                  <div
                    key={`qs-m-${m.id}`}
                    className="p-2.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      {mediaIcon(m.media_type)}
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-[var(--text-primary)] truncate">{m.title}</div>
                        <div className="text-[11px] text-[var(--text-muted)] uppercase">{m.media_type}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onPreviewMedia(m)}
                        title={lang === 'ar' ? 'معاينة' : 'Preview'}
                        className="p-1.5 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-md text-[var(--semantic-success)] hover:border-[var(--semantic-success)] cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onAddPlaylistCue({
                            itemType:
                              m.media_type === 'presentation'
                                ? 'pptx'
                                : m.media_type === 'video'
                                ? 'video'
                                : m.media_type === 'audio'
                                ? 'audio'
                                : 'image',
                            title: m.title,
                            subtitle: m.category,
                            mediaId: m.id,
                          });
                          pushToast(lang === 'ar' ? `تمت إضافة "${m.title}"` : `Added "${m.title}"`, 'success');
                        }}
                        title={lang === 'ar' ? 'إضافة للقائمة' : 'Add to Service'}
                        className="p-1.5 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-md text-[var(--accent-ink)] hover:border-[var(--accent-primary)] cursor-pointer"
                      >
                        <ListPlus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onPresentMedia(m)}
                        className="studio-btn-primary inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer"
                      >
                        <MonitorPlay className="w-3 h-3" />
                        <span>{lang === 'ar' ? 'عرض' : 'Live'}</span>
                      </button>
                    </div>
                  </div>
                ))}
              </>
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

      {/* Inline Slide Text Editor Modal */}
      <AnimatedModal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        ariaLabel={
          editTarget === 'live'
            ? lang === 'ar'
              ? 'تعديل نص الشاشة المباشرة'
              : 'Edit Live Slide Text'
            : lang === 'ar'
            ? 'تعديل نص المعاينة'
            : 'Edit Preview Slide Text'
        }
      >
        <form onSubmit={saveEditor} className="p-5 space-y-3.5">
          <div className="flex items-center justify-between pb-2.5 border-b border-[var(--border-hairline)]">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {editTarget === 'live'
                ? lang === 'ar'
                  ? 'تعديل نص الشاشة المباشرة (LIVE)'
                  : 'Edit Live Slide Text'
                : lang === 'ar'
                ? 'تعديل نص المعاينة قبل العرض'
                : 'Edit Preview Slide Text'}
            </h3>
            <button
              type="button"
              onClick={() => setEditTarget(null)}
              aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <input
              type="text"
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              placeholder={lang === 'ar' ? 'العنوان' : 'Title'}
              className="bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] focus:border-[var(--accent-primary)] focus:outline-none rounded-lg px-3 py-2 text-[var(--text-primary)]"
            />
            <input
              type="text"
              value={draftSubtitle}
              onChange={(e) => setDraftSubtitle(e.target.value)}
              placeholder={lang === 'ar' ? 'العنوان الفرعي' : 'Subtitle'}
              className="bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] focus:border-[var(--accent-primary)] focus:outline-none rounded-lg px-3 py-2 text-[var(--text-primary)]"
            />
          </div>

          <textarea
            rows={4}
            value={draftBody}
            onChange={(e) => setDraftBody(e.target.value)}
            placeholder={lang === 'ar' ? 'النص الرئيسي على البروجكتور...' : 'Primary slide text...'}
            className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] focus:border-[var(--accent-primary)] focus:outline-none rounded-lg px-3 py-2 text-sm text-[var(--text-primary)]"
          />

          <textarea
            rows={2}
            value={draftSecondary}
            onChange={(e) => setDraftSecondary(e.target.value)}
            placeholder={lang === 'ar' ? 'النص الثانوي / الترجمة (اختياري)' : 'Secondary / translation text (optional)'}
            className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] focus:border-[var(--accent-primary)] focus:outline-none rounded-lg px-3 py-2 text-xs text-[var(--text-primary)]"
          />

          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => setEditTarget(null)}
              className="studio-btn-secondary px-3.5 py-2 text-xs rounded-lg font-medium cursor-pointer"
            >
              {lang === 'ar' ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="submit"
              className="studio-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'تطبيق التعديل' : 'Apply Changes'}</span>
            </button>
          </div>
        </form>
      </AnimatedModal>
    </div>
  );
};
