import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Eye, ListPlus, MonitorPlay } from 'lucide-react';
import { BibleReferenceNavigator } from './BibleReferenceNavigator';
import { useBibleBooks } from '../../hooks/useBibleBooks';
import { useToast } from '../ui/ToastProvider';
import {
  canStepBibleChapter,
  canStepBibleVerse,
  formatBibleRefLabel,
  getStepBibleChapterTarget,
  getStepBibleVerseTarget,
  type BibleReadingDisplayMode,
} from '../../shared/bibleNavigation';
import type {
  BibleTranslationCode,
  BibleVerse,
  ServicePlaylistItem,
  UILanguage,
} from '../../shared/types';

interface QuickBiblePickerPanelProps {
  lang: UILanguage;
  defaultTranslation: BibleTranslationCode;
  initialBookCode?: string;
  initialChapter?: number;
  initialVerse?: number;
  onPresentVerse: (verse: BibleVerse) => void;
  onPreviewVerse: (verse: BibleVerse) => void;
  onAddPlaylistCue: (cue: Omit<ServicePlaylistItem, 'id' | 'addedAt'>) => void;
  onAfterAction?: () => void;
  testIdPrefix?: string;
}

export const QuickBiblePickerPanel: React.FC<QuickBiblePickerPanelProps> = ({
  lang,
  defaultTranslation,
  initialBookCode = 'JHN',
  initialChapter = 3,
  initialVerse = 16,
  onPresentVerse,
  onPreviewVerse,
  onAddPlaylistCue,
  onAfterAction,
  testIdPrefix = 'quick-bible-nav',
}) => {
  const isAr = lang === 'ar';
  const { pushToast } = useToast();
  const books = useBibleBooks();
  const [translation, setTranslation] = useState<BibleTranslationCode>(defaultTranslation);
  const [bookCode, setBookCode] = useState(initialBookCode);
  const [chapter, setChapter] = useState(initialChapter);
  const [activeVerse, setActiveVerse] = useState(initialVerse);
  const [readingMode, setReadingMode] = useState<BibleReadingDisplayMode>('single');
  const [verses, setVerses] = useState<BibleVerse[]>([]);
  const [loading, setLoading] = useState(false);
  const pendingLastVerseRef = useRef(false);
  const rowRefs = useRef<Record<number, HTMLDivElement | null>>({});

  useEffect(() => {
    setBookCode(initialBookCode);
    setChapter(initialChapter);
    setActiveVerse(initialVerse);
  }, [initialBookCode, initialChapter, initialVerse]);

  useEffect(() => {
    setLoading(true);
    fetch(
      `/api/bible/chapter?translation=${translation}&book=${encodeURIComponent(bookCode)}&chapter=${chapter}`
    )
      .then((r) => (r.ok ? r.json() : []))
      .then((rows) => {
        const list = Array.isArray(rows) ? (rows as BibleVerse[]) : [];
        setVerses(list);
        if (pendingLastVerseRef.current) {
          pendingLastVerseRef.current = false;
          setActiveVerse(list[list.length - 1]?.verse || 1);
        }
      })
      .catch(() => setVerses([]))
      .finally(() => setLoading(false));
  }, [translation, bookCode, chapter]);

  useEffect(() => {
    const el = rowRefs.current[activeVerse];
    if (el && readingMode !== 'single') {
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [activeVerse, chapter, bookCode, readingMode, verses.length]);

  const canPrevChapter = canStepBibleChapter(books, bookCode, chapter, -1);
  const canNextChapter = canStepBibleChapter(books, bookCode, chapter, 1);
  const canPrevVerse = canStepBibleVerse(books, bookCode, chapter, activeVerse, verses.length, -1);
  const canNextVerse = canStepBibleVerse(books, bookCode, chapter, activeVerse, verses.length, 1);

  const handlePrevChapter = useCallback(() => {
    const target = getStepBibleChapterTarget(books, bookCode, chapter, -1);
    if (!target) return;
    pendingLastVerseRef.current = false;
    setBookCode(target.bookCode);
    setChapter(target.chapter);
    setActiveVerse(1);
  }, [books, bookCode, chapter]);

  const handleNextChapter = useCallback(() => {
    const target = getStepBibleChapterTarget(books, bookCode, chapter, 1);
    if (!target) return;
    pendingLastVerseRef.current = false;
    setBookCode(target.bookCode);
    setChapter(target.chapter);
    setActiveVerse(1);
  }, [books, bookCode, chapter]);

  const handlePrevVerse = useCallback(() => {
    const target = getStepBibleVerseTarget(books, bookCode, chapter, activeVerse, verses.length, -1);
    if (!target) return;
    if (target.needsChapterLoad) {
      pendingLastVerseRef.current = target.verse === 'last';
      setBookCode(target.bookCode);
      setChapter(target.chapter);
      if (typeof target.verse === 'number') setActiveVerse(target.verse);
    } else if (typeof target.verse === 'number') {
      pendingLastVerseRef.current = false;
      setActiveVerse(target.verse);
    }
  }, [activeVerse, books, bookCode, chapter, verses.length]);

  const handleNextVerse = useCallback(() => {
    const target = getStepBibleVerseTarget(books, bookCode, chapter, activeVerse, verses.length, 1);
    if (!target) return;
    pendingLastVerseRef.current = false;
    if (target.needsChapterLoad) {
      setBookCode(target.bookCode);
      setChapter(target.chapter);
      setActiveVerse(1);
    } else if (typeof target.verse === 'number') {
      setActiveVerse(target.verse);
    }
  }, [activeVerse, books, bookCode, chapter, verses.length]);

  const focusedVerse = verses.find((v) => v.verse === activeVerse) || verses[0] || null;
  const activeRefLabel = formatBibleRefLabel(
    books,
    bookCode,
    chapter,
    activeVerse,
    activeVerse,
    translation,
    lang
  );

  const handleQueueVerse = (v: BibleVerse) => {
    const title = `${v.translation_code === 'SVD' ? v.book_name_ar : v.book_name_en} ${v.chapter}:${v.verse}`;
    onAddPlaylistCue({
      itemType: 'bible',
      title,
      subtitle: v.translation_code,
      bibleRef: {
        translation: v.translation_code as BibleTranslationCode,
        bookCode: v.book_code,
        chapter: v.chapter,
        verseStart: v.verse,
        verseEnd: v.verse,
        groupSize: 1,
      },
    });
    pushToast(
      isAr ? `تمت إضافة "${title}" لقائمة الخدمة` : `Added "${title}" to playlist`,
      'success'
    );
  };

  return (
    <div className="space-y-3" data-testid={`${testIdPrefix}-panel`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-[var(--accent-ink)] tabular-nums">
          {activeRefLabel}
        </span>
        <div className="flex items-center gap-1 p-0.5 studio-well rounded-lg text-[11px]">
          {(['SVD', 'WEB'] as const).map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => setTranslation(code)}
              className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                translation === code
                  ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              {code}
            </button>
          ))}
        </div>
      </div>

      {books.length > 0 && (
        <BibleReferenceNavigator
          lang={lang}
          translation={translation}
          books={books}
          bookCode={bookCode}
          chapter={chapter}
          verse={activeVerse}
          verseCount={verses.length}
          onChangeBook={(bk) => {
            pendingLastVerseRef.current = false;
            setBookCode(bk);
            setChapter(1);
            setActiveVerse(1);
          }}
          onChangeChapter={(ch) => {
            pendingLastVerseRef.current = false;
            setChapter(ch);
            setActiveVerse(1);
          }}
          onChangeVerse={(vs) => {
            pendingLastVerseRef.current = false;
            setActiveVerse(vs);
          }}
          readingMode={readingMode}
          onChangeReadingMode={setReadingMode}
          canPrevChapter={canPrevChapter}
          canNextChapter={canNextChapter}
          onPrevChapter={handlePrevChapter}
          onNextChapter={handleNextChapter}
          canPrevVerse={canPrevVerse}
          canNextVerse={canNextVerse}
          onPrevVerse={handlePrevVerse}
          onNextVerse={handleNextVerse}
          variant="compact"
          testIdPrefix={testIdPrefix}
        />
      )}

      {loading ? (
        <div className="py-4 text-center text-xs text-[var(--text-secondary)]">
          {isAr ? 'جاري التحميل...' : 'Loading passage...'}
        </div>
      ) : readingMode === 'single' && focusedVerse ? (
        <div className="p-3.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--accent-primary)]/40 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-[var(--accent-ink)] tabular-nums">
              {focusedVerse.translation_code === 'SVD'
                ? focusedVerse.book_name_ar
                : focusedVerse.book_name_en}{' '}
              {focusedVerse.chapter}:{focusedVerse.verse}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  onPreviewVerse(focusedVerse);
                  onAfterAction?.();
                }}
                title={isAr ? 'معاينة' : 'Preview'}
                className="p-1.5 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-md text-[var(--semantic-success)] hover:border-[var(--semantic-success)] cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleQueueVerse(focusedVerse)}
                title={isAr ? 'إضافة للقائمة' : 'Add to Service'}
                className="p-1.5 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-md text-[var(--accent-ink)] hover:border-[var(--accent-primary)] cursor-pointer"
              >
                <ListPlus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  onPresentVerse(focusedVerse);
                  onAfterAction?.();
                }}
                className="studio-btn-primary inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer"
              >
                <MonitorPlay className="w-3 h-3" />
                <span>{isAr ? 'عرض' : 'Live'}</span>
              </button>
            </div>
          </div>
          <p
            dir={translation === 'SVD' ? 'rtl' : 'ltr'}
            className={`text-sm leading-relaxed text-[var(--text-primary)] ${
              translation === 'SVD' ? 'font-scripture-ar text-base' : ''
            }`}
          >
            {focusedVerse.text}
          </p>
        </div>
      ) : (
        <div className="max-h-56 overflow-y-auto space-y-1.5 pe-1">
          {verses.map((v) => {
            const isSelected = v.verse === activeVerse;
            return (
              <div
                key={v.id}
                ref={(el) => {
                  rowRefs.current[v.verse] = el;
                }}
                onClick={() => setActiveVerse(v.verse)}
                className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                  isSelected
                    ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)]'
                }`}
              >
                <div className="min-w-0 flex-1" dir={translation === 'SVD' ? 'rtl' : 'ltr'}>
                  <span className="text-[11px] font-mono-tabular font-bold text-[var(--accent-ink)] me-1.5">
                    {readingMode === 'verseByVerse' ? `${v.chapter}:${v.verse}` : v.verse}
                  </span>
                  <span className="text-xs text-[var(--text-primary)]">{v.text}</span>
                </div>
                <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    onClick={() => {
                      onPreviewVerse(v);
                      onAfterAction?.();
                    }}
                    title={isAr ? 'معاينة' : 'Preview'}
                    className="p-1.5 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-md text-[var(--semantic-success)] cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQueueVerse(v)}
                    title={isAr ? 'إضافة للقائمة' : 'Add to Service'}
                    className="p-1.5 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-md text-[var(--accent-ink)] cursor-pointer"
                  >
                    <ListPlus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onPresentVerse(v);
                      onAfterAction?.();
                    }}
                    className="studio-btn-primary px-2 py-1 text-[11px] font-semibold rounded-md cursor-pointer"
                  >
                    {isAr ? 'عرض' : 'Live'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
