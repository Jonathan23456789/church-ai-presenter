// © 2026 Jonathan. All Rights Reserved.
// Phase 3 PDF Studio Workspace:
// - High-DPI PDF viewing with Zoom, Fit Page / Fit Width, Clickable Thumbnails Rail
// - In-document search via pdfjs-dist getTextContent(), match jumping, and selectable text copy
// - Real lossless pdf-lib page operations (Rotate, Reorder, Extract, Merge) saving non-destructive copies
// - Direct integration with Preview (PVW), Service Queue (including page ranges), and Live Projector
import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  FilePlus2,
  FileText,
  Info,
  Layers,
  ListPlus,
  MonitorPlay,
  PanelLeft,
  RotateCcw,
  RotateCw,
  Scissors,
  Search,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { PdfCanvasPage, loadPdfDocument } from './PdfCanvasPage';
import { studioFetch } from '../../utils/studioApi';
import { formatBytes } from '../../shared/mediaUtils';
import type {
  MediaItem,
  PdfDocumentInspection,
  ServicePlaylistItem,
  UILanguage,
} from '../../shared/types';

interface PdfSearchMatch {
  pageNumber: number;
  snippet: string;
}

export interface PdfWorkspaceModalProps {
  item: MediaItem;
  lang: UILanguage;
  allPdfItems?: MediaItem[];
  onClose: () => void;
  onProjectToScreen: (item: MediaItem, pageIndex: number) => void;
  onPreviewMedia?: (item: MediaItem, slideIndex?: number) => void;
  onAddToQueue?: (cue: Omit<ServicePlaylistItem, 'id' | 'addedAt'>) => void;
  onRefreshPresentation?: () => void;
  onRefreshLibrary?: () => void;
  onOpenMediaItem?: (newItem: MediaItem) => void;
}

export const PdfWorkspaceModal: React.FC<PdfWorkspaceModalProps> = ({
  item,
  lang,
  allPdfItems = [],
  onClose,
  onProjectToScreen,
  onPreviewMedia,
  onAddToQueue,
  onRefreshPresentation,
  onRefreshLibrary,
  onOpenMediaItem,
}) => {
  const isAr = lang === 'ar';

  const [inspection, setInspection] = useState<PdfDocumentInspection | null>(null);
  const [inspectLoading, setInspectLoading] = useState(true);
  const [totalPages, setTotalPages] = useState(Math.max(1, item.slide_count || 1));

  // Working page order tracks source page numbers (1-indexed)
  const [workingOrder, setWorkingOrder] = useState<number[]>(() =>
    Array.from({ length: Math.max(1, item.slide_count || 1) }, (_, i) => i + 1)
  );
  // Active display position (0-indexed into workingOrder)
  const [activeSlot, setActiveSlot] = useState(0);
  // Pending lossless rotation deltas mapped by source pageNumber
  const [rotations, setRotations] = useState<Record<number, number>>({});
  const [selectedSrcPages, setSelectedSrcPages] = useState<number[]>([]);

  // View settings
  const [zoomPct, setZoomPct] = useState(100);
  const [fitMode, setFitMode] = useState<'contain' | 'width'>('contain');
  const [showThumbnails, setShowThumbnails] = useState(true);
  const [sideMode, setSideMode] = useState<'none' | 'textSearch' | 'pageOps'>('textSearch');

  // Extracted text & search
  const [pageTexts, setPageTexts] = useState<Record<number, string>>({});
  const [loadingText, setLoadingText] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [copiedPage, setCopiedPage] = useState(false);

  // Page Range & Merge state
  const [rangeStart, setRangeStart] = useState(1);
  const [rangeEnd, setRangeEnd] = useState(Math.max(1, item.slide_count || 1));
  const [copyTitle, setCopyTitle] = useState('');
  const [mergeTargetId, setMergeTargetId] = useState<number>(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; isError?: boolean } | null>(null);

  const flash = (text: string, isError = false) => {
    setNotice({ text, isError });
    window.setTimeout(() => setNotice(null), 5500);
  };

  useEffect(() => {
    let active = true;
    setInspectLoading(true);
    setActiveSlot(0);
    setRotations({});
    setSelectedSrcPages([]);
    setPageTexts({});
    setCopyTitle('');

    fetch(`/api/media/${item.id}/pdf/info`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: PdfDocumentInspection | null) => {
        if (!active) return;
        setInspection(data);
        const count = Math.max(1, data?.pageCount || item.slide_count || 1);
        setTotalPages(count);
        setWorkingOrder(Array.from({ length: count }, (_, i) => i + 1));
        setRangeStart(1);
        setRangeEnd(count);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setInspectLoading(false);
      });

    return () => {
      active = false;
    };
  }, [item.id, item.slide_count]);

  const otherMergeablePdfs = useMemo(
    () =>
      allPdfItems.filter(
        (p) =>
          p.id !== item.id &&
          p.media_type === 'pdf' &&
          !p.file_missing &&
          (p.storage_status || 'local') === 'local'
      ),
    [allPdfItems, item.id]
  );

  useEffect(() => {
    if (!mergeTargetId && otherMergeablePdfs.length > 0) {
      setMergeTargetId(otherMergeablePdfs[0].id);
    }
  }, [otherMergeablePdfs, mergeTargetId]);

  const isMissingFile = Boolean(item.file_missing || inspection?.fileMissing);

  // Extract text lazily via pdfjs-dist when document is opened (needed for copy + search)
  useEffect(() => {
    if (isMissingFile || !item.stream_url) return;
    let cancelled = false;
    setLoadingText(true);
    loadPdfDocument(item.stream_url)
      .then(async (doc) => {
        if (cancelled) return;
        const count = doc.numPages;
        setTotalPages(count);
        setWorkingOrder((prev) =>
          prev.length === count ? prev : Array.from({ length: count }, (_, i) => i + 1)
        );
        setRangeEnd((prev) => (prev < 1 || prev > count ? count : prev));

        const collected: Record<number, string> = {};
        const maxExtract = Math.min(count, 120);
        for (let p = 1; p <= maxExtract; p++) {
          if (cancelled) return;
          try {
            const page = await doc.getPage(p);
            const tc = await page.getTextContent();
            const text = tc.items
              .map((it) => ('str' in it ? it.str : ''))
              .join(' ')
              .replace(/\s+/g, ' ')
              .trim();
            collected[p] = text;
          } catch {
            collected[p] = '';
          }
        }
        if (!cancelled) setPageTexts(collected);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingText(false);
      });

    return () => {
      cancelled = true;
    };
  }, [item.stream_url, isMissingFile]);

  const activeSrcPage = workingOrder[activeSlot] || 1;
  const activeRotation = rotations[activeSrcPage] || 0;

  const searchMatches = useMemo<PdfSearchMatch[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const hits: PdfSearchMatch[] = [];
    for (const pNum of workingOrder) {
      const text = pageTexts[pNum] || '';
      const lower = text.toLowerCase();
      const idx = lower.indexOf(q);
      if (idx >= 0) {
        const start = Math.max(0, idx - 32);
        const end = Math.min(text.length, idx + q.length + 48);
        const prefix = start > 0 ? '…' : '';
        const suffix = end < text.length ? '…' : '';
        hits.push({
          pageNumber: pNum,
          snippet: `${prefix}${text.slice(start, end)}${suffix}`,
        });
      }
    }
    return hits;
  }, [searchQuery, pageTexts, workingOrder]);

  useEffect(() => {
    setActiveMatchIdx(0);
  }, [searchQuery]);

  const jumpToPageNumber = (srcPageNum: number) => {
    const slot = workingOrder.indexOf(srcPageNum);
    if (slot >= 0) setActiveSlot(slot);
  };

  const handleStepMatch = (delta: 1 | -1) => {
    if (searchMatches.length === 0) return;
    const nextIdx = (activeMatchIdx + delta + searchMatches.length) % searchMatches.length;
    setActiveMatchIdx(nextIdx);
    jumpToPageNumber(searchMatches[nextIdx].pageNumber);
  };

  const handleRotatePage = (srcPage: number, delta: number) => {
    setRotations((prev) => ({
      ...prev,
      [srcPage]: (((prev[srcPage] || 0) + delta) % 360 + 360) % 360,
    }));
  };

  const handleMoveSlot = (slotIdx: number, delta: -1 | 1) => {
    const targetIdx = slotIdx + delta;
    if (targetIdx < 0 || targetIdx >= workingOrder.length) return;
    setWorkingOrder((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(slotIdx, 1);
      copy.splice(targetIdx, 0, moved);
      return copy;
    });
    if (activeSlot === slotIdx) setActiveSlot(targetIdx);
    else if (activeSlot === targetIdx) setActiveSlot(slotIdx);
  };

  const toggleSelectSrcPage = (srcPage: number) => {
    setSelectedSrcPages((prev) =>
      prev.includes(srcPage) ? prev.filter((p) => p !== srcPage) : [...prev, srcPage]
    );
  };

  const hasPendingPageEdits = useMemo(() => {
    const hasRot = Object.values(rotations).some((deg) => deg % 360 !== 0);
    const orderChanged =
      workingOrder.length !== totalPages ||
      workingOrder.some((p, idx) => p !== idx + 1);
    return hasRot || orderChanged;
  }, [rotations, workingOrder, totalPages]);

  const handleSavePdfCopy = async (mode: 'rotate' | 'reorder' | 'extract') => {
    const orderToSave =
      mode === 'extract'
        ? workingOrder.filter((p) => selectedSrcPages.includes(p))
        : workingOrder;

    if (orderToSave.length === 0) {
      flash(
        isAr
          ? 'اختر صفحة واحدة على الأقل لاستخراجها في نسخة جديدة.'
          : 'Select at least one page to extract into a new PDF copy.',
        true
      );
      return;
    }

    setBusy(true);
    try {
      const res = await studioFetch<{ ok: boolean; item: MediaItem }>(
        `/api/media/${item.id}/pdf/transform`,
        {
          method: 'POST',
          body: JSON.stringify({
            mode,
            pageOrder: orderToSave,
            rotations,
            title: copyTitle.trim() || undefined,
          }),
        }
      );
      flash(
        isAr
          ? `تم حفظ نسخة جديدة في المكتبة ("${res.item.title}") مع بقاء الملف الأصلي كما هو.`
          : `Saved non-destructive copy ("${res.item.title}") to library — original preserved.`
      );
      setCopyTitle('');
      onRefreshLibrary?.();
    } catch (err) {
      flash((err as Error).message || 'Failed to save PDF copy.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleMergePdf = async () => {
    if (!mergeTargetId) return;
    setBusy(true);
    try {
      const res = await studioFetch<{ ok: boolean; item: MediaItem }>('/api/media/pdf/merge', {
        method: 'POST',
        body: JSON.stringify({
          mediaIds: [item.id, mergeTargetId],
          title: copyTitle.trim() || undefined,
        }),
      });
      flash(
        isAr
          ? `تم دمج المستندين في نسخة جديدة ("${res.item.title}") بنجاح.`
          : `Merged into new PDF copy ("${res.item.title}") — originals preserved.`
      );
      setCopyTitle('');
      onRefreshLibrary?.();
    } catch (err) {
      flash((err as Error).message || 'Failed to merge PDFs.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleStageRangePreview = async (useFullRange: boolean) => {
    const startP = useFullRange ? Math.max(1, Math.min(totalPages, rangeStart)) : activeSrcPage;
    const endP = useFullRange
      ? Math.max(startP, Math.min(totalPages, rangeEnd))
      : activeSrcPage;
    try {
      await studioFetch('/api/presentation/preview/media', {
        method: 'POST',
        body: JSON.stringify({
          mediaId: item.id,
          slideIndex: startP - 1,
          pageStart: startP,
          pageEnd: endP,
        }),
      });
      onRefreshPresentation?.();
      if (!useFullRange && onPreviewMedia) {
        onPreviewMedia(item, activeSrcPage - 1);
      }
      flash(
        isAr
          ? `تم تجهيز الصفحات (${startP}–${endP}) في شاشة المعاينة دون تغيير البث المباشر.`
          : `Staged page(s) ${startP}–${endP} in Preview (Live output unchanged).`
      );
    } catch (err) {
      flash((err as Error).message || 'Failed to stage preview.', true);
    }
  };

  const handleAddRangeToQueue = (useFullRange: boolean) => {
    if (!onAddToQueue) return;
    const startP = useFullRange ? Math.max(1, Math.min(totalPages, rangeStart)) : activeSrcPage;
    const endP = useFullRange
      ? Math.max(startP, Math.min(totalPages, rangeEnd))
      : activeSrcPage;
    onAddToQueue({
      itemType: 'pdf',
      title: startP === endP ? `${item.title} (p.${startP})` : `${item.title} (pp.${startP}-${endP})`,
      subtitle: `${endP - startP + 1} ${isAr ? 'صفحة' : 'page(s)'}`,
      mediaId: item.id,
      pdfPageStart: startP,
      pdfPageEnd: endP,
    });
    flash(
      isAr
        ? `تمت إضافة الصفحات (${startP}–${endP}) إلى قائمة الاجتماع.`
        : `Added page(s) ${startP}–${endP} to Service Queue.`
    );
  };

  const handleCopyActivePageText = async () => {
    const txt = pageTexts[activeSrcPage] || '';
    if (!txt) {
      flash(
        isAr
          ? 'لا يوجد نص قابل للاستخراج في هذه الصفحة (قد تكون الصفحة ممسوحة ضوئياً كصورة).'
          : 'No selectable text detected on this page (it may be scanned imagery).',
        true
      );
      return;
    }
    try {
      await navigator.clipboard.writeText(txt);
      setCopiedPage(true);
      window.setTimeout(() => setCopiedPage(false), 1800);
      flash(isAr ? 'تم نسخ نص الصفحة.' : 'Copied active page text.');
    } catch {
      flash(isAr ? 'تعذر النسخ إلى الحافظة.' : 'Clipboard copy unavailable.', true);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={item.title}
      data-testid="pdf-workspace-modal"
    >
      <div className="w-full max-w-[1440px] h-[94vh] bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-2xl shadow-[var(--shadow-modal)] flex flex-col overflow-hidden">
        {/* Top Studio Header */}
        <header className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--bg-surface-subtle)] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText className="w-5 h-5 text-[var(--semantic-danger)] shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-[var(--text-primary)] truncate">{item.title}</h3>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-[var(--accent-tint)] text-[var(--accent-ink)] uppercase">
                  PDF Studio
                </span>
              </div>
              <p className="text-[11px] text-[var(--text-secondary)] font-mono-tabular">
                {isAr
                  ? `صفحة ${activeSlot + 1} من ${workingOrder.length} (الأصل #${activeSrcPage})`
                  : `View ${activeSlot + 1}/${workingOrder.length} (Source p.${activeSrcPage})`}{' '}
                · {formatBytes(item.file_size)}
                {inspection?.pages?.[activeSrcPage - 1] &&
                  ` · ${inspection.pages[activeSrcPage - 1].widthPt}×${inspection.pages[activeSrcPage - 1].heightPt}pt`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {!isMissingFile && (
              <>
                {/* Thumbnails toggle */}
                <button
                  type="button"
                  data-testid="pdf-toggle-thumbnails"
                  onClick={() => setShowThumbnails((v) => !v)}
                  className={`studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs cursor-pointer ${
                    showThumbnails ? 'border-[var(--accent-primary)] text-[var(--accent-ink)] font-semibold' : ''
                  }`}
                >
                  <PanelLeft className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{isAr ? 'المصغرات' : 'Thumbnails'}</span>
                </button>

                {/* Zoom & Fit Controls */}
                <div className="inline-flex items-center gap-1 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-1.5 py-1">
                  <button
                    type="button"
                    data-testid="pdf-zoom-out"
                    onClick={() => setZoomPct((z) => Math.max(50, z - 25))}
                    aria-label="Zoom out PDF"
                    className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-[11px] font-mono-tabular w-10 text-center text-[var(--text-primary)]">
                    {zoomPct}%
                  </span>
                  <button
                    type="button"
                    data-testid="pdf-zoom-in"
                    onClick={() => setZoomPct((z) => Math.min(250, z + 25))}
                    aria-label="Zoom in PDF"
                    className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    data-testid="pdf-fit-toggle"
                    onClick={() => setFitMode((m) => (m === 'contain' ? 'width' : 'contain'))}
                    className="px-2 py-0.5 rounded text-[11px] font-semibold bg-[var(--bg-surface-subtle)] text-[var(--accent-ink)] cursor-pointer"
                  >
                    {fitMode === 'contain'
                      ? isAr ? 'ملاءمة الصفحة' : 'Fit Page'
                      : isAr ? 'ملء العرض' : 'Fit Width'}
                  </button>
                </div>

                {/* Mode Toggles: Search/Copy vs Page Ops */}
                <button
                  type="button"
                  data-testid="pdf-panel-text-btn"
                  onClick={() => setSideMode((m) => (m === 'textSearch' ? 'none' : 'textSearch'))}
                  className={`studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs cursor-pointer ${
                    sideMode === 'textSearch'
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-tint)] text-[var(--accent-ink)] font-semibold'
                      : ''
                  }`}
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>{isAr ? 'بحث ونسخ نص' : 'Search & Copy'}</span>
                </button>

                <button
                  type="button"
                  data-testid="pdf-panel-ops-btn"
                  onClick={() => setSideMode((m) => (m === 'pageOps' ? 'none' : 'pageOps'))}
                  className={`studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs cursor-pointer ${
                    sideMode === 'pageOps'
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-tint)] text-[var(--accent-ink)] font-semibold'
                      : ''
                  }`}
                >
                  <Scissors className="w-3.5 h-3.5" />
                  <span>{isAr ? 'تنظيم وحفظ نسخة' : 'Page Ops'}</span>
                </button>

                {/* Preview / Queue / Live */}
                <button
                  type="button"
                  data-testid="pdf-stage-preview-btn"
                  onClick={() => handleStageRangePreview(false)}
                  className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-[var(--accent-secondary)] font-medium cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{isAr ? 'معاينة (PVW)' : 'Stage Preview'}</span>
                </button>

                {onAddToQueue && (
                  <button
                    type="button"
                    data-testid="pdf-add-queue-btn"
                    onClick={() => handleAddRangeToQueue(false)}
                    className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-[var(--accent-ink)] font-medium cursor-pointer"
                  >
                    <ListPlus className="w-3.5 h-3.5" />
                    <span>{isAr ? 'للقائمة' : 'Queue Page'}</span>
                  </button>
                )}

                <button
                  type="button"
                  data-testid="pdf-project-btn"
                  onClick={() => onProjectToScreen(item, activeSrcPage - 1)}
                  className="studio-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <MonitorPlay className="w-3.5 h-3.5" />
                  <span>{isAr ? 'عرض هذه الصفحة' : 'Project This Page'}</span>
                </button>
              </>
            )}

            {item.download_url && !isMissingFile && (
              <a
                href={item.download_url}
                aria-label={isAr ? 'تنزيل PDF الأصلي' : 'Download Original PDF'}
                className="studio-btn-secondary p-1.5 rounded-lg text-[var(--text-secondary)]"
              >
                <Download className="w-4 h-4" />
              </a>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close PDF viewer"
              className="studio-btn-secondary p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {notice && (
          <div
            data-testid="pdf-workspace-notice"
            className={`px-4 py-2 text-xs font-medium flex items-center justify-between border-b shrink-0 ${
              notice.isError
                ? 'bg-[var(--semantic-danger)]/12 border-[var(--semantic-danger)]/35 text-[var(--semantic-danger)]'
                : 'bg-[var(--accent-tint)] border-[var(--accent-primary)]/40 text-[var(--accent-ink)]'
            }`}
          >
            <span>{notice.text}</span>
            <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Missing File Guard */}
        {isMissingFile ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
            <AlertTriangle className="w-12 h-12 text-[var(--semantic-danger)]" />
            <h4 className="text-base font-bold text-[var(--text-primary)]">
              {isAr ? 'ملف PDF مفقود على القرص' : 'PDF File Missing on Disk'}
            </h4>
            <p className="text-xs text-[var(--text-secondary)] max-w-md leading-relaxed">
              {isAr
                ? 'سجل هذا المستند موجود في قاعدة البيانات، لكن الملف المحلي غير موجود حالياً على القرص. يمكنك استبداله برفع نسخة جديدة دون تعطيل المكتبة.'
                : 'This document record exists in the library, but the backing local PDF file is missing on disk. Re-upload the PDF file or remove the broken entry cleanly.'}
            </p>
            <button type="button" onClick={onClose} className="studio-btn-secondary px-4 py-2 rounded-lg text-xs">
              {isAr ? 'إغلاق' : 'Close'}
            </button>
          </div>
        ) : (
          <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
            {/* Left Thumbnail Strip */}
            {showThumbnails && (
              <aside
                data-testid="pdf-thumbnails-rail"
                className="w-full lg:w-52 max-h-40 lg:max-h-none shrink-0 border-b lg:border-b-0 lg:border-e border-[var(--border-hairline)] bg-[var(--bg-surface-subtle)] p-2.5 flex lg:flex-col gap-2 overflow-x-auto lg:overflow-y-auto"
              >
                <div className="hidden lg:flex items-center justify-between text-[11px] font-semibold text-[var(--text-secondary)] px-1">
                  <span>{isAr ? 'الصفحات' : 'Pages'} ({workingOrder.length})</span>
                  {selectedSrcPages.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedSrcPages([])}
                      className="text-[var(--accent-ink)] hover:underline cursor-pointer"
                    >
                      {isAr ? 'مسح' : 'Clear'} ({selectedSrcPages.length})
                    </button>
                  )}
                </div>

                {workingOrder.map((srcPage, slotIdx) => {
                  const isActive = slotIdx === activeSlot;
                  const isChecked = selectedSrcPages.includes(srcPage);
                  const rotDeg = rotations[srcPage] || 0;
                  const hasSearchHit = searchMatches.some((m) => m.pageNumber === srcPage);
                  return (
                    <div
                      key={`${srcPage}-${slotIdx}`}
                      className={`shrink-0 w-36 lg:w-full rounded-xl border p-1.5 transition-colors space-y-1.5 ${
                        isActive
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-tint)]'
                          : hasSearchHit
                          ? 'border-[var(--accent-secondary)] bg-[var(--accent-secondary)]/10'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-surface)]'
                      }`}
                    >
                      <button
                        type="button"
                        data-testid={`pdf-thumb-${slotIdx + 1}`}
                        onClick={() => setActiveSlot(slotIdx)}
                        className="w-full aspect-video rounded-lg overflow-hidden bg-[#0B0D10] block pointer-events-auto cursor-pointer"
                      >
                        <div className="w-full h-full pointer-events-none">
                          <PdfCanvasPage
                            pdfUrl={item.stream_url}
                            pageNumber={srcPage}
                            compact
                            rotationDeltaDeg={rotDeg}
                            title={`${item.title} p.${srcPage}`}
                          />
                        </div>
                      </button>

                      <div className="flex items-center justify-between gap-1 text-[10px]">
                        <label className="inline-flex items-center gap-1 cursor-pointer text-[var(--text-primary)] font-mono-tabular">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelectSrcPage(srcPage)}
                            aria-label={`Select page ${srcPage}`}
                            className="accent-[var(--accent-primary)]"
                          />
                          <span>#{srcPage}</span>
                          {rotDeg !== 0 && (
                            <span className="text-[var(--accent-ink)] font-semibold">{rotDeg}°</span>
                          )}
                        </label>
                        {sideMode === 'pageOps' && (
                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              disabled={slotIdx === 0}
                              onClick={() => handleMoveSlot(slotIdx, -1)}
                              aria-label={`Move page ${srcPage} up`}
                              className="p-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={slotIdx === workingOrder.length - 1}
                              onClick={() => handleMoveSlot(slotIdx, 1)}
                              aria-label={`Move page ${srcPage} down`}
                              className="p-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </aside>
            )}

            {/* Main PDF Canvas Stage */}
            <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-[#0B0D10]">
              <div className="flex-1 min-h-0 p-2 sm:p-4 overflow-hidden">
                <PdfCanvasPage
                  pdfUrl={item.stream_url}
                  pageNumber={activeSrcPage}
                  zoomScale={zoomPct / 100}
                  fitMode={fitMode}
                  rotationDeltaDeg={activeRotation}
                  title={item.title}
                  onNumPages={(n) => setTotalPages(Math.max(1, n))}
                />
              </div>

              {/* Bottom Navigation & Rotation Quick Bar */}
              <div className="px-4 py-2.5 border-t border-[var(--border-hairline)] bg-[var(--bg-surface-subtle)] flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={activeSlot <= 0}
                    onClick={() => setActiveSlot((s) => Math.max(0, s - 1))}
                    className="studio-btn-secondary inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                    <span>{isAr ? 'السابقة' : 'Prev'}</span>
                  </button>
                  <input
                    type="number"
                    min={1}
                    max={workingOrder.length}
                    value={activeSlot + 1}
                    onChange={(e) => {
                      const val = Math.max(1, Math.min(workingOrder.length, Number(e.target.value) || 1));
                      setActiveSlot(val - 1);
                    }}
                    aria-label="Jump to page number"
                    className="w-14 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-2 py-1 text-xs text-center font-mono-tabular text-[var(--text-primary)]"
                  />
                  <span className="text-xs font-mono-tabular text-[var(--text-secondary)]">
                    / {workingOrder.length}
                  </span>
                  <button
                    type="button"
                    disabled={activeSlot >= workingOrder.length - 1}
                    onClick={() => setActiveSlot((s) => Math.min(workingOrder.length - 1, s + 1))}
                    className="studio-btn-primary inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg disabled:opacity-40 cursor-pointer"
                  >
                    <span>{isAr ? 'التالية' : 'Next'}</span>
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="pdf-rotate-ccw-btn"
                    onClick={() => handleRotatePage(activeSrcPage, -90)}
                    className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs cursor-pointer"
                    title={isAr ? 'تدوير 90° يسار' : 'Rotate 90° CCW'}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>-90°</span>
                  </button>
                  <button
                    type="button"
                    data-testid="pdf-rotate-cw-btn"
                    onClick={() => handleRotatePage(activeSrcPage, 90)}
                    className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs cursor-pointer"
                    title={isAr ? 'تدوير 90° يمين' : 'Rotate 90° CW'}
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    <span>+90°</span>
                  </button>

                  {hasPendingPageEdits && (
                    <button
                      type="button"
                      data-testid="pdf-quick-save-copy-btn"
                      disabled={busy}
                      onClick={() => handleSavePdfCopy(Object.values(rotations).some((d) => d % 360 !== 0) ? 'rotate' : 'reorder')}
                      className="studio-btn-primary inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-50 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{isAr ? 'حفظ التغييرات كنسخة جديدة' : 'Save Copy to Library'}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Right Contextual Inspector Panel (Text/Search OR Page Ops & Range) */}
            {sideMode !== 'none' && (
              <aside className="w-full lg:w-80 shrink-0 border-t lg:border-t-0 lg:border-s border-[var(--border-hairline)] bg-[var(--bg-surface)] flex flex-col overflow-y-auto p-3.5 space-y-4">
                {sideMode === 'textSearch' && (
                  <div data-testid="pdf-text-search-panel" className="space-y-3.5">
                    <div className="space-y-2">
                      <label className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                        <Search className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                        <span>{isAr ? 'البحث داخل مستند PDF' : 'Search Inside PDF'}</span>
                      </label>
                      <div className="flex gap-1.5">
                        <input
                          type="search"
                          data-testid="pdf-search-input"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder={isAr ? 'كلمة أو عبارة داخل النص...' : 'Find word or phrase...'}
                          className="flex-1 studio-input rounded-lg px-2.5 py-1.5 text-xs"
                        />
                        {searchMatches.length > 0 && (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleStepMatch(-1)}
                              aria-label="Previous PDF search match"
                              className="studio-btn-secondary px-2 py-1 rounded text-xs cursor-pointer"
                            >
                              ‹
                            </button>
                            <button
                              type="button"
                              onClick={() => handleStepMatch(1)}
                              aria-label="Next PDF search match"
                              className="studio-btn-secondary px-2 py-1 rounded text-xs cursor-pointer"
                            >
                              ›
                            </button>
                          </div>
                        )}
                      </div>

                      {searchQuery.trim() && (
                        <div className="space-y-1.5 max-h-44 overflow-y-auto">
                          <div className="text-[11px] font-mono-tabular text-[var(--text-secondary)]">
                            {loadingText
                              ? isAr ? 'جاري فهرسة النص...' : 'Indexing PDF text...'
                              : searchMatches.length === 0
                              ? isAr ? 'لا توجد نتائج مطابقة.' : 'No matching pages.'
                              : isAr
                              ? `${searchMatches.length} صفحة مطابقة (${activeMatchIdx + 1}/${searchMatches.length})`
                              : `${searchMatches.length} matching page(s) (${activeMatchIdx + 1}/${searchMatches.length})`}
                          </div>
                          {searchMatches.map((m, idx) => (
                            <button
                              key={`${m.pageNumber}-${idx}`}
                              type="button"
                              onClick={() => {
                                setActiveMatchIdx(idx);
                                jumpToPageNumber(m.pageNumber);
                              }}
                              className={`w-full text-start p-2 rounded-lg border text-[11px] transition-colors cursor-pointer ${
                                m.pageNumber === activeSrcPage
                                  ? 'border-[var(--accent-primary)] bg-[var(--accent-tint)]'
                                  : 'border-[var(--border-hairline)] bg-[var(--bg-surface-subtle)] hover:border-[var(--border-strong)]'
                              }`}
                            >
                              <div className="font-bold text-[var(--accent-ink)]">
                                {isAr ? `صفحة #${m.pageNumber}` : `Page #${m.pageNumber}`}
                              </div>
                              <div className="text-[var(--text-secondary)] line-clamp-2 mt-0.5">
                                {m.snippet}
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Active Page Selectable Text & Copy */}
                    <div className="pt-3 border-t border-[var(--border-hairline)] space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[var(--text-primary)]">
                          {isAr ? `نص الصفحة #${activeSrcPage} (قابل للنسخ)` : `Page #${activeSrcPage} Selectable Text`}
                        </span>
                        <button
                          type="button"
                          data-testid="pdf-copy-text-btn"
                          onClick={handleCopyActivePageText}
                          className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] cursor-pointer"
                        >
                          {copiedPage ? <Check className="w-3 h-3 text-[var(--semantic-success)]" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedPage ? (isAr ? 'تم النسخ' : 'Copied') : isAr ? 'نسخ' : 'Copy'}</span>
                        </button>
                      </div>
                      <textarea
                        readOnly
                        dir="auto"
                        rows={7}
                        data-testid="pdf-extracted-text-box"
                        value={
                          loadingText && pageTexts[activeSrcPage] === undefined
                            ? isAr ? 'جاري استخراج النص...' : 'Extracting text...'
                            : pageTexts[activeSrcPage] ||
                              (isAr
                                ? 'لا يوجد نص مضمّن قابل للتحديد في هذه الصفحة.'
                                : 'No embedded selectable text found on this page.')
                        }
                        className="w-full studio-input rounded-xl p-2.5 text-xs leading-relaxed resize-none select-text"
                      />
                    </div>

                    {/* Stage Range in Preview / Queue */}
                    <div className="pt-3 border-t border-[var(--border-hairline)] space-y-2">
                      <div className="text-xs font-bold text-[var(--text-primary)]">
                        {isAr ? 'عرض / إضافة نطاق صفحات محدد' : 'Stage or Queue Page Range'}
                      </div>
                      <div className="flex items-center gap-2 text-xs">
                        <label className="flex-1 space-y-1">
                          <span className="text-[11px] text-[var(--text-secondary)]">{isAr ? 'من' : 'From'}</span>
                          <input
                            type="number"
                            min={1}
                            max={totalPages}
                            value={rangeStart}
                            onChange={(e) => setRangeStart(Math.max(1, Math.min(totalPages, Number(e.target.value) || 1)))}
                            className="w-full studio-input rounded-lg px-2 py-1 text-xs font-mono-tabular"
                          />
                        </label>
                        <label className="flex-1 space-y-1">
                          <span className="text-[11px] text-[var(--text-secondary)]">{isAr ? 'إلى' : 'To'}</span>
                          <input
                            type="number"
                            min={rangeStart}
                            max={totalPages}
                            value={rangeEnd}
                            onChange={(e) => setRangeEnd(Math.max(rangeStart, Math.min(totalPages, Number(e.target.value) || rangeStart)))}
                            className="w-full studio-input rounded-lg px-2 py-1 text-xs font-mono-tabular"
                          />
                        </label>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          data-testid="pdf-stage-range-preview-btn"
                          onClick={() => handleStageRangePreview(true)}
                          className="studio-btn-secondary flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>{isAr ? 'معاينة النطاق' : 'Preview Range'}</span>
                        </button>
                        {onAddToQueue && (
                          <button
                            type="button"
                            data-testid="pdf-queue-range-btn"
                            onClick={() => handleAddRangeToQueue(true)}
                            className="studio-btn-secondary flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] cursor-pointer"
                          >
                            <ListPlus className="w-3.5 h-3.5" />
                            <span>{isAr ? 'للقائمة' : 'Queue Range'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {sideMode === 'pageOps' && (
                  <div data-testid="pdf-page-ops-panel" className="space-y-4">
                    <div className="space-y-2">
                      <div className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                        <span>{isAr ? 'عمليات الصفحات (نسخة غير إتلافية)' : 'Non-Destructive PDF Copy Ops'}</span>
                      </div>
                      <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                        {isAr
                          ? 'جميع التعديلات تُحفظ كنسخة جديدة مستقلة في مركز الوسائط دون تغيير الملف الأصلي.'
                          : 'Every operation creates a new independent PDF copy in your Media Library — originals stay untouched.'}
                      </p>

                      <input
                        type="text"
                        value={copyTitle}
                        onChange={(e) => setCopyTitle(e.target.value)}
                        placeholder={isAr ? 'اسم النسخة الجديدة (اختياري)...' : 'New copy title (optional)...'}
                        className="w-full studio-input rounded-lg px-2.5 py-1.5 text-xs"
                      />

                      <div className="space-y-1.5 pt-1">
                        <button
                          type="button"
                          data-testid="pdf-save-reordered-copy-btn"
                          disabled={busy}
                          onClick={() => handleSavePdfCopy('reorder')}
                          className="studio-btn-primary w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold disabled:opacity-50 cursor-pointer"
                        >
                          <RotateCw className="w-3.5 h-3.5" />
                          <span>
                            {isAr
                              ? 'حفظ الترتيب والتدوير كنسخة جديدة'
                              : 'Save Reordered / Rotated Copy'}
                          </span>
                        </button>

                        <button
                          type="button"
                          data-testid="pdf-extract-selected-btn"
                          disabled={busy || selectedSrcPages.length === 0}
                          onClick={() => handleSavePdfCopy('extract')}
                          className="studio-btn-secondary w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium disabled:opacity-45 cursor-pointer"
                        >
                          <Scissors className="w-3.5 h-3.5" />
                          <span>
                            {isAr
                              ? `استخراج الصفحات المحددة (${selectedSrcPages.length})`
                              : `Extract Selected Pages (${selectedSrcPages.length})`}
                          </span>
                        </button>

                        {hasPendingPageEdits && (
                          <button
                            type="button"
                            onClick={() => {
                              setWorkingOrder(Array.from({ length: totalPages }, (_, i) => i + 1));
                              setRotations({});
                              setActiveSlot(0);
                            }}
                            className="w-full text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] py-1 cursor-pointer"
                          >
                            {isAr ? 'إعادة ضبط التعديلات غير المحفوظة' : 'Reset unsaved page order & rotations'}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Merge PDFs into New Copy */}
                    <div className="pt-3 border-t border-[var(--border-hairline)] space-y-2">
                      <div className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                        <FilePlus2 className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                        <span>{isAr ? 'دمج مع ملف PDF آخر' : 'Merge with Library PDF'}</span>
                      </div>
                      {otherMergeablePdfs.length === 0 ? (
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {isAr
                            ? 'ارفع ملف PDF ثانٍ في المكتبة لتتمكن من دمج المستندين في نسخة واحدة.'
                            : 'Upload at least one more local PDF to merge two documents into a new copy.'}
                        </p>
                      ) : (
                        <div className="space-y-2">
                          <select
                            data-testid="pdf-merge-target-select"
                            value={mergeTargetId}
                            onChange={(e) => setMergeTargetId(Number(e.target.value))}
                            className="w-full studio-input rounded-lg px-2.5 py-1.5 text-xs"
                          >
                            {otherMergeablePdfs.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.title} ({p.slide_count || '?'}p)
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            data-testid="pdf-merge-execute-btn"
                            disabled={busy || !mergeTargetId}
                            onClick={handleMergePdf}
                            className="studio-btn-secondary w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold disabled:opacity-50 cursor-pointer"
                          >
                            <FilePlus2 className="w-3.5 h-3.5" />
                            <span>{isAr ? 'دمج في ملف PDF جديد' : 'Merge into New Copy'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Honest Limitations Disclosure */}
                <div
                  data-testid="pdf-capabilities-notice"
                  className="mt-auto pt-3 border-t border-[var(--border-hairline)] text-[11px] text-[var(--text-muted)] flex items-start gap-2 leading-relaxed"
                >
                  <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[var(--accent-ink)]" />
                  <span>
                    {inspectLoading
                      ? isAr ? 'جاري فحص خصائص PDF...' : 'Inspecting PDF...'
                      : isAr
                      ? inspection?.limitationsNoteAr ||
                        'يدعم التصفح، المصغرات، التكبير، نسخ وبحث النص، وتدوير/ترتيب/استخراج/دمج الصفحات في نسخة جديدة؛ ولا يقوم بإعادة كتابة خطوط النص داخل PDF مباشرة.'
                      : inspection?.limitationsNoteEn ||
                        'Supports viewing, thumbnails, zoom/fit, text search/copy, and lossless page rotate/reorder/extract/merge to new copies. Does not rewrite embedded PDF glyph streams in place.'}
                  </span>
                </div>
              </aside>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
