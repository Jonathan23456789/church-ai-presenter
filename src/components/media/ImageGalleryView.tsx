import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Columns,
  Download,
  Eye,
  Info,
  LayoutGrid,
  ListPlus,
  Maximize2,
  MonitorPlay,
  Pause,
  Play,
  RotateCcw,
  Star,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { formatBytes } from '../../shared/mediaUtils';
import type { MediaItem, UILanguage } from '../../shared/types';

interface ImageGalleryViewProps {
  items: MediaItem[];
  lang: UILanguage;
  selectedIds: Set<number>;
  onToggleSelect: (id: number) => void;
  onToggleFavorite: (item: MediaItem) => void;
  onProjectImage: (item: MediaItem) => void;
  onPreviewImage?: (item: MediaItem) => void;
  onAddPlaylistCue?: (item: MediaItem) => void;
  onOpenChurchMode: (item: MediaItem) => void;
  onMarkOpened: (item: MediaItem) => void;
}

export const ImageGalleryView: React.FC<ImageGalleryViewProps> = ({
  items,
  lang,
  selectedIds,
  onToggleSelect,
  onToggleFavorite,
  onProjectImage,
  onPreviewImage,
  onAddPlaylistCue,
  onOpenChurchMode,
  onMarkOpened,
}) => {
  const [layoutMode, setLayoutMode] = useState<'grid' | 'masonry'>('grid');
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [zoomScale, setZoomScale] = useState(1);
  const [slideshowPlaying, setSlideshowPlaying] = useState(false);
  const [slideshowSec, setSlideshowSec] = useState(4);
  const [showMeta, setShowMeta] = useState(true);
  const lightboxRef = useRef<HTMLDivElement | null>(null);

  const activeImage = lightboxIndex !== null ? items[lightboxIndex] || null : null;

  const openLightbox = (idx: number) => {
    setLightboxIndex(idx);
    setZoomScale(1);
    setSlideshowPlaying(false);
    if (items[idx]) onMarkOpened(items[idx]);
  };

  useEffect(() => {
    if (lightboxIndex === null || !slideshowPlaying || items.length <= 1) return;
    const id = window.setInterval(() => {
      setLightboxIndex((curr) => (curr === null ? null : (curr + 1) % items.length));
    }, slideshowSec * 1000);
    return () => clearInterval(id);
  }, [lightboxIndex, slideshowPlaying, slideshowSec, items.length]);

  useEffect(() => {
    if (lightboxIndex === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.fullscreenElement) {
        setLightboxIndex(null);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setZoomScale(1);
        setLightboxIndex((i) => (i === null ? null : (i + 1) % items.length));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setZoomScale(1);
        setLightboxIndex((i) => (i === null ? null : (i - 1 + items.length) % items.length));
      } else if (e.key === '+' || e.key === '=') {
        setZoomScale((z) => Math.min(4, +(z + 0.25).toFixed(2)));
      } else if (e.key === '-') {
        setZoomScale((z) => Math.max(0.25, +(z - 0.25).toFixed(2)));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxIndex, items.length]);

  if (items.length === 0) {
    return (
      <div className="studio-surface rounded-xl p-10 text-center space-y-2">
        <p className="text-sm font-medium text-[var(--text-primary)]">
          {lang === 'ar' ? 'لا توجد صور مطابقة حالياً.' : 'No images match your current filters.'}
        </p>
        <p className="text-xs text-[var(--text-muted)]">
          {lang === 'ar'
            ? 'ارفع صور JPG أو PNG أو WEBP أو GIF أو SVG لعرضها بجودة عالية هنا.'
            : 'Upload JPG, JPEG, PNG, WEBP, GIF, or SVG images to view and project them in full quality.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Gallery Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-[var(--text-secondary)] tabular-nums">
          {items.length} {lang === 'ar' ? 'صورة عالية الجودة' : 'high-resolution images'}
        </div>
        <div className="flex items-center gap-1 p-1 studio-surface rounded-lg">
          <button
            type="button"
            onClick={() => setLayoutMode('grid')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
              layoutMode === 'grid'
                ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] font-semibold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'شبكة' : 'Grid'}</span>
          </button>
          <button
            type="button"
            onClick={() => setLayoutMode('masonry')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
              layoutMode === 'masonry'
                ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] font-semibold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Columns className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'متدرج (Masonry)' : 'Masonry'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              openLightbox(0);
              setSlideshowPlaying(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--accent-primary)] hover:bg-[var(--bg-surface-subtle)] rounded-md transition-colors"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'عرض شرائح' : 'Slideshow'}</span>
          </button>
        </div>
      </div>

      {/* Grid or Masonry View */}
      <div
        className={
          layoutMode === 'grid'
            ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4'
            : 'columns-1 sm:columns-2 lg:columns-3 xl:columns-4 gap-4 space-y-4'
        }
      >
        {items.map((img, idx) => {
          const isChecked = selectedIds.has(img.id);
          return (
            <div
              key={img.id}
              className={`group studio-surface rounded-xl overflow-hidden transition-colors break-inside-avoid ${
                isChecked ? 'border-[var(--accent-primary)] ring-1 ring-[var(--accent-primary)]/35' : 'hover:border-[var(--border-strong)]'
              }`}
            >
              <div className="relative bg-[#0B0D10] overflow-hidden border-b border-[var(--border-hairline)]">
                <button
                  type="button"
                  onClick={() => openLightbox(idx)}
                  aria-label={`View image ${img.title}`}
                  className="block w-full text-start focus:outline-none"
                >
                  <img
                    src={img.stream_url}
                    alt={img.title}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className={`w-full ${
                      layoutMode === 'grid' ? 'aspect-[4/3] object-cover' : 'h-auto object-contain'
                    } transition-transform duration-300 group-hover:scale-[1.02]`}
                  />
                </button>

                <label className="absolute top-2.5 start-2.5 bg-black/75 rounded-md p-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => onToggleSelect(img.id)}
                    aria-label={`Select ${img.title}`}
                    className="w-4 h-4 accent-[var(--accent-primary)] block"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => onToggleFavorite(img)}
                  aria-label={`Favorite ${img.title}`}
                  className={`absolute top-2.5 end-2.5 p-1.5 rounded-lg bg-black/75 ${
                    img.is_favorite ? 'text-amber-300' : 'text-slate-200 hover:text-white'
                  }`}
                >
                  <Star className="w-4 h-4" fill={img.is_favorite ? 'currentColor' : 'none'} />
                </button>
              </div>

              <div className="p-3.5 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[var(--text-primary)] truncate">{img.title}</div>
                    <div className="text-[11px] text-[var(--text-secondary)] tabular-nums mt-0.5 truncate">
                      {img.file_ext.replace('.', '').toUpperCase()} · {formatBytes(img.file_size)}
                      {img.width > 0 && img.height > 0 ? ` · ${img.width}×${img.height}` : ''}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => openLightbox(idx)}
                    className="studio-btn-secondary flex-1 px-2.5 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0"
                  >
                    {lang === 'ar' ? 'فتح' : 'Open'}
                  </button>
                  {onPreviewImage && (
                    <button
                      type="button"
                      onClick={() => onPreviewImage(img)}
                      title={lang === 'ar' ? 'تجهيز في المعاينة' : 'Stage in Preview'}
                      aria-label={`Preview ${img.title}`}
                      className="studio-btn-secondary p-1.5 text-[var(--accent-secondary)] rounded-lg shrink-0"
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {onAddPlaylistCue && (
                    <button
                      type="button"
                      onClick={() => onAddPlaylistCue(img)}
                      title={lang === 'ar' ? 'إضافة لقائمة الاجتماع' : 'Add to Playlist'}
                      aria-label={`Queue ${img.title}`}
                      className="studio-btn-secondary p-1.5 text-[var(--accent-primary)] rounded-lg shrink-0"
                    >
                      <ListPlus className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onProjectImage(img)}
                    className="studio-btn-primary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0"
                  >
                    <MonitorPlay className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'عرض' : 'Project'}</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Full-Screen Lightbox Image Viewer (High-contrast studio stage) */}
      {activeImage && lightboxIndex !== null && (
        <div
          ref={lightboxRef}
          className="fixed inset-0 z-50 bg-black/95 text-slate-100 flex flex-col overflow-hidden"
          role="dialog"
          aria-label={activeImage.title}
        >
          {/* Top Bar */}
          <header className="px-4 py-3 border-b border-white/10 bg-[#14171C]/95 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-100 truncate">{activeImage.title}</div>
              <div className="text-[11px] text-slate-400 tabular-nums">
                {lightboxIndex + 1} / {items.length} · {formatBytes(activeImage.file_size)}
                {activeImage.width > 0 ? ` · ${activeImage.width}×${activeImage.height}px` : ''}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Zoom */}
              <div className="inline-flex items-center gap-1 bg-[#1D2128] border border-white/10 rounded-lg px-2 py-1">
                <button
                  type="button"
                  onClick={() => setZoomScale((z) => Math.max(0.25, +(z - 0.25).toFixed(2)))}
                  aria-label="Zoom out"
                  className="p-1 text-slate-300 hover:text-white"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <span className="text-xs font-mono-tabular w-12 text-center">
                  {Math.round(zoomScale * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoomScale((z) => Math.min(4, +(z + 0.25).toFixed(2)))}
                  aria-label="Zoom in"
                  className="p-1 text-slate-300 hover:text-white"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoomScale(1)}
                  aria-label="Reset zoom"
                  className="p-1 text-slate-400 hover:text-white"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Slideshow Controls */}
              <button
                type="button"
                onClick={() => setSlideshowPlaying((p) => !p)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap ${
                  slideshowPlaying
                    ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] border-[var(--accent-primary)]'
                    : 'bg-[#1D2128] border-white/15 text-slate-200'
                }`}
              >
                {slideshowPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{slideshowPlaying ? (lang === 'ar' ? 'إيقاف العرض' : 'Pause') : lang === 'ar' ? 'عرض تلقائي' : 'Slideshow'}</span>
              </button>
              <select
                value={slideshowSec}
                onChange={(e) => setSlideshowSec(Number(e.target.value))}
                aria-label="Slideshow speed"
                className="bg-[#1D2128] border border-white/15 rounded-lg px-2 py-1.5 text-xs text-slate-200"
              >
                <option value={3}>3s</option>
                <option value={4}>4s</option>
                <option value={6}>6s</option>
                <option value={10}>10s</option>
              </select>

              <button
                type="button"
                onClick={() => setShowMeta((v) => !v)}
                aria-label="Image metadata"
                className={`p-2 rounded-lg border ${
                  showMeta ? 'bg-white/10 border-white/30 text-white' : 'bg-[#1D2128] border-white/15 text-slate-300'
                }`}
              >
                <Info className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => onOpenChurchMode(activeImage)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1D2128] border border-white/15 text-slate-200 hover:border-white/30 rounded-lg whitespace-nowrap"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'وضع الكنيسة' : 'Church Mode'}</span>
              </button>

              <button
                type="button"
                onClick={() => onProjectImage(activeImage)}
                className="studio-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap"
              >
                <MonitorPlay className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'عرض على الشاشة' : 'Project'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (!document.fullscreenElement) {
                    lightboxRef.current?.requestFullscreen().catch(() => {});
                  } else {
                    document.exitFullscreen().catch(() => {});
                  }
                }}
                aria-label="Toggle Fullscreen"
                className="p-2 bg-[#1D2128] border border-white/15 rounded-lg text-slate-300 hover:text-white"
              >
                <Maximize2 className="w-4 h-4" />
              </button>

              <a
                href={activeImage.download_url}
                aria-label="Download original image"
                className="p-2 bg-[#1D2128] border border-white/15 rounded-lg text-slate-300 hover:text-white"
              >
                <Download className="w-4 h-4" />
              </a>

              <button
                type="button"
                onClick={() => setLightboxIndex(null)}
                aria-label="Close lightbox"
                className="p-2 bg-[#1D2128] border border-white/15 rounded-lg text-slate-300 hover:text-red-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </header>

          {/* Main Stage + Optional Metadata Sidebar */}
          <div className="flex-1 flex min-h-0 relative overflow-hidden">
            <div className="flex-1 relative flex items-center justify-center overflow-auto p-6">
              <img
                src={activeImage.stream_url}
                alt={activeImage.title}
                referrerPolicy="no-referrer"
                onWheel={(e) => {
                  if (e.ctrlKey || Math.abs(e.deltaY) > 0) {
                    const delta = e.deltaY < 0 ? 0.15 : -0.15;
                    setZoomScale((z) => Math.max(0.25, Math.min(4, +(z + delta).toFixed(2))));
                  }
                }}
                style={{
                  transform: `scale(${zoomScale})`,
                  transformOrigin: 'center center',
                }}
                className="max-w-full max-h-full object-contain transition-transform duration-150 select-none"
              />

              {items.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setZoomScale(1);
                      setLightboxIndex((lightboxIndex - 1 + items.length) % items.length);
                    }}
                    aria-label="Previous image"
                    className="absolute start-4 top-1/2 -translate-y-1/2 p-3 rounded-full bg-black/75 border border-white/15 text-slate-100 hover:border-white/40"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setZoomScale(1);
                      setLightboxIndex((lightboxIndex + 1) % items.length);
                    }}
                    aria-label="Next image"
                    className="absolute end-4 top-1/2 -translate-y-1/2 p-3 rounded-full bg-black/75 border border-white/15 text-slate-100 hover:border-white/40"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                </>
              )}
            </div>

            {showMeta && (
              <aside className="hidden md:flex w-72 shrink-0 flex-col border-s border-white/10 bg-[#14171C] p-4 space-y-3 text-xs overflow-y-auto">
                <div className="font-semibold text-white">
                  {lang === 'ar' ? 'بيانات الصورة' : 'Image Metadata'}
                </div>
                <div className="space-y-2 text-slate-300">
                  <div>
                    <span className="text-slate-500 block">{lang === 'ar' ? 'اسم الملف الأصلي' : 'Filename'}</span>
                    <span className="break-all">{activeImage.original_filename}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">{lang === 'ar' ? 'الأبعاد والحجم' : 'Dimensions & Size'}</span>
                    <span className="tabular-nums">
                      {activeImage.width > 0 ? `${activeImage.width} × ${activeImage.height} px · ` : ''}
                      {formatBytes(activeImage.file_size)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">{lang === 'ar' ? 'التصنيف والمجلد' : 'Category & Folder'}</span>
                    <span>
                      {activeImage.category}
                      {activeImage.folder_name ? ` · ${activeImage.folder_name}` : ''}
                    </span>
                  </div>
                  {activeImage.tags.length > 0 && (
                    <div>
                      <span className="text-slate-500 block">{lang === 'ar' ? 'الوسوم' : 'Tags'}</span>
                      <span>{activeImage.tags.join(' · ')}</span>
                    </div>
                  )}
                  {activeImage.description && (
                    <div>
                      <span className="text-slate-500 block">{lang === 'ar' ? 'الوصف' : 'Description'}</span>
                      <p className="text-slate-200 mt-0.5 leading-relaxed">{activeImage.description}</p>
                    </div>
                  )}
                  <div>
                    <span className="text-slate-500 block">{lang === 'ar' ? 'تاريخ الرفع' : 'Uploaded'}</span>
                    <span className="tabular-nums">{activeImage.created_at}</span>
                  </div>
                </div>
              </aside>
            )}
          </div>

          {/* Thumbnail Filmstrip */}
          <footer className="px-4 py-2.5 border-t border-white/10 bg-[#14171C] flex items-center gap-2 overflow-x-auto shrink-0">
            {items.map((thumb, tIdx) => (
              <button
                key={thumb.id}
                type="button"
                onClick={() => {
                  setZoomScale(1);
                  openLightbox(tIdx);
                }}
                aria-label={`Thumbnail ${thumb.title}`}
                className={`w-16 h-12 rounded-lg overflow-hidden border shrink-0 transition-all ${
                  tIdx === lightboxIndex ? 'border-[var(--accent-primary)] ring-2 ring-[var(--accent-primary)]/40' : 'border-white/15 opacity-60 hover:opacity-100'
                }`}
              >
                <img
                  src={thumb.stream_url}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </button>
            ))}
          </footer>
        </div>
      )}
    </div>
  );
};
