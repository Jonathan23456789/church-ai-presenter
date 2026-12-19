import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Folder,
  Globe,
  HardDrive,
  Link2,
  Loader2,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import {
  extractUrlsFromText,
  formatBytes,
  sanitizeExternalHttpUrlForBrowser,
} from '../../shared/mediaUtils';
import { compatibilityBadgeMeta } from '../../shared/playbackEngine';
import type {
  MediaAnalysisResult,
  MediaFolder,
  MediaImportJob,
  MediaItem,
  MediaProviderCapabilityInfo,
  UILanguage,
} from '../../shared/types';

interface UniversalImportPanelProps {
  lang: UILanguage;
  folders: MediaFolder[];
  defaultFolderId?: number | null;
  onImportComplete: (item: MediaItem) => void;
  onOpenExistingItem?: (mediaId: number) => void;
}

interface DraftOverrides {
  title: string;
  category: string;
  tags: string;
  folderId: string;
  preferEmbed: boolean;
  allowDuplicate: boolean;
}

const PROVIDER_LABELS: Record<string, { ar: string; en: string }> = {
  youtube: { ar: 'يوتيوب', en: 'YouTube' },
  vimeo: { ar: 'فيميو', en: 'Vimeo' },
  facebook: { ar: 'فيسبوك فيديو', en: 'Facebook Video' },
  google_slides: { ar: 'عروض جوجل', en: 'Google Slides' },
  google_drive: { ar: 'جوجل درايف', en: 'Google Drive' },
  dropbox: { ar: 'دروبوكس', en: 'Dropbox' },
  onedrive: { ar: 'ون درايف', en: 'OneDrive' },
  direct: { ar: 'رابط مباشر', en: 'Direct URL' },
  local: { ar: 'ملف محلي', en: 'Local File' },
};

const STAGE_LABELS: Record<string, { ar: string; en: string }> = {
  pending: { ar: 'في الانتظار', en: 'Queued' },
  analyzing: { ar: 'جاري تحليل الرابط', en: 'Analyzing URL' },
  fetching_metadata: { ar: 'جاري جلب البيانات الوصفية', en: 'Fetching metadata' },
  downloading: { ar: 'جاري التنزيل', en: 'Downloading' },
  processing: { ar: 'جاري الفحص والمعالجة', en: 'Validating & processing' },
  completed: { ar: 'مكتمل', en: 'Completed' },
  failed: { ar: 'فشل', en: 'Failed' },
};

function providerDisplay(provider: string, lang: UILanguage): string {
  const entry = PROVIDER_LABELS[provider];
  if (entry) return lang === 'ar' ? entry.ar : entry.en;
  return provider.replace(/_/g, ' ').toUpperCase();
}

export const UniversalImportPanel: React.FC<UniversalImportPanelProps> = ({
  lang,
  folders,
  defaultFolderId = null,
  onImportComplete,
  onOpenExistingItem,
}) => {
  const isAr = lang === 'ar';
  const [urlInput, setUrlInput] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisResults, setAnalysisResults] = useState<MediaAnalysisResult[]>([]);
  const [drafts, setDrafts] = useState<Record<string, DraftOverrides>>({});
  const [importingUrls, setImportingUrls] = useState<Set<string>>(new Set());
  const [panelMessage, setPanelMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [jobs, setJobs] = useState<MediaImportJob[]>([]);
  const [jobsExpanded, setJobsExpanded] = useState(false);
  const [providers, setProviders] = useState<MediaProviderCapabilityInfo[]>([]);
  const [showProvidersInfo, setShowProvidersInfo] = useState(false);
  const [retryingJobIds, setRetryingJobIds] = useState<Set<string>>(new Set());
  const pollTimerRef = useRef<number | null>(null);

  const loadJobs = async () => {
    try {
      const res = await fetch('/api/media/import/jobs?limit=20');
      if (res.ok) {
        const data = await res.json();
        setJobs(Array.isArray(data) ? data : []);
      }
    } catch {
      // ignore transient network error
    }
  };

  useEffect(() => {
    loadJobs();
    fetch('/api/media/providers')
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => {
        if (Array.isArray(data)) setProviders(data);
      })
      .catch(() => {});
  }, []);

  const hasActiveJob = useMemo(
    () =>
      importingUrls.size > 0 ||
      jobs.some((j) =>
        ['pending', 'analyzing', 'fetching_metadata', 'downloading', 'processing'].includes(j.status)
      ),
    [importingUrls.size, jobs]
  );

  useEffect(() => {
    if (!hasActiveJob) {
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      return;
    }
    if (!pollTimerRef.current) {
      pollTimerRef.current = window.setInterval(loadJobs, 800);
    }
    return () => {
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [hasActiveJob]);

  const initDraft = (result: MediaAnalysisResult): DraftOverrides => ({
    title: result.title || '',
    category: result.mediaType === 'presentation' ? 'Presentations' : result.mediaType === 'document' ? 'Documents' : 'Imported',
    tags: '',
    folderId: defaultFolderId ? String(defaultFolderId) : '',
    preferEmbed: result.storageStatus === 'external_embed' || (!result.canDownload && result.canEmbed),
    allowDuplicate: false,
  });

  const handleAnalyze = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setPanelMessage(null);
    const urls = extractUrlsFromText(urlInput, 10);
    if (urls.length === 0) {
      setPanelMessage({
        type: 'err',
        text: isAr
          ? 'يرجى لصق رابط واحد أو أكثر (https://...) قبل التحليل.'
          : 'Paste one or more valid links (https://...) before analyzing.',
      });
      return;
    }

    setAnalyzing(true);
    try {
      const res = await fetch('/api/media/import/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(urls.length === 1 ? { url: urls[0] } : { urls }),
      });
      const data = await res.json();

      if (res.status === 429) {
        setPanelMessage({
          type: 'err',
          text: isAr
            ? 'تم تجاوز حد طلبات التحليل مؤقتاً. يرجى المحاولة بعد قليل.'
            : data.error || 'Too many URL analysis requests. Please wait a moment.',
        });
        return;
      }

      const list: MediaAnalysisResult[] = Array.isArray(data?.results) ? data.results : data && typeof data === 'object' && 'originalUrl' in data ? [data] : [];
      if (list.length === 0) {
        setPanelMessage({
          type: 'err',
          text: data?.error || (isAr ? 'تعذر تحليل الرابط.' : 'Could not analyze the provided link(s).'),
        });
        return;
      }

      setAnalysisResults(list);
      const nextDrafts: Record<string, DraftOverrides> = {};
      for (const item of list) {
        nextDrafts[item.originalUrl] = initDraft(item);
      }
      setDrafts(nextDrafts);
    } catch {
      setPanelMessage({
        type: 'err',
        text: isAr
          ? 'حدث خطأ في الاتصال أثناء تحليل الرابط.'
          : 'Network error while analyzing the link(s).',
      });
    } finally {
      setAnalyzing(false);
    }
  };

  const updateDraft = (url: string, patch: Partial<DraftOverrides>) => {
    setDrafts((prev) => ({
      ...prev,
      [url]: { ...prev[url], ...patch },
    }));
  };

  const executeSingleImport = async (result: MediaAnalysisResult, forceEmbed?: boolean) => {
    const draft = drafts[result.originalUrl] || initDraft(result);
    const useEmbed = forceEmbed !== undefined ? forceEmbed : draft.preferEmbed;

    setImportingUrls((prev) => {
      const next = new Set(prev);
      next.add(result.originalUrl);
      return next;
    });
    setJobsExpanded(true);
    setPanelMessage(null);

    try {
      const res = await fetch('/api/media/import/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: result.originalUrl,
          customTitle: draft.title.trim() || undefined,
          category: draft.category.trim() || undefined,
          tags: draft.tags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
          folderId: draft.folderId ? Number(draft.folderId) : null,
          preferEmbed: useEmbed,
          allowDuplicate: draft.allowDuplicate,
        }),
      });
      const data = await res.json();
      await loadJobs();

      if (res.status === 429) {
        setPanelMessage({
          type: 'err',
          text: isAr
            ? 'تم تجاوز حد الاستيراد مؤقتاً. يرجى الانتظار قليلاً ثم المحاولة.'
            : data.error || 'Import rate limit reached. Please wait a moment.',
        });
        return;
      }

      if (!res.ok || data?.job?.status === 'failed') {
        const errText =
          data?.job?.error_message ||
          data?.error ||
          (isAr ? 'فشل استيراد الرابط.' : 'Failed to import this link.');
        setPanelMessage({ type: 'err', text: errText });
        return;
      }

      const importedItem: MediaItem | undefined = data?.item || data?.mediaItem;

      if (data.duplicate && importedItem) {
        setPanelMessage({
          type: 'ok',
          text: isAr
            ? `العنصر موجود بالفعل في المكتبة: "${importedItem.title}".`
            : `Already in Library: "${importedItem.title}".`,
        });
      } else if (importedItem) {
        setPanelMessage({
          type: 'ok',
          text: isAr
            ? `تمت إضافة "${importedItem.title}" إلى مركز الوسائط بنجاح.`
            : `Added "${importedItem.title}" to Media Center.`,
        });
        onImportComplete(importedItem);
      }

      setAnalysisResults((prev) => prev.filter((x) => x.originalUrl !== result.originalUrl));
    } catch {
      setPanelMessage({
        type: 'err',
        text: isAr ? 'انقطع الاتصال أثناء الاستيراد.' : 'Network error during import.',
      });
    } finally {
      setImportingUrls((prev) => {
        const next = new Set(prev);
        next.delete(result.originalUrl);
        return next;
      });
    }
  };

  const handleImportAllValid = async () => {
    const valid = analysisResults.filter((r) => r.ok);
    for (const r of valid) {
      await executeSingleImport(r);
    }
  };

  const handleRetryJob = async (jobId: string) => {
    setRetryingJobIds((prev) => {
      const next = new Set(prev);
      next.add(jobId);
      return next;
    });
    try {
      const res = await fetch(`/api/media/import/jobs/${encodeURIComponent(jobId)}/retry`, {
        method: 'POST',
      });
      const data = await res.json();
      await loadJobs();
      const importedItem: MediaItem | undefined = data?.item || data?.mediaItem;
      if (res.ok && importedItem) {
        onImportComplete(importedItem);
      }
    } finally {
      setRetryingJobIds((prev) => {
        const next = new Set(prev);
        next.delete(jobId);
        return next;
      });
    }
  };

  const handleDeleteJob = async (jobId: string) => {
    await fetch(`/api/media/import/jobs/${encodeURIComponent(jobId)}`, { method: 'DELETE' });
    loadJobs();
  };

  const validResultsCount = analysisResults.filter((r) => r.ok).length;

  return (
    <section
      aria-label={isAr ? 'استيراد ذكي عبر الروابط' : 'Smart Link Import'}
      className="studio-surface rounded-2xl p-5 space-y-4 border border-[var(--border-hairline)]"
    >
      {/* Header & Supported Sources toggle */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[var(--accent-tint)] border border-[var(--accent-primary)]/30 flex items-center justify-center shrink-0">
            <Link2 className="w-4 h-4 text-[var(--accent-ink)]" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              {isAr ? 'استيراد ذكي من الروابط السحابية والمنصات' : 'Smart Link Import'}
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              {isAr
                ? 'الصق رابطاً واحداً أو عدة روابط من YouTube، Vimeo، Facebook، Google Slides/Drive، Dropbox، OneDrive، أو رابط ملف مباشر.'
                : 'Paste one or multiple URLs from YouTube, Vimeo, Facebook, Google Slides/Drive, Dropbox, OneDrive, or direct media files.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowProvidersInfo((v) => !v)}
          className="studio-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] rounded-lg whitespace-nowrap"
        >
          <Globe className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
          <span>{isAr ? 'المنصات المدعومة' : 'Supported Sources'}</span>
          {showProvidersInfo ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* Optional Supported Sources capability matrix */}
      {showProvidersInfo && providers.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1">
          {providers.map((p) => (
            <div
              key={p.id}
              className="rounded-xl p-2.5 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-[11px] space-y-1"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[var(--text-primary)]">{p.displayName}</span>
                <span className="text-[10px] text-[var(--text-muted)]">
                  {p.supportsDownload && p.supportsEmbed
                    ? isAr ? 'حفظ / تضمين' : 'Local / Embed'
                    : p.supportsDownload
                    ? isAr ? 'نسخة محلية' : 'Local Copy'
                    : isAr ? 'تضمين مصرح' : 'Embed Only'}
                </span>
              </div>
              <p className="text-[10px] text-[var(--text-muted)] leading-snug">{p.notes}</p>
              {p.envVars.some((ev) => !ev.configured) && (
                <div className="text-[10px] text-[var(--semantic-warning)]">
                  {isAr ? 'مفتاح اختياري غير مضبوط: ' : 'Optional key unset: '}
                  {p.envVars.filter((ev) => !ev.configured).map((ev) => ev.name).join(', ')}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* URL Paste Input Form */}
      <form onSubmit={handleAnalyze} className="space-y-2.5">
        <div className="flex flex-col sm:flex-row gap-2.5 items-stretch">
          <textarea
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            rows={urlInput.includes('\n') ? 3 : 2}
            dir="ltr"
            data-testid="smart-import-url-input"
            placeholder={
              isAr
                ? 'https://www.youtube.com/watch?v=... أو الصق عدة روابط (رابط في كل سطر)'
                : 'Paste a URL or multiple URLs (one per line), e.g. https://www.youtube.com/watch?v=...'
            }
            aria-label={isAr ? 'روابط الوسائط للاستيراد' : 'Media URLs to import'}
            className="flex-1 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-xl px-3.5 py-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none resize-y font-mono"
          />
          <div className="flex sm:flex-col gap-2 justify-end">
            <button
              type="submit"
              disabled={analyzing || !urlInput.trim()}
              data-testid="smart-import-analyze-btn"
              className="studio-btn-primary inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-xl whitespace-nowrap disabled:opacity-50"
            >
              {analyzing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
              <span>{analyzing ? (isAr ? 'جاري التحليل...' : 'Analyzing...') : isAr ? 'تحليل الرابط' : 'Analyze Link(s)'}</span>
            </button>
            {(urlInput || analysisResults.length > 0) && (
              <button
                type="button"
                onClick={() => {
                  setUrlInput('');
                  setAnalysisResults([]);
                  setPanelMessage(null);
                }}
                className="studio-btn-secondary inline-flex items-center justify-center gap-1 px-3 py-1.5 text-[11px] rounded-lg"
              >
                <X className="w-3.5 h-3.5" />
                <span>{isAr ? 'مسح' : 'Clear'}</span>
              </button>
            )}
          </div>
        </div>
      </form>

      {/* Panel Status / Error Banner */}
      {panelMessage && (
        <div
          role="status"
          data-testid="smart-import-status"
          className={`px-3.5 py-2.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
            panelMessage.type === 'ok'
              ? 'bg-[var(--semantic-success)]/10 border-[var(--semantic-success)]/35 text-[var(--semantic-success)]'
              : 'bg-[var(--semantic-danger)]/10 border-[var(--semantic-danger)]/35 text-[var(--semantic-danger)]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {panelMessage.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span className="truncate">{panelMessage.text}</span>
          </div>
          <button type="button" onClick={() => setPanelMessage(null)} aria-label="Dismiss message">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Analysis Preview Cards */}
      {analysisResults.length > 0 && (
        <div className="space-y-3 pt-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              {isAr
                ? `معاينة الروابط المحللة (${analysisResults.length})`
                : `Analyzed Link Previews (${analysisResults.length})`}
            </span>
            {validResultsCount > 1 && (
              <button
                type="button"
                onClick={handleImportAllValid}
                className="studio-btn-primary px-3 py-1.5 text-xs font-semibold rounded-lg"
              >
                {isAr ? `إضافة الكل (${validResultsCount})` : `Add All Valid (${validResultsCount})`}
              </button>
            )}
          </div>

          <div className="space-y-3">
            {analysisResults.map((res) => {
              const draft = drafts[res.originalUrl] || initDraft(res);
              const isBusy = importingUrls.has(res.originalUrl);
              const safeThumb = sanitizeExternalHttpUrlForBrowser(res.thumbnailUrl);
              const isEmbed = res.storageStatus === 'external_embed' || (!res.canDownload && res.canEmbed);

              if (!res.ok) {
                return (
                  <div
                    key={res.originalUrl}
                    data-testid="smart-import-error-card"
                    className="rounded-xl p-4 bg-[var(--semantic-danger)]/8 border border-[var(--semantic-danger)]/35 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2 min-w-0">
                        <AlertCircle className="w-4 h-4 text-[var(--semantic-danger)] mt-0.5 shrink-0" />
                        <div className="min-w-0 space-y-1">
                          <div className="text-xs font-semibold text-[var(--semantic-danger)]">
                            {isAr
                              ? res.errorMessageAr || res.errorMessage || 'تعذر استيراد هذا الرابط.'
                              : res.errorMessage || 'Could not import this URL.'}
                          </div>
                          <div dir="ltr" className="text-[11px] font-mono text-[var(--text-muted)] truncate">
                            {res.originalUrl}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setAnalysisResults((prev) => prev.filter((x) => x.originalUrl !== res.originalUrl))}
                        aria-label="Remove preview"
                        className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    {res.canEmbedFallback && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => executeSingleImport(res, true)}
                        className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg"
                      >
                        <Globe className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                        <span>{isAr ? 'إضافة كتضمين خارجي بدلاً من ذلك' : 'Embed Instead'}</span>
                      </button>
                    )}
                  </div>
                );
              }

              return (
                <div
                  key={res.originalUrl}
                  data-testid="smart-import-preview-card"
                  className="rounded-xl p-4 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] space-y-3"
                >
                  <div className="flex flex-col md:flex-row gap-4">
                    {/* Thumbnail */}
                    <div className="w-full md:w-44 aspect-video rounded-lg bg-[#0B0D10] overflow-hidden border border-[var(--border-hairline)] shrink-0 flex items-center justify-center">
                      {safeThumb ? (
                        <img
                          src={safeThumb}
                          alt={res.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="text-center px-3 space-y-1 text-slate-300">
                          <Globe className="w-5 h-5 mx-auto text-[var(--accent-ink)]" />
                          <div className="text-[10px] font-semibold uppercase tracking-wide">
                            {providerDisplay(res.provider, lang)}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Editable Fields & Badges */}
                    <div className="flex-1 min-w-0 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="px-2 py-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] font-semibold text-[var(--text-primary)]">
                            {providerDisplay(res.provider, lang)}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-medium ${
                              isEmbed
                                ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)]/35 text-[var(--accent-ink)]'
                                : 'bg-[var(--semantic-success)]/12 border-[var(--semantic-success)]/35 text-[var(--semantic-success)]'
                            }`}
                          >
                            {isEmbed ? <Globe className="w-3 h-3" /> : <HardDrive className="w-3 h-3" />}
                            <span>
                              {isEmbed
                                ? isAr ? 'تضمين خارجي مصرح' : 'Authorized External Embed'
                                : isAr ? 'نسخة محلية' : 'Local Copy'}
                            </span>
                          </span>
                          {res.compatibilityStatus && (() => {
                            const compat = compatibilityBadgeMeta(res.compatibilityStatus, lang);
                            return (
                              <span
                                data-testid="smart-import-compat-badge"
                                className={`inline-flex items-center px-2 py-0.5 rounded-md border font-medium ${compat.toneClass}`}
                              >
                                {compat.label}
                              </span>
                            );
                          })()}
                          {res.mediaType && (
                            <span className="text-[var(--text-muted)] uppercase font-mono-tabular">
                              {res.mediaType}
                            </span>
                          )}
                          {res.fileSizeBytes && res.fileSizeBytes > 0 && (
                            <span className="text-[var(--text-muted)] font-mono-tabular">
                              · {formatBytes(res.fileSizeBytes)}
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => setAnalysisResults((prev) => prev.filter((x) => x.originalUrl !== res.originalUrl))}
                          aria-label="Remove preview"
                          className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
                        <label className="sm:col-span-2 space-y-1">
                          <span className="text-[11px] text-[var(--text-secondary)]">{isAr ? 'العنوان' : 'Title'}</span>
                          <input
                            type="text"
                            value={draft.title}
                            onChange={(e) => updateDraft(res.originalUrl, { title: e.target.value })}
                            className="w-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1.5 text-[var(--text-primary)]"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[11px] text-[var(--text-secondary)]">{isAr ? 'التصنيف' : 'Category'}</span>
                          <input
                            type="text"
                            value={draft.category}
                            onChange={(e) => updateDraft(res.originalUrl, { category: e.target.value })}
                            className="w-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1.5 text-[var(--text-primary)]"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[11px] text-[var(--text-secondary)] flex items-center gap-1">
                            <Folder className="w-3 h-3" />
                            <span>{isAr ? 'المجلد' : 'Folder'}</span>
                          </span>
                          <select
                            value={draft.folderId}
                            onChange={(e) => updateDraft(res.originalUrl, { folderId: e.target.value })}
                            className="w-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1.5 text-[var(--text-primary)]"
                          >
                            <option value="">{isAr ? 'بدون مجلد' : 'Unfiled'}</option>
                            {folders.map((fl) => (
                              <option key={fl.id} value={String(fl.id)}>
                                {fl.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <input
                          type="text"
                          value={draft.tags}
                          onChange={(e) => updateDraft(res.originalUrl, { tags: e.target.value })}
                          placeholder={isAr ? 'وسوم اختيارية (مفصولة بفاصلة)...' : 'Optional tags (comma separated)...'}
                          className="flex-1 min-w-[180px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1.5 text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                        />

                        {res.canDownload && res.canEmbed && (
                          <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={draft.preferEmbed}
                              onChange={(e) => updateDraft(res.originalUrl, { preferEmbed: e.target.checked })}
                              className="accent-[var(--accent-primary)]"
                            />
                            <span>{isAr ? 'تضمين خارجي فقط' : 'Embed only'}</span>
                          </label>
                        )}

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => executeSingleImport(res)}
                          data-testid="smart-import-confirm-btn"
                          className="studio-btn-primary inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap disabled:opacity-60"
                        >
                          {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                          <span>{isBusy ? (isAr ? 'جاري الإضافة...' : 'Adding...') : isAr ? 'تأكيد وإضافة' : 'Confirm & Add'}</span>
                        </button>
                      </div>

                      {/* Duplicate Detection Warning */}
                      {res.duplicateItemId && (
                        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[var(--semantic-warning)]/10 border border-[var(--semantic-warning)]/35 text-[11px] text-[var(--semantic-warning)]">
                          <div className="flex items-center gap-1.5">
                            <Copy className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {isAr
                                ? `تم العثور على نسخة مطابقة في المكتبة: "${res.duplicateTitle || ''}"`
                                : `Duplicate found in Library: "${res.duplicateTitle || ''}"`}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            {onOpenExistingItem && (
                              <button
                                type="button"
                                onClick={() => onOpenExistingItem(res.duplicateItemId!)}
                                className="underline font-semibold"
                              >
                                {isAr ? 'فتح الموجود' : 'Open Existing'}
                              </button>
                            )}
                            <label className="inline-flex items-center gap-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={draft.allowDuplicate}
                                onChange={(e) => updateDraft(res.originalUrl, { allowDuplicate: e.target.checked })}
                                className="accent-[var(--accent-primary)]"
                              />
                              <span>{isAr ? 'استيراد نسخة' : 'Import Copy'}</span>
                            </label>
                          </div>
                        </div>
                      )}

                      {res.warnings.length > 0 && (
                        <div className="text-[11px] text-[var(--text-muted)] space-y-0.5">
                          {res.warnings.map((w, idx) => (
                            <div key={idx}>• {w}</div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Collapsible Recent Import Jobs Queue */}
      {jobs.length > 0 && (
        <div className="pt-2 border-t border-[var(--border-hairline)] space-y-2">
          <button
            type="button"
            onClick={() => setJobsExpanded((v) => !v)}
            className="w-full flex items-center justify-between text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <span className="inline-flex items-center gap-2">
              <span>{isAr ? `سجل عمليات الاستيراد (${jobs.length})` : `Recent Import Jobs (${jobs.length})`}</span>
              {hasActiveJob && <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-ink)]" />}
            </span>
            {jobsExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {jobsExpanded && (
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {jobs.map((job) => {
                const isRunning = ['pending', 'analyzing', 'fetching_metadata', 'downloading', 'processing'].includes(job.status);
                const hasKnownTotal = typeof job.total_bytes === 'number' && job.total_bytes > 0;
                const realPct = hasKnownTotal ? Math.min(100, Math.round((job.bytes_downloaded / job.total_bytes!) * 100)) : null;
                const safeSrc = sanitizeExternalHttpUrlForBrowser(job.source_url);
                const stageInfo = STAGE_LABELS[job.status];

                return (
                  <div
                    key={job.id}
                    className="rounded-xl p-3 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] space-y-1.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {job.status === 'completed' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-[var(--semantic-success)] shrink-0" />
                        ) : job.status === 'failed' ? (
                          <AlertCircle className="w-3.5 h-3.5 text-[var(--semantic-danger)] shrink-0" />
                        ) : (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-ink)] shrink-0" />
                        )}
                        <span className="font-semibold text-[var(--text-primary)]">
                          {providerDisplay(job.provider, lang)}
                        </span>
                        <span className="text-[11px] text-[var(--text-secondary)]">
                          {job.stage_label || (stageInfo ? (isAr ? stageInfo.ar : stageInfo.en) : job.status)}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {safeSrc && (
                          <a
                            href={safeSrc}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label="Open source URL"
                            className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                        {job.status === 'failed' && (
                          <button
                            type="button"
                            disabled={retryingJobIds.has(job.id)}
                            onClick={() => handleRetryJob(job.id)}
                            className="studio-btn-secondary inline-flex items-center gap-1 px-2 py-1 text-[10px] rounded-md"
                          >
                            <RefreshCw className={`w-3 h-3 ${retryingJobIds.has(job.id) ? 'animate-spin' : ''}`} />
                            <span>{isAr ? 'إعادة المحاولة' : 'Retry'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteJob(job.id)}
                          aria-label="Remove job record"
                          className="p-1 text-[var(--text-muted)] hover:text-[var(--semantic-danger)]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {isRunning && (
                      <div className="space-y-1">
                        <div className="flex justify-between text-[10px] font-mono-tabular text-[var(--text-muted)]">
                          <span>
                            {job.bytes_downloaded > 0
                              ? hasKnownTotal
                                ? `${formatBytes(job.bytes_downloaded)} / ${formatBytes(job.total_bytes!)}`
                                : `${formatBytes(job.bytes_downloaded)} ${isAr ? 'تم تنزيلها' : 'downloaded'}`
                              : isAr ? 'جاري التنفيذ...' : 'In progress...'}
                          </span>
                          {realPct !== null && <span>{realPct}%</span>}
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-[var(--bg-surface)] overflow-hidden">
                          {realPct !== null ? (
                            <div
                              className="h-full bg-[var(--accent-primary)] transition-all"
                              style={{ width: `${realPct}%` }}
                            />
                          ) : (
                            <div className="h-full w-2/5 bg-[var(--accent-primary)] animate-pulse rounded-full" />
                          )}
                        </div>
                      </div>
                    )}

                    {job.status === 'failed' && job.error_message && (
                      <div className="text-[11px] text-[var(--semantic-danger)]">{job.error_message}</div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
