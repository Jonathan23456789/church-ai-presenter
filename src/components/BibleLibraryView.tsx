import React, { useEffect, useState } from 'react';
import { BookOpen, Copy, Check, Star, FolderPlus, MonitorPlay, Search, Download, Eye, ListPlus } from 'lucide-react';
import { useT } from '../i18n';
import type {
  BibleBook,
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
  const [searchResults, setSearchResults] = useState<BibleVerse[] | null>(null);
  const [loadingChapter, setLoadingChapter] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [favorites, setFavorites] = useState<Array<{ book_code: string; chapter: number; verse: number; text: string; book_name_ar: string; book_name_en: string; translation_code: BibleTranslationCode }>>([]);
  const [collections, setCollections] = useState<VerseCollection[]>([]);
  const [newCollectionName, setNewCollectionName] = useState('');
  const [sidePanel, setSidePanel] = useState<'chapter' | 'favorites' | 'collections'>('chapter');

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
    if (compareMode) {
      fetch(`/api/bible/compare?book=${selectedBook}&chapter=${selectedChapter}`)
        .then((r) => (r.ok ? r.json() : []))
        .then((data) => setBilingualRows(Array.isArray(data) ? data : []))
        .catch(() => setBilingualRows([]))
        .finally(() => setLoadingChapter(false));
    } else {
      fetch(`/api/bible/chapter?translation=${translation}&book=${selectedBook}&chapter=${selectedChapter}`)
        .then((r) => (r.ok ? r.json() : []))
        .then((data) => setChapterVerses(Array.isArray(data) ? data : []))
        .catch(() => setChapterVerses([]))
        .finally(() => setLoadingChapter(false));
    }
  }, [translation, selectedBook, selectedChapter, compareMode]);

  const currentBookObj = books.find((b) => b.code === selectedBook);
  const currentTranslationObj = translations.find((tr) => tr.code === translation);
  const filteredBooks = books.filter((b) => (testament === 'ALL' ? true : b.testament === testament));

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults(null);
      return;
    }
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
  };

  const handleCopyVerse = async (verse: BibleVerse) => {
    const bookName = translation === 'SVD' ? verse.book_name_ar : verse.book_name_en;
    const formatted = `${verse.text}\n(${bookName} ${verse.chapter}:${verse.verse} - ${translation})`;
    await navigator.clipboard.writeText(formatted);
    const key = `${verse.book_code}-${verse.chapter}-${verse.verse}`;
    setCopiedId(key);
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
  };

  const isFavorited = (v: BibleVerse) =>
    favorites.some(
      (f) => f.translation_code === translation && f.book_code === v.book_code && f.chapter === v.chapter && f.verse === v.verse
    );

  return (
    <div className="space-y-5">
      {/* Header & Translation Switcher */}
      <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">{t.bible.title}</h2>
          {currentTranslationObj && (
            <p className="text-xs text-slate-400 mt-1 tabular-nums">
              {currentTranslationObj.name_ar} · {currentTranslationObj.book_count} {lang === 'ar' ? 'سفر' : 'books'} · {currentTranslationObj.chapter_count} {lang === 'ar' ? 'إصحاح' : 'chapters'} · {currentTranslationObj.verse_count.toLocaleString()} {lang === 'ar' ? 'آية' : 'verses'} · {currentTranslationObj.license}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-[#101A38] rounded-lg border border-[rgba(214,181,109,0.18)]">
            <button
              type="button"
              onClick={() => {
                setCompareMode(false);
                setTranslation('SVD');
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                !compareMode && translation === 'SVD' ? 'bg-[#D6B56D] text-slate-950' : 'text-slate-300 hover:text-white'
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
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                !compareMode && translation === 'WEB' ? 'bg-[#D6B56D] text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              WEB · English
            </button>
            <button
              type="button"
              data-testid="bible-compare-toggle"
              onClick={() => setCompareMode((c) => !c)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                compareMode ? 'bg-[#38B982] text-slate-950' : 'text-[#D6B56D] hover:bg-[#1C2B50]'
              }`}
            >
              {lang === 'ar' ? 'مقارنة SVD | WEB' : 'Compare SVD | WEB'}
            </button>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#101A38] rounded-lg border border-[rgba(214,181,109,0.18)]">
            <button
              type="button"
              onClick={() => setSidePanel('chapter')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                sidePanel === 'chapter' ? 'bg-[#1C2B50] text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5 inline me-1" />
              {lang === 'ar' ? 'القراءة' : 'Reader'}
            </button>
            <button
              type="button"
              onClick={() => setSidePanel('favorites')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                sidePanel === 'favorites' ? 'bg-[#1C2B50] text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Star className="w-3.5 h-3.5 inline me-1" />
              {t.bible.favorites} ({favorites.length})
            </button>
            <button
              type="button"
              onClick={() => setSidePanel('collections')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                sidePanel === 'collections' ? 'bg-[#1C2B50] text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <FolderPlus className="w-3.5 h-3.5 inline me-1" />
              {t.bible.collections} ({collections.length})
            </button>
          </div>
        </div>
      </div>

      {/* Search Bar */}
      <form onSubmit={handleSearch} className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t.bible.searchPlaceholder}
            aria-label={t.bible.searchPlaceholder}
            className="w-full bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-lg ps-9 pe-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#D6B56D]"
          />
        </div>
        <button
          type="submit"
          className="px-4 py-2.5 text-xs font-medium bg-[#D6B56D] text-slate-950 rounded-lg hover:bg-amber-400 whitespace-nowrap shrink-0"
        >
          {t.actions.search}
        </button>
        {searchResults && (
          <button
            type="button"
            onClick={() => {
              setSearchResults(null);
              setSearchQuery('');
            }}
            className="px-4 py-2.5 text-xs font-medium bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-slate-300 rounded-lg whitespace-nowrap shrink-0"
          >
            {lang === 'ar' ? 'مسح البحث' : 'Clear'}
          </button>
        )}
      </form>

      {sidePanel === 'favorites' ? (
        <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-5 space-y-3">
          <h3 className="text-base font-semibold text-slate-100">{t.bible.favorites}</h3>
          {favorites.length === 0 ? (
            <p className="text-sm text-slate-400">
              {lang === 'ar' ? 'لم تقم بإضافة آيات مفضلة بعد. اضغط على أيقونة النجمة بجانب أي آية.' : 'No favorite verses yet. Click the star icon beside any verse.'}
            </p>
          ) : (
            <div className="space-y-2">
              {favorites.map((fav, idx) => (
                <div key={idx} className="p-3 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-medium text-[#D6B56D] tabular-nums">
                      {fav.translation_code === 'SVD' ? fav.book_name_ar : fav.book_name_en} {fav.chapter}:{fav.verse} · {fav.translation_code}
                    </div>
                    <p className="text-sm text-slate-200 mt-1">{fav.text}</p>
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
                    className="px-3 py-1.5 text-xs font-medium bg-[#1C2B50] text-slate-200 rounded-md border border-[rgba(214,181,109,0.18)] whitespace-nowrap shrink-0"
                  >
                    {lang === 'ar' ? 'فتح' : 'Open'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : sidePanel === 'collections' ? (
        <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-5 space-y-4">
          <form onSubmit={handleCreateCollection} className="flex gap-2">
            <input
              type="text"
              value={newCollectionName}
              onChange={(e) => setNewCollectionName(e.target.value)}
              placeholder={lang === 'ar' ? 'اسم مجموعة الآيات الجديدة...' : 'New verse collection name...'}
              className="flex-1 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-sm text-slate-100"
            />
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium bg-[#D6B56D] text-slate-950 rounded-lg whitespace-nowrap shrink-0"
            >
              {t.bible.newCollection}
            </button>
          </form>

          {collections.length === 0 ? (
            <p className="text-sm text-slate-400">
              {lang === 'ar' ? 'أنشئ مجموعة لحفظ آيات العظة أو الخدمة.' : 'Create a collection to organize sermon verses.'}
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {collections.map((c) => (
                <div key={c.id} className="p-4 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-semibold text-slate-100">{c.name}</h4>
                    <button
                      type="button"
                      onClick={() => handleAddSelectedToCollection(c.id)}
                      className="px-2.5 py-1 text-xs bg-[#1C2B50] text-[#D6B56D] rounded border border-[rgba(214,181,109,0.18)]"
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
                        className="block w-full text-start text-xs text-slate-300 hover:text-[#D6B56D] py-1"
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
      ) : searchResults ? (
        <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-5 space-y-3">
          <div className="text-sm font-medium text-slate-300 tabular-nums">
            {lang === 'ar' ? `نتائج البحث: ${searchResults.length} آية` : `Search results: ${searchResults.length} verses`}
          </div>
          {searchResults.length === 0 ? (
            <p className="text-sm text-slate-400">
              {lang === 'ar' ? 'لم يتم العثور على آيات مطابقة.' : 'No matching verses found.'}
            </p>
          ) : (
            <div className="space-y-2 max-h-[560px] overflow-y-auto">
              {searchResults.map((v) => (
                <div
                  key={`${v.translation_code}-${v.book_code}-${v.chapter}-${v.verse}`}
                  className="p-3 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg flex items-start justify-between gap-4"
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
                      className="text-xs font-semibold text-[#D6B56D] hover:underline tabular-nums"
                    >
                      {translation === 'SVD' ? v.book_name_ar : v.book_name_en} {v.chapter}:{v.verse}
                    </button>
                    <p
                      dir={translation === 'SVD' ? 'rtl' : 'ltr'}
                      className={`mt-1 text-sm text-slate-200 ${translation === 'SVD' ? 'font-scripture-ar text-base' : ''}`}
                    >
                      {v.text}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onPresentVerses([v], translation, 1)}
                    className="px-3 py-1.5 text-xs font-medium bg-[#D6B56D] text-slate-950 rounded-md hover:bg-amber-400 whitespace-nowrap shrink-0"
                  >
                    {t.actions.present}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        /* Main 3-Column Bible Reader: Books | Chapters | Verses */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Books List (3 cols) */}
          <aside className="lg:col-span-3 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-4 flex flex-col">
            <div className="flex items-center gap-1 p-1 bg-[#101A38] rounded-lg border border-[rgba(214,181,109,0.18)] mb-3">
              {(['ALL', 'OT', 'NT'] as const).map((tCode) => (
                <button
                  key={tCode}
                  type="button"
                  onClick={() => setTestament(tCode)}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    testament === tCode ? 'bg-[#1C2B50] text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {tCode === 'ALL' ? (lang === 'ar' ? '٦٦' : 'All') : tCode === 'OT' ? t.bible.oldTestament : t.bible.newTestament}
                </button>
              ))}
            </div>
            <div className="overflow-y-auto max-h-[540px] space-y-1">
              {filteredBooks.map((book) => (
                <button
                  key={book.code}
                  type="button"
                  onClick={() => {
                    setSelectedBook(book.code);
                    setSelectedChapter(1);
                    setSelectedVerseNums([1]);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                    selectedBook === book.code
                      ? 'bg-[#D6B56D] text-slate-950'
                      : 'text-slate-300 hover:bg-[#1C2B50]'
                  }`}
                >
                  <span className="truncate">{translation === 'SVD' ? book.name_ar : book.name_en}</span>
                  <span className="font-mono-tabular opacity-75 shrink-0">{book.chapter_count}</span>
                </button>
              ))}
            </div>
          </aside>

          {/* Chapter Grid + Verses Reader (9 cols) */}
          <section className="lg:col-span-9 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-5 flex flex-col">
            {/* Chapters Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-4 border-b border-[rgba(214,181,109,0.18)]">
              <div>
                <h3 className="text-base font-semibold text-slate-100">
                  {currentBookObj ? (translation === 'SVD' ? currentBookObj.name_ar : currentBookObj.name_en) : selectedBook} —{' '}
                  <span className="tabular-nums">{lang === 'ar' ? `الإصحاح ${selectedChapter}` : `Chapter ${selectedChapter}`}</span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
                  {chapterVerses.length} {lang === 'ar' ? 'آية' : 'verses'} · {translation}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCombineOnSlide((c) => !c)}
                  className="px-3 py-1.5 text-xs font-medium bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-slate-300 rounded-lg whitespace-nowrap shrink-0"
                >
                  {combineOnSlide ? t.bible.presentCombined : t.bible.presentSeparate}
                </button>
                <button
                  type="button"
                  onClick={handlePresentSelected}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#D6B56D] text-slate-950 rounded-lg hover:bg-amber-400 whitespace-nowrap shrink-0"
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
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-slate-200 hover:border-emerald-400 rounded-lg whitespace-nowrap shrink-0"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'معاينة' : 'Preview'}</span>
                  </button>
                )}
                {onAddPlaylistCue && (
                  <button
                    type="button"
                    onClick={handleAddSelectedToPlaylist}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-slate-200 hover:border-[#D6B56D] rounded-lg whitespace-nowrap shrink-0"
                  >
                    <ListPlus className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'للقائمة' : 'Playlist'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onPresentVerses(chapterVerses, translation, 1)}
                  className="px-3 py-2 text-xs font-medium bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-slate-200 rounded-lg hover:bg-slate-700 whitespace-nowrap shrink-0"
                >
                  {t.bible.presentChapter}
                </button>
                <button
                  type="button"
                  onClick={handleExportChapter}
                  aria-label={t.actions.export}
                  className="p-2 bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-slate-300 hover:text-white rounded-lg"
                >
                  <Download className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Chapter Numbers */}
            <div className="flex flex-wrap gap-1.5 pb-4 mb-4 border-b border-[rgba(214,181,109,0.18)] max-h-28 overflow-y-auto">
              {Array.from({ length: currentBookObj?.chapter_count || 1 }, (_, i) => i + 1).map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => {
                    setSelectedChapter(ch);
                    setSelectedVerseNums([1]);
                  }}
                  className={`w-8 h-8 text-xs font-mono-tabular rounded-md border transition-colors ${
                    selectedChapter === ch
                      ? 'bg-[#D6B56D] border-[#D6B56D] text-slate-950 font-semibold'
                      : 'bg-[#101A38] border-[rgba(214,181,109,0.18)] text-slate-300 hover:border-white/25'
                  }`}
                >
                  {ch}
                </button>
              ))}
            </div>

            {/* Recent Bible Usage Quick Chips */}
            {recentUsage.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pb-3 mb-3 border-b border-[rgba(214,181,109,0.14)] text-[11px]">
                <span className="text-[#8994AA]">{lang === 'ar' ? 'الأكثر استخداماً:' : 'Recent:'}</span>
                {recentUsage.map((u, idx) => (
                  <button
                    key={`${u.ref_label}-${idx}`}
                    type="button"
                    onClick={() => {
                      setSelectedBook(u.book_code);
                      setSelectedChapter(u.chapter);
                      setSelectedVerseNums([u.verse_start]);
                    }}
                    className="px-2 py-0.5 rounded bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-[#D6B56D] hover:border-[#D6B56D]"
                  >
                    {u.ref_label} ({u.usage_count}×)
                  </button>
                ))}
              </div>
            )}

            {/* Verses List (Single OR Side-by-Side Comparison) */}
            <div className="flex-1 overflow-y-auto max-h-[420px] space-y-2 pe-1">
              {loadingChapter ? (
                <div className="text-sm text-slate-400 py-8 text-center">
                  {lang === 'ar' ? 'جاري تحميل الإصحاح...' : 'Loading chapter...'}
                </div>
              ) : compareMode ? (
                bilingualRows.map((row) => {
                  const selected = selectedVerseNums.includes(row.verse);
                  return (
                    <div
                      key={row.verse}
                      onClick={() => toggleVerseSelection(row.verse)}
                      className={`p-3 rounded-lg border cursor-pointer transition-colors space-y-2 ${
                        selected
                          ? 'bg-[#D6B56D]/10 border-[#D6B56D]/50'
                          : 'bg-[#101A38]/70 border-white/5 hover:border-white/15'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono-tabular text-xs font-bold text-[#D6B56D]">
                          {row.bookNameAr} / {row.bookNameEn} {selectedChapter}:{row.verse}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handlePresentBilingual(row.verse, row.verse);
                          }}
                          className="px-2.5 py-1 text-[11px] font-semibold bg-[#D6B56D] text-slate-950 rounded hover:bg-[#B8954E]"
                        >
                          {lang === 'ar' ? 'عرض ثنائي' : 'Present Bilingual'}
                        </button>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                        <p dir="rtl" className="text-base font-scripture-ar text-[#F8F7F2] leading-relaxed border-e border-[rgba(214,181,109,0.14)] pe-3">
                          {row.svdText}
                        </p>
                        <p dir="ltr" className="text-sm text-[#AAB4C9] leading-relaxed">
                          {row.webText}
                        </p>
                      </div>
                    </div>
                  );
                })
              ) : (
                chapterVerses.map((v) => {
                  const selected = selectedVerseNums.includes(v.verse);
                  const fav = isFavorited(v);
                  const copyKey = `${v.book_code}-${v.chapter}-${v.verse}`;
                  return (
                    <div
                      key={v.id}
                      className={`p-3 rounded-lg border transition-colors flex items-start justify-between gap-3 ${
                        selected
                          ? 'bg-[#D6B56D]/10 border-[#D6B56D]/40'
                          : 'bg-[#101A38]/70 border-white/5 hover:border-white/15'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleVerseSelection(v.verse)}
                        dir={translation === 'SVD' ? 'rtl' : 'ltr'}
                        className="flex-1 text-start flex items-baseline gap-2.5"
                      >
                        <span className="font-mono-tabular text-xs font-semibold text-[#D6B56D] shrink-0">
                          {v.verse}
                        </span>
                        <span
                          className={`text-slate-100 leading-relaxed ${
                            translation === 'SVD' ? 'font-scripture-ar text-lg' : 'text-sm'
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
                          className="px-2.5 py-1 text-xs font-medium bg-[#1C2B50] hover:bg-[#D6B56D] hover:text-slate-950 text-slate-200 rounded transition-colors"
                        >
                          {t.actions.present}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleFav(v)}
                          aria-label={`Favorite verse ${v.verse}`}
                          className={`p-1.5 rounded hover:bg-white/5 ${fav ? 'text-[#D6B56D]' : 'text-slate-500'}`}
                        >
                          <Star className="w-3.5 h-3.5" fill={fav ? 'currentColor' : 'none'} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyVerse(v)}
                          aria-label={`Copy verse ${v.verse}`}
                          className="p-1.5 rounded text-slate-500 hover:text-slate-200 hover:bg-white/5"
                        >
                          {copiedId === copyKey ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {currentTranslationObj && (
              <div className="mt-4 pt-3 border-t border-[rgba(214,181,109,0.18)] text-xs text-slate-400">
                {t.bible.licenseLabel}: {currentTranslationObj.attribution} · {currentTranslationObj.source_name}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
