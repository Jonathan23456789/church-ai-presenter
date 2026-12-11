import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Maximize2,
  Minimize2,
  MonitorPlay,
  Presentation,
  X,
  ZoomIn,
  ZoomOut,
  AlertTriangle,
  Clock,
  LayoutPanelLeft,
} from 'lucide-react';
import { PptxSlideRenderer } from './PptxSlideRenderer';
import { formatDurationClock } from '../../shared/mediaUtils';
import type { MediaItem, UILanguage } from '../../shared/types';

interface PowerPointViewerProps {
  item: MediaItem;
  lang: UILanguage;
  onClose: () => void;
  onProjectToScreen: (item: MediaItem, slideIndex: number) => void;
  onOpenChurchMode: (item: MediaItem, slideIndex: number) => void;
}

export const PowerPointViewer: React.FC<PowerPointViewerProps> = ({
  item,
  lang,
  onClose,
  onProjectToScreen,
  onOpenChurchMode,
}) => {
  const deck = item.pptx_deck;
  const slides = deck?.slides || [];
  const [currentIndex, setCurrentIndex] = useState(0);
  const [zoomPct, setZoomPct] = useState(100);
  const [presenterMode, setPresenterMode] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const stageContainerRef = useRef<HTMLDivElement | null>(null);

  const currentSlide = slides[currentIndex];
  const nextSlide = slides[currentIndex + 1];

  useEffect(() => {
    const timer = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') {
        e.preventDefault();
        setCurrentIndex((idx) => Math.min(slides.length - 1, idx + 1));
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        setCurrentIndex((idx) => Math.max(0, idx - 1));
      } else if (e.key === 'Home') {
        e.preventDefault();
        setCurrentIndex(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setCurrentIndex(Math.max(0, slides.length - 1));
      } else if (e.key === 'Escape' && !document.fullscreenElement) {
        onClose();
      } else if (e.key.toLowerCase() === 'f') {
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [slides.length, onClose]);

  const toggleFullscreen = () => {
    const el = stageContainerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  const progressPct = slides.length > 0 ? Math.round(((currentIndex + 1) / slides.length) * 100) : 0;

  return (
    <div
      ref={stageContainerRef}
      className="fixed inset-0 z-50 bg-[#070A10] text-slate-100 flex flex-col overflow-hidden"
      role="dialog"
      aria-label={item.title}
    >
      {/* Top Toolbar */}
      <header className="px-4 py-3 border-b border-[rgba(214,181,109,0.18)] bg-[#141F3D] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <Presentation className="w-5 h-5 text-[#D6B56D] shrink-0" />
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-100 truncate">{item.title}</h3>
            <p className="text-[11px] text-slate-400 tabular-nums">
              {deck?.format?.toUpperCase() || 'PPTX'} · {lang === 'ar' ? 'شريحة' : 'Slide'} {currentIndex + 1} /{' '}
              {slides.length} · {progressPct}%
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Zoom Controls */}
          <div className="inline-flex items-center gap-1 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-2 py-1">
            <button
              type="button"
              onClick={() => setZoomPct((z) => Math.max(50, z - 15))}
              aria-label="Zoom out"
              className="p-1 text-slate-300 hover:text-white"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="text-xs font-mono-tabular w-11 text-center">{zoomPct}%</span>
            <button
              type="button"
              onClick={() => setZoomPct((z) => Math.min(200, z + 15))}
              aria-label="Zoom in"
              className="p-1 text-slate-300 hover:text-white"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setPresenterMode((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
              presenterMode
                ? 'bg-[#D6B56D]/15 border-[#D6B56D] text-[#D6B56D]'
                : 'bg-[#141F3D] border-[rgba(214,181,109,0.18)] text-slate-200 hover:border-white/25'
            }`}
          >
            <LayoutPanelLeft className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'وضع المحاضر' : 'Presenter Mode'}</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenChurchMode(item, currentIndex)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#141F3D] border border-[rgba(214,181,109,0.18)] hover:border-[#D6B56D]/60 text-slate-200 rounded-lg whitespace-nowrap"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'وضع عرض الكنيسة' : 'Church Mode'}</span>
          </button>

          <button
            type="button"
            onClick={() => onProjectToScreen(item, currentIndex)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#D6B56D] text-slate-950 hover:bg-amber-400 rounded-lg whitespace-nowrap"
          >
            <MonitorPlay className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'عرض على البروجكتور' : 'Project to Screen'}</span>
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
            className="p-2 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-lg text-slate-300 hover:text-white"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          <a
            href={item.download_url}
            aria-label={lang === 'ar' ? 'تنزيل الملف الأصلي' : 'Download Original'}
            className="p-2 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-lg text-slate-300 hover:text-white"
          >
            <Download className="w-4 h-4" />
          </a>

          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'ar' ? 'إغلاق العارض' : 'Close Viewer'}
            className="p-2 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-lg text-slate-300 hover:text-red-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Progress Strip */}
      <div className="w-full h-1 bg-slate-900 shrink-0">
        <div
          className="h-full bg-[#D6B56D] transition-all duration-200"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Unsupported / Format Warning Banner if applicable */}
      {deck?.warnings && deck.warnings.length > 0 && (
        <div className="px-4 py-2 bg-amber-500/10 border-b border-amber-500/25 text-xs text-amber-200 flex items-center gap-2 shrink-0">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span className="truncate">{deck.warnings.join(' · ')}</span>
        </div>
      )}

      {/* Main Content Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Slide Thumbnails Rail */}
        <aside className="hidden md:flex w-52 shrink-0 flex-col border-e border-[rgba(214,181,109,0.18)] bg-[#101A38] overflow-y-auto p-3 space-y-2.5">
          {slides.map((s, idx) => {
            const active = idx === currentIndex;
            return (
              <button
                key={s.slideNumber}
                type="button"
                onClick={() => setCurrentIndex(idx)}
                className={`text-start rounded-lg border p-1.5 transition-all ${
                  active
                    ? 'border-[#D6B56D] bg-[#D6B56D]/10'
                    : 'border-[rgba(214,181,109,0.18)] bg-[#141F3D] hover:border-white/25'
                }`}
              >
                <div className="rounded overflow-hidden border border-[rgba(214,181,109,0.18)] pointer-events-none">
                  <PptxSlideRenderer slide={s} widthPt={deck?.widthPt} heightPt={deck?.heightPt} />
                </div>
                <div className="flex items-center justify-between text-[11px] mt-1.5 px-0.5">
                  <span className="font-mono-tabular text-slate-400">#{s.slideNumber}</span>
                  <span className="truncate text-slate-300 max-w-[120px]">{s.title}</span>
                </div>
              </button>
            );
          })}
        </aside>

        {/* Active Slide Stage (or Presenter Split Mode) */}
        <div className="flex-1 flex flex-col min-w-0 bg-[#070A10] overflow-auto">
          {!currentSlide ? (
            <div className="flex-1 flex items-center justify-center text-sm text-slate-400">
              {lang === 'ar' ? 'لا توجد شرائح للعرض.' : 'No slides found in this presentation.'}
            </div>
          ) : presenterMode ? (
            <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-5 p-5 items-start">
              <div className="lg:col-span-7 space-y-3">
                <div className="text-xs text-slate-400 flex items-center justify-between">
                  <span>{lang === 'ar' ? 'الشريحة الحالية' : 'Current Slide'}</span>
                  <span className="inline-flex items-center gap-1.5 font-mono-tabular text-[#D6B56D]">
                    <Clock className="w-3.5 h-3.5" />
                    {formatDurationClock(elapsedSec)}
                  </span>
                </div>
                <div className="rounded-xl overflow-hidden border border-white/15 shadow-2xl">
                  <PptxSlideRenderer
                    slide={currentSlide}
                    widthPt={deck?.widthPt}
                    heightPt={deck?.heightPt}
                  />
                </div>
              </div>

              <div className="lg:col-span-5 space-y-4">
                <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-4 space-y-2">
                  <div className="text-xs font-medium text-slate-400">
                    {lang === 'ar' ? 'الشريحة التالية' : 'Next Slide'}
                  </div>
                  {nextSlide ? (
                    <div className="rounded-lg overflow-hidden border border-[rgba(214,181,109,0.18)]">
                      <PptxSlideRenderer
                        slide={nextSlide}
                        widthPt={deck?.widthPt}
                        heightPt={deck?.heightPt}
                      />
                    </div>
                  ) : (
                    <div className="py-10 text-center text-xs text-slate-500 bg-[#101A38] rounded-lg">
                      {lang === 'ar' ? 'نهاية العرض التقديمي' : 'End of Presentation'}
                    </div>
                  )}
                </div>

                <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-4 space-y-2">
                  <div className="text-xs font-semibold text-[#D6B56D]">
                    {lang === 'ar' ? 'ملاحظات المحاضر' : 'Speaker Notes'}
                  </div>
                  <p className="text-sm text-slate-200 whitespace-pre-line leading-relaxed min-h-[120px]">
                    {currentSlide.notesText ||
                      (lang === 'ar'
                        ? 'لا توجد ملاحظات مسجلة لهذه الشريحة.'
                        : 'No speaker notes recorded for this slide.')}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center p-4 md:p-8 overflow-auto">
              <div
                key={currentSlide.slideNumber}
                className="transition-all duration-300 rounded-xl overflow-hidden border border-white/15 shadow-2xl"
                style={{
                  width: `${Math.min(100, zoomPct)}%`,
                  maxWidth: zoomPct > 100 ? `${zoomPct * 9.6}px` : '1040px',
                  transform: zoomPct > 100 ? `scale(${zoomPct / 100})` : undefined,
                  transformOrigin: 'center center',
                }}
              >
                <PptxSlideRenderer
                  slide={currentSlide}
                  widthPt={deck?.widthPt}
                  heightPt={deck?.heightPt}
                />
              </div>
            </div>
          )}

          {/* Bottom Navigation Bar */}
          <footer className="px-5 py-3 border-t border-[rgba(214,181,109,0.18)] bg-[#141F3D] flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={currentIndex <= 0}
                onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-lg text-slate-200 disabled:opacity-40"
              >
                <ChevronRight className="w-4 h-4" />
                <span>{lang === 'ar' ? 'السابق' : 'Previous'}</span>
              </button>
              <button
                type="button"
                disabled={currentIndex >= slides.length - 1}
                onClick={() => setCurrentIndex((i) => Math.min(slides.length - 1, i + 1))}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#D6B56D] text-slate-950 rounded-lg disabled:opacity-40"
              >
                <span>{lang === 'ar' ? 'التالي' : 'Next'}</span>
                <ChevronLeft className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span>{lang === 'ar' ? 'انتقال سريع:' : 'Jump:'}</span>
              <select
                aria-label="Select slide"
                value={currentIndex}
                onChange={(e) => setCurrentIndex(Number(e.target.value))}
                className="bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-2.5 py-1.5 text-xs text-slate-200"
              >
                {slides.map((s, idx) => (
                  <option key={s.slideNumber} value={idx}>
                    #{s.slideNumber} — {s.title.slice(0, 40)}
                  </option>
                ))}
              </select>
            </div>
          </footer>
        </div>
      </div>
    </div>
  );
};
