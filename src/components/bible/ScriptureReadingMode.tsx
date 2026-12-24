import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Eye,
  Maximize2,
  Minimize2,
  MonitorPlay,
} from 'lucide-react';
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
  bookCode: string;
  bookObj?: BibleBook;
  chapter: number;
  verses: BibleVerse[];
  canPrevChapter: boolean;
  canNextChapter: boolean;
  onPrevChapter: () => void;
  onNextChapter: () => void;
  onRestoreSavedPosition?: (pos: { translation: BibleTranslationCode; bookCode: string; chapter: number }) => void;
  onPresentChapter: () => void;
  onPreviewChapter?: () => void;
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
  bookCode,
  bookObj,
  chapter,
  verses,
  canPrevChapter,
  canNextChapter,
  onPrevChapter,
  onNextChapter,
  onRestoreSavedPosition,
  onPresentChapter,
  onPreviewChapter,
}) => {
  const isAr = lang === 'ar';
  const [fullFocus, setFullFocus] = useState(false);
  const [prefs, setPrefs] = useState<ReadingPrefs>(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ReadingPrefs>;
        return { ...DEFAULT_PREFS, ...parsed };
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_PREFS;
  });

  // Restore last reading position on first mount if saved
  const [restoredOnce, setRestoredOnce] = useState(false);
  useEffect(() => {
    if (restoredOnce) return;
    setRestoredOnce(true);
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          translation?: BibleTranslationCode;
          bookCode?: string;
          chapter?: number;
        };
        if (parsed.bookCode && parsed.chapter && parsed.translation && onRestoreSavedPosition) {
          onRestoreSavedPosition({
            translation: parsed.translation === 'WEB' ? 'WEB' : 'SVD',
            bookCode: parsed.bookCode,
            chapter: parsed.chapter,
          });
        }
      }
    } catch {
      // ignore
    }
  }, [restoredOnce, onRestoreSavedPosition]);

  // Save reading position + typography preferences
  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          ...prefs,
          translation,
          bookCode,
          chapter,
        })
      );
    } catch {
      // ignore
    }
  }, [prefs, translation, bookCode, chapter]);

  const dir = translation === 'SVD' ? 'rtl' : 'ltr';
  const bookTitle = bookObj ? (translation === 'SVD' ? bookObj.name_ar : bookObj.name_en) : bookCode;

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

        {/* Continuous Chapter Body */}
        <article
          dir={dir}
          className="studio-surface rounded-3xl p-6 sm:p-10 space-y-6 shadow-[var(--shadow-md)]"
        >
          <header className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--border-hairline)]">
            <div>
              <h2 className="text-2xl font-bold text-[var(--text-primary)]">
                {bookTitle} — {translation === 'SVD' ? `الإصحاح ${chapter}` : `Chapter ${chapter}`}
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-1">
                {translation} · {verses.length} {translation === 'SVD' ? 'آية' : 'verses'}
              </p>
            </div>

            <div className="flex items-center gap-2" dir={isAr ? 'rtl' : 'ltr'}>
              <button
                type="button"
                data-testid="reading-mode-send-projector"
                onClick={onPresentChapter}
                className="studio-btn-primary inline-flex items-center gap-1.5 px-3.5 min-h-[38px] rounded-xl text-xs font-semibold cursor-pointer"
              >
                <MonitorPlay className="w-3.5 h-3.5" />
                <span>{isAr ? 'إرسال الإصحاح للبروجكتور' : 'Send to Projector'}</span>
              </button>
              {onPreviewChapter && (
                <button
                  type="button"
                  onClick={onPreviewChapter}
                  className="studio-btn-secondary inline-flex items-center gap-1 px-3 min-h-[38px] rounded-xl text-xs cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{isAr ? 'معاينة' : 'Preview'}</span>
                </button>
              )}
            </div>
          </header>

          {verses.length === 0 ? (
            <p className="text-sm text-[var(--text-secondary)] py-6 text-center">
              {isAr
                ? 'هذا الإصحاح غير متاح حالياً في هذه الترجمة.'
                : 'This chapter is not available in the selected translation.'}
            </p>
          ) : (
            <div
              className={`${fontSizeClass} ${lineHeightClass} text-[var(--text-primary)] ${
                translation === 'SVD' ? 'font-scripture-ar' : ''
              }`}
            >
              {verses.map((v) => (
                <span key={v.id} className="inline">
                  {prefs.showVerseNumbers && (
                    <sup className="font-mono-tabular text-[11px] font-bold text-[var(--accent-ink)] mx-1 select-none">
                      {v.verse}
                    </sup>
                  )}
                  <span>{v.text} </span>
                </span>
              ))}
            </div>
          )}

          {/* Footer Chapter Paging */}
          <footer
            dir={isAr ? 'rtl' : 'ltr'}
            className="pt-5 border-t border-[var(--border-hairline)] flex items-center justify-between gap-3"
          >
            <button
              type="button"
              disabled={!canPrevChapter}
              onClick={onPrevChapter}
              className="studio-btn-secondary inline-flex items-center gap-1.5 px-4 min-h-[40px] rounded-xl text-xs font-semibold disabled:opacity-40 cursor-pointer"
            >
              {isAr ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
              <span>{isAr ? 'الإصحاح السابق' : 'Previous Chapter'}</span>
            </button>
            <button
              type="button"
              disabled={!canNextChapter}
              onClick={onNextChapter}
              className="studio-btn-secondary inline-flex items-center gap-1.5 px-4 min-h-[40px] rounded-xl text-xs font-semibold disabled:opacity-40 cursor-pointer"
            >
              <span>{isAr ? 'الإصحاح التالي' : 'Next Chapter'}</span>
              {isAr ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            </button>
          </footer>
        </article>
      </div>
    </div>
  );
};
