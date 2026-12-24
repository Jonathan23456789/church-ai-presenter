import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  Columns2,
  Copy,
  Eye,
  MonitorPlay,
  Plus,
  Trash2,
} from 'lucide-react';
import { useToast } from '../ui/ToastProvider';
import type {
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
  onToggleVerse: (verseNum: number) => void;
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
  onToggleVerse,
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

  const colScrollRefs = useRef<Array<HTMLDivElement | null>>([]);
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
    if (activeMobileColIdx >= columnsOrder.length) {
      setActiveMobileColIdx(Math.max(0, columnsOrder.length - 1));
    }
  }, [columnsOrder.length, activeMobileColIdx]);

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
      {/* Toolbar: Column management & Reader Typography */}
      <div className="studio-surface rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Columns2 className="w-4 h-4 text-[var(--accent-ink)]" />
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {isAr ? 'العرض المتوازي للكتاب المقدس' : 'Parallel Bible View'} —{' '}
                {data ? (isAr ? data.bookNameAr : data.bookNameEn) : bookCode} {chapter}
              </h3>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {isAr
                  ? 'محاذاة رقمية للآيات مع كشف صريح لأي ترجمة أو سفر غير متاح بدون استبدال صامت.'
                  : 'Verse-aligned side-by-side reader with explicit missing translation/verse indicators.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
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
          </div>
        </div>

        {/* Column Controls + Typography */}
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
      </div>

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
      ) : syncScroll ? (
        /* Verse-by-Verse Synchronized Rows */
        <div className="studio-surface rounded-2xl divide-y divide-[var(--border-hairline)] max-h-[540px] overflow-y-auto">
          {data.rows.map((row) => {
            const isSelected = selectedVerseNums.includes(row.verse);
            return (
              <div
                key={row.verse}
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
    </div>
  );
};
