import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { ChevronLeft, ChevronRight, FileText, MonitorPlay, X } from 'lucide-react';
import type { MediaItem, UILanguage } from '../../shared/types';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const pdfDocumentCache = new Map<string, Promise<pdfjsLib.PDFDocumentProxy>>();

function loadPdfDocument(pdfUrl: string): Promise<pdfjsLib.PDFDocumentProxy> {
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
  onNumPages?: (total: number) => void;
}

export const PdfCanvasPage: React.FC<PdfCanvasPageProps> = ({
  pdfUrl,
  pageNumber = 1,
  compact = false,
  title,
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

        const baseVp = page.getViewport({ scale: 1 });
        const targetW = Math.max(200, size.width || (compact ? 360 : 1280));
        const targetH = Math.max(120, size.height || (compact ? 200 : 720));
        const fitScale = Math.min(targetW / baseVp.width, targetH / baseVp.height);
        const dpr = Math.min(compact ? 1.5 : 2, window.devicePixelRatio || 1);
        const renderVp = page.getViewport({ scale: Math.max(0.2, fitScale) * dpr });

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
  }, [pdfUrl, pageNumber, size.width, size.height, compact, onNumPages]);

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full bg-[#090D18] flex items-center justify-center overflow-hidden select-none"
    >
      {error ? (
        <div className="text-center px-6 py-4 space-y-1.5 text-[#AAB4C9]">
          <FileText className="w-8 h-8 text-[#E36B70] mx-auto" />
          <div className="text-xs font-semibold text-[#F8F7F2] truncate max-w-xs mx-auto">
            {title || 'PDF Document'}
          </div>
          <div className="text-[11px] text-[#E36B70]">
            تعذر عرض صفحة الـ PDF · {error}
          </div>
        </div>
      ) : (
        <>
          <canvas
            ref={canvasRef}
            aria-label={title ? `${title} - Page ${pageNumber}` : `PDF Page ${pageNumber}`}
            className="block max-w-full max-h-full shadow-lg"
          />
          {loading && !compact && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/25 pointer-events-none">
              <div className="w-7 h-7 rounded-full border-2 border-[#D6B56D] border-t-transparent animate-spin" />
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
      className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
      role="dialog"
      aria-label={item.title}
    >
      <div className="w-full max-w-5xl h-[86vh] bg-[#141F3D] border border-[rgba(214,181,109,0.28)] rounded-xl flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[rgba(214,181,109,0.18)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText className="w-4 h-4 text-[#D6B56D] shrink-0" />
            <h3 className="text-sm font-bold text-[#F8F7F2] truncate">{item.title}</h3>
            <span className="text-xs font-mono-tabular text-[#D6B56D] bg-[#101A38] px-2.5 py-0.5 rounded-md border border-[rgba(214,181,109,0.18)]">
              {pageNumber} / {totalPages}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onProjectToScreen(item, pageNumber - 1)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#D6B56D] text-[#101A38] rounded-lg hover:bg-[#B8954E]"
            >
              <MonitorPlay className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'عرض هذه الصفحة' : 'Project This Page'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close PDF viewer"
              className="p-1.5 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-[#AAB4C9] hover:text-[#F8F7F2]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 p-4 bg-[#090D18]">
          <PdfCanvasPage
            pdfUrl={item.stream_url}
            pageNumber={pageNumber}
            title={item.title}
            onNumPages={(n) => setTotalPages(Math.max(1, n))}
          />
        </div>

        <div className="px-5 py-3 border-t border-[rgba(214,181,109,0.18)] flex items-center justify-between gap-3 bg-[#101A38]">
          <button
            type="button"
            disabled={pageNumber <= 1}
            onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-lg text-[#F8F7F2] disabled:opacity-40"
          >
            <ChevronRight className="w-4 h-4" />
            <span>{lang === 'ar' ? 'الصفحة السابقة' : 'Previous Page'}</span>
          </button>
          <span className="text-xs font-mono-tabular text-[#AAB4C9]">
            {lang === 'ar' ? `صفحة ${pageNumber} من ${totalPages}` : `Page ${pageNumber} of ${totalPages}`}
          </span>
          <button
            type="button"
            disabled={pageNumber >= totalPages}
            onClick={() => setPageNumber((p) => Math.min(totalPages, p + 1))}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#D6B56D] text-[#101A38] rounded-lg disabled:opacity-40"
          >
            <span>{lang === 'ar' ? 'الصفحة التالية' : 'Next Page'}</span>
            <ChevronLeft className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
