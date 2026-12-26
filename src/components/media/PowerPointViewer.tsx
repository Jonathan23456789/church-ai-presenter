// © 2026 Jonathan. All Rights Reserved.
// Phase 3 PowerPoint (PPTX) Workspace & Non-Destructive Editor:
// - Slide Viewer, Zoom, Presenter Mode (Next Slide + Timer + Notes), Church Mode, Fullscreen
// - Full Edit Slides Mode: reorder, duplicate, delete with confirm, + New Slide, edit text/title/notes/background/RTL
// - Non-destructive "Save Edited Copy to Library" (.pptx generated via pptxgenjs) + real .pptx export
// - Direct integration with Preview (PVW), Service Queue, and Live Projector
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Clock,
  CopyPlus,
  Download,
  Edit3,
  Eye,
  Info,
  LayoutPanelLeft,
  ListPlus,
  Maximize2,
  Minimize2,
  MonitorPlay,
  Plus,
  Presentation,
  Save,
  Trash2,
  Type,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { PptxSlideRenderer } from './PptxSlideRenderer';
import { studioFetch } from '../../utils/studioApi';
import { formatDurationClock } from '../../shared/mediaUtils';
import type { MediaItem, PptxShapeElement, PptxSlide, UILanguage } from '../../shared/types';

interface PowerPointViewerProps {
  item: MediaItem;
  lang: UILanguage;
  onClose: () => void;
  onProjectToScreen: (item: MediaItem, slideIndex: number) => void;
  onOpenChurchMode: (item: MediaItem, slideIndex: number) => void;
  onPreviewDeck?: (item: MediaItem, slideIndex: number) => void;
  onAddToQueue?: (item: MediaItem) => void;
  onRefreshLibrary?: () => void;
  onSavedCopy?: (newItem: MediaItem) => void;
}

const SLIDE_BG_PRESETS = [
  { hex: '#0D1F18', label: 'Emerald' },
  { hex: '#0F172A', label: 'Midnight' },
  { hex: '#262D1D', label: 'Olive' },
  { hex: '#2C1620', label: 'Sanctuary' },
  { hex: '#F6F2EA', label: 'Soft Ivory' },
];

function cloneSlides(src: PptxSlide[]): PptxSlide[] {
  return src.map((s, idx) => ({
    ...s,
    slideNumber: idx + 1,
    elements: (s.elements || []).map((el) => ({
      ...el,
      paragraphs: el.paragraphs
        ? el.paragraphs.map((p) => ({
            ...p,
            runs: p.runs.map((r) => ({ ...r })),
          }))
        : undefined,
      tableRows: el.tableRows
        ? el.tableRows.map((row) => row.map((c) => ({ ...c })))
        : undefined,
    })),
  }));
}

function getElementPlainText(el: PptxShapeElement): string {
  if (!el.paragraphs || el.paragraphs.length === 0) return '';
  return el.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n');
}

function createBlankSlide(slideNumber: number, isRtl: boolean): PptxSlide {
  const titleText = isRtl ? `شريحة ${slideNumber}` : `Slide ${slideNumber}`;
  const bodyText = isRtl ? 'اكتب نص الشريحة هنا...' : 'Write slide content here...';
  return {
    slideNumber,
    title: titleText,
    backgroundColor: '#0D1F18',
    notesText: '',
    plainText: `${titleText}\n${bodyText}`,
    elements: [
      {
        id: `el-title-${Date.now()}-${slideNumber}`,
        kind: 'shape',
        xPct: 8,
        yPct: 12,
        wPct: 84,
        hPct: 18,
        verticalAlign: 'middle',
        paragraphs: [
          {
            align: isRtl ? 'right' : 'center',
            rtl: isRtl,
            runs: [
              {
                text: titleText,
                bold: true,
                fontSizePt: 30,
                color: '#D6B56D',
              },
            ],
          },
        ],
      },
      {
        id: `el-body-${Date.now()}-${slideNumber}`,
        kind: 'shape',
        xPct: 8,
        yPct: 34,
        wPct: 84,
        hPct: 52,
        verticalAlign: 'top',
        paragraphs: [
          {
            align: isRtl ? 'right' : 'center',
            rtl: isRtl,
            runs: [
              {
                text: bodyText,
                bold: false,
                fontSizePt: 20,
                color: '#F6F2EA',
              },
            ],
          },
        ],
      },
    ],
  };
}

export const PowerPointViewer: React.FC<PowerPointViewerProps> = ({
  item,
  lang,
  onClose,
  onProjectToScreen,
  onOpenChurchMode,
  onPreviewDeck,
  onAddToQueue,
  onRefreshLibrary,
  onSavedCopy,
}) => {
  const isAr = lang === 'ar';
  const deck = item.pptx_deck;
  const [slides, setSlides] = useState<PptxSlide[]>(() => cloneSlides(deck?.slides || []));
  const [currentIndex, setCurrentIndex] = useState(0);
  const [zoomPct, setZoomPct] = useState(100);
  const [presenterMode, setPresenterMode] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [copyTitle, setCopyTitle] = useState(`${item.title} — ${isAr ? 'نسخة معدلة' : 'Edited Copy'}`);
  const [pendingDeleteIdx, setPendingDeleteIdx] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedCopyItem, setSavedCopyItem] = useState<MediaItem | null>(null);
  const [notice, setNotice] = useState<{ text: string; isError?: boolean } | null>(null);
  const stageContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSlides(cloneSlides(item.pptx_deck?.slides || []));
    setCurrentIndex(0);
    setCopyTitle(`${item.title} — ${isAr ? 'نسخة معدلة' : 'Edited Copy'}`);
    setPendingDeleteIdx(null);
    setSavedCopyItem(null);
  }, [item.id, item.title, item.pptx_deck, isAr]);

  const flash = (text: string, isError = false) => {
    setNotice({ text, isError });
    window.setTimeout(() => setNotice(null), 5500);
  };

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
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }

      if (e.key === 'ArrowRight' || (!editMode && e.key === ' ') || e.key === 'PageDown') {
        e.preventDefault();
        setCurrentIndex((idx) => Math.min(Math.max(0, slides.length - 1), idx + 1));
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
      } else if (e.key.toLowerCase() === 'f' && !editMode) {
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [slides.length, editMode, onClose]);

  const toggleFullscreen = () => {
    const el = stageContainerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  const renumber = (list: PptxSlide[]) =>
    list.map((s, idx) => ({ ...s, slideNumber: idx + 1 }));

  const updateCurrentSlide = (updater: (slide: PptxSlide) => PptxSlide) => {
    setSlides((prev) =>
      renumber(prev.map((s, idx) => (idx === currentIndex ? updater(s) : s)))
    );
  };

  const handleMoveSlide = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= slides.length) return;
    setSlides((prev) => {
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return renumber(next);
    });
    if (currentIndex === idx) setCurrentIndex(target);
    else if (currentIndex === target) setCurrentIndex(idx);
  };

  const handleDuplicateSlide = (idx: number) => {
    const src = slides[idx];
    if (!src) return;
    const dup = cloneSlides([src])[0];
    dup.title = `${src.title} (${isAr ? 'نسخة' : 'Copy'})`;
    setSlides((prev) => {
      const next = [...prev];
      next.splice(idx + 1, 0, dup);
      return renumber(next);
    });
    setCurrentIndex(idx + 1);
  };

  const handleDeleteSlideConfirmed = (idx: number) => {
    if (slides.length <= 1) {
      flash(
        isAr ? 'يجب أن يحتوي العرض على شريحة واحدة على الأقل.' : 'A presentation must have at least one slide.',
        true
      );
      setPendingDeleteIdx(null);
      return;
    }
    setSlides((prev) => renumber(prev.filter((_, i) => i !== idx)));
    setCurrentIndex((cur) => Math.max(0, Math.min(slides.length - 2, cur >= idx && cur > 0 ? cur - 1 : cur)));
    setPendingDeleteIdx(null);
  };

  const handleAddNewSlide = (isRtl: boolean) => {
    const created = createBlankSlide(slides.length + 1, isRtl);
    setSlides((prev) => renumber([...prev, created]));
    setCurrentIndex(slides.length);
  };

  const handleUpdateElementText = (elId: string, newText: string) => {
    updateCurrentSlide((s) => {
      const nextElements = s.elements.map((el) => {
        if (el.id !== elId) return el;
        const firstPara = el.paragraphs?.[0];
        const firstRun = firstPara?.runs?.[0];
        const isRtl =
          firstPara?.rtl ?? /[\u0600-\u06FF]/.test(newText);
        const lines = newText.split('\n');
        const nextParas = lines.map((line) => ({
          align: (firstPara?.align || (isRtl ? 'right' : 'center')) as 'left' | 'center' | 'right' | 'justify',
          rtl: isRtl,
          bullet: firstPara?.bullet,
          runs: [
            {
              text: line,
              bold: firstRun?.bold,
              italic: firstRun?.italic,
              underline: firstRun?.underline,
              fontSizePt: firstRun?.fontSizePt || 20,
              fontFamily: firstRun?.fontFamily,
              color: firstRun?.color || (s.backgroundColor.toUpperCase() === '#F6F2EA' ? '#132019' : '#F6F2EA'),
            },
          ],
        }));
        return { ...el, paragraphs: nextParas };
      });
      const plain = nextElements
        .map(getElementPlainText)
        .filter(Boolean)
        .join('\n');
      return { ...s, elements: nextElements, plainText: plain || s.title };
    });
  };

  const handleUpdateElementStyle = (
    elId: string,
    patch: { fontSizePt?: number; color?: string; align?: 'left' | 'center' | 'right'; rtl?: boolean }
  ) => {
    updateCurrentSlide((s) => {
      const nextElements = s.elements.map((el) => {
        if (el.id !== elId || !el.paragraphs) return el;
        return {
          ...el,
          paragraphs: el.paragraphs.map((p) => ({
            ...p,
            align: patch.align ?? p.align,
            rtl: patch.rtl !== undefined ? patch.rtl : p.rtl,
            runs: p.runs.map((r) => ({
              ...r,
              fontSizePt: patch.fontSizePt ?? r.fontSizePt,
              color: patch.color ?? r.color,
            })),
          })),
        };
      });
      return { ...s, elements: nextElements };
    });
  };

  const handleAddTextBox = () => {
    updateCurrentSlide((s) => {
      const isDarkBg = s.backgroundColor.toUpperCase() !== '#F6F2EA';
      const newEl: PptxShapeElement = {
        id: `el-text-${Date.now()}`,
        kind: 'shape',
        xPct: 10,
        yPct: 40,
        wPct: 80,
        hPct: 35,
        verticalAlign: 'middle',
        paragraphs: [
          {
            align: isAr ? 'right' : 'center',
            rtl: isAr,
            runs: [
              {
                text: isAr ? 'نص جديد' : 'New text block',
                fontSizePt: 22,
                color: isDarkBg ? '#F6F2EA' : '#132019',
              },
            ],
          },
        ],
      };
      return {
        ...s,
        elements: [...s.elements, newEl],
        plainText: `${s.plainText ? `${s.plainText}\n` : ''}${isAr ? 'نص جديد' : 'New text block'}`,
      };
    });
  };

  const handleSetSlideDirection = (rtl: boolean) => {
    updateCurrentSlide((s) => ({
      ...s,
      elements: s.elements.map((el) =>
        el.paragraphs
          ? {
              ...el,
              paragraphs: el.paragraphs.map((p) => ({
                ...p,
                rtl,
                align: p.align === 'center' ? 'center' : rtl ? 'right' : 'left',
              })),
            }
          : el
      ),
    }));
  };

  const handleSaveEditedCopy = async () => {
    if (slides.length === 0) return;
    setSaving(true);
    try {
      const res = await studioFetch<{ ok: boolean; item: MediaItem }>(
        `/api/media/${item.id}/pptx/save-copy`,
        {
          method: 'POST',
          body: JSON.stringify({
            title: copyTitle.trim() || `${item.title} — Edited Copy`,
            slides,
            widthPt: deck?.widthPt || 960,
            heightPt: deck?.heightPt || 540,
          }),
        }
      );
      setSavedCopyItem(res.item);
      flash(
        isAr
          ? `تم حفظ نسخة PowerPoint جديدة ("${res.item.title}") مع بقاء العرض الأصلي سليماً.`
          : `Saved non-destructive copy ("${res.item.title}") to library — original untouched.`
      );
      onRefreshLibrary?.();
    } catch (err) {
      flash((err as Error).message || 'Failed to save PowerPoint copy.', true);
    } finally {
      setSaving(false);
    }
  };

  const editableTextElements = useMemo(
    () => (currentSlide?.elements || []).filter((el) => el.kind === 'shape' || Boolean(el.paragraphs?.length)),
    [currentSlide]
  );

  const progressPct = slides.length > 0 ? Math.round(((currentIndex + 1) / slides.length) * 100) : 0;
  const exportHref = `/api/media/${item.id}/pptx/export`;

  return (
    <div
      ref={stageContainerRef}
      className="fixed inset-0 z-50 bg-[#0B0D10] text-slate-100 flex flex-col overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label={item.title}
      data-testid="pptx-workspace-modal"
    >
      {/* Top Toolbar */}
      <header className="px-4 py-3 border-b border-white/10 bg-[#14171C] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <Presentation className="w-5 h-5 text-[var(--accent-ink)] shrink-0" />
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-100 truncate">{item.title}</h3>
            <p className="text-[11px] text-slate-400 tabular-nums">
              {deck?.format?.toUpperCase() || 'PPTX'} · {isAr ? 'شريحة' : 'Slide'} {Math.min(slides.length, currentIndex + 1)} /{' '}
              {slides.length} · {progressPct}%
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {!editMode && (
            <div className="inline-flex items-center gap-1 bg-[#1D2128] border border-white/10 rounded-lg px-2 py-1">
              <button
                type="button"
                onClick={() => setZoomPct((z) => Math.max(50, z - 15))}
                aria-label="Zoom out"
                className="p-1 text-slate-300 hover:text-white cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="text-xs font-mono-tabular w-11 text-center">{zoomPct}%</span>
              <button
                type="button"
                onClick={() => setZoomPct((z) => Math.min(200, z + 15))}
                aria-label="Zoom in"
                className="p-1 text-slate-300 hover:text-white cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <button
            type="button"
            data-testid="pptx-edit-mode-toggle"
            onClick={() => {
              setEditMode((v) => !v);
              setPresenterMode(false);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
              editMode
                ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                : 'bg-[#1D2128] border-white/15 text-slate-200 hover:border-white/30'
            }`}
          >
            <Edit3 className="w-3.5 h-3.5" />
            <span>{editMode ? (isAr ? 'وضع العرض' : 'View Mode') : isAr ? 'تعديل الشرائح' : 'Edit Slides'}</span>
          </button>

          {!editMode && (
            <button
              type="button"
              onClick={() => setPresenterMode((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                presenterMode
                  ? 'bg-[var(--accent-primary)]/20 border-[var(--accent-primary)] text-white'
                  : 'bg-[#1D2128] border-white/15 text-slate-200 hover:border-white/30'
              }`}
            >
              <LayoutPanelLeft className="w-3.5 h-3.5" />
              <span>{isAr ? 'وضع المحاضر' : 'Presenter Mode'}</span>
            </button>
          )}

          {onPreviewDeck && (
            <button
              type="button"
              data-testid="pptx-stage-preview-btn"
              onClick={() => onPreviewDeck(item, currentIndex)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-[#1D2128] border border-white/15 hover:border-white/30 text-slate-200 rounded-lg whitespace-nowrap cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>{isAr ? 'معاينة (PVW)' : 'Stage Preview'}</span>
            </button>
          )}

          {onAddToQueue && (
            <button
              type="button"
              data-testid="pptx-add-queue-btn"
              onClick={() => onAddToQueue(item)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-[#1D2128] border border-white/15 hover:border-white/30 text-slate-200 rounded-lg whitespace-nowrap cursor-pointer"
            >
              <ListPlus className="w-3.5 h-3.5" />
              <span>{isAr ? 'للقائمة' : 'Queue'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onOpenChurchMode(item, currentIndex)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-[#1D2128] border border-white/15 hover:border-white/30 text-slate-200 rounded-lg whitespace-nowrap cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{isAr ? 'وضع الكنيسة' : 'Church Mode'}</span>
          </button>

          <button
            type="button"
            data-testid="pptx-project-btn"
            onClick={() => onProjectToScreen(item, currentIndex)}
            className="studio-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
          >
            <MonitorPlay className="w-3.5 h-3.5" />
            <span>{isAr ? 'عرض على البروجكتور' : 'Project'}</span>
          </button>

          <a
            href={exportHref}
            data-testid="pptx-export-link"
            title={isAr ? 'تصدير .pptx' : 'Export .pptx'}
            aria-label={isAr ? 'تصدير العرض بصيغة PPTX' : 'Export PPTX'}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#1D2128] border border-white/15 rounded-lg text-xs text-slate-200 hover:text-white"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden md:inline">.pptx</span>
          </a>

          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
            className="p-2 bg-[#1D2128] border border-white/15 rounded-lg text-slate-300 hover:text-white cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label={isAr ? 'إغلاق العارض' : 'Close Viewer'}
            className="p-2 bg-[#1D2128] border border-white/15 rounded-lg text-slate-300 hover:text-red-300 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Progress Strip */}
      <div className="w-full h-1 bg-white/10 shrink-0">
        <div
          className="h-full bg-[var(--accent-primary)] transition-all duration-200"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Missing file / Notice / Warnings */}
      {item.file_missing && slides.length === 0 && (
        <div className="px-4 py-3 bg-red-500/15 border-b border-red-500/35 text-xs text-red-200 flex items-center gap-2 shrink-0">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            {isAr
              ? 'ملف العرض التقديمي مفقود على القرص ولا يحتوي على شرائح مخزنة.'
              : 'Presentation file is missing on disk and has no cached slides.'}
          </span>
        </div>
      )}

      {notice && (
        <div
          data-testid="pptx-workspace-notice"
          className={`px-4 py-2 text-xs font-medium flex flex-wrap items-center justify-between gap-2 border-b shrink-0 ${
            notice.isError
              ? 'bg-[color-mix(in_srgb,var(--semantic-danger)_16%,transparent)] border-[color-mix(in_srgb,var(--semantic-danger)_40%,transparent)] text-[#FCD4CF]'
              : 'bg-[color-mix(in_srgb,var(--accent-turquoise)_16%,transparent)] border-[color-mix(in_srgb,var(--accent-turquoise)_40%,transparent)] text-[#65D5CB]'
          }`}
        >
          <span>{notice.text}</span>
          <div className="flex items-center gap-2">
            {savedCopyItem && onSavedCopy && (
              <button
                type="button"
                data-testid="pptx-open-saved-copy-btn"
                onClick={() => onSavedCopy(savedCopyItem)}
                className="studio-btn-turquoise px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer"
              >
                {isAr ? 'فتح النسخة المحفوظة' : 'Open Saved Copy'}
              </button>
            )}
            <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {deck?.warnings && deck.warnings.length > 0 && (
        <div className="px-4 py-2 bg-amber-500/10 border-b border-amber-500/25 text-xs text-amber-200 flex items-center gap-2 shrink-0">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span className="truncate">{deck.warnings.join(' · ')}</span>
        </div>
      )}

      {/* Main Content Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Slide Thumbnails Rail */}
        <aside className="hidden md:flex w-56 shrink-0 flex-col border-e border-white/10 bg-[#14171C] overflow-y-auto p-3 space-y-2.5">
          {editMode && (
            <div className="grid grid-cols-2 gap-1.5 pb-1">
              <button
                type="button"
                data-testid="pptx-add-slide-btn"
                onClick={() => handleAddNewSlide(isAr)}
                className="col-span-2 studio-btn-primary inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isAr ? 'إضافة شريحة جديدة' : '+ New Slide'}</span>
              </button>
            </div>
          )}

          {slides.map((s, idx) => {
            const active = idx === currentIndex;
            const confirmDel = pendingDeleteIdx === idx;
            return (
              <div
                key={`${s.slideNumber}-${idx}`}
                className={`rounded-lg border p-1.5 transition-all space-y-1.5 ${
                  active
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/15'
                    : 'border-white/10 bg-[#1D2128] hover:border-white/25'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setCurrentIndex(idx)}
                  className="w-full text-start focus:outline-none cursor-pointer"
                >
                  <div className="rounded overflow-hidden border border-white/10 pointer-events-none">
                    <PptxSlideRenderer slide={s} widthPt={deck?.widthPt} heightPt={deck?.heightPt} />
                  </div>
                  <div className="flex items-center justify-between text-[11px] mt-1.5 px-0.5">
                    <span className="font-mono-tabular text-slate-400">#{idx + 1}</span>
                    <span className="truncate text-slate-200 max-w-[130px]">{s.title}</span>
                  </div>
                </button>

                {editMode && (
                  <div className="pt-1 border-t border-white/10 flex items-center justify-between gap-1">
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMoveSlide(idx, -1)}
                        aria-label={`Move slide ${idx + 1} up`}
                        className="p-1 text-slate-300 hover:text-white disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === slides.length - 1}
                        onClick={() => handleMoveSlide(idx, 1)}
                        aria-label={`Move slide ${idx + 1} down`}
                        className="p-1 text-slate-300 hover:text-white disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        data-testid={`pptx-dup-slide-${idx + 1}`}
                        onClick={() => handleDuplicateSlide(idx)}
                        aria-label={`Duplicate slide ${idx + 1}`}
                        title={isAr ? 'تكرار الشريحة' : 'Duplicate slide'}
                        className="p-1 text-slate-300 hover:text-white cursor-pointer"
                      >
                        <CopyPlus className="w-3 h-3" />
                      </button>
                    </div>
                    {confirmDel ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleDeleteSlideConfirmed(idx)}
                          className="px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-semibold cursor-pointer"
                        >
                          {isAr ? 'تأكيد' : 'Del'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDeleteIdx(null)}
                          className="px-1.5 py-0.5 rounded bg-white/10 text-slate-200 text-[10px] cursor-pointer"
                        >
                          ✕
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        data-testid={`pptx-delete-slide-${idx + 1}`}
                        onClick={() => setPendingDeleteIdx(idx)}
                        aria-label={`Delete slide ${idx + 1}`}
                        className="p-1 text-slate-400 hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </aside>

        {/* Active Slide Stage (or Presenter Split Mode) */}
        <div className="flex-1 flex flex-col min-w-0 bg-[#0B0D10] overflow-auto">
          {!currentSlide ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 text-sm text-slate-400">
              <span>{isAr ? 'لا توجد شرائح للعرض.' : 'No slides found in this presentation.'}</span>
              {editMode && (
                <button
                  type="button"
                  onClick={() => handleAddNewSlide(isAr)}
                  className="studio-btn-primary px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  {isAr ? 'إضافة شريحة جديدة' : '+ Add First Slide'}
                </button>
              )}
            </div>
          ) : presenterMode ? (
            <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-5 p-5 items-start">
              <div className="lg:col-span-7 space-y-3">
                <div className="text-xs text-slate-400 flex items-center justify-between">
                  <span>{isAr ? 'الشريحة الحالية' : 'Current Slide'}</span>
                  <span className="inline-flex items-center gap-1.5 font-mono-tabular text-amber-300">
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
                <div className="bg-[#14171C] border border-white/10 rounded-xl p-4 space-y-2">
                  <div className="text-xs font-medium text-slate-400">
                    {isAr ? 'الشريحة التالية' : 'Next Slide'}
                  </div>
                  {nextSlide ? (
                    <div className="rounded-lg overflow-hidden border border-white/10">
                      <PptxSlideRenderer
                        slide={nextSlide}
                        widthPt={deck?.widthPt}
                        heightPt={deck?.heightPt}
                      />
                    </div>
                  ) : (
                    <div className="py-10 text-center text-xs text-slate-500 bg-[#1D2128] rounded-lg">
                      {isAr ? 'نهاية العرض التقديمي' : 'End of Presentation'}
                    </div>
                  )}
                </div>

                <div className="bg-[#14171C] border border-white/10 rounded-xl p-4 space-y-2">
                  <div className="text-xs font-semibold text-white">
                    {isAr ? 'ملاحظات المحاضر' : 'Speaker Notes'}
                  </div>
                  <p className="text-sm text-slate-200 whitespace-pre-line leading-relaxed min-h-[120px]">
                    {currentSlide.notesText ||
                      (isAr
                        ? 'لا توجد ملاحظات مسجلة لهذه الشريحة.'
                        : 'No speaker notes recorded for this slide.')}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center p-4 md:p-8 overflow-auto">
              <div
                key={`${currentSlide.slideNumber}-${currentIndex}`}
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
          <footer className="px-5 py-3 border-t border-white/10 bg-[#14171C] flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={currentIndex <= 0}
                onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#1D2128] border border-white/15 rounded-lg text-slate-200 hover:border-white/30 disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
                <span>{isAr ? 'السابق' : 'Previous'}</span>
              </button>
              <button
                type="button"
                disabled={currentIndex >= slides.length - 1}
                onClick={() => setCurrentIndex((i) => Math.min(slides.length - 1, i + 1))}
                className="studio-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg disabled:opacity-40 cursor-pointer"
              >
                <span>{isAr ? 'التالي' : 'Next'}</span>
                <ChevronLeft className="w-4 h-4" />
              </button>
              {editMode && (
                <button
                  type="button"
                  onClick={() => handleAddNewSlide(isAr)}
                  className="md:hidden studio-btn-secondary inline-flex items-center gap-1 px-3 py-2 text-xs rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isAr ? 'شريحة جديدة' : 'New Slide'}</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span>{isAr ? 'انتقال سريع:' : 'Jump:'}</span>
              <select
                aria-label="Select slide"
                value={currentIndex}
                onChange={(e) => setCurrentIndex(Number(e.target.value))}
                className="bg-[#1D2128] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-slate-200"
              >
                {slides.map((s, idx) => (
                  <option key={`${s.slideNumber}-${idx}`} value={idx}>
                    #{idx + 1} — {s.title.slice(0, 40)}
                  </option>
                ))}
              </select>
            </div>
          </footer>
        </div>

        {/* Right Edit Slides Inspector Panel */}
        {editMode && currentSlide && (
          <aside
            data-testid="pptx-editor-inspector"
            className="w-full md:w-88 shrink-0 border-t md:border-t-0 md:border-s border-white/10 bg-[#14171C] overflow-y-auto p-4 space-y-4"
          >
            {/* Save Copy Control Header */}
            <div className="space-y-2 pb-3 border-b border-white/10">
              <label className="block space-y-1 text-xs">
                <span className="text-slate-300 font-semibold">
                  {isAr ? 'عنوان النسخة المعدلة (غير إتلافي)' : 'Edited Copy Title (Non-Destructive)'}
                </span>
                <input
                  type="text"
                  data-testid="pptx-copy-title-input"
                  value={copyTitle}
                  onChange={(e) => setCopyTitle(e.target.value)}
                  className="w-full bg-[#1D2128] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white"
                />
              </label>

              <button
                type="button"
                data-testid="pptx-save-copy-btn"
                disabled={saving || slides.length === 0}
                onClick={handleSaveEditedCopy}
                className="studio-btn-primary w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>
                  {saving
                    ? isAr ? 'جاري إنشاء .pptx...' : 'Saving .pptx copy...'
                    : isAr ? 'حفظ نسخة معدلة في المكتبة' : 'Save Edited Copy to Library'}
                </span>
              </button>
            </div>

            {/* Active Slide Metadata & Direction */}
            <div className="space-y-2.5">
              <label className="block space-y-1 text-xs">
                <span className="text-slate-300 font-semibold">
                  {isAr ? `عنوان الشريحة #${currentIndex + 1}` : `Slide #${currentIndex + 1} Title`}
                </span>
                <input
                  type="text"
                  data-testid="pptx-slide-title-input"
                  value={currentSlide.title}
                  onChange={(e) => {
                    const val = e.target.value;
                    updateCurrentSlide((s) => ({ ...s, title: val }));
                  }}
                  className="w-full bg-[#1D2128] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white"
                />
              </label>

              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-300 font-semibold">{isAr ? 'اتجاه النص' : 'Text Direction'}</span>
                <div className="inline-flex gap-1">
                  <button
                    type="button"
                    data-testid="pptx-dir-rtl-btn"
                    onClick={() => handleSetSlideDirection(true)}
                    className="px-2.5 py-1 rounded bg-[#1D2128] border border-white/15 hover:border-white/35 text-[11px] cursor-pointer"
                  >
                    RTL (عربي)
                  </button>
                  <button
                    type="button"
                    data-testid="pptx-dir-ltr-btn"
                    onClick={() => handleSetSlideDirection(false)}
                    className="px-2.5 py-1 rounded bg-[#1D2128] border border-white/15 hover:border-white/35 text-[11px] cursor-pointer"
                  >
                    LTR (EN)
                  </button>
                </div>
              </div>

              {/* Background Color Presets */}
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-300 font-semibold">{isAr ? 'خلفية الشريحة' : 'Slide Background'}</span>
                  <input
                    type="color"
                    aria-label="Slide background color"
                    value={/^#[0-9a-fA-F]{6}$/.test(currentSlide.backgroundColor) ? currentSlide.backgroundColor : '#0D1F18'}
                    onChange={(e) => {
                      const hex = e.target.value;
                      updateCurrentSlide((s) => ({ ...s, backgroundColor: hex, backgroundGradientCss: undefined }));
                    }}
                    className="w-7 h-5 rounded border border-white/20 bg-transparent cursor-pointer"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {SLIDE_BG_PRESETS.map((preset) => (
                    <button
                      key={preset.hex}
                      type="button"
                      onClick={() =>
                        updateCurrentSlide((s) => ({
                          ...s,
                          backgroundColor: preset.hex,
                          backgroundGradientCss: undefined,
                        }))
                      }
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[10px] cursor-pointer ${
                        currentSlide.backgroundColor.toUpperCase() === preset.hex.toUpperCase()
                          ? 'border-[var(--accent-primary)] text-white'
                          : 'border-white/15 text-slate-300'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-white/30"
                        style={{ backgroundColor: preset.hex }}
                      />
                      <span>{preset.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Editable Text Boxes */}
            <div className="space-y-2.5 pt-2 border-t border-white/10">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                  <Type className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                  <span>{isAr ? 'مربعات النصوص' : 'Slide Text Boxes'}</span>
                </span>
                <button
                  type="button"
                  data-testid="pptx-add-textbox-btn"
                  onClick={handleAddTextBox}
                  className="px-2 py-1 rounded bg-[#1D2128] border border-white/15 text-[11px] text-slate-200 hover:border-white/35 cursor-pointer"
                >
                  + {isAr ? 'إضافة نص' : 'Text Box'}
                </button>
              </div>

              {editableTextElements.length === 0 ? (
                <div className="text-[11px] text-slate-400 bg-[#1D2128] rounded-lg p-3 space-y-2">
                  <p>
                    {isAr
                      ? 'هذه الشريحة لا تحتوي على مربعات نص قابلة للتحرير.'
                      : 'No editable text shapes on this slide yet.'}
                  </p>
                  <button
                    type="button"
                    onClick={handleAddTextBox}
                    className="studio-btn-secondary px-2.5 py-1 rounded text-[11px] cursor-pointer"
                  >
                    + {isAr ? 'إضافة مربع نص' : 'Add Text Box'}
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {editableTextElements.map((el, elIdx) => {
                    const txt = getElementPlainText(el);
                    const firstRun = el.paragraphs?.[0]?.runs?.[0];
                    const firstAlign = el.paragraphs?.[0]?.align || 'center';
                    return (
                      <div
                        key={el.id}
                        className="p-2.5 rounded-xl bg-[#1D2128] border border-white/10 space-y-2"
                      >
                        <div className="flex items-center justify-between text-[11px] text-slate-400">
                          <span>{isAr ? `نص #${elIdx + 1}` : `Text Block #${elIdx + 1}`}</span>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min={10}
                              max={64}
                              value={firstRun?.fontSizePt || 20}
                              aria-label={`Font size for text block ${elIdx + 1}`}
                              onChange={(e) =>
                                handleUpdateElementStyle(el.id, {
                                  fontSizePt: Math.max(10, Math.min(64, Number(e.target.value) || 20)),
                                })
                              }
                              className="w-12 bg-[#14171C] border border-white/15 rounded px-1 py-0.5 text-[11px] text-white font-mono-tabular"
                            />
                            <select
                              value={firstAlign === 'justify' ? 'left' : firstAlign}
                              aria-label={`Alignment for text block ${elIdx + 1}`}
                              onChange={(e) =>
                                handleUpdateElementStyle(el.id, {
                                  align: e.target.value as 'left' | 'center' | 'right',
                                })
                              }
                              className="bg-[#14171C] border border-white/15 rounded px-1.5 py-0.5 text-[11px] text-white"
                            >
                              <option value="right">Right</option>
                              <option value="center">Center</option>
                              <option value="left">Left</option>
                            </select>
                            <input
                              type="color"
                              aria-label={`Text color for block ${elIdx + 1}`}
                              value={
                                firstRun?.color && /^#[0-9a-fA-F]{6}$/.test(firstRun.color)
                                  ? firstRun.color
                                  : '#F6F2EA'
                              }
                              onChange={(e) =>
                                handleUpdateElementStyle(el.id, { color: e.target.value })
                              }
                              className="w-5 h-5 rounded border border-white/20 bg-transparent cursor-pointer"
                            />
                          </div>
                        </div>
                        <textarea
                          dir="auto"
                          rows={3}
                          data-testid={`pptx-textbox-input-${elIdx + 1}`}
                          value={txt}
                          onChange={(e) => handleUpdateElementText(el.id, e.target.value)}
                          className="w-full bg-[#14171C] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white leading-relaxed"
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Speaker Notes Editor */}
            <div className="space-y-1.5 pt-2 border-t border-white/10 text-xs">
              <span className="text-slate-300 font-semibold">
                {isAr ? 'ملاحظات المحاضر للشريحة' : 'Slide Speaker Notes'}
              </span>
              <textarea
                dir="auto"
                rows={3}
                data-testid="pptx-speaker-notes-input"
                value={currentSlide.notesText || ''}
                onChange={(e) => {
                  const val = e.target.value;
                  updateCurrentSlide((s) => ({ ...s, notesText: val }));
                }}
                placeholder={isAr ? 'أضف ملاحظات المتحدث لهذه الشريحة...' : 'Add speaker notes for this slide...'}
                className="w-full bg-[#1D2128] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white"
              />
            </div>

            {/* Honest OOXML Export Disclosure */}
            <div
              data-testid="pptx-export-limitations-notice"
              className="p-2.5 rounded-lg bg-white/5 border border-white/10 text-[11px] text-slate-400 flex items-start gap-2 leading-relaxed"
            >
              <Info className="w-3.5 h-3.5 text-[var(--accent-ink)] shrink-0 mt-0.5" />
              <span>
                {isAr
                  ? 'يتم حفظ نسخة .pptx جديدة دون تعديل الملف الأصلي. النصوص والخلفيات وملاحظات المحاضر والصور المحلية تُصدَّر بدقة؛ قد تُبسَّط الحركات والرسوم المعقدة.'
                  : 'Saves a new .pptx copy without touching the source file. Text, Arabic RTL, backgrounds, local images & speaker notes export cleanly; complex charts/animations simplify.'}
              </span>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
