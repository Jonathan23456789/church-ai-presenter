import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, Copy, Check, Star, FolderPlus, MonitorPlay, Search, Download, Eye, ListPlus, SlidersHorizontal, Calendar, Library, Sparkles, BookText, NotebookPen, ChevronLeft, ChevronRight } from 'lucide-react';
import { useT } from '../i18n';
import { useToast } from './ui/ToastProvider';
import { CollapsiblePanel, PrevNextPager, SectionTransition } from './ui/MotionPrimitives';
import { useSequentialNavigation } from '../hooks/useSequentialNavigation';
import { ParallelBibleView } from './bible/ParallelBibleView';
import { ScriptureReadingMode } from './bible/ScriptureReadingMode';
import { BibleReferenceNavigator } from './bible/BibleReferenceNavigator';
import { BibleStudyDrawer, type BibleReadingHistoryItem } from './bible/BibleStudyDrawer';
import { BibleReadingPlansView } from './bible/BibleReadingPlansModal';
import { BibleStudySessionsPanel } from './bible/BibleStudySessionsPanel';
import { BibleStudyAssistantPanel } from './bible/BibleStudyAssistantPanel';
import { BibleCommentaryCenter } from './bible/BibleCommentaryCenter';
import {
  canStepBibleChapter,
  canStepBibleVerse,
  getStepBibleChapterTarget,
  getStepBibleVerseTarget,
  type BibleReadingDisplayMode,
} from '../shared/bibleNavigation';
import type {
  BibleBook,
  BibleMeaningSearchHit,
  BibleTranslation,
  BibleTranslationCode,
  BibleUsageStat,
  BibleVerse,
  BilingualVerseComparisonRow,
  ServicePlaylistItem,
  UILanguage,
} from '../shared/types';

interface BibleLibraryViewProps {
  lang: UILanguage;
  defaultTranslation: BibleTranslationCode;
  onPresentVerses: (
    verses: BibleVerse[],
    translation: BibleTranslationCode,
    groupSize: number
  ) => void;
  onPreviewVerses?: (
    verses: BibleVerse[],
    translation: BibleTranslationCode,
    groupSize: number
  ) => void;
  onAddPlaylistCue?: (cue: Omit<ServicePlaylistItem, 'id' | 'addedAt'>) => void;
  onRefreshState?: () => void;
}

interface VerseCollection {
  id: number;
  name: string;
  description: string;
  items: Array<{
    id: number;
    translation_code: BibleTranslationCode;
    book_code: string;
    book_name_ar: string;
    book_name_en: string;
    chapter: number;
    verse_start: number;
    verse_end: number;
  }>;
}

export const BibleLibraryView: React.FC<BibleLibraryViewProps> = ({
  lang,
  defaultTranslation,
  onPresentVerses,
  onPreviewVerses,
  onAddPlaylistCue,
  onRefreshState,
}) => {
  const t = useT(lang);
  const { pushToast } = useToast();
  const [translation, setTranslation] = useState<BibleTranslationCode>(defaultTranslation);
  const [compareMode, setCompareMode] = useState(false);
  const [bilingualRows, setBilingualRows] = useState<BilingualVerseComparisonRow[]>([]);
  const [recentUsage, setRecentUsage] = useState<BibleUsageStat[]>([]);
  const [translations, setTranslations] = useState<BibleTranslation[]>([]);
  const [books, setBooks] = useState<BibleBook[]>([]);
  const [testament, setTestament] = useState<'ALL' | 'OT' | 'NT'>('ALL');
  const [selectedBook, setSelectedBook] = useState<string>('JHN');
  const [selectedChapter, setSelectedChapter] = useState<number>(3);
  const [chapterVerses, setChapterVerses] = useState<BibleVerse[]>([]);
  const [selectedVerseNums, setSelectedVerseNums] = useState<number[]>([16]);
  const [combineOnSlide, setCombineOnSlide] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchMode, setSearchMode] = useState<'standard' | 'meaning'>('standard');
  const [searchResults, setSearchResults] = useState<BibleVerse[] | null>(null);
  const [meaningResults, setMeaningResults] = useState<BibleMeaningSearchHit[] | null>(null);
  const [meaningConcepts, setMeaningConcepts] = useState<string[]>([]);
  const [loadingChapter, setLoadingChapter] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [favorites, setFavorites] = useState<Array<{ book_code: string; chapter: number; verse: number; text: string; book_name_ar: string; book_name_en: string; translation_code: BibleTranslationCode }>>([]);
  const [collections, setCollections] = useState<VerseCollection[]>([]);
  const [newCollectionName, setNewCollectionName] = useState('');
  const [sidePanel, setSidePanel] = useState<'chapter' | 'readingMode' | 'plans' | 'favorites' | 'collections' | 'studySessions' | 'commentary' | 'aiAssistant'>('chapter');
  const [sessionDraft, setSessionDraft] = useState<{ title: string; notes: string } | null>(null);
  const [readingDisplayMode, setReadingDisplayMode] = useState<BibleReadingDisplayMode>('chapter');
  const [studyDrawerOpen, setStudyDrawerOpen] = useState(false);
  const [readingHistoryStack, setReadingHistoryStack] = useState<BibleReadingHistoryItem[]>([]);
  const pendingLastVerseRef = useRef(false);
  const verseRowRefs = useRef<Record<number, HTMLDivElement | null>>({});

  useEffect(() => {
    Promise.all([
      fetch('/api/bible/translations').then((r) => (r.ok ? r.json() : [])),
      fetch('/api/bible/books').then((r) => (r.ok ? r.json() : [])),
      fetch('/api/bible/favorites').then((r) => (r.ok ? r.json() : [])),
      fetch('/api/bible/collections').then((r) => (r.ok ? r.json() : [])),
      fetch('/api/bible/usage?limit=6').then((r) => (r.ok ? r.json() : [])),
    ])
      .then(([trData, bkData, favData, colData, usageData]) => {
        setTranslations(Array.isArray(trData) ? trData : []);
        setBooks(Array.isArray(bkData) ? bkData : []);
        setFavorites(Array.isArray(favData) ? favData : []);
        setCollections(Array.isArray(colData) ? colData : []);
        setRecentUsage(Array.isArray(usageData) ? usageData : []);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    setLoadingChapter(true);
    if (compareMode && sidePanel !== 'readingMode') {
      fetch(`/api/bible/compare?book=${selectedBook}&chapter=${selectedChapter}`)
        .then((r) => (r.ok ? r.json() : []))
        .then((data) => {
          const rows = Array.isArray(data) ? (data as BilingualVerseComparisonRow[]) : [];
          setBilingualRows(rows);
          if (pendingLastVerseRef.current) {
            pendingLastVerseRef.current = false;
            const lastNum = rows[rows.length - 1]?.verse || 1;
            setSelectedVerseNums([lastNum]);
          }
        })
        .catch(() => setBilingualRows([]))
        .finally(() => setLoadingChapter(false));
    } else {
      fetch(`/api/bible/chapter?translation=${translation}&book=${selectedBook}&chapter=${selectedChapter}`)
        .then((r) => (r.ok ? r.json() : []))
        .then((data) => {
          const rows = Array.isArray(data) ? (data as BibleVerse[]) : [];
          setChapterVerses(rows);
          if (pendingLastVerseRef.current) {
            pendingLastVerseRef.current = false;
            const lastNum = rows[rows.length - 1]?.verse || 1;
            setSelectedVerseNums([lastNum]);
          }
        })
        .catch(() => setChapterVerses([]))
        .finally(() => setLoadingChapter(false));
    }
  }, [translation, selectedBook, selectedChapter, compareMode, sidePanel]);

  const currentBookIdx = books.findIndex((b) => b.code === selectedBook);
  const currentBookObj = currentBookIdx >= 0 ? books[currentBookIdx] : undefined;
  const currentTranslationObj = translations.find((tr) => tr.code === translation);
  const filteredBooks = books.filter((b) => (testament === 'ALL' ? true : b.testament === testament));

  const maxChapterForBook = currentBookObj?.chapter_count || 1;
  const currentVerseCount =
    compareMode && sidePanel !== 'readingMode' ? bilingualRows.length : chapterVerses.length;
  const activeVerse = selectedVerseNums[0] || 1;

  const canPrevChapter = canStepBibleChapter(books, selectedBook, selectedChapter, -1);
  const canNextChapter = canStepBibleChapter(books, selectedBook, selectedChapter, 1);
  const canPrevVerse = canStepBibleVerse(books, selectedBook, selectedChapter, activeVerse, currentVerseCount, -1);
  const canNextVerse = canStepBibleVerse(books, selectedBook, selectedChapter, activeVerse, currentVerseCount, 1);

  useEffect(() => {
    const el = verseRowRefs.current[activeVerse];
    if (el && sidePanel === 'chapter' && !compareMode) {
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [activeVerse, selectedChapter, selectedBook, sidePanel, compareMode, readingDisplayMode, chapterVerses.length]);

  const clearSearchToReaderIfNeeded = useCallback(() => {
    setSearchResults(null);
    setMeaningResults(null);
    setMeaningConcepts([]);
    if (sidePanel === 'plans' || sidePanel === 'favorites' || sidePanel === 'collections') {
      setSidePanel('chapter');
    }
  }, [sidePanel]);

  const handleSelectBookDirect = useCallback(
    (bkCode: string) => {
      pendingLastVerseRef.current = false;
      setSelectedBook(bkCode);
      setSelectedChapter(1);
      setSelectedVerseNums([1]);
      clearSearchToReaderIfNeeded();
    },
    [clearSearchToReaderIfNeeded]
  );

  const handleSelectChapterDirect = useCallback(
    (ch: number) => {
      pendingLastVerseRef.current = false;
      setSelectedChapter(Math.max(1, ch));
      setSelectedVerseNums([1]);
      clearSearchToReaderIfNeeded();
    },
    [clearSearchToReaderIfNeeded]
  );

  const handleSelectVerseDirect = useCallback(
    (vs: number) => {
      pendingLastVerseRef.current = false;
      setSelectedVerseNums([Math.max(1, vs)]);
      clearSearchToReaderIfNeeded();
    },
    [clearSearchToReaderIfNeeded]
  );

  const handlePrevChapter = useCallback(() => {
    const target = getStepBibleChapterTarget(books, selectedBook, selectedChapter, -1);
    if (!target) return;
    pendingLastVerseRef.current = false;
    setSelectedBook(target.bookCode);
    setSelectedChapter(target.chapter);
    setSelectedVerseNums([1]);
    clearSearchToReaderIfNeeded();
  }, [books, clearSearchToReaderIfNeeded, selectedBook, selectedChapter]);

  const handleNextChapter = useCallback(() => {
    const target = getStepBibleChapterTarget(books, selectedBook, selectedChapter, 1);
    if (!target) return;
    pendingLastVerseRef.current = false;
    setSelectedBook(target.bookCode);
    setSelectedChapter(target.chapter);
    setSelectedVerseNums([1]);
    clearSearchToReaderIfNeeded();
  }, [books, clearSearchToReaderIfNeeded, selectedBook, selectedChapter]);

  const handlePrevVerse = useCallback(() => {
    const target = getStepBibleVerseTarget(books, selectedBook, selectedChapter, activeVerse, currentVerseCount, -1);
    if (!target) return;
    if (target.needsChapterLoad) {
      pendingLastVerseRef.current = target.verse === 'last';
      setSelectedBook(target.bookCode);
      setSelectedChapter(target.chapter);
      if (typeof target.verse === 'number') setSelectedVerseNums([target.verse]);
    } else if (typeof target.verse === 'number') {
      pendingLastVerseRef.current = false;
      setSelectedVerseNums([target.verse]);
    }
    clearSearchToReaderIfNeeded();
  }, [activeVerse, books, clearSearchToReaderIfNeeded, currentVerseCount, selectedBook, selectedChapter]);

  const handleNextVerse = useCallback(() => {
    const target = getStepBibleVerseTarget(books, selectedBook, selectedChapter, activeVerse, currentVerseCount, 1);
    if (!target) return;
    pendingLastVerseRef.current = false;
    if (target.needsChapterLoad) {
      setSelectedBook(target.bookCode);
      setSelectedChapter(target.chapter);
      setSelectedVerseNums([1]);
    } else if (typeof target.verse === 'number') {
      setSelectedVerseNums([target.verse]);
    }
    clearSearchToReaderIfNeeded();
  }, [activeVerse, books, clearSearchToReaderIfNeeded, currentVerseCount, selectedBook, selectedChapter]);

  const isVerseMode = readingDisplayMode === 'single' || readingDisplayMode === 'verseByVerse';

  const { swipeHandlers } = useSequentialNavigation({
    enabled: sidePanel === 'chapter' && !searchResults && !meaningResults,
    canPrev: isVerseMode ? canPrevVerse : canPrevChapter,
    canNext: isVerseMode ? canNextVerse : canNextChapter,
    onPrev: isVerseMode ? handlePrevVerse : handlePrevChapter,
    onNext: isVerseMode ? handleNextVerse : handleNextChapter,
    dir: lang === 'ar' ? 'rtl' : 'ltr',
  });

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults(null);
      setMeaningResults(null);
      setMeaningConcepts([]);
      return;
    }
    if (searchMode === 'meaning') {
      const res = await fetch(
        `/api/bible/search-meaning?q=${encodeURIComponent(q)}&translation=${translation}&limit=30`
      );
      const data = (await res.json()) as {
        matchedConcepts?: string[];
        hits?: BibleMeaningSearchHit[];
      };
      setSearchResults(null);
      setMeaningConcepts(Array.isArray(data.matchedConcepts) ? data.matchedConcepts : []);
      setMeaningResults(Array.isArray(data.hits) ? data.hits : []);
      return;
    }
    setMeaningResults(null);
    setMeaningConcepts([]);
    const res = await fetch(`/api/bible/search?q=${encodeURIComponent(q)}&translation=${translation}&limit=50`);
    const data = await res.json();
    if (data.parsedRef) {
      setSelectedBook(data.parsedRef.book.code);
      setSelectedChapter(data.parsedRef.chapter);
      const range: number[] = [];
      for (let v = data.parsedRef.verseStart; v <= data.parsedRef.verseEnd; v++) range.push(v);
      setSelectedVerseNums(range);
      setSearchResults(null);
      setSidePanel('chapter');
    } else {
      setSearchResults(data.verses || []);
    }
  };

  const handleNavigatePassage = useCallback(
    (targetBook: string, targetChapter: number, targetVerse = 1, pushHistory = false) => {
      if (pushHistory) {
        const curName = currentBookObj
          ? translation === 'SVD'
            ? currentBookObj.name_ar
            : currentBookObj.name_en
          : selectedBook;
        setReadingHistoryStack((prev) => [
          ...prev.slice(-11),
          {
            bookCode: selectedBook,
            chapter: selectedChapter,
            verse: selectedVerseNums[0] || 1,
            label: `${curName} ${selectedChapter}:${selectedVerseNums[0] || 1}`,
          },
        ]);
      }
      pendingLastVerseRef.current = false;
      setSelectedBook(targetBook);
      setSelectedChapter(Math.max(1, targetChapter));
      setSelectedVerseNums([Math.max(1, targetVerse)]);
      setSearchResults(null);
      setMeaningResults(null);
      if (
        sidePanel !== 'readingMode' &&
        sidePanel !== 'studySessions' &&
        sidePanel !== 'commentary' &&
        sidePanel !== 'aiAssistant'
      ) {
        setSidePanel('chapter');
      }
    },
    [currentBookObj, selectedBook, selectedChapter, selectedVerseNums, sidePanel, translation]
  );

  const handlePopHistory = useCallback(() => {
    setReadingHistoryStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setSelectedBook(last.bookCode);
      setSelectedChapter(last.chapter);
      setSelectedVerseNums([last.verse]);
      setSidePanel('chapter');
      return prev.slice(0, -1);
    });
  }, []);

  const toggleVerseSelection = (vNum: number) => {
    setSelectedVerseNums((prev) =>
      prev.includes(vNum) ? prev.filter((x) => x !== vNum) : [...prev, vNum].sort((a, b) => a - b)
    );
  };

  const handlePresentBilingual = async (verseStart: number, verseEnd: number) => {
    await fetch('/api/presentation/bible/compare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bookCode: selectedBook,
        chapter: selectedChapter,
        verseStart,
        verseEnd,
        groupSize: combineOnSlide ? Math.max(1, verseEnd - verseStart + 1) : 1,
      }),
    });
    onRefreshState?.();
  };

  const handlePreviewBilingual = async (verseStart: number, verseEnd: number) => {
    await fetch('/api/presentation/preview/bible/compare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bookCode: selectedBook,
        chapter: selectedChapter,
        verseStart,
        verseEnd,
        groupSize: combineOnSlide ? Math.max(1, verseEnd - verseStart + 1) : 1,
      }),
    });
    onRefreshState?.();
  };

  const handlePresentSelected = () => {
    if (compareMode) {
      const nums = selectedVerseNums.length > 0 ? selectedVerseNums : [1];
      handlePresentBilingual(nums[0], nums[nums.length - 1]);
      return;
    }
    const picked = chapterVerses.filter((v) => selectedVerseNums.includes(v.verse));
    if (picked.length === 0 && chapterVerses.length > 0) {
      onPresentVerses([chapterVerses[0]], translation, 1);
      return;
    }
    onPresentVerses(picked, translation, combineOnSlide ? picked.length : 1);
  };

  const handlePreviewSelected = () => {
    if (compareMode) {
      const nums = selectedVerseNums.length > 0 ? selectedVerseNums : [1];
      handlePreviewBilingual(nums[0], nums[nums.length - 1]);
      return;
    }
    if (!onPreviewVerses) return;
    const picked = chapterVerses.filter((v) => selectedVerseNums.includes(v.verse));
    const list = picked.length > 0 ? picked : chapterVerses.slice(0, 1);
    if (list.length > 0) {
      onPreviewVerses(list, translation, combineOnSlide ? list.length : 1);
    }
  };

  const handleAddSelectedToPlaylist = () => {
    if (!onAddPlaylistCue) return;
    const picked = chapterVerses.filter((v) => selectedVerseNums.includes(v.verse));
    const list = picked.length > 0 ? picked : chapterVerses.slice(0, 1);
    if (list.length === 0) return;
    const first = list[0];
    const last = list[list.length - 1];
    const bookName = currentBookObj
      ? translation === 'SVD'
        ? currentBookObj.name_ar
        : currentBookObj.name_en
      : selectedBook;
    const rangeStr = first.verse === last.verse ? `${first.verse}` : `${first.verse}-${last.verse}`;
    onAddPlaylistCue({
      itemType: 'bible',
      title: `${bookName} ${first.chapter}:${rangeStr}`,
      subtitle: translation,
      bibleRef: {
        translation,
        bookCode: first.book_code,
        chapter: first.chapter,
        verseStart: first.verse,
        verseEnd: last.verse,
        groupSize: combineOnSlide ? list.length : 1,
      },
    });
    pushToast(
      lang === 'ar' ? `تمت إضافة ${bookName} ${first.chapter}:${rangeStr} إلى القائمة.` : `Added ${bookName} ${first.chapter}:${rangeStr} to playlist.`,
      'success'
    );
  };

  const handleCopyVerse = async (verse: BibleVerse) => {
    const bookName = translation === 'SVD' ? verse.book_name_ar : verse.book_name_en;
    const formatted = `${verse.text}\n(${bookName} ${verse.chapter}:${verse.verse} - ${translation})`;
    await navigator.clipboard.writeText(formatted);
    const key = `${verse.book_code}-${verse.chapter}-${verse.verse}`;
    setCopiedId(key);
    pushToast(lang === 'ar' ? 'تم نسخ الآية مع الشاهد.' : 'Verse copied with reference.', 'info');
    setTimeout(() => setCopiedId(null), 1500);
  };

  const handleExportChapter = () => {
    const lines = chapterVerses.map((v) => `${v.chapter}:${v.verse} ${v.text}`).join('\n');
    const header = `${currentBookObj ? (translation === 'SVD' ? currentBookObj.name_ar : currentBookObj.name_en) : selectedBook} ${selectedChapter} (${translation})\n${currentTranslationObj?.attribution || ''}\n\n`;
    const blob = new Blob([header + lines], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selectedBook}-${selectedChapter}-${translation}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleToggleFav = async (verse: BibleVerse) => {
    await fetch('/api/bible/favorites/toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        translation,
        bookCode: verse.book_code,
        chapter: verse.chapter,
        verse: verse.verse,
      }),
    });
    const updated = await fetch('/api/bible/favorites').then((r) => r.json());
    setFavorites(updated || []);
  };

  const handleCreateCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCollectionName.trim()) return;
    await fetch('/api/bible/collections', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newCollectionName.trim() }),
    });
    setNewCollectionName('');
    const updated = await fetch('/api/bible/collections').then((r) => r.json());
    setCollections(updated || []);
    pushToast(lang === 'ar' ? 'تم إنشاء مجموعة الآيات.' : 'Verse collection created.', 'success');
  };

  const handleAddSelectedToCollection = async (collectionId: number) => {
    const nums = selectedVerseNums.length > 0 ? selectedVerseNums : [1];
    await fetch(`/api/bible/collections/${collectionId}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        translation,
        bookCode: selectedBook,
        chapter: selectedChapter,
        verseStart: nums[0],
        verseEnd: nums[nums.length - 1],
      }),
    });
    const updated = await fetch('/api/bible/collections').then((r) => r.json());
    setCollections(updated || []);
    pushToast(lang === 'ar' ? 'تمت إضافة التحديد إلى المجموعة.' : 'Selection added to collection.', 'success');
  };

  const isFavorited = (v: BibleVerse) =>
    favorites.some(
      (f) => f.translation_code === translation && f.book_code === v.book_code && f.chapter === v.chapter && f.verse === v.verse
    );

  return (
    <div className="space-y-5">
      {/* Header & Translation Switcher */}
      <div className="studio-surface rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold tracking-tight text-[var(--text-primary)]">{t.bible.title}</h2>
          {currentTranslationObj && (
            <p className="text-xs text-[var(--text-secondary)] mt-1 tabular-nums">
              {currentTranslationObj.name_ar} · {currentTranslationObj.book_count} {lang === 'ar' ? 'سفر' : 'books'} · {currentTranslationObj.chapter_count} {lang === 'ar' ? 'إصحاح' : 'chapters'} · {currentTranslationObj.verse_count.toLocaleString()} {lang === 'ar' ? 'آية' : 'verses'} · {currentTranslationObj.license}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
          <div className="flex flex-wrap items-center gap-1 p-1 studio-well rounded-xl max-w-full">
            <button
              type="button"
              onClick={() => {
                setCompareMode(false);
                setTranslation('SVD');
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                !compareMode && translation === 'SVD'
                  ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] font-semibold shadow-[var(--shadow-sm)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              SVD · عربي
            </button>
            <button
              type="button"
              onClick={() => {
                setCompareMode(false);
                setTranslation('WEB');
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                !compareMode && translation === 'WEB'
                  ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] font-semibold shadow-[var(--shadow-sm)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              WEB · English
            </button>
            <button
              type="button"
              data-testid="bible-compare-toggle"
              onClick={() => {
                setCompareMode((c) => {
                  const next = !c;
                  if (next) setSidePanel('chapter');
                  return next;
                });
              }}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                compareMode
                  ? 'bg-[var(--semantic-success)] text-white shadow-[var(--shadow-sm)]'
                  : 'text-[var(--accent-ink)] hover:bg-[var(--bg-surface-hover)]'
              }`}
            >
              {lang === 'ar' ? 'مقارنة SVD | WEB' : 'Compare SVD | WEB'}
            </button>
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-1 sm:overflow-x-auto p-1 studio-well rounded-xl max-w-full">
            <button
              type="button"
              data-testid="bible-reader-tab"
              onClick={() => {
                setCompareMode(false);
                setSidePanel('chapter');
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                sidePanel === 'chapter' && !compareMode
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-sm)] font-semibold'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5 inline me-1" />
              {lang === 'ar' ? 'القارئ' : 'Bible Reader'}
            </button>
            <button
              type="button"
              data-testid="bible-plans-tab"
              onClick={() => setSidePanel('plans')}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                sidePanel === 'plans'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-sm)] font-semibold'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Calendar className="w-3.5 h-3.5 inline me-1" />
              {lang === 'ar' ? 'الخطط' : 'Bible Plans'}
            </button>
            <button
              type="button"
              data-testid="bible-study-sessions-tab"
              onClick={() => setSidePanel('studySessions')}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                sidePanel === 'studySessions'
                  ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] shadow-[var(--shadow-sm)] font-semibold'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <NotebookPen className="w-3.5 h-3.5 inline me-1" />
              {lang === 'ar' ? 'جلسات الدراسة' : 'Study Sessions'}
            </button>
            <button
              type="button"
              data-testid="bible-commentary-tab"
              onClick={() => setSidePanel('commentary')}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                sidePanel === 'commentary'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-sm)] font-semibold'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Library className="w-3.5 h-3.5 inline me-1" />
              {lang === 'ar' ? 'التفاسير' : 'Commentaries'}
            </button>
            <button
              type="button"
              data-testid="bible-compare-research-tab"
              onClick={() => {
                setCompareMode(true);
                setSidePanel('chapter');
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                sidePanel === 'chapter' && compareMode
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-sm)] font-semibold'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {lang === 'ar' ? 'مقارنة وبحث' : 'Compare & Research'}
            </button>
            <button
              type="button"
              data-testid="bible-ai-assistant-tab"
              onClick={() => setSidePanel('aiAssistant')}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                sidePanel === 'aiAssistant'
                  ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] shadow-[var(--shadow-sm)] font-semibold'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 inline me-1" />
              {lang === 'ar' ? 'المساعد' : 'AI Assistant'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 studio-well rounded-xl max-w-full">
            <button
              type="button"
              data-testid="bible-reading-mode-tab"
              onClick={() => setSidePanel('readingMode')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                sidePanel === 'readingMode'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-sm)] font-semibold'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <BookText className="w-3.5 h-3.5 inline me-1" />
              {lang === 'ar' ? 'قراءة متصلة' : 'Reading Mode'}
            </button>
            <button
              type="button"
              data-testid="bible-study-toggle"
              onClick={() => setStudyDrawerOpen((v) => !v)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                studyDrawerOpen
                  ? 'bg-[var(--accent-tint)] text-[var(--accent-ink)] font-semibold'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Library className="w-3.5 h-3.5 inline me-1" />
              {lang === 'ar' ? 'أدوات' : 'Drawer'}
            </button>
            <button
              type="button"
              onClick={() => setSidePanel('favorites')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                sidePanel === 'favorites'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-sm)] font-semibold'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Star className="w-3.5 h-3.5 inline me-1" />
              {favorites.length}
            </button>
            <button
              type="button"
              onClick={() => setSidePanel('collections')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                sidePanel === 'collections'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-sm)] font-semibold'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <FolderPlus className="w-3.5 h-3.5 inline me-1" />
              {collections.length}
            </button>
          </div>
        </div>
      </div>

      {/* Search Bar with Reference/Text vs Meaning Search (#13) */}
      <form onSubmit={handleSearch} className="flex flex-wrap gap-2 items-center">
        <div className="flex items-center gap-1 p-1 studio-well rounded-xl">
          <button
            type="button"
            onClick={() => setSearchMode('standard')}
            className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
              searchMode === 'standard'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            {lang === 'ar' ? 'شاهد ونص' : 'Ref / Text'}
          </button>
          <button
            type="button"
            data-testid="bible-meaning-search-mode"
            onClick={() => setSearchMode('meaning')}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
              searchMode === 'meaning'
                ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] shadow-[var(--shadow-sm)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <Sparkles className="w-3 h-3" />
            <span>{lang === 'ar' ? 'بحث بالمعنى' : 'By Meaning'}</span>
          </button>
        </div>

        <div className="relative flex-1 min-w-[240px]">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
          <input
            type="text"
            data-testid="bible-search-input"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              searchMode === 'meaning'
                ? lang === 'ar'
                  ? 'ابحث بالمعنى أو الموضوع (مثلاً: محبة الله، نعمة، سلام، لا تخف)...'
                  : 'Search by meaning or theme (e.g. God’s love, grace, peace, shepherd)...'
                : t.bible.searchPlaceholder
            }
            aria-label={t.bible.searchPlaceholder}
            className="w-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl ps-10 pe-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)] shadow-[var(--shadow-sm)]"
          />
        </div>
        <button
          type="submit"
          data-testid="bible-search-submit"
          className="px-4 py-2.5 text-xs font-semibold studio-btn-primary rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
        >
          {t.actions.search}
        </button>
        {(searchResults || meaningResults) && (
          <button
            type="button"
            onClick={() => {
              setSearchResults(null);
              setMeaningResults(null);
              setMeaningConcepts([]);
              setSearchQuery('');
            }}
            className="px-4 py-2.5 text-xs font-medium studio-btn-secondary rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
          >
            {lang === 'ar' ? 'مسح البحث' : 'Clear'}
          </button>
        )}
      </form>

      {/* Persistent Universal Bible Reference Navigator (accessible from Reader, Search, Study, AI & Plans) */}
      {books.length > 0 && sidePanel !== 'readingMode' && (
        <BibleReferenceNavigator
          lang={lang}
          translation={translation}
          books={books}
          bookCode={selectedBook}
          chapter={selectedChapter}
          verse={activeVerse}
          verseCount={currentVerseCount}
          onChangeBook={handleSelectBookDirect}
          onChangeChapter={handleSelectChapterDirect}
          onChangeVerse={handleSelectVerseDirect}
          readingMode={readingDisplayMode}
          onChangeReadingMode={(m) => {
            setReadingDisplayMode(m);
            clearSearchToReaderIfNeeded();
          }}
          canPrevChapter={canPrevChapter}
          canNextChapter={canNextChapter}
          onPrevChapter={handlePrevChapter}
          onNextChapter={handleNextChapter}
          canPrevVerse={canPrevVerse}
          canNextVerse={canNextVerse}
          onPrevVerse={handlePrevVerse}
          onNextVerse={handleNextVerse}
          variant="full"
          testIdPrefix="bible-nav"
        />
      )}

      <SectionTransition transitionKey={meaningResults ? 'meaning' : searchResults ? 'search' : sidePanel}>
        {sidePanel === 'readingMode' ? (
          <ScriptureReadingMode
            lang={lang}
            translation={translation}
            onChangeTranslation={setTranslation}
            books={books}
            bookCode={selectedBook}
            bookObj={currentBookObj}
            chapter={selectedChapter}
            activeVerse={activeVerse}
            verses={chapterVerses}
            readingDisplayMode={readingDisplayMode}
            onChangeReadingDisplayMode={setReadingDisplayMode}
            onChangeBook={handleSelectBookDirect}
            onChangeChapter={handleSelectChapterDirect}
            onChangeVerse={handleSelectVerseDirect}
            canPrevChapter={canPrevChapter}
            canNextChapter={canNextChapter}
            onPrevChapter={handlePrevChapter}
            onNextChapter={handleNextChapter}
            canPrevVerse={canPrevVerse}
            canNextVerse={canNextVerse}
            onPrevVerse={handlePrevVerse}
            onNextVerse={handleNextVerse}
            onPresentChapter={() => onPresentVerses(chapterVerses, translation, 1)}
            onPreviewChapter={
              onPreviewVerses ? () => onPreviewVerses(chapterVerses, translation, 1) : undefined
            }
            onPresentVerse={(v) => onPresentVerses([v], translation, 1)}
            onPreviewVerse={onPreviewVerses ? (v) => onPreviewVerses([v], translation, 1) : undefined}
          />
        ) : sidePanel === 'plans' ? (
          <BibleReadingPlansView
            lang={lang}
            defaultBookCode={selectedBook}
            defaultChapter={selectedChapter}
            onOpenPassageInReader={(bk, ch, vs) => handleNavigatePassage(bk, ch, vs || 1, false)}
          />
        ) : sidePanel === 'commentary' ? (
          <BibleCommentaryCenter
            lang={lang}
            bookCode={selectedBook}
            bookLabel={
              currentBookObj
                ? translation === 'SVD'
                  ? currentBookObj.name_ar
                  : currentBookObj.name_en
                : selectedBook
            }
            chapter={selectedChapter}
            verseStart={selectedVerseNums.length > 0 ? Math.min(...selectedVerseNums) : 1}
            verseEnd={selectedVerseNums.length > 0 ? Math.max(...selectedVerseNums) : 1}
            onNavigatePassage={(bk, ch, vs, push) => handleNavigatePassage(bk, ch, vs || 1, push)}
          />
        ) : sidePanel === 'studySessions' ? (
          <BibleStudySessionsPanel
            lang={lang}
            currentBookCode={selectedBook}
            currentBookLabel={
              currentBookObj
                ? translation === 'SVD'
                  ? currentBookObj.name_ar
                  : currentBookObj.name_en
                : selectedBook
            }
            currentChapter={selectedChapter}
            currentVerseStart={selectedVerseNums.length > 0 ? Math.min(...selectedVerseNums) : 1}
            currentVerseEnd={selectedVerseNums.length > 0 ? Math.max(...selectedVerseNums) : 1}
            currentTranslation={translation}
            onNavigatePassage={(bk, ch, vs, push) => handleNavigatePassage(bk, ch, vs || 1, push)}
            onRefreshState={onRefreshState}
            initialDraftTitle={sessionDraft?.title}
            initialDraftNotes={sessionDraft?.notes}
            onConsumeInitialDraft={() => setSessionDraft(null)}
          />
        ) : sidePanel === 'aiAssistant' ? (
          <BibleStudyAssistantPanel
            lang={lang}
            translation={translation}
            bookCode={selectedBook}
            chapter={selectedChapter}
            verseStart={selectedVerseNums.length > 0 ? Math.min(...selectedVerseNums) : 1}
            verseEnd={selectedVerseNums.length > 0 ? Math.max(...selectedVerseNums) : 1}
            onNavigatePassage={(bk, ch, vs, push) => handleNavigatePassage(bk, ch, vs || 1, push)}
            onPresentVerses={onPresentVerses}
            onPreviewVerses={onPreviewVerses}
            onCreatePlanFromPassage={(bk, ch) => {
              setSelectedBook(bk);
              setSelectedChapter(ch);
              setSidePanel('plans');
            }}
            onSaveToSession={(title, notes) => {
              setSessionDraft({ title, notes });
              setSidePanel('studySessions');
            }}
          />
        ) : sidePanel === 'favorites' ? (
          <div className="studio-surface rounded-2xl p-5 space-y-3">
            <h3 className="text-base font-semibold text-[var(--text-primary)]">{t.bible.favorites}</h3>
            {favorites.length === 0 ? (
              <p className="text-sm text-[var(--text-secondary)]">
                {lang === 'ar' ? 'لم تقم بإضافة آيات مفضلة بعد. اضغط على أيقونة النجمة بجانب أي آية.' : 'No favorite verses yet. Click the star icon beside any verse.'}
              </p>
            ) : (
              <div className="space-y-2">
                {favorites.map((fav, idx) => (
                  <div key={idx} className="p-3.5 studio-well rounded-xl flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-semibold text-[var(--accent-ink)] tabular-nums">
                        {fav.translation_code === 'SVD' ? fav.book_name_ar : fav.book_name_en} {fav.chapter}:{fav.verse} · {fav.translation_code}
                      </div>
                      <p className="text-sm text-[var(--text-primary)] mt-1 leading-relaxed">{fav.text}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setTranslation(fav.translation_code);
                        setSelectedBook(fav.book_code);
                        setSelectedChapter(fav.chapter);
                        setSelectedVerseNums([fav.verse]);
                        setSidePanel('chapter');
                      }}
                      className="px-3 py-1.5 text-xs font-medium studio-btn-secondary rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {lang === 'ar' ? 'فتح' : 'Open'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : sidePanel === 'collections' ? (
          <div className="studio-surface rounded-2xl p-5 space-y-4">
            <form onSubmit={handleCreateCollection} className="flex flex-wrap gap-2">
              <input
                type="text"
                value={newCollectionName}
                onChange={(e) => setNewCollectionName(e.target.value)}
                placeholder={lang === 'ar' ? 'اسم مجموعة الآيات الجديدة...' : 'New verse collection name...'}
                className="flex-1 min-w-[200px] bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-xl px-3.5 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
              />
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold studio-btn-primary rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
              >
                {t.bible.newCollection}
              </button>
            </form>

            {collections.length === 0 ? (
              <p className="text-sm text-[var(--text-secondary)]">
                {lang === 'ar' ? 'أنشئ مجموعة لحفظ آيات العظة أو الخدمة.' : 'Create a collection to organize sermon verses.'}
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {collections.map((c) => (
                  <div key={c.id} className="p-4 studio-well rounded-xl space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-semibold text-[var(--text-primary)]">{c.name}</h4>
                      <button
                        type="button"
                        onClick={() => handleAddSelectedToCollection(c.id)}
                        className="px-2.5 py-1 text-xs font-medium bg-[var(--accent-tint)] text-[var(--accent-ink)] border border-[var(--accent-primary)]/25 rounded-lg hover:border-[var(--accent-primary)] transition-colors cursor-pointer"
                      >
                        {lang === 'ar' ? '+ إضافة التحديد الحالي' : '+ Add Current'}
                      </button>
                    </div>
                    <div className="space-y-1">
                      {c.items.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setTranslation(item.translation_code);
                            setSelectedBook(item.book_code);
                            setSelectedChapter(item.chapter);
                            setSelectedVerseNums([item.verse_start]);
                            setSidePanel('chapter');
                          }}
                          className="block w-full text-start text-xs text-[var(--text-secondary)] hover:text-[var(--accent-ink)] py-1 transition-colors cursor-pointer"
                        >
                          {item.translation_code === 'SVD' ? item.book_name_ar : item.book_name_en} {item.chapter}:{item.verse_start}
                          {item.verse_end > item.verse_start ? `-${item.verse_end}` : ''} · {item.translation_code}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : meaningResults ? (
          <div className="studio-surface rounded-2xl p-5 space-y-3" data-testid="bible-meaning-results">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold text-[var(--text-primary)] tabular-nums">
                {lang === 'ar'
                  ? `نتائج البحث بالمعنى: ${meaningResults.length} آية`
                  : `Meaning Search Results: ${meaningResults.length} verses`}
              </div>
              {meaningConcepts.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {meaningConcepts.map((c) => (
                    <span
                      key={c}
                      className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[var(--accent-tint)] text-[var(--accent-ink)]"
                    >
                      {c}
                    </span>
                  ))}
                </div>
              )}
            </div>
            {meaningResults.length === 0 ? (
              <p className="text-sm text-[var(--text-secondary)]">
                {lang === 'ar'
                  ? 'لم يتم العثور على آيات مطابقة لهذا المعنى في قاعدة البيانات المحلية.'
                  : 'No matching verses found in the local Bible database.'}
              </p>
            ) : (
              <div className="space-y-2 max-h-[560px] overflow-y-auto pe-1">
                {meaningResults.map((hit) => {
                  const v = hit.verse;
                  return (
                    <div
                      key={`m-${v.translation_code}-${v.book_code}-${v.chapter}-${v.verse}`}
                      className="p-3.5 studio-well rounded-xl flex items-start justify-between gap-4"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleNavigatePassage(v.book_code, v.chapter, v.verse, false)}
                            className="text-xs font-bold text-[var(--accent-ink)] hover:underline tabular-nums cursor-pointer"
                          >
                            {translation === 'SVD' ? v.book_name_ar : v.book_name_en} {v.chapter}:{v.verse}
                          </button>
                          <span
                            className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                              hit.matchKind === 'exact'
                                ? 'bg-[var(--semantic-success)]/15 text-[var(--semantic-success)]'
                                : hit.matchKind === 'phrase'
                                ? 'bg-[var(--accent-tint)] text-[var(--accent-ink)]'
                                : 'bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-secondary)]'
                            }`}
                          >
                            {hit.matchKind}
                          </span>
                          <span className="text-[11px] text-[var(--text-muted)]">
                            {lang === 'ar' ? hit.matchReasonAr : hit.matchReasonEn}
                          </span>
                        </div>
                        <p
                          dir={translation === 'SVD' ? 'rtl' : 'ltr'}
                          className={`text-sm text-[var(--text-primary)] leading-relaxed ${
                            translation === 'SVD' ? 'font-scripture-ar text-base' : ''
                          }`}
                        >
                          {v.text}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onPresentVerses([v], translation, 1)}
                        className="px-3 py-1.5 text-xs font-semibold studio-btn-primary rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {t.actions.present}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : searchResults ? (
          <div className="studio-surface rounded-2xl p-5 space-y-3">
            <div className="text-sm font-semibold text-[var(--text-primary)] tabular-nums">
              {lang === 'ar' ? `نتائج البحث: ${searchResults.length} آية` : `Search results: ${searchResults.length} verses`}
            </div>
            {searchResults.length === 0 ? (
              <p className="text-sm text-[var(--text-secondary)]">
                {lang === 'ar' ? 'لم يتم العثور على آيات مطابقة.' : 'No matching verses found.'}
              </p>
            ) : (
              <div className="space-y-2 max-h-[560px] overflow-y-auto pe-1">
                {searchResults.map((v) => (
                  <div
                    key={`${v.translation_code}-${v.book_code}-${v.chapter}-${v.verse}`}
                    className="p-3.5 studio-well rounded-xl flex items-start justify-between gap-4"
                  >
                    <div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedBook(v.book_code);
                          setSelectedChapter(v.chapter);
                          setSelectedVerseNums([v.verse]);
                          setSearchResults(null);
                        }}
                        className="text-xs font-semibold text-[var(--accent-ink)] hover:underline tabular-nums cursor-pointer"
                      >
                        {translation === 'SVD' ? v.book_name_ar : v.book_name_en} {v.chapter}:{v.verse}
                      </button>
                      <p
                        dir={translation === 'SVD' ? 'rtl' : 'ltr'}
                        className={`mt-1 text-sm text-[var(--text-primary)] leading-relaxed ${translation === 'SVD' ? 'font-scripture-ar text-base' : ''}`}
                      >
                        {v.text}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onPresentVerses([v], translation, 1)}
                      className="px-3 py-1.5 text-xs font-semibold studio-btn-primary rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {t.actions.present}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          /* Main 2-Column Bible Reader: Books | Chapters & Verses */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Books List (3 cols) */}
            <aside className="lg:col-span-3 studio-surface rounded-2xl p-4 flex flex-col">
              <div className="flex items-center gap-1 p-1 studio-well rounded-xl mb-3">
                {(['ALL', 'OT', 'NT'] as const).map((tCode) => (
                  <button
                    key={tCode}
                    type="button"
                    onClick={() => setTestament(tCode)}
                    className={`flex-1 py-2 min-h-[38px] text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                      testament === tCode
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-sm)] font-semibold'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {tCode === 'ALL' ? (lang === 'ar' ? '٦٦' : 'All') : tCode === 'OT' ? t.bible.oldTestament : t.bible.newTestament}
                  </button>
                ))}
              </div>
              {/* Quick Book Selector for Compact Screens */}
              <div className="lg:hidden mb-2">
                <select
                  data-testid="bible-mobile-book-select"
                  value={selectedBook}
                  aria-label={lang === 'ar' ? 'اختر السفر' : 'Select Bible Book'}
                  onChange={(e) => {
                    setSelectedBook(e.target.value);
                    setSelectedChapter(1);
                    setSelectedVerseNums([1]);
                  }}
                  className="w-full min-h-[44px] bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-xl px-3 py-2 text-xs font-semibold text-[var(--text-primary)]"
                >
                  {filteredBooks.map((book) => (
                    <option key={book.code} value={book.code}>
                      {translation === 'SVD' ? book.name_ar : book.name_en} ({book.chapter_count})
                    </option>
                  ))}
                </select>
              </div>
              <div className="hidden lg:block overflow-y-auto max-h-[540px] space-y-1 pe-0.5">
                {filteredBooks.map((book) => (
                  <button
                    key={book.code}
                    type="button"
                    onClick={() => {
                      setSelectedBook(book.code);
                      setSelectedChapter(1);
                      setSelectedVerseNums([1]);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                      selectedBook === book.code
                        ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] font-semibold shadow-[var(--shadow-sm)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span className="truncate">{translation === 'SVD' ? book.name_ar : book.name_en}</span>
                    <span className="font-mono-tabular shrink-0">{book.chapter_count}</span>
                  </button>
                ))}
              </div>
            </aside>

            {/* Chapter Grid + Verses Reader (9 cols) */}
            <section
              {...swipeHandlers}
              className="lg:col-span-9 studio-surface rounded-2xl p-5 flex flex-col space-y-4"
            >
              {/* Primary Reader Header & Chapter Prev/Next */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--border-hairline)]">
                <div>
                  <h3 className="text-base font-bold text-[var(--text-primary)]">
                    {currentBookObj ? (translation === 'SVD' ? currentBookObj.name_ar : currentBookObj.name_en) : selectedBook} —{' '}
                    <span className="tabular-nums">{lang === 'ar' ? `الإصحاح ${selectedChapter}` : `Chapter ${selectedChapter}`}</span>
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5 tabular-nums">
                    {chapterVerses.length} {lang === 'ar' ? 'آية' : 'verses'} · {translation}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <PrevNextPager
                    lang={lang}
                    compact
                    currentLabel={`${selectedChapter} / ${maxChapterForBook}`}
                    canPrev={canPrevChapter}
                    canNext={canNextChapter}
                    onPrev={handlePrevChapter}
                    onNext={handleNextChapter}
                    prevLabel={lang === 'ar' ? 'إصحاح سابق' : 'Prev Ch'}
                    nextLabel={lang === 'ar' ? 'إصحاح تالي' : 'Next Ch'}
                    prevTestId="bible-prev-chapter"
                    nextTestId="bible-next-chapter"
                  />

                  <button
                    type="button"
                    onClick={handlePresentSelected}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold studio-btn-primary rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <MonitorPlay className="w-3.5 h-3.5" />
                    <span>
                      {t.bible.presentSelected} ({selectedVerseNums.length})
                    </span>
                  </button>
                  {onPreviewVerses && (
                    <button
                      type="button"
                      onClick={handlePreviewSelected}
                      className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium studio-btn-secondary rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'معاينة' : 'Preview'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="bible-quick-study-btn"
                    onClick={() => setSidePanel('studySessions')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium studio-btn-secondary rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <NotebookPen className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'تدوين دراسة' : 'Study Note'}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="bible-quick-ai-btn"
                    onClick={() => setSidePanel('aiAssistant')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium studio-btn-secondary rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'اسأل عن النص' : 'Study AI'}</span>
                  </button>
                </div>
              </div>

              {/* Chapter Numbers */}
              <div className="flex flex-wrap gap-1.5 pb-4 border-b border-[var(--border-hairline)] max-h-28 overflow-y-auto">
                {Array.from({ length: maxChapterForBook }, (_, i) => i + 1).map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => {
                      setSelectedChapter(ch);
                      setSelectedVerseNums([1]);
                    }}
                    className={`min-w-[34px] h-8 px-1.5 text-xs font-mono-tabular rounded-lg border transition-colors cursor-pointer ${
                      selectedChapter === ch
                        ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-[var(--accent-primary-fg)] font-semibold shadow-[var(--shadow-sm)]'
                        : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    {ch}
                  </button>
                ))}
              </div>

              {/* Secondary Presentation Options & Recent Passages */}
              <CollapsiblePanel
                testId="bible-reader-options-panel"
                icon={SlidersHorizontal}
                title={lang === 'ar' ? 'خيارات العرض والمراجع الأخيرة والتصدير' : 'Slide Grouping, Playlist, Export & Recent'}
                subtitle={
                  combineOnSlide
                    ? t.bible.presentCombined
                    : t.bible.presentSeparate
                }
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setCombineOnSlide((c) => !c)}
                      className={`px-3 py-2 min-h-[38px] text-xs font-medium rounded-xl border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        combineOnSlide
                          ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)]/40 text-[var(--accent-ink)] font-semibold'
                          : 'studio-btn-secondary'
                      }`}
                    >
                      {combineOnSlide ? t.bible.presentCombined : t.bible.presentSeparate}
                    </button>
                    {onAddPlaylistCue && (
                      <button
                        type="button"
                        onClick={handleAddSelectedToPlaylist}
                        className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-medium studio-btn-secondary rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <ListPlus className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'إضافة للقائمة' : 'Add to Playlist'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onPresentVerses(chapterVerses, translation, 1)}
                      className="px-3 py-2 min-h-[38px] text-xs font-medium studio-btn-secondary rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {t.bible.presentChapter}
                    </button>
                    <button
                      type="button"
                      onClick={handleExportChapter}
                      className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-medium studio-btn-secondary rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{t.actions.export} TXT</span>
                    </button>
                  </div>

                  {recentUsage.length > 0 && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-2 border-t border-[var(--border-hairline)] text-xs">
                      <span className="text-[var(--text-muted)] font-medium">
                        {lang === 'ar' ? 'الأكثر استخداماً:' : 'Recent:'}
                      </span>
                      {Array.from(new Map(recentUsage.map((u) => [u.ref_label, u])).values()).map((u, idx, arr) => (
                        <React.Fragment key={`${u.ref_label}-${idx}`}>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedBook(u.book_code);
                              setSelectedChapter(u.chapter);
                              setSelectedVerseNums([u.verse_start]);
                            }}
                            className="text-[var(--accent-ink)] font-medium hover:underline transition-colors cursor-pointer"
                          >
                            {u.ref_label}{' '}
                            <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                              ({u.usage_count}×)
                            </span>
                          </button>
                          {idx < arr.length - 1 && (
                            <span className="text-[var(--border-strong)]" aria-hidden="true">
                              ·
                            </span>
                          )}
                        </React.Fragment>
                      ))}
                    </div>
                  )}
                </div>
              </CollapsiblePanel>

              {/* Editorial Verses Stream OR Multi-Column Parallel Bible View (#12) */}
              {compareMode ? (
                <ParallelBibleView
                  lang={lang}
                  bookCode={selectedBook}
                  chapter={selectedChapter}
                  selectedVerseNums={selectedVerseNums}
                  activeVerse={activeVerse}
                  readingDisplayMode={readingDisplayMode}
                  onToggleVerse={toggleVerseSelection}
                  onPrevVerse={handlePrevVerse}
                  onNextVerse={handleNextVerse}
                  canPrevVerse={canPrevVerse}
                  canNextVerse={canNextVerse}
                  onPresentVerses={onPresentVerses}
                  onPreviewVerses={onPreviewVerses}
                  onPresentBilingual={handlePresentBilingual}
                  onPreviewBilingual={handlePreviewBilingual}
                />
              ) : loadingChapter ? (
                <div className="text-sm text-[var(--text-secondary)] py-8 text-center">
                  {lang === 'ar' ? 'جاري تحميل الإصحاح...' : 'Loading chapter...'}
                </div>
              ) : readingDisplayMode === 'single' ? (
                (() => {
                  const focusedVerse =
                    chapterVerses.find((v) => v.verse === activeVerse) || chapterVerses[0];
                  if (!focusedVerse) {
                    return (
                      <div className="text-sm text-[var(--text-secondary)] py-8 text-center">
                        {lang === 'ar' ? 'لا توجد آيات متاحة.' : 'No verses available.'}
                      </div>
                    );
                  }
                  const fav = isFavorited(focusedVerse);
                  const copyKey = `${focusedVerse.book_code}-${focusedVerse.chapter}-${focusedVerse.verse}`;
                  const PrevIcon = lang === 'ar' ? ChevronRight : ChevronLeft;
                  const NextIcon = lang === 'ar' ? ChevronLeft : ChevronRight;
                  return (
                    <div
                      data-testid="bible-single-verse-card"
                      className="rounded-2xl p-5 sm:p-7 bg-[var(--bg-surface-subtle)] border border-[var(--accent-primary)]/40 space-y-5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-hairline)]">
                        <div className="text-sm font-bold text-[var(--accent-ink)] tabular-nums">
                          {currentBookObj
                            ? translation === 'SVD'
                              ? currentBookObj.name_ar
                              : currentBookObj.name_en
                            : selectedBook}{' '}
                          {focusedVerse.chapter}:{focusedVerse.verse}{' '}
                          <span className="text-xs font-normal text-[var(--text-muted)]">
                            ({focusedVerse.verse} / {chapterVerses.length} · {translation})
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onPresentVerses([focusedVerse], translation, 1)}
                            className="studio-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer"
                          >
                            <MonitorPlay className="w-3.5 h-3.5" />
                            <span>{t.actions.present}</span>
                          </button>
                          {onPreviewVerses && (
                            <button
                              type="button"
                              onClick={() => onPreviewVerses([focusedVerse], translation, 1)}
                              className="studio-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-lg cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>{lang === 'ar' ? 'معاينة' : 'Preview'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleToggleFav(focusedVerse)}
                            aria-label={`Favorite verse ${focusedVerse.verse}`}
                            className={`p-2 rounded-lg studio-btn-secondary cursor-pointer ${
                              fav ? 'text-[var(--accent-sanctuary)]' : ''
                            }`}
                          >
                            <Star className="w-3.5 h-3.5" fill={fav ? 'currentColor' : 'none'} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopyVerse(focusedVerse)}
                            aria-label={`Copy verse ${focusedVerse.verse}`}
                            className="p-2 rounded-lg studio-btn-secondary cursor-pointer"
                          >
                            {copiedId === copyKey ? (
                              <Check className="w-3.5 h-3.5 text-[var(--semantic-success)]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      <p
                        dir={translation === 'SVD' ? 'rtl' : 'ltr'}
                        className={`text-[var(--text-primary)] ${
                          translation === 'SVD'
                            ? 'font-scripture-ar text-2xl sm:text-3xl leading-[1.95]'
                            : 'text-lg sm:text-xl leading-relaxed'
                        }`}
                      >
                        {focusedVerse.text}
                      </p>

                      <div className="flex items-center justify-between gap-3 pt-3 border-t border-[var(--border-hairline)]">
                        <button
                          type="button"
                          data-testid="bible-single-prev-verse"
                          disabled={!canPrevVerse}
                          onClick={handlePrevVerse}
                          className="studio-btn-secondary inline-flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-xl text-xs font-semibold disabled:opacity-40 cursor-pointer"
                        >
                          <PrevIcon className="w-4 h-4" />
                          <span>{lang === 'ar' ? 'الآية السابقة' : 'Previous Verse'}</span>
                        </button>
                        <button
                          type="button"
                          data-testid="bible-single-next-verse"
                          disabled={!canNextVerse}
                          onClick={handleNextVerse}
                          className="studio-btn-primary inline-flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-xl text-xs font-semibold disabled:opacity-40 cursor-pointer"
                        >
                          <span>{lang === 'ar' ? 'الآية التالية' : 'Next Verse'}</span>
                          <NextIcon className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })()
              ) : readingDisplayMode === 'verseByVerse' ? (
                <div
                  data-testid="bible-verse-by-verse-list"
                  className="flex-1 overflow-y-auto max-h-[460px] space-y-2.5 pe-1"
                >
                  {chapterVerses.map((v) => {
                    const selected = selectedVerseNums.includes(v.verse);
                    const fav = isFavorited(v);
                    const copyKey = `${v.book_code}-${v.chapter}-${v.verse}`;
                    return (
                      <div
                        key={v.id}
                        data-testid={`bible-vbv-row-${v.verse}`}
                        ref={(el) => {
                          verseRowRefs.current[v.verse] = el;
                        }}
                        className={`p-3.5 rounded-xl border transition-colors flex items-start justify-between gap-3 ${
                          selected
                            ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)] shadow-[var(--shadow-sm)]'
                            : 'bg-[var(--bg-surface-subtle)]/70 border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectVerseDirect(v.verse)}
                          dir={translation === 'SVD' ? 'rtl' : 'ltr'}
                          className="flex-1 text-start flex items-baseline gap-3 cursor-pointer"
                        >
                          <span className="font-mono-tabular text-xs font-bold text-[var(--accent-ink)] min-w-[2.25rem] shrink-0">
                            {v.chapter}:{v.verse}
                          </span>
                          <span
                            className={`text-[var(--text-primary)] ${
                              translation === 'SVD'
                                ? 'font-scripture-ar text-[18px] leading-[1.9]'
                                : 'text-[14.5px] leading-relaxed'
                            }`}
                          >
                            {v.text}
                          </span>
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => onPresentVerses([v], translation, 1)}
                            aria-label={`Present verse ${v.verse}`}
                            className="px-2.5 py-1 text-xs font-medium bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:bg-[var(--accent-primary)] hover:text-[var(--accent-primary-fg)] hover:border-[var(--accent-primary)] text-[var(--text-primary)] rounded-lg transition-colors cursor-pointer"
                          >
                            {t.actions.present}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleFav(v)}
                            aria-label={`Favorite verse ${v.verse}`}
                            className={`p-1.5 rounded-lg hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer ${
                              fav ? 'text-[var(--accent-sanctuary)]' : 'text-[var(--text-muted)]'
                            }`}
                          >
                            <Star className="w-3.5 h-3.5" fill={fav ? 'currentColor' : 'none'} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopyVerse(v)}
                            aria-label={`Copy verse ${v.verse}`}
                            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                          >
                            {copiedId === copyKey ? (
                              <Check className="w-3.5 h-3.5 text-[var(--semantic-success)]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="flex-1 overflow-y-auto max-h-[440px] divide-y divide-[var(--border-hairline)] pe-1">
                  {chapterVerses.map((v) => {
                    const selected = selectedVerseNums.includes(v.verse);
                    const fav = isFavorited(v);
                    const copyKey = `${v.book_code}-${v.chapter}-${v.verse}`;
                    return (
                      <div
                        key={v.id}
                        data-testid={`bible-verse-row-${v.verse}`}
                        ref={(el) => {
                          verseRowRefs.current[v.verse] = el;
                        }}
                        className={`px-3 py-3.5 transition-colors flex items-start justify-between gap-3 ${
                          selected
                            ? 'bg-[var(--accent-tint)] rounded-xl'
                            : 'hover:bg-[var(--bg-surface-subtle)]/70'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleVerseSelection(v.verse)}
                          dir={translation === 'SVD' ? 'rtl' : 'ltr'}
                          className="flex-1 text-start flex items-baseline gap-3 cursor-pointer"
                        >
                          <span className="font-mono-tabular text-xs font-bold text-[var(--accent-sanctuary)] min-w-[1.5rem] shrink-0">
                            {v.verse}
                          </span>
                          <span
                            className={`text-[var(--text-primary)] ${
                              translation === 'SVD' ? 'font-scripture-ar text-[18px] leading-[1.9]' : 'text-[14.5px] leading-relaxed'
                            }`}
                          >
                            {v.text}
                          </span>
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => onPresentVerses([v], translation, 1)}
                            aria-label={`Present verse ${v.verse}`}
                            className="px-2.5 py-1 text-xs font-medium bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:bg-[var(--accent-primary)] hover:text-[var(--accent-primary-fg)] hover:border-[var(--accent-primary)] text-[var(--text-primary)] rounded-lg transition-colors cursor-pointer"
                          >
                            {t.actions.present}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleFav(v)}
                            aria-label={`Favorite verse ${v.verse}`}
                            className={`p-1.5 rounded-lg hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer ${
                              fav ? 'text-[var(--accent-sanctuary)]' : 'text-[var(--text-muted)]'
                            }`}
                          >
                            <Star className="w-3.5 h-3.5" fill={fav ? 'currentColor' : 'none'} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopyVerse(v)}
                            aria-label={`Copy verse ${v.verse}`}
                            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                          >
                            {copiedId === copyKey ? (
                              <Check className="w-3.5 h-3.5 text-[var(--semantic-success)]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {currentTranslationObj && (
                <div className="mt-4 pt-3 border-t border-[var(--border-hairline)] text-xs text-[var(--text-muted)]">
                  {t.bible.licenseLabel}: {currentTranslationObj.attribution} · {currentTranslationObj.source_name}
                </div>
              )}
            </section>
          </div>
        )}
      </SectionTransition>

      {studyDrawerOpen && (
        <BibleStudyDrawer
          lang={lang}
          translation={translation}
          books={books}
          bookCode={selectedBook}
          chapter={selectedChapter}
          selectedVerse={selectedVerseNums.length > 0 ? Math.min(...selectedVerseNums) : undefined}
          verseEnd={selectedVerseNums.length > 0 ? Math.max(...selectedVerseNums) : undefined}
          verseCount={currentVerseCount}
          onNavigatePassage={handleNavigatePassage}
          onPresentVerses={onPresentVerses}
          onPreviewVerses={onPreviewVerses}
          historyStack={readingHistoryStack}
          onPopHistory={handlePopHistory}
        />
      )}
    </div>
  );
};
