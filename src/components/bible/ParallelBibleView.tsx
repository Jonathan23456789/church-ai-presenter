import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  Columns2,
  Compass,
  Copy,
  Eye,
  Layers,
  MonitorPlay,
  Plus,
  Trash2,
} from 'lucide-react';
import { useToast } from '../ui/ToastProvider';
import type { BibleReadingDisplayMode } from '../../shared/bibleNavigation';
import type {
  BibleResearchBundle,
  BibleTranslationCode,
  BibleVerse,
  ParallelBibleResponse,
  UILanguage,
} from '../../shared/types';

interface ParallelBibleViewProps {
  lang: UILanguage;
  bookCode: string;
  chapter: number;
  selectedVerseNums: number[];
  activeVerse?: number;
  readingDisplayMode?: BibleReadingDisplayMode;
  onToggleVerse: (verseNum: number) => void;
  onPrevVerse?: () => void;
  onNextVerse?: () => void;
  canPrevVerse?: boolean;
  canNextVerse?: boolean;
  onPresentVerses: (verses: BibleVerse[], translation: BibleTranslationCode, groupSize: number) => void;
  onPreviewVerses?: (verses: BibleVerse[], translation: BibleTranslationCode, groupSize: number) => void;
  onPresentBilingual?: (verseStart: number, verseEnd: number) => void;
  onPreviewBilingual?: (verseStart: number, verseEnd: number) => void;
}

const FONT_SIZE_CLASSES = {
  sm: 'text-xs',
  md: 'text-sm',
  lg: 'text-base',
  xl: 'text-lg',
} as const;

const LINE_HEIGHT_CLASSES = {
  compact: 'leading-normal',
  balanced: 'leading-relaxed',
  relaxed: 'leading-[1.95]',
} as const;

export const ParallelBibleView: React.FC<ParallelBibleViewProps> = ({
  lang,
  bookCode,
  chapter,
  selectedVerseNums,
  activeVerse = selectedVerseNums[0] || 1,
  readingDisplayMode = 'chapter',
  onToggleVerse,
  onPrevVerse,
  onNextVerse,
  canPrevVerse = false,
  canNextVerse = false,
  onPresentVerses,
  onPreviewVerses,
  onPresentBilingual,
  onPreviewBilingual,
}) => {
  const isAr = lang === 'ar';
  const { pushToast } = useToast();

  const [columnsOrder, setColumnsOrder] = useState<string[]>(['SVD', 'WEB']);
  const [addCode, setAddCode] = useState<string>('KJV');
  const [data, setData] = useState<ParallelBibleResponse | null>(null);
  const [loading, setLoading] = useState(false);

  // Typography, column width & sync scroll settings
  const [fontSize, setFontSize] = useState<'sm' | 'md' | 'lg' | 'xl'>('md');
  const [lineHeight, setLineHeight] = useState<'compact' | 'balanced' | 'relaxed'>('balanced');
  const [colWidth, setColWidth] = useState<'narrow' | 'balanced' | 'wide'>('balanced');
  const [syncScroll, setSyncScroll] = useState(true);
  const [activeMobileColIdx, setActiveMobileColIdx] = useState(0);
  const [copiedVerse, setCopiedVerse] = useState<number | null>(null);

  // Compare & Research workspace modes (Translations preserved as default)
  const [compareModeTab, setCompareModeTab] = useState<'translations' | 'interpretations' | 'perspectives'>('translations');
  const [researchBundle, setResearchBundle] = useState<BibleResearchBundle | null>(null);
  const [loadingResearch, setLoadingResearch] = useState(false);
  const [selectedMethods, setSelectedMethods] = useState<string[]>(['historical', 'typological']);
  const [activePerspectiveIdx, setActivePerspectiveIdx] = useState(0);

  const colScrollRefs = useRef<Array<HTMLDivElement | null>>([]);
  const syncedRowRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const isSyncingRef = useRef(false);

  const fetchParallel = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/bible/parallel?translations=${encodeURIComponent(columnsOrder.join(','))}&book=${encodeURIComponent(
          bookCode
        )}&chapter=${chapter}`
      );
      if (res.ok) {
        const payload = (await res.json()) as ParallelBibleResponse;
        setData(payload);
      }
    } catch {
      // ignore transient error
    } finally {
      setLoading(false);
    }
  }, [columnsOrder, bookCode, chapter]);

  useEffect(() => {
    void fetchParallel();
  }, [fetchParallel]);

  useEffect(() => {
    if (compareModeTab === 'translations') return;
    let active = true;
    setLoadingResearch(true);
    const vStart = selectedVerseNums[0] || activeVerse || 1;
    const vEnd = selectedVerseNums[selectedVerseNums.length - 1] || vStart;
    fetch(
      `/api/bible/research/passage?book=${encodeURIComponent(bookCode)}&chapter=${chapter}&verseStart=${vStart}&verseEnd=${vEnd}`
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((payload) => {
        if (!active) return;
        setResearchBundle(payload as BibleResearchBundle | null);
      })
      .catch(() => {
        if (active) setResearchBundle(null);
      })
      .finally(() => {
        if (active) setLoadingResearch(false);
      });
    return () => {
      active = false;
    };
  }, [compareModeTab, bookCode, chapter, selectedVerseNums, activeVerse]);

  useEffect(() => {
    if (activeMobileColIdx >= columnsOrder.length) {
      setActiveMobileColIdx(Math.max(0, columnsOrder.length - 1));
    }
  }, [columnsOrder.length, activeMobileColIdx]);

  useEffect(() => {
    const rowEl = syncedRowRefs.current[activeVerse];
    if (rowEl) {
      rowEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [activeVerse, chapter, bookCode, data]);

  const handleColumnScroll = (sourceIdx: number) => {
    if (!syncScroll || isSyncingRef.current) return;
    const sourceEl = colScrollRefs.current[sourceIdx];
    if (!sourceEl) return;
    isSyncingRef.current = true;
    const maxScroll = Math.max(1, sourceEl.scrollHeight - sourceEl.clientHeight);
    const ratio = sourceEl.scrollTop / maxScroll;
    colScrollRefs.current.forEach((el, idx) => {
      if (!el || idx === sourceIdx) return;
      const targetMax = Math.max(1, el.scrollHeight - el.clientHeight);
      el.scrollTop = Math.round(ratio * targetMax);
    });
    window.requestAnimationFrame(() => {
      isSyncingRef.current = false;
    });
  };

  const handleChangeColTranslation = (idx: number, nextCode: string) => {
    const clean = nextCode.trim().toUpperCase();
    if (!clean) return;
    setColumnsOrder((prev) => prev.map((c, i) => (i === idx ? clean : c)));
  };

  const handleMoveCol = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= columnsOrder.length) return;
    setColumnsOrder((prev) => {
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const handleRemoveCol = (idx: number) => {
    if (columnsOrder.length <= 1) return;
    setColumnsOrder((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleAddColumn = () => {
    const clean = addCode.trim().toUpperCase();
    if (!clean) return;
    if (columnsOrder.includes(clean)) {
      pushToast(isAr ? 'الترجمة معروضة بالفعل.' : 'Translation column already active.', 'info');
      return;
    }
    if (columnsOrder.length >= 4) {
      pushToast(isAr ? 'الحد الأقصى ٤ أعمدة مقارنة.' : 'Maximum 4 parallel columns.', 'info');
      return;
    }
    setColumnsOrder((prev) => [...prev, clean]);
  };

  const handleCopyRow = async (verseNum: number) => {
    if (!data) return;
    const row = data.rows.find((r) => r.verse === verseNum);
    if (!row) return;
    const parts = data.columns.map((col) => {
      const cell = row.cells[col.translationCode];
      const text = cell?.verse?.text
        ? cell.verse.text
        : isAr
        ? `[غير متاح في ${col.translationCode}]`
        : `[Missing in ${col.translationCode}]`;
      return `${col.translationCode}: ${text}`;
    });
    const refTitle = `${isAr ? data.bookNameAr : data.bookNameEn} ${chapter}:${verseNum}`;
    await navigator.clipboard.writeText(`${refTitle}\n${parts.join('\n')}`);
    setCopiedVerse(verseNum);
    pushToast(isAr ? 'تم نسخ الآية من الترجمات المتوازية.' : 'Copied parallel verse.', 'info');
    setTimeout(() => setCopiedVerse(null), 1500);
  };

  const handleProjectVerseRange = (vStart: number, vEnd: number, target: 'live' | 'preview') => {
    if (!data) return;
    const hasBothSvdWeb = columnsOrder.includes('SVD') && columnsOrder.includes('WEB');
    if (hasBothSvdWeb && onPresentBilingual && onPreviewBilingual) {
      if (target === 'preview') onPreviewBilingual(vStart, vEnd);
      else onPresentBilingual(vStart, vEnd);
      return;
    }
    const primaryCol = data.columns.find((c) => c.status === 'ok');
    if (!primaryCol) {
      pushToast(isAr ? 'لا توجد ترجمة متاحة للإرسال.' : 'No installed translation available to project.', 'error');
      return;
    }
    const verses = data.rows
      .filter((r) => r.verse >= vStart && r.verse <= vEnd)
      .map((r) => r.cells[primaryCol.translationCode]?.verse)
      .filter((v): v is BibleVerse => Boolean(v));
    if (verses.length === 0) return;
    const code = (primaryCol.translationCode === 'WEB' ? 'WEB' : 'SVD') as BibleTranslationCode;
    if (target === 'preview' && onPreviewVerses) {
      onPreviewVerses(verses, code, 1);
    } else {
      onPresentVerses(verses, code, 1);
    }
  };

  const installedCodes = data?.availableTranslations.map((t) => t.code) || ['SVD', 'WEB'];
  const selectableCodes = Array.from(new Set([...installedCodes, ...columnsOrder, 'KJV', 'NAV']));
  const containerMaxClass =
    colWidth === 'narrow' ? 'max-w-4xl mx-auto' : colWidth === 'wide' ? 'w-full' : 'max-w-6xl mx-auto';
  const gridColsClass =
    columnsOrder.length <= 1
      ? 'md:grid-cols-1'
      : columnsOrder.length === 2
      ? 'md:grid-cols-2'
      : columnsOrder.length === 3
      ? 'md:grid-cols-3'
      : 'md:grid-cols-2 xl:grid-cols-4';

  const selectedRangeStart = selectedVerseNums.length > 0 ? selectedVerseNums[0] : 1;
  const selectedRangeEnd =
    selectedVerseNums.length > 0 ? selectedVerseNums[selectedVerseNums.length - 1] : 1;

  return (
    <div className={`space-y-4 ${containerMaxClass}`} data-testid="parallel-bible-view">
      {/* Toolbar: Compare & Research Mode Switcher + Translation Management */}
      <div className="studio-surface rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Columns2 className="w-4 h-4 text-[var(--accent-ink)]" />
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {isAr ? 'مساحة المقارنة والبحث' : 'Compare & Research Workspace'} —{' '}
                {data ? (isAr ? data.bookNameAr : data.bookNameEn) : bookCode} {chapter}
              </h3>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {isAr
                  ? 'قارن الترجمات الكتابية جنباً إلى جنب، أو مناهج التفسير، أو وجهات النظر التاريخية واللاهوتية.'
                  : 'Compare verse-aligned translations, interpretation methods, or multi-perspective research.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 studio-well rounded-xl">
              <button
                type="button"
                data-testid="compare-mode-translations"
                onClick={() => setCompareModeTab('translations')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap ${
                  compareModeTab === 'translations'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-[var(--shadow-sm)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" />
                <span>{isAr ? 'الترجمات' : 'Translations'}</span>
              </button>
              <button
                type="button"
                data-testid="compare-mode-interpretations"
                onClick={() => setCompareModeTab('interpretations')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap ${
                  compareModeTab === 'interpretations'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-[var(--shadow-sm)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                <Compass className="w-3.5 h-3.5" />
                <span>{isAr ? 'مناهج التفسير' : 'Interpretations'}</span>
              </button>
              <button
                type="button"
                data-testid="compare-mode-perspectives"
                onClick={() => setCompareModeTab('perspectives')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap ${
                  compareModeTab === 'perspectives'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-[var(--shadow-sm)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>{isAr ? 'منظورات متعددة' : 'Perspectives'}</span>
              </button>
            </div>

            {compareModeTab === 'translations' && (
              <>
                <button
                  type="button"
                  data-testid="parallel-present-selected"
                  onClick={() => handleProjectVerseRange(selectedRangeStart, selectedRangeEnd, 'live')}
                  className="studio-btn-primary inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-xl text-xs font-semibold cursor-pointer"
                >
                  <MonitorPlay className="w-3.5 h-3.5" />
                  <span>
                    {isAr ? 'إرسال للبروجكتور' : 'Send to Projector'} ({selectedVerseNums.length || 1})
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleProjectVerseRange(selectedRangeStart, selectedRangeEnd, 'preview')}
                  className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-xl text-xs font-medium cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{isAr ? 'معاينة' : 'Preview'}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Column Controls + Typography (Translations mode only) */}
        {compareModeTab === 'translations' && (
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border-hairline)]">
          {/* Add Column */}
          <div className="flex items-center gap-1.5">
            <select
              data-testid="parallel-add-select"
              value={addCode}
              onChange={(e) => setAddCode(e.target.value)}
              className="px-2.5 min-h-[34px] rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
            >
              {selectableCodes.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
            <button
              type="button"
              data-testid="parallel-add-col-btn"
              onClick={handleAddColumn}
              className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 min-h-[34px] rounded-lg text-xs font-medium cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isAr ? 'إضافة عمود' : 'Add Column'}</span>
            </button>
          </div>

          <div className="flex items-center gap-1 p-0.5 studio-well rounded-lg text-[11px]">
            {(['sm', 'md', 'lg', 'xl'] as const).map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => setFontSize(sz)}
                className={`px-2 py-1 rounded-md font-semibold uppercase cursor-pointer ${
                  fontSize === sz
                    ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {sz}
              </button>
            ))}
          </div>

          <select
            aria-label={isAr ? 'تباعد الأسطر' : 'Line spacing'}
            value={lineHeight}
            onChange={(e) => setLineHeight(e.target.value as 'compact' | 'balanced' | 'relaxed')}
            className="px-2.5 min-h-[34px] rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
          >
            <option value="compact">{isAr ? 'تباعد مضغوط' : 'Compact Spacing'}</option>
            <option value="balanced">{isAr ? 'تباعد متوازن' : 'Balanced Spacing'}</option>
            <option value="relaxed">{isAr ? 'تباعد مريح' : 'Relaxed Spacing'}</option>
          </select>

          <select
            aria-label={isAr ? 'عرض القراءة' : 'Column width'}
            value={colWidth}
            onChange={(e) => setColWidth(e.target.value as 'narrow' | 'balanced' | 'wide')}
            className="px-2.5 min-h-[34px] rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
          >
            <option value="narrow">{isAr ? 'عرض مركز' : 'Focused Width'}</option>
            <option value="balanced">{isAr ? 'عرض متوسط' : 'Balanced Width'}</option>
            <option value="wide">{isAr ? 'عرض كامل' : 'Full Width'}</option>
          </select>

          <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer ms-auto">
            <input
              type="checkbox"
              checked={syncScroll}
              onChange={(e) => setSyncScroll(e.target.checked)}
              className="accent-[var(--accent-primary)]"
            />
            <span>{isAr ? 'مزامنة التمرير' : 'Sync Scroll'}</span>
          </label>
        </div>
        )}
      </div>

      {compareModeTab === 'interpretations' ? (
        <div data-testid="compare-interpretations-panel" className="studio-surface rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-hairline)]">
            <p className="text-xs text-[var(--text-secondary)]">
              {isAr
                ? 'اختر حتى ٣ مناهج تفسير لمقارنة منهجيتها وحدودها ومداخلها المحلية لهذا النص.'
                : 'Select up to 3 interpretation methods to compare approach, limits, and local passage entries.'}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {(researchBundle?.methods || []).map((m) => {
                const active = selectedMethods.includes(m.slug);
                return (
                  <button
                    key={m.slug}
                    type="button"
                    onClick={() => {
                      setSelectedMethods((prev) => {
                        if (prev.includes(m.slug)) {
                          return prev.length > 1 ? prev.filter((x) => x !== m.slug) : prev;
                        }
                        return prev.length >= 3 ? [...prev.slice(1), m.slug] : [...prev, m.slug];
                      });
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${
                      active
                        ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                        : 'bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {isAr ? m.name_ar : m.name_en}
                  </button>
                );
              })}
            </div>
          </div>

          {loadingResearch ? (
            <div className="py-8 text-center text-sm text-[var(--text-secondary)]">
              {isAr ? 'جاري تحميل المناهج...' : 'Loading interpretation methods...'}
            </div>
          ) : (
            <div className={`grid grid-cols-1 ${selectedMethods.length >= 3 ? 'md:grid-cols-3' : selectedMethods.length === 2 ? 'md:grid-cols-2' : 'md:grid-cols-1'} gap-4`}>
              {selectedMethods.map((slug) => {
                const method = researchBundle?.methods.find((m) => m.slug === slug);
                if (!method) return null;
                const matched = (researchBundle?.entries || []).filter((e) => e.method_slug === slug);
                return (
                  <div key={slug} className="space-y-2.5 p-4 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)]">
                    <h4 className="text-sm font-bold text-[var(--text-primary)]">
                      {isAr ? method.name_ar : method.name_en}
                    </h4>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                      {isAr ? method.approach_ar : method.approach_en}
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      <strong className="text-[var(--text-secondary)]">{isAr ? 'الحدود: ' : 'Limits: '}</strong>
                      {isAr ? method.limitations_ar : method.limitations_en}
                    </p>
                    <div className="pt-2 border-t border-[var(--border-hairline)] space-y-2">
                      {matched.length === 0 ? (
                        <p className="text-[11px] italic text-[var(--text-muted)]">
                          {isAr
                            ? 'لا يوجد مدخل محلي محدد لهذا المنهج في هذا الإصحاح بعد.'
                            : 'No local curated entry for this method on this chapter yet.'}
                        </p>
                      ) : (
                        matched.map((e) => (
                          <div key={e.id} className="text-xs space-y-1">
                            <div className="font-semibold text-[var(--accent-ink)]">
                              {isAr ? e.title_ar : e.title_en}
                            </div>
                            <p dir="auto" className="text-[var(--text-primary)] leading-relaxed">
                              {isAr ? e.body_ar : e.body_en}
                            </p>
                            <div className="text-[10px] text-[var(--text-muted)]">
                              {e.entry_kind === 'direct_quote' ? (isAr ? 'اقتباس مباشر' : 'Direct Quote') : (isAr ? 'ملخص منسوب' : 'Summary')} · {e.author}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : compareModeTab === 'perspectives' ? (
        <div data-testid="compare-perspectives-panel" className="studio-surface rounded-2xl p-5 space-y-4">
          {loadingResearch ? (
            <div className="py-8 text-center text-sm text-[var(--text-secondary)]">
              {isAr ? 'جاري تحميل المنظورات...' : 'Loading multi-perspective research...'}
            </div>
          ) : (() => {
            const activeRow = data?.rows.find((r) => r.verse === activeVerse) || data?.rows[0];
            const svdText = activeRow?.cells?.SVD?.verse?.text || '';
            const webText = activeRow?.cells?.WEB?.verse?.text || '';
            const entries = researchBundle?.entries || [];
            const panels = [
              {
                key: 'scripture',
                label: isAr ? 'النص الكتابي (حرفي)' : 'Scripture (Verbatim)',
                meta: isAr ? 'مصدر كتابي موثق' : 'Verified Bible Text',
                body: isAr ? svdText || webText : webText || svdText,
                kind: 'scripture' as const,
              },
              {
                key: 'historical',
                label: isAr ? 'السياق التاريخي واللغوي' : 'Historical & Linguistic',
                meta: isAr ? 'ملاحظات خلفية ولغة' : 'Background & Language',
                items: entries.filter((e) => e.category === 'historical' || e.category === 'linguistic'),
                kind: 'research' as const,
              },
              {
                key: 'patristic',
                label: isAr ? 'الآباء والتقليد الكنسي' : 'Patristic & Church Fathers',
                meta: isAr ? 'ملخصات/اقتباسات منسوبة' : 'Attributed Summaries/Quotes',
                items: entries.filter((e) => e.is_patristic || e.category === 'patristic'),
                kind: 'research' as const,
              },
              {
                key: 'traditions',
                label: isAr ? 'التقاليد وأوجه الاختلاف' : 'Traditions & Key Differences',
                meta: isAr ? 'تنوع تفسيري' : 'Interpretive Diversity',
                items: entries.filter((e) => e.category === 'tradition' || e.category === 'difference'),
                kind: 'research' as const,
              },
            ];
            return (
              <div className="space-y-4">
                <div className="flex md:hidden items-center gap-1 overflow-x-auto pb-1 border-b border-[var(--border-hairline)]">
                  {panels.map((p, idx) => (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => setActivePerspectiveIdx(idx)}
                      className={`px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 border-b-2 cursor-pointer ${
                        activePerspectiveIdx === idx
                          ? 'border-[var(--accent-primary)] text-[var(--accent-ink)] font-semibold'
                          : 'border-transparent text-[var(--text-secondary)]'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {panels.map((p, idx) => (
                    <div
                      key={p.key}
                      className={`${idx !== activePerspectiveIdx ? 'hidden md:block' : 'block'} p-4 rounded-xl border ${
                        p.kind === 'scripture'
                          ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)]/40'
                          : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)]'
                      } space-y-2`}
                    >
                      <div className="flex items-baseline justify-between gap-2 pb-1.5 border-b border-[var(--border-hairline)]">
                        <h4 className="text-xs font-bold text-[var(--text-primary)]">{p.label}</h4>
                        <span className="text-[10px] text-[var(--text-muted)]">{p.meta}</span>
                      </div>
                      {p.kind === 'scripture' ? (
                        <p dir={isAr ? 'rtl' : 'ltr'} className="text-sm text-[var(--text-primary)] leading-relaxed">
                          {p.body || (isAr ? 'اختر آية من القائمة لعرض نصها.' : 'Select a verse to display its text.')}
                        </p>
                      ) : !p.items || p.items.length === 0 ? (
                        <p className="text-xs italic text-[var(--text-muted)]">
                          {isAr
                            ? 'لا توجد مدخلات محلية موثقة لهذا المنظور في هذا الإصحاح بعد.'
                            : 'No locally verified entries for this perspective on this chapter yet.'}
                        </p>
                      ) : (
                        <div className="divide-y divide-[var(--border-hairline)]">
                          {p.items.map((item) => (
                            <div key={item.id} className="py-2 first:pt-0 last:pb-0 space-y-1 text-xs">
                              <div className="font-semibold text-[var(--text-primary)]">
                                {isAr ? item.title_ar : item.title_en}
                              </div>
                              <p dir="auto" className="text-[var(--text-secondary)] leading-relaxed">
                                {isAr ? item.body_ar : item.body_en}
                              </p>
                              <div className="text-[10px] text-[var(--text-muted)]">
                                {item.entry_kind === 'direct_quote' ? (isAr ? 'اقتباس مباشر' : 'Direct Quote') : (isAr ? 'ملخص منسوب' : 'Summary')} · {item.author}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}
        </div>
      ) : (
      <>
      {/* Column Headers with Reorder / Change / Remove */}
      <div className={`grid grid-cols-1 ${gridColsClass} gap-3`}>
        {(data?.columns || []).map((col, idx) => (
          <div
            key={`${col.translationCode}-${idx}`}
            data-testid={`parallel-col-header-${col.translationCode}`}
            className="studio-surface rounded-xl p-3 flex flex-wrap items-center justify-between gap-2"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <select
                value={col.translationCode}
                onChange={(e) => handleChangeColTranslation(idx, e.target.value)}
                aria-label={`Column ${idx + 1} translation`}
                className="px-2 py-1 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs font-bold text-[var(--text-primary)]"
              >
                {selectableCodes.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
              <span className="text-[11px] text-[var(--text-secondary)] truncate">
                {isAr ? col.nameAr : col.nameEn} · {col.direction.toUpperCase()}
              </span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={idx === 0}
                onClick={() => handleMoveCol(idx, -1)}
                title={isAr ? 'تحريك لليسار' : 'Move Left'}
                className="p-1.5 rounded-lg studio-btn-secondary disabled:opacity-35 cursor-pointer"
              >
                <ArrowLeft className="w-3 h-3" />
              </button>
              <button
                type="button"
                disabled={idx >= columnsOrder.length - 1}
                onClick={() => handleMoveCol(idx, 1)}
                title={isAr ? 'تحريك لليمين' : 'Move Right'}
                className="p-1.5 rounded-lg studio-btn-secondary disabled:opacity-35 cursor-pointer"
              >
                <ArrowRight className="w-3 h-3" />
              </button>
              {columnsOrder.length > 1 && (
                <button
                  type="button"
                  onClick={() => handleRemoveCol(idx)}
                  title={isAr ? 'إزالة العمود' : 'Remove Column'}
                  className="p-1.5 rounded-lg text-[var(--semantic-danger)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>

            {col.status !== 'ok' && (
              <div
                data-testid={`parallel-missing-${col.translationCode}`}
                className="w-full mt-1 p-2 rounded-lg bg-[var(--semantic-warning)]/15 border border-[var(--semantic-warning)]/40 text-[11px] text-[var(--text-primary)] flex items-start gap-1.5"
              >
                <AlertCircle className="w-3.5 h-3.5 text-[var(--semantic-warning)] shrink-0 mt-0.5" />
                <span>{isAr ? col.statusMessageAr : col.statusMessageEn}</span>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Mobile Swipeable Column Switcher */}
      <div className="flex md:hidden items-center gap-1 p-1 studio-well rounded-xl overflow-x-auto">
        {(data?.columns || []).map((col, idx) => (
          <button
            key={`mob-${col.translationCode}-${idx}`}
            type="button"
            onClick={() => setActiveMobileColIdx(idx)}
            className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
              activeMobileColIdx === idx
                ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            {col.translationCode}
          </button>
        ))}
      </div>

      {/* Verse-Aligned Parallel Rows */}
      {loading ? (
        <div className="studio-surface rounded-2xl p-8 text-center text-sm text-[var(--text-secondary)]">
          {isAr ? 'جاري محاذاة الترجمات المتوازية...' : 'Aligning parallel translations...'}
        </div>
      ) : !data || data.rows.length === 0 ? (
        <div className="studio-surface rounded-2xl p-8 text-center text-sm text-[var(--text-secondary)]">
          {isAr
            ? 'لا توجد آيات متاحة لهذا الإصحاح في الترجمات المحددة.'
            : 'No verses found for this chapter in the selected translations.'}
        </div>
      ) : readingDisplayMode === 'single' ? (
        (() => {
          const singleRow =
            data.rows.find((r) => r.verse === activeVerse) || data.rows[0];
          return (
            <div
              data-testid="parallel-single-verse-card"
              className="studio-surface rounded-2xl p-4 sm:p-5 space-y-4 border border-[var(--accent-primary)]/40"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
                <span className="font-mono-tabular text-sm font-bold text-[var(--accent-ink)]">
                  {isAr ? data.bookNameAr : data.bookNameEn} {chapter}:{singleRow.verse}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleCopyRow(singleRow.verse)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg studio-btn-secondary text-xs cursor-pointer"
                  >
                    {copiedVerse === singleRow.verse ? (
                      <Check className="w-3.5 h-3.5 text-[var(--semantic-success)]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{isAr ? 'نسخ' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleProjectVerseRange(singleRow.verse, singleRow.verse, 'live')}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-lg studio-btn-primary text-xs font-semibold cursor-pointer"
                  >
                    <MonitorPlay className="w-3.5 h-3.5" />
                    <span>{isAr ? 'عرض' : 'Project'}</span>
                  </button>
                </div>
              </div>

              <div className={`grid grid-cols-1 ${gridColsClass} gap-3`}>
                {data.columns.map((col, cIdx) => {
                  const cell = singleRow.cells[col.translationCode];
                  return (
                    <div
                      key={`single-${singleRow.verse}-${col.translationCode}-${cIdx}`}
                      dir={col.direction}
                      className="p-3.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] space-y-1.5"
                    >
                      <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                        {col.translationCode}
                      </div>
                      {cell?.verse ? (
                        <p
                          className={`${FONT_SIZE_CLASSES[fontSize === 'sm' ? 'md' : fontSize]} ${LINE_HEIGHT_CLASSES[lineHeight]} text-[var(--text-primary)] ${
                            col.language === 'ar' ? 'font-scripture-ar text-lg' : ''
                          }`}
                        >
                          {cell.verse.text}
                        </p>
                      ) : (
                        <p className="text-xs italic text-[var(--semantic-warning)]">
                          {isAr
                            ? `الآية ${singleRow.verse} غير متوفرة في ${col.translationCode}`
                            : `Verse ${singleRow.verse} not available in ${col.translationCode}`}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              {onPrevVerse && onNextVerse && (
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]">
                  <button
                    type="button"
                    disabled={!canPrevVerse}
                    onClick={onPrevVerse}
                    className="studio-btn-secondary inline-flex items-center gap-1 px-3 min-h-[38px] rounded-xl text-xs font-semibold disabled:opacity-40 cursor-pointer"
                  >
                    <span>{isAr ? 'الآية السابقة' : 'Prev Verse'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!canNextVerse}
                    onClick={onNextVerse}
                    className="studio-btn-primary inline-flex items-center gap-1 px-3 min-h-[38px] rounded-xl text-xs font-semibold disabled:opacity-40 cursor-pointer"
                  >
                    <span>{isAr ? 'الآية التالية' : 'Next Verse'}</span>
                  </button>
                </div>
              )}
            </div>
          );
        })()
      ) : syncScroll ? (
        /* Verse-by-Verse Synchronized Rows */
        <div className="studio-surface rounded-2xl divide-y divide-[var(--border-hairline)] max-h-[540px] overflow-y-auto">
          {data.rows.map((row) => {
            const isSelected = selectedVerseNums.includes(row.verse) || row.verse === activeVerse;
            return (
              <div
                key={row.verse}
                ref={(el) => {
                  syncedRowRefs.current[row.verse] = el;
                }}
                onClick={() => onToggleVerse(row.verse)}
                className={`p-3.5 transition-colors cursor-pointer space-y-2 ${
                  isSelected ? 'bg-[var(--accent-tint)]' : 'hover:bg-[var(--bg-surface-subtle)]/70'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-tabular text-xs font-bold text-[var(--accent-ink)]">
                    {isAr ? data.bookNameAr : data.bookNameEn} {chapter}:{row.verse}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleCopyRow(row.verse);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg studio-btn-secondary text-[11px] cursor-pointer"
                    >
                      {copiedVerse === row.verse ? (
                        <Check className="w-3 h-3 text-[var(--semantic-success)]" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>{isAr ? 'نسخ' : 'Copy'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleProjectVerseRange(row.verse, row.verse, 'live');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg studio-btn-primary text-[11px] font-semibold cursor-pointer"
                    >
                      <MonitorPlay className="w-3 h-3" />
                      <span>{isAr ? 'عرض' : 'Project'}</span>
                    </button>
                  </div>
                </div>

                <div className={`grid grid-cols-1 ${gridColsClass} gap-3`}>
                  {data.columns.map((col, cIdx) => {
                    const cell = row.cells[col.translationCode];
                    const hiddenOnMobile = cIdx !== activeMobileColIdx ? 'hidden md:block' : 'block';
                    return (
                      <div
                        key={`${row.verse}-${col.translationCode}-${cIdx}`}
                        dir={col.direction}
                        className={`${hiddenOnMobile} p-2.5 rounded-xl bg-[var(--bg-surface-subtle)]/75 border border-[var(--border-hairline)]`}
                      >
                        <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                          {col.translationCode}
                        </div>
                        {cell?.verse ? (
                          <p
                            className={`${FONT_SIZE_CLASSES[fontSize]} ${LINE_HEIGHT_CLASSES[lineHeight]} text-[var(--text-primary)] ${
                              col.language === 'ar' ? 'font-scripture-ar' : ''
                            }`}
                          >
                            {cell.verse.text}
                          </p>
                        ) : (
                          <p className="text-xs italic text-[var(--semantic-warning)]">
                            {isAr
                              ? `الآية ${row.verse} غير متوفرة في ${col.translationCode}`
                              : `Verse ${row.verse} not available in ${col.translationCode}`}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Independent Unsynced Column Scrolling Mode */
        <div className={`grid grid-cols-1 ${gridColsClass} gap-3`}>
          {data.columns.map((col, cIdx) => (
            <div
              key={`scroll-col-${col.translationCode}-${cIdx}`}
              ref={(el) => {
                colScrollRefs.current[cIdx] = el;
              }}
              onScroll={() => handleColumnScroll(cIdx)}
              dir={col.direction}
              className="studio-surface rounded-2xl p-4 max-h-[520px] overflow-y-auto space-y-2.5"
            >
              <div className="text-xs font-bold text-[var(--accent-ink)] pb-2 border-b border-[var(--border-hairline)]">
                {col.translationCode} — {isAr ? col.nameAr : col.nameEn}
              </div>
              {data.rows.map((row) => {
                const cell = row.cells[col.translationCode];
                const isSelected = selectedVerseNums.includes(row.verse);
                return (
                  <div
                    key={`unsync-${col.translationCode}-${row.verse}`}
                    onClick={() => onToggleVerse(row.verse)}
                    className={`p-2 rounded-lg cursor-pointer transition-colors ${
                      isSelected ? 'bg-[var(--accent-tint)]' : 'hover:bg-[var(--bg-surface-subtle)]'
                    }`}
                  >
                    <span className="font-mono-tabular text-xs font-bold text-[var(--accent-ink)] me-1.5">
                      {row.verse}
                    </span>
                    {cell?.verse ? (
                      <span
                        className={`${FONT_SIZE_CLASSES[fontSize]} ${LINE_HEIGHT_CLASSES[lineHeight]} text-[var(--text-primary)] ${
                          col.language === 'ar' ? 'font-scripture-ar' : ''
                        }`}
                      >
                        {cell.verse.text}
                      </span>
                    ) : (
                      <span className="text-xs italic text-[var(--semantic-warning)]">
                        {isAr ? `غير متاح في ${col.translationCode}` : `Missing in ${col.translationCode}`}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
      </>
      )}
    </div>
  );
};
