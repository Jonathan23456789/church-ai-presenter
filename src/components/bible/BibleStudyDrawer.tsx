import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  BookMarked,
  BookText,
  GitBranch,
  Library,
  Search,
  Sparkles,
} from 'lucide-react';
import { BibleStudyAssistantPanel } from './BibleStudyAssistantPanel';
import { BibleReferenceNavigator } from './BibleReferenceNavigator';
import { useBibleBooks } from '../../hooks/useBibleBooks';
import type {
  BibleBook,
  BibleCommentaryEntry,
  BibleCrossReference,
  BibleDictionaryCategory,
  BibleDictionaryEntry,
  BibleTranslationCode,
  BibleVerse,
  UILanguage,
} from '../../shared/types';

export interface BibleReadingHistoryItem {
  bookCode: string;
  chapter: number;
  verse: number;
  label: string;
}

interface BibleStudyDrawerProps {
  lang: UILanguage;
  translation: BibleTranslationCode;
  books?: BibleBook[];
  bookCode: string;
  chapter: number;
  selectedVerse?: number;
  verseEnd?: number;
  verseCount?: number;
  onNavigatePassage: (bookCode: string, chapter: number, verse?: number, pushHistory?: boolean) => void;
  onPresentVerses?: (verses: BibleVerse[], translation: BibleTranslationCode, groupSize: number) => void;
  onPreviewVerses?: (verses: BibleVerse[], translation: BibleTranslationCode, groupSize: number) => void;
  historyStack: BibleReadingHistoryItem[];
  onPopHistory: () => void;
}

export const BibleStudyDrawer: React.FC<BibleStudyDrawerProps> = ({
  lang,
  translation,
  books: providedBooks,
  bookCode,
  chapter,
  selectedVerse,
  verseEnd,
  verseCount = 50,
  onNavigatePassage,
  onPresentVerses,
  onPreviewVerses,
  historyStack,
  onPopHistory,
}) => {
  const isAr = lang === 'ar';
  const books = useBibleBooks(providedBooks);
  const [activeTab, setActiveTab] = useState<'crossrefs' | 'commentary' | 'dictionary' | 'ai'>('crossrefs');

  // #9 Cross References
  const [crossRefs, setCrossRefs] = useState<BibleCrossReference[]>([]);
  const [loadingRefs, setLoadingRefs] = useState(false);

  // #10 Commentary Library
  const [commentaries, setCommentaries] = useState<BibleCommentaryEntry[]>([]);
  const [commentaryTotal, setCommentaryTotal] = useState(0);
  const [commentaryPage, setCommentaryPage] = useState(1);
  const [commentaryQuery, setCommentaryQuery] = useState('');
  const [filterCurrentPassage, setFilterCurrentPassage] = useState(true);
  const [loadingComm, setLoadingComm] = useState(false);

  // #11 Bible Dictionary
  const [dictEntries, setDictEntries] = useState<BibleDictionaryEntry[]>([]);
  const [dictTotal, setDictTotal] = useState(0);
  const [dictQuery, setDictQuery] = useState('');
  const [dictCategory, setDictCategory] = useState<BibleDictionaryCategory | 'all'>('all');
  const [loadingDict, setLoadingDict] = useState(false);

  const loadCrossRefs = useCallback(async () => {
    setLoadingRefs(true);
    try {
      const qs = new URLSearchParams({
        book: bookCode,
        chapter: String(chapter),
        translation,
      });
      if (selectedVerse) qs.set('verse', String(selectedVerse));
      const res = await fetch(`/api/bible/cross-references?${qs.toString()}`);
      if (res.ok) {
        const data = (await res.json()) as BibleCrossReference[];
        setCrossRefs(Array.isArray(data) ? data : []);
      }
    } catch {
      setCrossRefs([]);
    } finally {
      setLoadingRefs(false);
    }
  }, [bookCode, chapter, selectedVerse, translation]);

  const loadCommentaries = useCallback(async () => {
    setLoadingComm(true);
    try {
      const qs = new URLSearchParams({
        page: String(commentaryPage),
        pageSize: '8',
      });
      if (filterCurrentPassage) {
        qs.set('book', bookCode);
        qs.set('chapter', String(chapter));
      }
      if (commentaryQuery.trim()) qs.set('q', commentaryQuery.trim());
      const res = await fetch(`/api/bible/commentaries?${qs.toString()}`);
      if (res.ok) {
        const data = (await res.json()) as {
          items: BibleCommentaryEntry[];
          total: number;
        };
        setCommentaries(Array.isArray(data.items) ? data.items : []);
        setCommentaryTotal(Number(data.total || 0));
      }
    } catch {
      setCommentaries([]);
    } finally {
      setLoadingComm(false);
    }
  }, [bookCode, chapter, commentaryPage, commentaryQuery, filterCurrentPassage]);

  const loadDictionary = useCallback(async () => {
    setLoadingDict(true);
    try {
      const qs = new URLSearchParams({ pageSize: '20' });
      if (dictQuery.trim()) qs.set('q', dictQuery.trim());
      if (dictCategory !== 'all') qs.set('category', dictCategory);
      const res = await fetch(`/api/bible/dictionary?${qs.toString()}`);
      if (res.ok) {
        const data = (await res.json()) as {
          items: BibleDictionaryEntry[];
          total: number;
        };
        setDictEntries(Array.isArray(data.items) ? data.items : []);
        setDictTotal(Number(data.total || 0));
      }
    } catch {
      setDictEntries([]);
    } finally {
      setLoadingDict(false);
    }
  }, [dictQuery, dictCategory]);

  useEffect(() => {
    if (activeTab === 'crossrefs') void loadCrossRefs();
  }, [activeTab, loadCrossRefs]);

  useEffect(() => {
    if (activeTab === 'commentary') void loadCommentaries();
  }, [activeTab, loadCommentaries]);

  useEffect(() => {
    if (activeTab === 'dictionary') void loadDictionary();
  }, [activeTab, loadDictionary]);

  const verifiedRefs = crossRefs.filter((r) => r.confidence_kind === 'verified_dataset');
  const thematicRefs = crossRefs.filter((r) => r.confidence_kind === 'thematic_suggestion');

  return (
    <section
      data-testid="bible-study-drawer"
      className="studio-surface rounded-2xl p-5 space-y-4 border border-[var(--border-hairline)]"
    >
      {/* Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Library className="w-4 h-4 text-[var(--accent-ink)]" />
          <h3 className="text-sm font-bold text-[var(--text-primary)]">
            {isAr ? 'مكتبة الدراسة والبحث الكتابي' : 'Bible Study & Reference Library'}
          </h3>
          {historyStack.length > 0 && (
            <button
              type="button"
              data-testid="crossref-back-btn"
              onClick={onPopHistory}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg studio-btn-secondary text-xs font-semibold text-[var(--accent-ink)] cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>
                {isAr ? 'العودة إلى:' : 'Back to:'} {historyStack[historyStack.length - 1].label}
              </span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 studio-well rounded-xl">
          <button
            type="button"
            data-testid="study-tab-crossrefs"
            onClick={() => setActiveTab('crossrefs')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              activeTab === 'crossrefs'
                ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            <span>{isAr ? 'الشواهد المترابطة' : 'Cross References'}</span>
          </button>

          <button
            type="button"
            data-testid="study-tab-commentary"
            onClick={() => setActiveTab('commentary')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              activeTab === 'commentary'
                ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <BookText className="w-3.5 h-3.5" />
            <span>{isAr ? 'التفاسير والشروح' : 'Commentaries'}</span>
          </button>

          <button
            type="button"
            data-testid="study-tab-dictionary"
            onClick={() => setActiveTab('dictionary')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              activeTab === 'dictionary'
                ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <BookMarked className="w-3.5 h-3.5" />
            <span>{isAr ? 'القاموس الكتابي' : 'Dictionary'}</span>
          </button>

          <button
            type="button"
            data-testid="study-tab-ai"
            onClick={() => setActiveTab('ai')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              activeTab === 'ai'
                ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{isAr ? 'المساعد الكتابي' : 'AI Study'}</span>
          </button>
        </div>
      </div>

      {books.length > 0 && (
        <BibleReferenceNavigator
          lang={lang}
          translation={translation}
          books={books}
          bookCode={bookCode}
          chapter={chapter}
          verse={selectedVerse || 1}
          verseCount={verseCount}
          onChangeBook={(bk) => onNavigatePassage(bk, 1, 1, false)}
          onChangeChapter={(ch) => onNavigatePassage(bookCode, ch, 1, false)}
          onChangeVerse={(vs) => onNavigatePassage(bookCode, chapter, vs, false)}
          variant="compact"
          testIdPrefix="drawer-nav"
        />
      )}

      {/* #9 Cross References Tab */}
      {activeTab === 'crossrefs' && (
        <div className="space-y-4" data-testid="study-crossrefs-panel">
          {loadingRefs ? (
            <div className="text-xs text-[var(--text-muted)] py-4 text-center">
              {isAr ? 'جاري تحميل الشواهد...' : 'Loading cross references...'}
            </div>
          ) : crossRefs.length === 0 ? (
            <div className="text-xs text-[var(--text-secondary)] py-4 text-center">
              {isAr
                ? `لا توجد شواهد مسجلة للشاهد ${bookCode} ${chapter}${selectedVerse ? `:${selectedVerse}` : ''}. اختر آية رئيسية أو تصفح التفاسير والقاموس.`
                : `No cross references indexed for ${bookCode} ${chapter}${selectedVerse ? `:${selectedVerse}` : ''}.`}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Verified Canonical Dataset References */}
              <div className="space-y-2">
                <div className="text-xs font-bold uppercase tracking-wider text-[var(--semantic-success)] flex items-center gap-1.5">
                  <GitBranch className="w-3.5 h-3.5" />
                  <span>
                    {isAr ? 'شواهد موثقة (قاعدة البيانات الكتابية)' : 'Verified Reference Dataset'} ({verifiedRefs.length})
                  </span>
                </div>
                {verifiedRefs.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">{isAr ? 'لا توجد شواهد موثقة لهذه الآية.' : 'None for this verse.'}</p>
                ) : (
                  verifiedRefs.map((ref) => (
                    <div
                      key={ref.id}
                      className="p-3 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            onNavigatePassage(ref.to_book_code, ref.to_chapter, ref.to_verse_start, true)
                          }
                          className="text-xs font-bold text-[var(--accent-ink)] hover:underline cursor-pointer"
                        >
                          {(isAr ? ref.to_book_name_ar : ref.to_book_name_en) || ref.to_book_code}{' '}
                          {ref.to_chapter}:{ref.to_verse_start}
                          {ref.to_verse_end > ref.to_verse_start ? `-${ref.to_verse_end}` : ''}
                        </button>
                        <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-secondary)]">
                          {ref.relation_kind}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--text-primary)]">
                        {isAr ? ref.note_ar : ref.note_en}
                      </p>
                      {ref.preview_text && (
                        <p className="text-[11px] text-[var(--text-secondary)] italic border-s-2 border-[var(--accent-primary)]/40 ps-2">
                          {ref.preview_text}
                        </p>
                      )}
                      <div className="text-[10px] text-[var(--text-muted)]">{ref.source_name}</div>
                    </div>
                  ))
                )}
              </div>

              {/* Thematic Suggestions (Clearly Distinguished) */}
              <div className="space-y-2">
                <div className="text-xs font-bold uppercase tracking-wider text-[var(--accent-ink)] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>
                    {isAr ? 'روابط موضوعية مقترحة (دراسة)' : 'Thematic Study Suggestions'} ({thematicRefs.length})
                  </span>
                </div>
                {thematicRefs.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    {isAr ? 'لا توجد مقترحات موضوعية إضافية لهذه الآية.' : 'No additional thematic links for this verse.'}
                  </p>
                ) : (
                  thematicRefs.map((ref) => (
                    <div
                      key={ref.id}
                      className="p-3 rounded-xl bg-[var(--bg-surface-subtle)] border border-dashed border-[var(--border-strong)] space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            onNavigatePassage(ref.to_book_code, ref.to_chapter, ref.to_verse_start, true)
                          }
                          className="text-xs font-bold text-[var(--accent-ink)] hover:underline cursor-pointer"
                        >
                          {(isAr ? ref.to_book_name_ar : ref.to_book_name_en) || ref.to_book_code}{' '}
                          {ref.to_chapter}:{ref.to_verse_start}
                          {ref.to_verse_end > ref.to_verse_start ? `-${ref.to_verse_end}` : ''}
                        </button>
                        <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-[var(--accent-tint)] text-[var(--accent-ink)]">
                          {ref.relation_kind} · suggestion
                        </span>
                      </div>
                      <p className="text-xs text-[var(--text-primary)]">
                        {isAr ? ref.note_ar : ref.note_en}
                      </p>
                      <div className="text-[10px] text-[var(--text-muted)]">{ref.source_name}</div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* #10 Commentary Library Tab */}
      {activeTab === 'commentary' && (
        <div className="space-y-3" data-testid="study-commentary-panel">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
              <input
                type="text"
                value={commentaryQuery}
                onChange={(e) => {
                  setCommentaryQuery(e.target.value);
                  setCommentaryPage(1);
                }}
                placeholder={isAr ? 'ابحث في التفاسير أو المؤلف...' : 'Search commentaries, themes, or author...'}
                className="w-full ps-8 pe-3 min-h-[36px] rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
              />
            </div>
            <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={filterCurrentPassage}
                onChange={(e) => {
                  setFilterCurrentPassage(e.target.checked);
                  setCommentaryPage(1);
                }}
                className="accent-[var(--accent-primary)]"
              />
              <span>
                {isAr ? `الإصحاح الحالي فقط (${bookCode} ${chapter})` : `Current Chapter Only (${bookCode} ${chapter})`}
              </span>
            </label>
          </div>

          {loadingComm ? (
            <div className="text-xs text-[var(--text-muted)] py-4 text-center">
              {isAr ? 'جاري تحميل التفاسير...' : 'Loading commentaries...'}
            </div>
          ) : commentaries.length === 0 ? (
            <div className="text-xs text-[var(--text-secondary)] py-4 text-center">
              {isAr
                ? 'لا توجد تفاسير مطابقة للإصحاح الحالي — ألغِ التصفية لعرض جميع التفاسير المتاحة.'
                : 'No commentary entries match this filter — uncheck Current Chapter to browse all.'}
            </div>
          ) : (
            <div className="space-y-3">
              {commentaries.map((entry) => (
                <article
                  key={entry.id}
                  dir={entry.language === 'ar' ? 'rtl' : 'ltr'}
                  className="p-4 rounded-xl bg-[var(--bg-surface-subtle)] border-s-4 border-[var(--accent-primary)]/50 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-muted)]">
                      {entry.language === 'ar' ? 'تفسير دراسي — ليس نصاً مقدساً' : 'COMMENTARY — NOT SCRIPTURE'}
                    </span>
                    <button
                      type="button"
                      onClick={() => onNavigatePassage(entry.book_code, entry.chapter, entry.verse_start, true)}
                      className="text-xs font-mono-tabular font-bold text-[var(--accent-ink)] hover:underline cursor-pointer"
                    >
                      {entry.book_code} {entry.chapter}:{entry.verse_start}
                      {entry.verse_end > entry.verse_start ? `-${entry.verse_end}` : ''}
                    </button>
                  </div>
                  <h4 className="text-sm font-bold text-[var(--text-primary)]">{entry.title}</h4>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    {entry.commentary_text}
                  </p>
                  <div className="text-[11px] text-[var(--text-muted)] pt-1 border-t border-[var(--border-hairline)] flex flex-wrap gap-x-3 gap-y-1">
                    <span>
                      <strong>{entry.language === 'ar' ? 'المؤلف:' : 'Author:'}</strong> {entry.author}
                    </span>
                    <span>
                      <strong>{entry.language === 'ar' ? 'المصدر:' : 'Source:'}</strong> {entry.source_name}
                    </span>
                    <span>
                      <strong>{entry.language === 'ar' ? 'الطبعة:' : 'Edition:'}</strong> {entry.edition}
                    </span>
                    <span>
                      <strong>{entry.language === 'ar' ? 'الترخيص:' : 'License:'}</strong> {entry.license}
                    </span>
                  </div>
                </article>
              ))}
              {commentaryTotal > 8 && (
                <div className="flex items-center justify-between text-xs pt-1">
                  <span className="text-[var(--text-muted)]">
                    {isAr ? `الإجمالي: ${commentaryTotal}` : `Total: ${commentaryTotal}`}
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      disabled={commentaryPage <= 1}
                      onClick={() => setCommentaryPage((p) => Math.max(1, p - 1))}
                      className="studio-btn-secondary px-2.5 py-1 rounded-lg disabled:opacity-40 cursor-pointer"
                    >
                      {isAr ? 'السابق' : 'Prev'}
                    </button>
                    <button
                      type="button"
                      disabled={commentaryPage * 8 >= commentaryTotal}
                      onClick={() => setCommentaryPage((p) => p + 1)}
                      className="studio-btn-secondary px-2.5 py-1 rounded-lg disabled:opacity-40 cursor-pointer"
                    >
                      {isAr ? 'التالي' : 'Next'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* #11 Bible Dictionary Tab */}
      {activeTab === 'dictionary' && (
        <div className="space-y-3" data-testid="study-dictionary-panel">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
              <input
                type="text"
                data-testid="dictionary-search-input"
                value={dictQuery}
                onChange={(e) => setDictQuery(e.target.value)}
                placeholder={isAr ? 'ابحث في المصطلحات والشخصيات والأماكن (عربي/إنجليزي)...' : 'Search people, places, terms, concepts (AR/EN)...'}
                className="w-full ps-8 pe-3 min-h-[36px] rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
              />
            </div>

            <select
              value={dictCategory}
              onChange={(e) => setDictCategory(e.target.value as BibleDictionaryCategory | 'all')}
              className="px-2.5 min-h-[36px] rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
            >
              <option value="all">{isAr ? 'جميع التصنيفات' : 'All Categories'}</option>
              <option value="person">{isAr ? 'شخصيات' : 'Person'}</option>
              <option value="place">{isAr ? 'أماكن' : 'Place'}</option>
              <option value="term">{isAr ? 'مصطلحات' : 'Term'}</option>
              <option value="concept">{isAr ? 'مفاهيم' : 'Concept'}</option>
              <option value="event">{isAr ? 'أحداث' : 'Event'}</option>
            </select>
          </div>

          {loadingDict ? (
            <div className="text-xs text-[var(--text-muted)] py-4 text-center">
              {isAr ? 'جاري البحث في القاموس الكتابي...' : 'Searching dictionary...'}
            </div>
          ) : dictEntries.length === 0 ? (
            <div className="text-xs text-[var(--text-secondary)] py-4 text-center">
              {isAr ? 'لا توجد نتائج في القاموس لهذا البحث.' : 'No dictionary entries match your search.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {dictEntries.map((item) => (
                <div
                  key={item.id}
                  className="p-3.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-bold text-[var(--text-primary)]">
                        {isAr ? `${item.term_ar} · ${item.term_en}` : `${item.term_en} · ${item.term_ar}`}
                      </div>
                      <div className="text-[10px] text-[var(--text-muted)]">
                        {item.source_name} · {item.license}
                      </div>
                    </div>
                    <span className="text-[10px] uppercase font-semibold px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--accent-ink)]">
                      {item.category}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-primary)] leading-relaxed">
                    {isAr ? item.summary_ar : item.summary_en}
                  </p>
                  {item.related_refs.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {item.related_refs.map((r, rIdx) => (
                        <button
                          key={rIdx}
                          type="button"
                          onClick={() =>
                            onNavigatePassage(r.book_code, r.chapter, r.verse_start, true)
                          }
                          className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[var(--accent-tint)] text-[var(--accent-ink)] hover:opacity-85 cursor-pointer"
                        >
                          {isAr ? r.label_ar : r.label_en}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {dictTotal > dictEntries.length && (
                <div className="col-span-full text-[11px] text-[var(--text-muted)]">
                  {isAr ? `عرض ${dictEntries.length} من ${dictTotal}` : `Showing ${dictEntries.length} of ${dictTotal}`}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Phase 3 AI Study Assistant Tab */}
      {activeTab === 'ai' && (
        <div data-testid="study-ai-panel">
          <BibleStudyAssistantPanel
            lang={lang}
            translation={translation}
            bookCode={bookCode}
            chapter={chapter}
            verseStart={selectedVerse || 1}
            verseEnd={verseEnd || selectedVerse || 1}
            onNavigatePassage={onNavigatePassage}
            onPresentVerses={onPresentVerses}
            onPreviewVerses={onPreviewVerses}
          />
        </div>
      )}
    </section>
  );
};
