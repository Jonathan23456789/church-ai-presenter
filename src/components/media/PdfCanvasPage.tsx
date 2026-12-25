import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { ChevronLeft, ChevronRight, FileText, MonitorPlay, X } from 'lucide-react';
import type { MediaItem, UILanguage } from '../../shared/types';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const pdfDocumentCache = new Map<string, Promise<pdfjsLib.PDFDocumentProxy>>();

export function loadPdfDocument(pdfUrl: string): Promise<pdfjsLib.PDFDocumentProxy> {
  const existing = pdfDocumentCache.get(pdfUrl);
  if (existing) return existing;
  const task = pdfjsLib.getDocument({
    url: pdfUrl,
    disableAutoFetch: false,
    disableStream: false,
  });
  const promise = task.promise.catch((err) => {
    pdfDocumentCache.delete(pdfUrl);
    throw err;
  });
  pdfDocumentCache.set(pdfUrl, promise);
  return promise;
}

interface PdfCanvasPageProps {
  pdfUrl: string;
  pageNumber?: number;
  compact?: boolean;
  title?: string;
  zoomScale?: number;
  fitMode?: 'contain' | 'width';
  rotationDeltaDeg?: number;
  onNumPages?: (total: number) => void;
}

export const PdfCanvasPage: React.FC<PdfCanvasPageProps> = ({
  pdfUrl,
  pageNumber = 1,
  compact = false,
  title,
  zoomScale = 1,
  fitMode = 'contain',
  rotationDeltaDeg = 0,
  onNumPages,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') {
      setSize({ width: compact ? 320 : 1280, height: compact ? 180 : 720 });
      return;
    }
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 10 && rect.height > 10) {
        setSize({ width: Math.round(rect.width), height: Math.round(rect.height) });
      }
    };
    update();
    const obs = new ResizeObserver(update);
    obs.observe(el);
    return () => obs.disconnect();
  }, [compact]);

  useEffect(() => {
    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;

    const renderPage = async () => {
      if (!pdfUrl) {
        setError('Missing PDF URL');
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const doc = await loadPdfDocument(pdfUrl);
        if (cancelled) return;
        onNumPages?.(doc.numPages);
        const safePage = Math.max(1, Math.min(doc.numPages, Math.floor(pageNumber || 1)));
        const page = await doc.getPage(safePage);
        if (cancelled) return;

        const canvas = canvasRef.current;
        if (!canvas) return;

        const totalRotation = (((page.rotate || 0) + (rotationDeltaDeg || 0)) % 360 + 360) % 360;
        const baseVp = page.getViewport({ scale: 1, rotation: totalRotation });
        const targetW = Math.max(200, size.width || (compact ? 360 : 1280));
        const targetH = Math.max(120, size.height || (compact ? 200 : 720));
        const baseFit =
          fitMode === 'width'
            ? targetW / baseVp.width
            : Math.min(targetW / baseVp.width, targetH / baseVp.height);
        const effectiveScale = Math.max(0.2, baseFit * (zoomScale || 1));
        const dpr = Math.min(compact ? 1.5 : 2, window.devicePixelRatio || 1);
        const renderVp = page.getViewport({ scale: effectiveScale * dpr, rotation: totalRotation });

        canvas.width = Math.max(1, Math.floor(renderVp.width));
        canvas.height = Math.max(1, Math.floor(renderVp.height));
        canvas.style.width = `${Math.floor(renderVp.width / dpr)}px`;
        canvas.style.height = `${Math.floor(renderVp.height / dpr)}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        renderTask = page.render({
          canvasContext: ctx,
          viewport: renderVp,
          canvas,
        });
        await renderTask.promise;
        if (!cancelled) setLoading(false);
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : 'Unable to render PDF document';
        setError(msg);
        setLoading(false);
      }
    };

    renderPage();

    return () => {
      cancelled = true;
      try {
        renderTask?.cancel();
      } catch {
        // ignore cancelled render tasks
      }
    };
  }, [pdfUrl, pageNumber, size.width, size.height, compact, zoomScale, fitMode, rotationDeltaDeg, onNumPages]);

  const scrollable = !compact && ((zoomScale && zoomScale > 1.01) || fitMode === 'width');

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full bg-[#0B0D10] flex select-none ${
        scrollable ? 'items-start justify-center overflow-auto p-3' : 'items-center justify-center overflow-hidden'
      }`}
    >
      {error ? (
        <div className="text-center px-6 py-4 space-y-1.5 text-slate-300">
          <FileText className="w-8 h-8 text-[var(--semantic-danger)] mx-auto" />
          <div className="text-xs font-semibold text-white truncate max-w-xs mx-auto">
            {title || 'PDF Document'}
          </div>
          <div className="text-[11px] text-[var(--semantic-danger)]">
            تعذر عرض صفحة الـ PDF · {error}
          </div>
        </div>
      ) : (
        <>
          <canvas
            ref={canvasRef}
            aria-label={title ? `${title} - Page ${pageNumber}` : `PDF Page ${pageNumber}`}
            className={scrollable ? 'block shadow-lg shrink-0' : 'block max-w-full max-h-full shadow-lg'}
          />
          {loading && !compact && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/25 pointer-events-none">
              <div className="w-7 h-7 rounded-full border-2 border-[var(--accent-primary)] border-t-transparent animate-spin" />
            </div>
          )}
        </>
      )}
    </div>
  );
};

interface PdfViewerModalProps {
  item: MediaItem;
  lang: UILanguage;
  onClose: () => void;
  onProjectToScreen: (item: MediaItem, pageIndex: number) => void;
}

export const PdfViewerModal: React.FC<PdfViewerModalProps> = ({
  item,
  lang,
  onClose,
  onProjectToScreen,
}) => {
  const [pageNumber, setPageNumber] = useState(1);
  const [totalPages, setTotalPages] = useState(Math.max(1, item.slide_count || 1));

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-label={item.title}
    >
      <div className="w-full max-w-5xl h-[86vh] bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-2xl shadow-[var(--shadow-modal)] flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText className="w-4 h-4 text-[var(--accent-ink)] shrink-0" />
            <h3 className="text-sm font-bold text-[var(--text-primary)] truncate">{item.title}</h3>
            <span className="text-xs font-mono-tabular text-[var(--text-secondary)]">
              {pageNumber} / {totalPages}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onProjectToScreen(item, pageNumber - 1)}
              className="studio-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg"
            >
              <MonitorPlay className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'عرض هذه الصفحة' : 'Project This Page'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close PDF viewer"
              className="studio-btn-secondary p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 p-4 bg-[#0B0D10]">
          <PdfCanvasPage
            pdfUrl={item.stream_url}
            pageNumber={pageNumber}
            title={item.title}
            onNumPages={(n) => setTotalPages(Math.max(1, n))}
          />
        </div>

        <div className="px-5 py-3 border-t border-[var(--border-hairline)] flex items-center justify-between gap-3 bg-[var(--bg-surface-subtle)]">
          <button
            type="button"
            disabled={pageNumber <= 1}
            onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
            className="studio-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg disabled:opacity-40"
          >
            <ChevronRight className="w-4 h-4" />
            <span>{lang === 'ar' ? 'الصفحة السابقة' : 'Previous Page'}</span>
          </button>
          <span className="text-xs font-mono-tabular text-[var(--text-secondary)]">
            {lang === 'ar' ? `صفحة ${pageNumber} من ${totalPages}` : `Page ${pageNumber} of ${totalPages}`}
          </span>
          <button
            type="button"
            disabled={pageNumber >= totalPages}
            onClick={() => setPageNumber((p) => Math.min(totalPages, p + 1))}
            className="studio-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg disabled:opacity-40"
          >
            <span>{lang === 'ar' ? 'الصفحة التالية' : 'Next Page'}</span>
            <ChevronLeft className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
