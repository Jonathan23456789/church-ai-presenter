import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Eye,
  Maximize2,
  Minimize2,
  MonitorPlay,
} from 'lucide-react';
import { BibleReferenceNavigator } from './BibleReferenceNavigator';
import { useBibleBooks } from '../../hooks/useBibleBooks';
import type { BibleReadingDisplayMode } from '../../shared/bibleNavigation';
import type {
  BibleBook,
  BibleTranslationCode,
  BibleVerse,
  UILanguage,
} from '../../shared/types';

interface ScriptureReadingModeProps {
  lang: UILanguage;
  translation: BibleTranslationCode;
  onChangeTranslation: (tr: BibleTranslationCode) => void;
  books?: BibleBook[];
  bookCode: string;
  bookObj?: BibleBook;
  chapter: number;
  activeVerse?: number;
  verses: BibleVerse[];
  readingDisplayMode?: BibleReadingDisplayMode;
  onChangeReadingDisplayMode?: (mode: BibleReadingDisplayMode) => void;
  onChangeBook?: (bookCode: string) => void;
  onChangeChapter?: (chapter: number) => void;
  onChangeVerse?: (verse: number) => void;
  canPrevChapter: boolean;
  canNextChapter: boolean;
  onPrevChapter: () => void;
  onNextChapter: () => void;
  canPrevVerse?: boolean;
  canNextVerse?: boolean;
  onPrevVerse?: () => void;
  onNextVerse?: () => void;
  onRestoreSavedPosition?: (pos: { translation: BibleTranslationCode; bookCode: string; chapter: number }) => void;
  onPresentChapter: () => void;
  onPreviewChapter?: () => void;
  onPresentVerse?: (verse: BibleVerse) => void;
  onPreviewVerse?: (verse: BibleVerse) => void;
}

const STORAGE_KEY = 'churchly_reading_mode_v1';

interface ReadingPrefs {
  fontSize: 'md' | 'lg' | 'xl' | '2xl';
  lineHeight: 'relaxed' | 'loose';
  width: 'narrow' | 'medium' | 'wide';
  showVerseNumbers: boolean;
}

const DEFAULT_PREFS: ReadingPrefs = {
  fontSize: 'lg',
  lineHeight: 'relaxed',
  width: 'medium',
  showVerseNumbers: true,
};

export const ScriptureReadingMode: React.FC<ScriptureReadingModeProps> = ({
  lang,
  translation,
  onChangeTranslation,
  books: providedBooks,
  bookCode,
  bookObj,
  chapter,
  activeVerse = 1,
  verses,
  readingDisplayMode = 'chapter',
  onChangeReadingDisplayMode,
  onChangeBook,
  onChangeChapter,
  onChangeVerse,
  canPrevChapter,
  canNextChapter,
  onPrevChapter,
  onNextChapter,
  canPrevVerse = false,
  canNextVerse = false,
  onPrevVerse,
  onNextVerse,
  onPresentChapter,
  onPreviewChapter,
  onPresentVerse,
  onPreviewVerse,
}) => {
  const isAr = lang === 'ar';
  const books = useBibleBooks(providedBooks);
  const [fullFocus, setFullFocus] = useState(false);
  const [localDisplayMode, setLocalDisplayMode] = useState<BibleReadingDisplayMode>(readingDisplayMode);
  const [localActiveVerse, setLocalActiveVerse] = useState<number>(activeVerse);
  const verseRefs = useRef<Record<number, HTMLElement | null>>({});

  useEffect(() => {
    setLocalDisplayMode(readingDisplayMode);
  }, [readingDisplayMode]);

  useEffect(() => {
    setLocalActiveVerse(activeVerse);
  }, [activeVerse]);

  const effectiveMode = onChangeReadingDisplayMode ? readingDisplayMode : localDisplayMode;
  const effectiveVerse = onChangeVerse ? activeVerse : localActiveVerse;
  const handleSelectVerse = (vNum: number) => {
    if (onChangeVerse) onChangeVerse(vNum);
    else setLocalActiveVerse(vNum);
  };
  const handleSelectMode = (m: BibleReadingDisplayMode) => {
    if (onChangeReadingDisplayMode) onChangeReadingDisplayMode(m);
    else setLocalDisplayMode(m);
  };

  const [prefs, setPrefs] = useState<ReadingPrefs>(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ReadingPrefs>;
        return {
          fontSize: parsed.fontSize || DEFAULT_PREFS.fontSize,
          lineHeight: parsed.lineHeight || DEFAULT_PREFS.lineHeight,
          width: parsed.width || DEFAULT_PREFS.width,
          showVerseNumbers:
            typeof parsed.showVerseNumbers === 'boolean'
              ? parsed.showVerseNumbers
              : DEFAULT_PREFS.showVerseNumbers,
        };
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_PREFS;
  });

  // Save typography preferences + current reading position without overwriting parent navigation on mount
  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          ...prefs,
          translation,
          bookCode,
          chapter,
          verse: effectiveVerse,
        })
      );
    } catch {
      // ignore
    }
  }, [prefs, translation, bookCode, chapter, effectiveVerse]);

  useEffect(() => {
    const el = verseRefs.current[effectiveVerse];
    if (el) {
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [effectiveVerse, effectiveMode, chapter, bookCode]);

  const dir = translation === 'SVD' ? 'rtl' : 'ltr';
  const resolvedBookObj = bookObj || books.find((b) => b.code === bookCode);
  const bookTitle = resolvedBookObj
    ? translation === 'SVD'
      ? resolvedBookObj.name_ar
      : resolvedBookObj.name_en
    : bookCode;

  const fontSizeClass =
    prefs.fontSize === 'md'
      ? 'text-base'
      : prefs.fontSize === 'lg'
      ? 'text-lg'
      : prefs.fontSize === 'xl'
      ? 'text-xl'
      : 'text-2xl';
  const lineHeightClass = prefs.lineHeight === 'loose' ? 'leading-[2.2]' : 'leading-[1.9]';
  const widthClass =
    prefs.width === 'narrow'
      ? 'max-w-2xl'
      : prefs.width === 'medium'
      ? 'max-w-4xl'
      : 'max-w-6xl';

  const focusedVerseObj =
    verses.find((v) => v.verse === effectiveVerse) || verses[0] || null;

  const PrevIcon = isAr ? ChevronRight : ChevronLeft;
  const NextIcon = isAr ? ChevronLeft : ChevronRight;
  const isVerseMode = effectiveMode === 'single' || effectiveMode === 'verseByVerse';

  return (
    <div
      data-testid="scripture-reading-mode"
      className={
        fullFocus
          ? 'fixed inset-0 z-50 bg-[var(--bg-canvas)] overflow-y-auto p-4 sm:p-8'
          : 'space-y-4'
      }
    >
      <div className={`${widthClass} mx-auto space-y-4`}>
        {/* Minimal Reading Controls Bar */}
        <div className="studio-surface rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[var(--accent-ink)]" />
            <span className="text-xs font-bold text-[var(--text-primary)]">
              {isAr ? 'وضع القراءة المتصلة' : 'Distraction-Free Reading Mode'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-0.5 studio-well rounded-lg text-xs">
              {(['SVD', 'WEB'] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => onChangeTranslation(code)}
                  className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                    translation === code
                      ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {code}
                </button>
              ))}
            </div>

            <select
              aria-label={isAr ? 'حجم الخط' : 'Font size'}
              value={prefs.fontSize}
              onChange={(e) =>
                setPrefs((p) => ({ ...p, fontSize: e.target.value as ReadingPrefs['fontSize'] }))
              }
              className="px-2 py-1.5 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
            >
              <option value="md">{isAr ? 'خط متوسط' : 'Medium'}</option>
              <option value="lg">{isAr ? 'خط كبير' : 'Large'}</option>
              <option value="xl">{isAr ? 'خط أكبر' : 'XL'}</option>
              <option value="2xl">{isAr ? 'خط عملاق' : '2XL'}</option>
            </select>

            <select
              aria-label={isAr ? 'تباعد الأسطر' : 'Line spacing'}
              value={prefs.lineHeight}
              onChange={(e) =>
                setPrefs((p) => ({ ...p, lineHeight: e.target.value as ReadingPrefs['lineHeight'] }))
              }
              className="px-2 py-1.5 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
            >
              <option value="relaxed">{isAr ? 'مريح' : 'Relaxed'}</option>
              <option value="loose">{isAr ? 'واسع جداً' : 'Extra Wide Spacing'}</option>
            </select>

            <select
              aria-label={isAr ? 'عرض الصفحة' : 'Reading width'}
              value={prefs.width}
              onChange={(e) =>
                setPrefs((p) => ({ ...p, width: e.target.value as ReadingPrefs['width'] }))
              }
              className="px-2 py-1.5 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
            >
              <option value="narrow">{isAr ? 'عمود ضيق' : 'Narrow'}</option>
              <option value="medium">{isAr ? 'عمود متوسط' : 'Medium'}</option>
              <option value="wide">{isAr ? 'عمود واسع' : 'Wide'}</option>
            </select>

            <label className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={prefs.showVerseNumbers}
                onChange={(e) => setPrefs((p) => ({ ...p, showVerseNumbers: e.target.checked }))}
                className="accent-[var(--accent-primary)]"
              />
              <span>{isAr ? 'أرقام الآيات' : 'Verse #'}</span>
            </label>

            <button
              type="button"
              onClick={() => setFullFocus((v) => !v)}
              className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs cursor-pointer"
            >
              {fullFocus ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              <span>{fullFocus ? (isAr ? 'تصغير' : 'Exit Focus') : isAr ? 'تركيز كامل' : 'Full Focus'}</span>
            </button>
          </div>
        </div>

        {/* Universal Bible Reference Navigation Bar inside Reading Mode */}
        {books.length > 0 && onChangeBook && onChangeChapter && (
          <BibleReferenceNavigator
            lang={lang}
            translation={translation}
            books={books}
            bookCode={bookCode}
            chapter={chapter}
            verse={effectiveVerse}
            verseCount={verses.length}
            onChangeBook={onChangeBook}
            onChangeChapter={onChangeChapter}
            onChangeVerse={handleSelectVerse}
            readingMode={effectiveMode}
            onChangeReadingMode={handleSelectMode}
            canPrevChapter={canPrevChapter}
            canNextChapter={canNextChapter}
            onPrevChapter={onPrevChapter}
            onNextChapter={onNextChapter}
            canPrevVerse={onPrevVerse ? canPrevVerse : effectiveVerse > 1 || canPrevChapter}
            canNextVerse={onNextVerse ? canNextVerse : effectiveVerse < verses.length || canNextChapter}
            onPrevVerse={
              onPrevVerse ||
              (() => {
                if (effectiveVerse > 1) handleSelectVerse(effectiveVerse - 1);
                else if (canPrevChapter) onPrevChapter();
              })
            }
            onNextVerse={
              onNextVerse ||
              (() => {
                if (effectiveVerse < verses.length) handleSelectVerse(effectiveVerse + 1);
                else if (canNextChapter) onNextChapter();
              })
            }
            variant="full"
            testIdPrefix="reading-nav"
          />
        )}

        {/* Reading Body */}
        <article
          dir={dir}
          className="studio-surface rounded-3xl p-6 sm:p-10 space-y-6 shadow-[var(--shadow-md)]"
        >
          <header className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--border-hairline)]">
            <div>
              <h2 className="text-2xl font-bold text-[var(--text-primary)]">
                {bookTitle} —{' '}
                {effectiveMode === 'single' && focusedVerseObj
                  ? `${chapter}:${focusedVerseObj.verse}`
                  : translation === 'SVD'
                  ? `الإصحاح ${chapter}`
                  : `Chapter ${chapter}`}
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-1 tabular-nums">
                {translation} · {verses.length} {translation === 'SVD' ? 'آية' : 'verses'}
                {effectiveMode !== 'chapter' && focusedVerseObj
                  ? ` · ${translation === 'SVD' ? `الآية ${focusedVerseObj.verse}` : `Verse ${focusedVerseObj.verse}`}`
                  : ''}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2" dir={isAr ? 'rtl' : 'ltr'}>
              {effectiveMode === 'single' && focusedVerseObj && onPresentVerse ? (
                <button
                  type="button"
                  data-testid="reading-mode-send-projector"
                  onClick={() => onPresentVerse(focusedVerseObj)}
                  className="studio-btn-primary inline-flex items-center gap-1.5 px-3.5 min-h-[38px] rounded-xl text-xs font-semibold cursor-pointer"
                >
                  <MonitorPlay className="w-3.5 h-3.5" />
                  <span>{isAr ? 'إرسال الآية للبروجكتور' : 'Present Verse'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="reading-mode-send-projector"
                  onClick={onPresentChapter}
                  className="studio-btn-primary inline-flex items-center gap-1.5 px-3.5 min-h-[38px] rounded-xl text-xs font-semibold cursor-pointer"
                >
                  <MonitorPlay className="w-3.5 h-3.5" />
                  <span>{isAr ? 'إرسال الإصحاح للبروجكتور' : 'Send to Projector'}</span>
                </button>
              )}
              {effectiveMode === 'single' && focusedVerseObj && onPreviewVerse ? (
                <button
                  type="button"
                  onClick={() => onPreviewVerse(focusedVerseObj)}
                  className="studio-btn-secondary inline-flex items-center gap-1 px-3 min-h-[38px] rounded-xl text-xs cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{isAr ? 'معاينة الآية' : 'Preview Verse'}</span>
                </button>
              ) : (
                onPreviewChapter && (
                  <button
                    type="button"
                    onClick={onPreviewChapter}
                    className="studio-btn-secondary inline-flex items-center gap-1 px-3 min-h-[38px] rounded-xl text-xs cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>{isAr ? 'معاينة' : 'Preview'}</span>
                  </button>
                )
              )}
            </div>
          </header>

          {verses.length === 0 ? (
            <p className="text-sm text-[var(--text-secondary)] py-6 text-center">
              {isAr
                ? 'هذا الإصحاح غير متاح حالياً في هذه الترجمة.'
                : 'This chapter is not available in the selected translation.'}
            </p>
          ) : effectiveMode === 'single' && focusedVerseObj ? (
            <div
              data-testid="reading-mode-single-verse-card"
              className="py-6 sm:py-10 px-4 sm:px-8 rounded-2xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] space-y-4"
            >
              <div className="flex items-center justify-between gap-2 text-xs font-mono-tabular text-[var(--accent-ink)] font-bold">
                <span>
                  {bookTitle} {chapter}:{focusedVerseObj.verse} ({translation})
                </span>
                <span>
                  {focusedVerseObj.verse} / {verses.length}
                </span>
              </div>
              <p
                className={`${
                  prefs.fontSize === 'md'
                    ? 'text-xl sm:text-2xl'
                    : prefs.fontSize === 'lg'
                    ? 'text-2xl sm:text-3xl'
                    : 'text-3xl sm:text-4xl'
                } ${lineHeightClass} text-[var(--text-primary)] ${
                  translation === 'SVD' ? 'font-scripture-ar' : ''
                }`}
              >
                {focusedVerseObj.text}
              </p>
            </div>
          ) : effectiveMode === 'verseByVerse' ? (
            <div data-testid="reading-mode-verse-by-verse-list" className="space-y-3">
              {verses.map((v) => {
                const isFocused = v.verse === effectiveVerse;
                return (
                  <div
                    key={v.id}
                    ref={(el) => {
                      verseRefs.current[v.verse] = el;
                    }}
                    onClick={() => handleSelectVerse(v.verse)}
                    className={`p-4 rounded-2xl border transition-colors cursor-pointer flex items-start justify-between gap-3 ${
                      isFocused
                        ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)] shadow-[var(--shadow-sm)]'
                        : 'bg-[var(--bg-surface-subtle)]/65 border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="flex items-baseline gap-3 min-w-0 flex-1">
                      <span className="font-mono-tabular text-xs font-bold text-[var(--accent-ink)] min-w-[1.75rem] shrink-0">
                        {v.verse}
                      </span>
                      <p
                        className={`${fontSizeClass} ${lineHeightClass} text-[var(--text-primary)] ${
                          translation === 'SVD' ? 'font-scripture-ar' : ''
                        }`}
                      >
                        {v.text}
                      </p>
                    </div>
                    {onPresentVerse && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onPresentVerse(v);
                        }}
                        className="studio-btn-secondary px-2.5 py-1.5 rounded-lg text-xs font-medium shrink-0 cursor-pointer"
                      >
                        {isAr ? 'عرض' : 'Present'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div
              className={`${fontSizeClass} ${lineHeightClass} text-[var(--text-primary)] ${
                translation === 'SVD' ? 'font-scripture-ar' : ''
              }`}
            >
              {verses.map((v) => {
                const isFocused = v.verse === effectiveVerse;
                return (
                  <span
                    key={v.id}
                    ref={(el) => {
                      verseRefs.current[v.verse] = el;
                    }}
                    onClick={() => handleSelectVerse(v.verse)}
                    className={`inline rounded transition-colors cursor-pointer ${
                      isFocused ? 'bg-[var(--accent-tint)] px-1' : ''
                    }`}
                  >
                    {prefs.showVerseNumbers && (
                      <sup className="font-mono-tabular text-[11px] font-bold text-[var(--accent-ink)] mx-1 select-none">
                        {v.verse}
                      </sup>
                    )}
                    <span>{v.text} </span>
                  </span>
                );
              })}
            </div>
          )}

          {/* Footer Paging (Mode-Aware: Verse in single/verse-by-verse, Chapter in chapter mode) */}
          <footer
            dir={isAr ? 'rtl' : 'ltr'}
            className="pt-5 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3"
          >
            <button
              type="button"
              disabled={isVerseMode && onPrevVerse ? !canPrevVerse : !canPrevChapter}
              onClick={() => {
                if (isVerseMode && onPrevVerse) onPrevVerse();
                else onPrevChapter();
              }}
              className="studio-btn-secondary inline-flex items-center gap-1.5 px-4 min-h-[40px] rounded-xl text-xs font-semibold disabled:opacity-40 cursor-pointer"
            >
              <PrevIcon className="w-4 h-4" />
              <span>
                {isVerseMode
                  ? isAr
                    ? 'الآية السابقة'
                    : 'Previous Verse'
                  : isAr
                  ? 'الإصحاح السابق'
                  : 'Previous Chapter'}
              </span>
            </button>
            <button
              type="button"
              disabled={isVerseMode && onNextVerse ? !canNextVerse : !canNextChapter}
              onClick={() => {
                if (isVerseMode && onNextVerse) onNextVerse();
                else onNextChapter();
              }}
              className="studio-btn-secondary inline-flex items-center gap-1.5 px-4 min-h-[40px] rounded-xl text-xs font-semibold disabled:opacity-40 cursor-pointer"
            >
              <span>
                {isVerseMode
                  ? isAr
                    ? 'الآية التالية'
                    : 'Next Verse'
                  : isAr
                  ? 'الإصحاح التالي'
                  : 'Next Chapter'}
              </span>
              <NextIcon className="w-4 h-4" />
            </button>
          </footer>
        </article>
      </div>
    </div>
  );
};
