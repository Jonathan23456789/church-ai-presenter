import React from 'react';
import { BookOpen, ChevronLeft, ChevronRight, FileText, ListOrdered } from 'lucide-react';
import type { BibleReadingDisplayMode } from '../../shared/bibleNavigation';
import type { BibleBook, BibleTranslationCode, UILanguage } from '../../shared/types';

interface BibleReferenceNavigatorProps {
  lang: UILanguage;
  translation: BibleTranslationCode;
  books: BibleBook[];
  bookCode: string;
  chapter: number;
  verse: number;
  verseCount: number;
  onChangeBook: (bookCode: string) => void;
  onChangeChapter: (chapter: number) => void;
  onChangeVerse: (verse: number) => void;
  readingMode?: BibleReadingDisplayMode;
  onChangeReadingMode?: (mode: BibleReadingDisplayMode) => void;
  canPrevChapter?: boolean;
  canNextChapter?: boolean;
  onPrevChapter?: () => void;
  onNextChapter?: () => void;
  canPrevVerse?: boolean;
  canNextVerse?: boolean;
  onPrevVerse?: () => void;
  onNextVerse?: () => void;
  variant?: 'full' | 'compact';
  testIdPrefix?: string;
  className?: string;
}

export const BibleReferenceNavigator: React.FC<BibleReferenceNavigatorProps> = ({
  lang,
  translation,
  books,
  bookCode,
  chapter,
  verse,
  verseCount,
  onChangeBook,
  onChangeChapter,
  onChangeVerse,
  readingMode = 'chapter',
  onChangeReadingMode,
  canPrevChapter = chapter > 1,
  canNextChapter = false,
  onPrevChapter,
  onNextChapter,
  canPrevVerse = verse > 1 || canPrevChapter,
  canNextVerse = verse < Math.max(1, verseCount) || canNextChapter,
  onPrevVerse,
  onNextVerse,
  variant = 'full',
  testIdPrefix = 'bible-nav',
  className = '',
}) => {
  const isAr = lang === 'ar';
  const currentBook = books.find((b) => b.code === bookCode);
  const maxChapters = Math.max(1, currentBook?.chapter_count || 1);
  const safeChapter = Math.max(1, Math.min(chapter, maxChapters));
  const maxVerses = Math.max(1, verseCount, verse);
  const safeVerse = Math.max(1, Math.min(verse, maxVerses));

  const otBooks = books.filter((b) => b.testament === 'OT');
  const ntBooks = books.filter((b) => b.testament === 'NT');

  const isVerseMode = readingMode === 'single' || readingMode === 'verseByVerse';
  const canStepPrev = isVerseMode && onPrevVerse ? canPrevVerse : Boolean(onPrevChapter && canPrevChapter);
  const canStepNext = isVerseMode && onNextVerse ? canNextVerse : Boolean(onNextChapter && canNextChapter);

  const handleStepPrev = () => {
    if (isVerseMode && onPrevVerse) {
      onPrevVerse();
    } else if (onPrevChapter) {
      onPrevChapter();
    }
  };

  const handleStepNext = () => {
    if (isVerseMode && onNextVerse) {
      onNextVerse();
    } else if (onNextChapter) {
      onNextChapter();
    }
  };

  const PrevIcon = isAr ? ChevronRight : ChevronLeft;
  const NextIcon = isAr ? ChevronLeft : ChevronRight;

  const bookDisplayName = (b: BibleBook) =>
    translation === 'SVD' ? b.name_ar : isAr ? `${b.name_ar} · ${b.name_en}` : b.name_en;

  const selectClass =
    variant === 'compact'
      ? 'min-h-[40px] bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] focus:border-[var(--accent-primary)] focus:outline-none rounded-xl px-2.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] cursor-pointer'
      : 'min-h-[42px] bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] focus:border-[var(--accent-primary)] focus:outline-none rounded-xl px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] cursor-pointer';

  const modeOptions: Array<{
    id: BibleReadingDisplayMode;
    labelAr: string;
    labelEn: string;
    icon: typeof BookOpen;
  }> = [
    { id: 'chapter', labelAr: 'كامل الإصحاح', labelEn: 'Full Chapter', icon: BookOpen },
    { id: 'single', labelAr: 'آية منفردة', labelEn: 'Single Verse', icon: FileText },
    { id: 'verseByVerse', labelAr: 'آية بآية', labelEn: 'Verse-by-Verse', icon: ListOrdered },
  ];

  const prevLabel = isVerseMode
    ? isAr
      ? 'الآية السابقة'
      : 'Prev Verse'
    : isAr
    ? 'الإصحاح السابق'
    : 'Prev Ch';

  const nextLabel = isVerseMode
    ? isAr
      ? 'الآية التالية'
      : 'Next Verse'
    : isAr
    ? 'الإصحاح التالي'
    : 'Next Ch';

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      data-testid={`${testIdPrefix}-bar`}
      className={`studio-surface rounded-2xl border border-[var(--border-hairline)] ${
        variant === 'compact' ? 'p-3 space-y-2.5' : 'p-3.5 sm:p-4 space-y-3'
      } ${className}`}
    >
      {/* Row 1: Book, Chapter & Verse Direct Selectors + Adaptive Prev/Next */}
      <div className="flex flex-wrap items-center gap-2">
        {/* Book Selector */}
        <label className="flex flex-col gap-1 flex-1 min-w-[140px] sm:min-w-[175px]">
          <span className="text-[11px] font-semibold text-[var(--text-secondary)] px-0.5">
            {isAr ? 'السفر' : 'Book'}
          </span>
          <select
            data-testid={`${testIdPrefix}-book-select`}
            aria-label={isAr ? 'اختر السفر' : 'Select Book'}
            value={bookCode}
            onChange={(e) => onChangeBook(e.target.value)}
            className={`${selectClass} w-full`}
          >
            {otBooks.length > 0 && ntBooks.length > 0 ? (
              <>
                <optgroup label={isAr ? 'العهد القديم' : 'Old Testament'}>
                  {otBooks.map((b) => (
                    <option key={b.code} value={b.code}>
                      {bookDisplayName(b)} ({b.chapter_count})
                    </option>
                  ))}
                </optgroup>
                <optgroup label={isAr ? 'العهد الجديد' : 'New Testament'}>
                  {ntBooks.map((b) => (
                    <option key={b.code} value={b.code}>
                      {bookDisplayName(b)} ({b.chapter_count})
                    </option>
                  ))}
                </optgroup>
              </>
            ) : (
              books.map((b) => (
                <option key={b.code} value={b.code}>
                  {bookDisplayName(b)} ({b.chapter_count})
                </option>
              ))
            )}
          </select>
        </label>

        {/* Chapter Selector */}
        <label className="flex flex-col gap-1 min-w-[92px] sm:min-w-[108px]">
          <span className="text-[11px] font-semibold text-[var(--text-secondary)] px-0.5">
            {isAr ? 'الإصحاح' : 'Chapter'}
          </span>
          <select
            data-testid={`${testIdPrefix}-chapter-select`}
            aria-label={isAr ? 'اختر الإصحاح' : 'Select Chapter'}
            value={safeChapter}
            onChange={(e) => onChangeChapter(Number(e.target.value) || 1)}
            className={`${selectClass} font-mono-tabular`}
          >
            {Array.from({ length: maxChapters }, (_, i) => i + 1).map((ch) => (
              <option key={ch} value={ch}>
                {isAr ? `إصحاح ${ch}` : `Ch ${ch}`}
              </option>
            ))}
          </select>
        </label>

        {/* Verse Selector */}
        <label className="flex flex-col gap-1 min-w-[92px] sm:min-w-[108px]">
          <span className="text-[11px] font-semibold text-[var(--text-secondary)] px-0.5">
            {isAr ? 'الآية' : 'Verse'}
          </span>
          <select
            data-testid={`${testIdPrefix}-verse-select`}
            aria-label={isAr ? 'اختر الآية' : 'Select Verse'}
            value={safeVerse}
            onChange={(e) => onChangeVerse(Number(e.target.value) || 1)}
            className={`${selectClass} font-mono-tabular`}
          >
            {Array.from({ length: maxVerses }, (_, i) => i + 1).map((vs) => (
              <option key={vs} value={vs}>
                {isAr ? `آية ${vs}` : `v.${vs}`}
              </option>
            ))}
          </select>
        </label>

        {/* Mode-aware Prev / Next Quick Stepper */}
        {(onPrevChapter || onPrevVerse) && (
          <div className="flex flex-col gap-1 ms-auto">
            <span className="text-[11px] font-semibold text-[var(--text-secondary)] px-0.5">
              {isVerseMode ? (isAr ? 'تنقل بالآية' : 'Step Verse') : isAr ? 'تنقل بالإصحاح' : 'Step Chapter'}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid={`${testIdPrefix}-prev`}
                disabled={!canStepPrev}
                onClick={handleStepPrev}
                aria-label={prevLabel}
                className="studio-btn-secondary inline-flex items-center justify-center gap-1 px-3 min-h-[40px] sm:min-h-[42px] rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 disabled:opacity-40 cursor-pointer"
              >
                <PrevIcon className="w-4 h-4 shrink-0" />
                <span>{prevLabel}</span>
              </button>

              <span className="px-2 text-xs font-mono-tabular font-semibold text-[var(--accent-ink)] whitespace-nowrap">
                {isVerseMode
                  ? `${safeChapter}:${safeVerse}/${maxVerses}`
                  : `${safeChapter}/${maxChapters}`}
              </span>

              <button
                type="button"
                data-testid={`${testIdPrefix}-next`}
                disabled={!canStepNext}
                onClick={handleStepNext}
                aria-label={nextLabel}
                className="studio-btn-primary inline-flex items-center justify-center gap-1 px-3 min-h-[40px] sm:min-h-[42px] rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 disabled:opacity-40 cursor-pointer"
              >
                <span>{nextLabel}</span>
                <NextIcon className="w-4 h-4 shrink-0" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Row 2: Reading Display Mode Switcher + Secondary Verse/Chapter Pager */}
      {(onChangeReadingMode || (variant === 'full' && onPrevVerse && onPrevChapter)) && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]">
          {onChangeReadingMode && (
            <div
              role="tablist"
              aria-label={isAr ? 'وضع العرض والقراءة' : 'Scripture display mode'}
              data-testid={`${testIdPrefix}-mode-group`}
              className="flex flex-wrap items-center gap-1 p-1 studio-well rounded-xl"
            >
              {modeOptions.map((opt) => {
                const Icon = opt.icon;
                const active = readingMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={`${testIdPrefix}-mode-${opt.id}`}
                    onClick={() => onChangeReadingMode(opt.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] shadow-[var(--shadow-sm)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{isAr ? opt.labelAr : opt.labelEn}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Quick Secondary Pager: Always keep Verse step accessible in Chapter mode, and Chapter step accessible in Verse modes */}
          {onPrevVerse && onNextVerse && onPrevChapter && onNextChapter && (
            <div className="flex items-center gap-1.5 text-xs">
              {isVerseMode ? (
                <>
                  <button
                    type="button"
                    data-testid={`${testIdPrefix}-prev-chapter-secondary`}
                    disabled={!canPrevChapter}
                    onClick={onPrevChapter}
                    className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 min-h-[36px] rounded-lg text-xs font-medium whitespace-nowrap shrink-0 disabled:opacity-40 cursor-pointer"
                  >
                    <PrevIcon className="w-3.5 h-3.5" />
                    <span>{isAr ? 'الإصحاح السابق' : 'Prev Chapter'}</span>
                  </button>
                  <button
                    type="button"
                    data-testid={`${testIdPrefix}-next-chapter-secondary`}
                    disabled={!canNextChapter}
                    onClick={onNextChapter}
                    className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 min-h-[36px] rounded-lg text-xs font-medium whitespace-nowrap shrink-0 disabled:opacity-40 cursor-pointer"
                  >
                    <span>{isAr ? 'الإصحاح التالي' : 'Next Chapter'}</span>
                    <NextIcon className="w-3.5 h-3.5" />
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    data-testid={`${testIdPrefix}-prev-verse-secondary`}
                    disabled={!canPrevVerse}
                    onClick={onPrevVerse}
                    className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 min-h-[36px] rounded-lg text-xs font-medium whitespace-nowrap shrink-0 disabled:opacity-40 cursor-pointer"
                  >
                    <PrevIcon className="w-3.5 h-3.5" />
                    <span>{isAr ? 'الآية السابقة' : 'Prev Verse'}</span>
                  </button>
                  <button
                    type="button"
                    data-testid={`${testIdPrefix}-next-verse-secondary`}
                    disabled={!canNextVerse}
                    onClick={onNextVerse}
                    className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 min-h-[36px] rounded-lg text-xs font-medium whitespace-nowrap shrink-0 disabled:opacity-40 cursor-pointer"
                  >
                    <span>{isAr ? 'الآية التالية' : 'Next Verse'}</span>
                    <NextIcon className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
