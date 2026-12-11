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
import { SlideCanvas } from './SlideCanvas';
import { OperatorProjectorToolbar } from './OperatorProjectorToolbar';
import { ServicePlaylistPanel } from './ServicePlaylistPanel';
import { LiveVideoRemoteStrip } from './LiveVideoRemoteStrip';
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

  // Quick announcement creator
  const [showCustomForm, setShowCustomForm] = useState(false);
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
    } else if (editTarget === 'preview' && preview) {
      onEditPreviewSlide(preview.currentSlideIndex, {
        title: draftTitle,
        subtitle: draftSubtitle || undefined,
        body: draftBody,
        secondaryBody: draftSecondary || undefined,
      });
    }
    setEditTarget(null);
  };

  const mediaIcon = (type: MediaItem['media_type']) => {
    if (type === 'presentation') return <Presentation className="w-3.5 h-3.5 text-[#D6B56D] shrink-0" />;
    if (type === 'video') return <Film className="w-3.5 h-3.5 text-emerald-400 shrink-0" />;
    if (type === 'audio') return <Volume2 className="w-3.5 h-3.5 text-amber-300 shrink-0" />;
    return <ImageIcon className="w-3.5 h-3.5 text-sky-400 shrink-0" />;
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
          onClick={() => onUpdateControls({ emergencyStop: true })}
          className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold bg-red-600 hover:bg-red-500 text-white rounded-xl whitespace-nowrap shrink-0"
        >
          <OctagonAlert className="w-4 h-4" />
          <span>{lang === 'ar' ? 'إيقاف طارئ' : 'Emergency Stop'}</span>
        </button>
      </div>

      {/* Dual Stage Monitors + Inline Edit Support */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* LIVE OUTPUT */}
        <section className="lg:col-span-6 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-bold uppercase tracking-wider text-red-400">
                {lang === 'ar' ? 'الشاشة المباشرة (LIVE)' : 'LIVE AUDIENCE'}
              </div>
              <div className="text-xs text-slate-300 truncate mt-0.5 tabular-nums">
                {state.activeTitle} · {state.currentSlideIndex + 1}/{state.slides.length}
              </div>
            </div>
            {currentSlide && (currentSlide.itemType === 'bible' || currentSlide.itemType === 'hymn' || currentSlide.itemType === 'custom' || currentSlide.itemType === 'audio') && (
              <button
                type="button"
                onClick={() => openEditor('live')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-[#101A38] border border-white/15 hover:border-[#D6B56D] text-slate-200 rounded-lg whitespace-nowrap shrink-0"
              >
                <Edit3 className="w-3.5 h-3.5 text-[#D6B56D]" />
                <span>{lang === 'ar' ? 'تعديل النص المباشر' : 'Edit Live Text'}</span>
              </button>
            )}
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
                  className={`px-2 py-1 text-[11px] rounded border whitespace-nowrap shrink-0 ${
                    idx === state.currentSlideIndex
                      ? 'bg-[#D6B56D]/20 border-[#D6B56D] text-amber-100 font-semibold'
                      : 'bg-[#101A38] border-[rgba(214,181,109,0.18)] text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {sl.label || `#${idx + 1}`}
                </button>
              ))}
            </div>
          )}
        </section>

        {/* PREVIEW (NEXT) */}
        <section className="lg:col-span-6 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                {lang === 'ar' ? 'شاشة التحضير (PREVIEW)' : 'PREVIEW (NEXT)'}
              </div>
              <div className="text-xs text-slate-300 truncate mt-0.5 tabular-nums">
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
                  {(previewSlide.itemType === 'bible' || previewSlide.itemType === 'hymn' || previewSlide.itemType === 'custom' || previewSlide.itemType === 'audio') && (
                    <button
                      type="button"
                      onClick={() => openEditor('preview')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs bg-[#101A38] border border-white/15 hover:border-emerald-400 text-slate-200 rounded-lg whitespace-nowrap"
                    >
                      <Edit3 className="w-3.5 h-3.5 text-emerald-400" />
                      <span>{lang === 'ar' ? 'تعديل' : 'Edit'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onClearPreview}
                    className="px-2.5 py-1.5 text-xs bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-slate-300 hover:text-white rounded-lg"
                  >
                    {lang === 'ar' ? 'إفراغ' : 'Clear'}
                  </button>
                  <button
                    type="button"
                    onClick={onSendPreviewLive}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-500 text-slate-950 hover:bg-emerald-400 rounded-lg whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'بث مباشر' : 'Go Live'}</span>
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
                className="p-1 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded text-slate-200 disabled:opacity-40 shrink-0"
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
                aria-label="Next preview"
                className="p-1 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded text-slate-200 disabled:opacity-40 shrink-0"
              >
                {lang === 'ar' ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Bottom Split: All-in-One Service Search & Builder (7 cols) | Live Service Order Queue (5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <section className="lg:col-span-7 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-100">
              {lang === 'ar'
                ? 'إضافة وتشغيل فوري للاجتماع (كتاب مقدس · ترانيم · وسائط)'
                : 'Quick Add & Switch (Bible · Hymns · PPTX · Media)'}
            </h2>
            <button
              type="button"
              onClick={() => setShowCustomForm((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-[#101A38] border border-[rgba(214,181,109,0.18)] hover:border-[#D6B56D] text-slate-200 rounded-lg"
            >
              <Plus className="w-3.5 h-3.5 text-[#D6B56D]" />
              <span>{lang === 'ar' ? 'إعلان سريع' : 'Quick Announcement'}</span>
            </button>
          </div>

          {showCustomForm && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!customBody.trim()) return;
                onAddPlaylistCue({
                  itemType: 'custom',
                  title: customTitle.trim() || (lang === 'ar' ? 'إعلان كنيسة' : 'Announcement'),
                  customSlide: {
                    title: customTitle.trim() || (lang === 'ar' ? 'إعلان كنيسة' : 'Announcement'),
                    body: customBody.trim(),
                  },
                });
                setCustomTitle('');
                setCustomBody('');
                setShowCustomForm(false);
              }}
              className="p-3 rounded-lg bg-[#101A38] border border-[#D6B56D]/30 space-y-2"
            >
              <input
                type="text"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder={lang === 'ar' ? 'عنوان الإعلان أو الفقرة...' : 'Cue title / Announcement header...'}
                className="w-full bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-1.5 text-xs text-slate-100"
              />
              <textarea
                rows={2}
                required
                value={customBody}
                onChange={(e) => setCustomBody(e.target.value)}
                placeholder={lang === 'ar' ? 'نص الشريحة...' : 'Slide text...'}
                className="w-full bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-1.5 text-xs text-slate-100"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCustomForm(false)}
                  className="px-3 py-1 text-xs text-slate-400 hover:text-white"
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
                  className="px-3 py-1 text-xs font-medium bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-slate-100 rounded-lg"
                >
                  {lang === 'ar' ? 'عرض مباشر' : 'Present Live'}
                </button>
                <button
                  type="submit"
                  className="px-3 py-1 text-xs font-semibold bg-[#D6B56D] text-slate-950 rounded-lg"
                >
                  {lang === 'ar' ? 'إضافة لترتيب الاجتماع' : 'Add to Service Order'}
                </button>
              </div>
            </form>
          )}

          <form onSubmit={runSearch} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  lang === 'ar'
                    ? 'ابحث عن آية (يوحنا 3:16)، ترنيمة، ملف PPTX، صورة، فيديو، أو صوت...'
                    : 'Search any verse (John 3:16), hymn, PPTX deck, image, video, or audio...'
                }
                className="w-full bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg ps-9 pe-3 py-2 text-xs text-slate-100 focus:border-[#D6B56D] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={searching}
              className="px-4 py-2 text-xs font-semibold bg-[#D6B56D] text-slate-950 rounded-lg hover:bg-amber-400 whitespace-nowrap"
            >
              {searching ? '...' : lang === 'ar' ? 'بحث' : 'Search'}
            </button>
          </form>

          <div className="max-h-[340px] overflow-y-auto space-y-2.5">
            {bibleResults.length === 0 && hymnResults.length === 0 && mediaResults.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">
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
                      className="p-2.5 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <BookOpen className="w-3.5 h-3.5 text-[#D6B56D] shrink-0" />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-medium text-[#D6B56D] tabular-nums">{refLabel}</div>
                          <p className="text-[11px] text-slate-300 line-clamp-1">{v.text}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onPreviewVerse(v)}
                          title={lang === 'ar' ? 'معاينة' : 'Preview'}
                          className="p-1.5 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded text-sky-300"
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
                          title={lang === 'ar' ? 'إضافة للقائمة' : 'Add to Service'}
                          className="p-1.5 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded text-[#D6B56D]"
                        >
                          <ListPlus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onPresentVerse(v)}
                          className="px-2.5 py-1 text-xs font-semibold bg-[#D6B56D] text-slate-950 rounded"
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
                    className="p-2.5 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <Music className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-slate-100 truncate">{h.title}</div>
                        <div className="text-[11px] text-slate-400">
                          {h.language.toUpperCase()} · {h.slides?.length || 0} {lang === 'ar' ? 'شرائح' : 'slides'}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onPreviewHymn(h)}
                        title={lang === 'ar' ? 'معاينة' : 'Preview'}
                        className="p-1.5 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded text-sky-300"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onAddPlaylistCue({
                            itemType: 'hymn',
                            title: h.title,
                            subtitle: h.category,
                            hymnId: h.id,
                          })
                        }
                        title={lang === 'ar' ? 'إضافة للقائمة' : 'Add to Service'}
                        className="p-1.5 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded text-[#D6B56D]"
                      >
                        <ListPlus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onPresentHymn(h)}
                        className="px-2.5 py-1 text-xs font-semibold bg-[#D6B56D] text-slate-950 rounded"
                      >
                        {lang === 'ar' ? 'عرض' : 'Live'}
                      </button>
                    </div>
                  </div>
                ))}

                {mediaResults.map((m) => (
                  <div
                    key={`qs-m-${m.id}`}
                    className="p-2.5 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      {mediaIcon(m.media_type)}
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-slate-100 truncate">{m.title}</div>
                        <div className="text-[11px] text-slate-400 uppercase">{m.media_type}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onPreviewMedia(m)}
                        title={lang === 'ar' ? 'معاينة' : 'Preview'}
                        className="p-1.5 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded text-sky-300"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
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
                          })
                        }
                        title={lang === 'ar' ? 'إضافة للقائمة' : 'Add to Service'}
                        className="p-1.5 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded text-[#D6B56D]"
                      >
                        <ListPlus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onPresentMedia(m)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold bg-[#D6B56D] text-slate-950 rounded"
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
      {editTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" role="dialog">
          <form
            onSubmit={saveEditor}
            className="w-full max-w-lg bg-[#141F3D] border border-white/15 rounded-xl p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-100">
                {editTarget === 'live'
                  ? lang === 'ar'
                    ? 'تعديل نص الشاشة المباشرة (LIVE)'
                    : 'Edit Live Slide Text'
                  : lang === 'ar'
                  ? 'تعديل نص المعاينة قبل العرض'
                  : 'Edit Preview Slide Text'}
              </h3>
              <button type="button" onClick={() => setEditTarget(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <input
                type="text"
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                placeholder={lang === 'ar' ? 'العنوان' : 'Title'}
                className="bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-slate-100"
              />
              <input
                type="text"
                value={draftSubtitle}
                onChange={(e) => setDraftSubtitle(e.target.value)}
                placeholder={lang === 'ar' ? 'العنوان الفرعي' : 'Subtitle'}
                className="bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-slate-100"
              />
            </div>

            <textarea
              rows={4}
              value={draftBody}
              onChange={(e) => setDraftBody(e.target.value)}
              placeholder={lang === 'ar' ? 'النص الرئيسي على البروجكتور...' : 'Primary slide text...'}
              className="w-full bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-sm text-slate-100"
            />

            <textarea
              rows={2}
              value={draftSecondary}
              onChange={(e) => setDraftSecondary(e.target.value)}
              placeholder={lang === 'ar' ? 'النص الثانوي / الترجمة (اختياري)' : 'Secondary / translation text (optional)'}
              className="w-full bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-xs text-slate-100"
            />

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="px-3.5 py-2 text-xs bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg text-slate-300"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#D6B56D] text-slate-950 rounded-lg"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'تطبيق التعديل' : 'Apply Changes'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
