import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Disc3,
  EyeOff,
  FileText,
  Film,
  Image as ImageIcon,
  Layers,
  Maximize2,
  Minimize2,
  Music,
  Pause,
  Play,
  Presentation,
  X,
} from 'lucide-react';
import { PptxSlideRenderer } from './PptxSlideRenderer';
import { PdfCanvasPage } from './PdfCanvasPage';
import { OfficialEmbedPlayer } from './OfficialEmbedPlayer';
import { formatDurationClock, sanitizeExternalHttpUrlForBrowser } from '../../shared/mediaUtils';
import { useMixerMediaElement } from '../../context/AudioMixerContext';
import type { MediaItem, UILanguage } from '../../shared/types';

interface ChurchPresentationModalProps {
  initialItem: MediaItem;
  initialSlideIndex?: number;
  allItems: MediaItem[];
  recentItems: MediaItem[];
  lang: UILanguage;
  onMarkOpened: (item: MediaItem) => void;
  onClose: () => void;
}

export const ChurchPresentationModal: React.FC<ChurchPresentationModalProps> = ({
  initialItem,
  initialSlideIndex = 0,
  allItems,
  recentItems,
  lang,
  onMarkOpened,
  onClose,
}) => {
  const [activeItem, setActiveItem] = useState<MediaItem>(initialItem);
  const [slideIndex, setSlideIndex] = useState<number>(initialSlideIndex);
  const [blackScreen, setBlackScreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [mediaPlaying, setMediaPlaying] = useState(true);
  const [mediaTime, setMediaTime] = useState(0);
  const [mediaDuration, setMediaDuration] = useState(0);
  const [fadeKey, setFadeKey] = useState(0);

  const [pdfPageCount, setPdfPageCount] = useState<number>(Math.max(1, initialItem.slide_count || 1));

  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const { attachNow: attachPresentationVideoToMixer } = useMixerMediaElement(
    'presentation',
    videoRef,
    `${activeItem.id}-${activeItem.media_type}-${fadeKey}`
  );
  const { attachNow: attachPresentationAudioToMixer } = useMixerMediaElement(
    'presentation',
    audioRef,
    `${activeItem.id}-${activeItem.media_type}-${fadeKey}`
  );
  const hideTimerRef = useRef<number | null>(null);

  const wakeControls = () => {
    setControlsVisible(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      if (!switcherOpen) setControlsVisible(false);
    }, 3200);
  };

  useEffect(() => {
    wakeControls();
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, [switcherOpen, activeItem.id]);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const switchToItem = (item: MediaItem, nextSlideIdx = 0) => {
    setActiveItem(item);
    setSlideIndex(nextSlideIdx);
    setPdfPageCount(Math.max(1, item.slide_count || 1));
    setMediaTime(0);
    setMediaDuration(0);
    setMediaPlaying(true);
    setFadeKey((k) => k + 1);
    setSwitcherOpen(false);
    onMarkOpened(item);
  };

  const slides = activeItem.pptx_deck?.slides || [];
  const currentSlide = slides[slideIndex] || null;

  const stepForward = () => {
    if (activeItem.media_type === 'presentation' && slideIndex < slides.length - 1) {
      setSlideIndex((i) => i + 1);
      setFadeKey((k) => k + 1);
      return;
    }
    if (activeItem.media_type === 'pdf' && slideIndex < pdfPageCount - 1) {
      setSlideIndex((i) => i + 1);
      setFadeKey((k) => k + 1);
      return;
    }
    const idx = allItems.findIndex((i) => i.id === activeItem.id);
    if (idx >= 0 && idx < allItems.length - 1) {
      switchToItem(allItems[idx + 1], 0);
    }
  };

  const stepBackward = () => {
    if ((activeItem.media_type === 'presentation' || activeItem.media_type === 'pdf') && slideIndex > 0) {
      setSlideIndex((i) => i - 1);
      setFadeKey((k) => k + 1);
      return;
    }
    const idx = allItems.findIndex((i) => i.id === activeItem.id);
    if (idx > 0) {
      switchToItem(allItems[idx - 1], 0);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      wakeControls();
      const key = e.key.toLowerCase();
      if (e.key === 'Escape') {
        if (switcherOpen) {
          setSwitcherOpen(false);
        } else if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        } else {
          onClose();
        }
      } else if (key === 'b') {
        e.preventDefault();
        setBlackScreen((v) => !v);
      } else if (key === 'm') {
        e.preventDefault();
        setSwitcherOpen((v) => !v);
      } else if (key === 'f') {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepForward();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepBackward();
      } else if (e.key === ' ') {
        e.preventDefault();
        if (activeItem.media_type === 'video' && videoRef.current) {
          if (videoRef.current.paused) videoRef.current.play().catch(() => {});
          else videoRef.current.pause();
        } else if (activeItem.media_type === 'audio' && audioRef.current) {
          if (audioRef.current.paused) audioRef.current.play().catch(() => {});
          else audioRef.current.pause();
        } else {
          stepForward();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeItem.id, activeItem.media_type, slideIndex, slides.length, switcherOpen, allItems]);

  const toggleFullscreen = () => {
    const el = stageRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  const renderIcon = (type: MediaItem['media_type']) => {
    if (type === 'presentation') return <Presentation className="w-4 h-4 text-[var(--accent-ink)]" />;
    if (type === 'pdf') return <FileText className="w-4 h-4 text-[var(--semantic-danger)]" />;
    if (type === 'document') return <FileText className="w-4 h-4 text-indigo-300" />;
    if (type === 'image') return <ImageIcon className="w-4 h-4 text-[#65D5CB]" />;
    if (type === 'video') return <Film className="w-4 h-4 text-[#20B8B0]" />;
    return <Music className="w-4 h-4 text-[#F2A65A]" />;
  };

  return (
    <div
      ref={stageRef}
      onMouseMove={wakeControls}
      onTouchStart={wakeControls}
      className="fixed inset-0 z-[60] bg-black text-white select-none overflow-hidden flex items-center justify-center"
      role="dialog"
      aria-label={lang === 'ar' ? 'وضع عرض الكنيسة' : 'Church Presentation Mode'}
    >
      {/* Active Stage with smooth fade */}
      <div
        key={`${activeItem.id}-${fadeKey}`}
        className="w-full h-full flex items-center justify-center transition-opacity duration-300"
      >
        {activeItem.storage_status === 'external_embed' && (
          <OfficialEmbedPlayer
            key={`cm-embed-${activeItem.id}-${sanitizeExternalHttpUrlForBrowser(activeItem.embed_url) || ''}`}
            mediaId={activeItem.id}
            title={activeItem.title}
            provider={activeItem.provider}
            providerContentId={activeItem.provider_content_id}
            playbackStrategy={activeItem.playback_strategy}
            compatibilityStatus={activeItem.compatibility_status}
            embedUrl={sanitizeExternalHttpUrlForBrowser(activeItem.embed_url)}
            sourceUrl={activeItem.original_url || sanitizeExternalHttpUrlForBrowser(activeItem.source_url)}
            thumbnailUrl={activeItem.external_thumbnail_url || activeItem.thumbnail_url}
            lang={lang}
            persistStatus
            onBackToLibrary={onClose}
          />
        )}

        {activeItem.storage_status !== 'external_embed' && activeItem.media_type === 'presentation' && currentSlide && (
          <div className="w-full h-full flex items-center justify-center p-2 md:p-6">
            <div className="w-full max-w-[1600px] max-h-full flex items-center justify-center">
              <PptxSlideRenderer
                slide={currentSlide}
                widthPt={activeItem.pptx_deck?.widthPt}
                heightPt={activeItem.pptx_deck?.heightPt}
                className="max-h-[94vh] shadow-2xl"
              />
            </div>
          </div>
        )}

        {activeItem.storage_status !== 'external_embed' && activeItem.media_type === 'presentation' && !currentSlide && (
          <div className="text-center space-y-2 text-slate-300">
            <Presentation className="w-12 h-12 text-[var(--accent-ink)] mx-auto" />
            <div className="text-lg font-semibold">{activeItem.title}</div>
          </div>
        )}

        {activeItem.storage_status !== 'external_embed' && activeItem.media_type === 'pdf' && (
          <div className="w-full h-full flex items-center justify-center p-2 md:p-6">
            <div className="w-full h-full max-w-[1600px]">
              <PdfCanvasPage
                pdfUrl={activeItem.stream_url}
                pageNumber={slideIndex + 1}
                title={activeItem.title}
                onNumPages={(n) => setPdfPageCount(Math.max(1, n))}
              />
            </div>
          </div>
        )}

        {activeItem.storage_status !== 'external_embed' && activeItem.media_type === 'document' && (
          <div className="w-full h-full flex items-center justify-center p-6 md:p-12 overflow-y-auto">
            <div className="max-w-4xl w-full rounded-2xl border border-white/15 bg-[#101624] p-8 md:p-12 space-y-5 shadow-2xl">
              <div className="flex items-center gap-3 text-[var(--accent-ink)]">
                <FileText className="w-6 h-6 shrink-0" />
                <h2 className="text-2xl md:text-3xl font-bold text-white">{activeItem.title}</h2>
              </div>
              <div dir="auto" className="whitespace-pre-line text-base md:text-xl leading-relaxed text-slate-100 max-h-[65vh] overflow-y-auto">
                {activeItem.source_metadata?.docxPreviewText ||
                  activeItem.description ||
                  (lang === 'ar' ? 'لا يوجد نص معاينة متاح لهذا المستند.' : 'No text preview is available for this document.')}
              </div>
            </div>
          </div>
        )}

        {activeItem.storage_status !== 'external_embed' && activeItem.media_type === 'image' && (
          <img
            src={activeItem.stream_url}
            alt={activeItem.title}
            referrerPolicy="no-referrer"
            className="w-full h-full object-contain"
          />
        )}

        {activeItem.storage_status !== 'external_embed' && activeItem.media_type === 'video' && (
          <video
            ref={videoRef}
            src={activeItem.playable_url}
            autoPlay
            playsInline
            onLoadedMetadata={(e) => setMediaDuration(e.currentTarget.duration || 0)}
            onTimeUpdate={(e) => setMediaTime(e.currentTarget.currentTime)}
            onPlay={() => {
              attachPresentationVideoToMixer();
              setMediaPlaying(true);
            }}
            onPause={() => setMediaPlaying(false)}
            className="w-full h-full object-contain"
          >
            {activeItem.subtitle_url && (
              <track kind="subtitles" src={activeItem.subtitle_url} label="Subtitles" default />
            )}
          </video>
        )}

        {activeItem.storage_status !== 'external_embed' && activeItem.media_type === 'audio' && (
          <div className="w-full h-full bg-[#0B0D10] flex flex-col items-center justify-center p-8 text-center space-y-6">
            <audio
              ref={audioRef}
              src={activeItem.stream_url}
              autoPlay
              onLoadedMetadata={(e) => setMediaDuration(e.currentTarget.duration || 0)}
              onTimeUpdate={(e) => setMediaTime(e.currentTarget.currentTime)}
              onPlay={() => {
                attachPresentationAudioToMixer();
                setMediaPlaying(true);
              }}
              onPause={() => setMediaPlaying(false)}
            />
            <div className="w-48 h-48 rounded-2xl overflow-hidden bg-[#14171C] border border-white/15 flex items-center justify-center shadow-2xl">
              {activeItem.cover_url ? (
                <img src={activeItem.cover_url} alt="" className="w-full h-full object-cover" />
              ) : (
                <Disc3
                  className={`w-20 h-20 text-[var(--accent-ink)] ${mediaPlaying ? 'animate-spin' : ''}`}
                  style={{ animationDuration: '7s' }}
                />
              )}
            </div>
            <div className="space-y-2 max-w-2xl">
              <h2 className="text-3xl font-bold text-white">{activeItem.title}</h2>
              {activeItem.artist && <p className="text-lg text-slate-300">{activeItem.artist}</p>}
              <div className="text-sm font-mono-tabular text-slate-400">
                {formatDurationClock(mediaTime)} / {formatDurationClock(mediaDuration || activeItem.duration_ms / 1000)}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Black Screen Veil */}
      <div
        className={`fixed inset-0 bg-black transition-opacity duration-300 pointer-events-none ${
          blackScreen ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Minimal Auto-Hiding Control Overlay */}
      <div
        className={`fixed inset-x-0 top-0 p-4 flex items-center justify-between gap-3 bg-gradient-to-b from-black/80 to-transparent transition-opacity duration-300 ${
          controlsVisible || switcherOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="min-w-0">
          <div className="text-sm font-semibold text-white truncate">{activeItem.title}</div>
          <div className="text-xs text-slate-300 tabular-nums">
            {activeItem.media_type === 'presentation' && slides.length > 0
              ? `${lang === 'ar' ? 'شريحة' : 'Slide'} ${slideIndex + 1} / ${slides.length}`
              : activeItem.media_type === 'pdf'
              ? `${lang === 'ar' ? 'صفحة' : 'Page'} ${slideIndex + 1} / ${pdfPageCount}`
              : activeItem.media_type.toUpperCase()}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setBlackScreen((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
              blackScreen
                ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] border-[var(--accent-primary)]'
                : 'bg-black/70 border-white/20 text-white hover:border-white/40'
            }`}
          >
            <EyeOff className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'شاشة سوداء (B)' : 'Black Screen (B)'}</span>
          </button>

          <button
            type="button"
            onClick={() => setSwitcherOpen((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
              switcherOpen
                ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] border-[var(--accent-primary)]'
                : 'bg-black/70 border-white/20 text-white hover:border-white/40'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'تبديل الوسائط (M)' : 'Switch Media (M)'}</span>
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label="Toggle Fullscreen"
            className="p-2 rounded-lg bg-black/70 border border-white/20 text-white hover:border-white/40"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Exit Church Presentation Mode"
            className="p-2 rounded-lg bg-black/70 border border-white/20 text-white hover:border-red-400"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Bottom Playback / Slide Bar (Auto-Hiding) */}
      <div
        className={`fixed inset-x-0 bottom-0 p-4 flex items-center justify-center gap-3 bg-gradient-to-t from-black/80 to-transparent transition-opacity duration-300 ${
          controlsVisible || switcherOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <button
          type="button"
          onClick={stepBackward}
          aria-label="Previous"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-black/75 border border-white/20 text-xs font-medium hover:border-white/40"
        >
          <ChevronRight className="w-4 h-4" />
          <span>{lang === 'ar' ? 'السابق' : 'Previous'}</span>
        </button>

        {activeItem.storage_status !== 'external_embed' && (activeItem.media_type === 'video' || activeItem.media_type === 'audio') && (
          <button
            type="button"
            onClick={() => {
              const mediaEl = activeItem.media_type === 'video' ? videoRef.current : audioRef.current;
              if (!mediaEl) return;
              if (mediaEl.paused) mediaEl.play().catch(() => {});
              else mediaEl.pause();
            }}
            className="studio-btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold"
          >
            {mediaPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            <span>{mediaPlaying ? (lang === 'ar' ? 'إيقاف' : 'Pause') : lang === 'ar' ? 'تشغيل' : 'Play'}</span>
          </button>
        )}

        <button
          type="button"
          onClick={stepForward}
          aria-label="Next"
          className="studio-btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold"
        >
          <span>{lang === 'ar' ? 'التالي' : 'Next'}</span>
          <ChevronLeft className="w-4 h-4" />
        </button>
      </div>

      {/* Media & Recent Switcher Drawer */}
      {switcherOpen && (
        <aside className="fixed top-16 end-4 bottom-20 w-80 max-w-[90vw] bg-[#14171C]/95 border border-white/15 rounded-xl p-4 overflow-y-auto space-y-4 shadow-2xl">
          {recentItems.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-white">
                {lang === 'ar' ? 'الوسائط المفتوحة حديثاً' : 'Recent Media'}
              </div>
              <div className="space-y-1.5">
                {recentItems.slice(0, 6).map((item) => (
                  <button
                    key={`rec-${item.id}`}
                    type="button"
                    onClick={() => switchToItem(item, 0)}
                    className={`w-full flex items-center gap-2.5 p-2 rounded-lg border text-start text-xs ${
                      item.id === activeItem.id
                        ? 'bg-[var(--accent-primary)]/20 border-[var(--accent-primary)]'
                        : 'bg-[#1D2128] border-white/10 hover:border-white/25'
                    }`}
                  >
                    {renderIcon(item.media_type)}
                    <span className="truncate flex-1">{item.title}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-300">
              {lang === 'ar' ? 'جميع ملفات مركز الوسائط' : 'All Media Files'}
            </div>
            <div className="space-y-1.5">
              {allItems.map((item) => (
                <button
                  key={`all-${item.id}`}
                  type="button"
                  onClick={() => switchToItem(item, 0)}
                  className={`w-full flex items-center gap-2.5 p-2 rounded-lg border text-start text-xs ${
                    item.id === activeItem.id
                      ? 'bg-[var(--accent-primary)]/20 border-[var(--accent-primary)]'
                      : 'bg-[#1D2128] border-white/10 hover:border-white/25'
                  }`}
                >
                  {renderIcon(item.media_type)}
                  <span className="truncate flex-1">{item.title}</span>
                </button>
              ))}
            </div>
          </div>
        </aside>
      )}
    </div>
  );
};
