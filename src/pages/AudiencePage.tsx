// © 2026 Jonathan. All Rights Reserved.
// Mobile-first public Congregation Interaction page (/audience) — Groups 5 (#29-#34).
// Zero login / PIN / passwords. Strictly sanitized read-only Bible & live lyrics + polls, Q&A, quizzes.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, HelpCircle, MessageSquare, Music, Search, Send, Sparkles, Vote } from 'lucide-react';
import { BibleReferenceNavigator } from '../components/bible/BibleReferenceNavigator';
import { useBibleBooks } from '../hooks/useBibleBooks';
import {
  canStepBibleChapter,
  canStepBibleVerse,
  getStepBibleChapterTarget,
  getStepBibleVerseTarget,
  type BibleReadingDisplayMode,
} from '../shared/bibleNavigation';
import type { BibleBook } from '../shared/types';

type AudienceTab = 'lyrics' | 'bible' | 'interact' | 'quiz';

interface PublicPoll {
  id: number;
  question: string;
  options: string[];
  counts: number[];
  totalVotes: number;
  status: string;
}

interface PublicQuiz {
  id: number;
  prompt: string;
  options: string[];
  correctIndex: number;
  scriptureRef: string;
  explanation: string;
  status: 'active' | 'revealed';
  counts: number[];
  totalResponses: number;
  correctResponses: number;
}

interface PublicState {
  isPresenting: boolean;
  activeTitle: string;
  currentSlide: {
    title: string;
    subtitle: string;
    body: string;
    secondaryBody: string;
    reference: string;
    direction: 'rtl' | 'ltr';
  } | null;
  activePoll: PublicPoll | null;
  activeQuiz: PublicQuiz | null;
}

interface BookRow {
  id: number;
  code: string;
  name_ar: string;
  name_en: string;
  chapter_count: number;
}

interface VerseRow {
  id: number;
  book_code?: string;
  chapter: number;
  verse: number;
  text: string;
  book_name_ar?: string;
  book_name_en?: string;
}

function getParticipantKey(): string {
  const key = 'churchly_audience_key';
  let existing = localStorage.getItem(key);
  if (!existing) {
    existing = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    localStorage.setItem(key, existing);
  }
  return existing;
}

export const AudiencePage: React.FC = () => {
  const [tab, setTab] = useState<AudienceTab>('lyrics');
  const [state, setState] = useState<PublicState | null>(null);
  const [lang, setLang] = useState<'ar' | 'en'>('ar');
  const isAr = lang === 'ar';

  // Bible state
  const books: BibleBook[] = useBibleBooks();
  const [translation, setTranslation] = useState<'SVD' | 'WEB'>('SVD');
  const [bookCode, setBookCode] = useState('JHN');
  const [chapter, setChapter] = useState(3);
  const [activeVerse, setActiveVerse] = useState(16);
  const [readingMode, setReadingMode] = useState<BibleReadingDisplayMode>('chapter');
  const [verses, setVerses] = useState<VerseRow[]>([]);
  const [bibleSearch, setBibleSearch] = useState('');
  const [searchHits, setSearchHits] = useState<VerseRow[] | null>(null);
  const pendingLastVerseRef = useRef(false);
  const verseRowRefs = useRef<Record<number, HTMLElement | null>>({});

  // Poll / Q&A / Quiz state
  const [votedOption, setVotedOption] = useState<number | null>(null);
  const [qAuthor, setQAuthor] = useState('');
  const [qText, setQText] = useState('');
  const [qNotice, setQNotice] = useState('');
  const [quizChoice, setQuizChoice] = useState<number | null>(null);
  const [quizFeedback, setQuizFeedback] = useState<{ isCorrect: boolean; scriptureRef: string } | null>(null);
  const [qrTokenError, setQrTokenError] = useState<string | null>(null);

  const voterKey = useMemo(() => getParticipantKey(), []);

  useEffect(() => {
    let active = true;
    const tokenParam = new URLSearchParams(window.location.search).get('token');
    const stateUrl = tokenParam
      ? `/api/congregation/public/state?token=${encodeURIComponent(tokenParam)}`
      : '/api/congregation/public/state';
    const pollState = async () => {
      try {
        const res = await fetch(stateUrl);
        if (res.status === 401 && active) {
          const errData = await res.json().catch(() => ({}));
          setQrTokenError(
            String(
              errData?.error ||
                (isAr
                  ? 'انتهت صلاحية رمز QR أو تم تجديده. اضغط لإعادة الاتصال بالخدمة الحالية.'
                  : 'QR link has expired or been rotated. Tap below to reconnect.')
            )
          );
          setState(null);
          return;
        }
        if (res.ok && active) {
          setQrTokenError(null);
          setState(await res.json());
        }
      } catch {
        // transient offline
      }
    };
    pollState();
    const t = setInterval(pollState, 3000);
    return () => {
      active = false;
      clearInterval(t);
    };
  }, [isAr]);

  useEffect(() => {
    if (tab !== 'bible' || searchHits !== null) return;
    fetch(`/api/bible/chapter?book=${encodeURIComponent(bookCode)}&chapter=${chapter}&translation=${translation}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((rows) => {
        if (Array.isArray(rows)) {
          setVerses(rows);
          if (pendingLastVerseRef.current) {
            pendingLastVerseRef.current = false;
            setActiveVerse(rows[rows.length - 1]?.verse || 1);
          }
        }
      })
      .catch(() => {});
  }, [tab, bookCode, chapter, translation, searchHits]);

  useEffect(() => {
    if (tab !== 'bible' || searchHits !== null) return;
    const el = verseRowRefs.current[activeVerse];
    if (el) {
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [activeVerse, chapter, bookCode, readingMode, tab, searchHits, verses.length]);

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
    setSearchHits(null);
  }, [books, bookCode, chapter]);

  const handleNextChapter = useCallback(() => {
    const target = getStepBibleChapterTarget(books, bookCode, chapter, 1);
    if (!target) return;
    pendingLastVerseRef.current = false;
    setBookCode(target.bookCode);
    setChapter(target.chapter);
    setActiveVerse(1);
    setSearchHits(null);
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
    setSearchHits(null);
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
    setSearchHits(null);
  }, [activeVerse, books, bookCode, chapter, verses.length]);

  const handleBibleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bibleSearch.trim()) {
      setSearchHits(null);
      return;
    }
    const res = await fetch(
      `/api/bible/search?q=${encodeURIComponent(bibleSearch.trim())}&translation=${translation}&limit=20`
    );
    if (res.ok) {
      const data = await res.json();
      if (data?.parsedRef?.book?.code) {
        pendingLastVerseRef.current = false;
        setBookCode(data.parsedRef.book.code);
        setChapter(data.parsedRef.chapter || 1);
        setActiveVerse(data.parsedRef.verseStart || 1);
        setSearchHits(null);
      } else {
        setSearchHits(Array.isArray(data?.verses) ? data.verses : []);
      }
    }
  };

  const handleVote = async (pollId: number, idx: number) => {
    const res = await fetch(`/api/congregation/public/polls/${pollId}/vote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ optionIndex: idx, voterKey }),
    });
    if (res.ok) {
      const updated = (await res.json()) as PublicPoll;
      setVotedOption(idx);
      setState((prev) => (prev ? { ...prev, activePoll: updated } : prev));
    }
  };

  const handleSubmitQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qText.trim()) return;
    const res = await fetch('/api/congregation/public/questions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ authorLabel: qAuthor, questionText: qText }),
    });
    if (res.ok) {
      setQText('');
      setQNotice(isAr ? 'تم إرسال سؤالك بنجاح للمراجعة.' : 'Question submitted for review.');
      setTimeout(() => setQNotice(''), 4000);
    }
  };

  const handleQuizAnswer = async (quizId: number, idx: number) => {
    const res = await fetch(`/api/congregation/public/quizzes/${quizId}/answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ optionIndex: idx, participantKey: voterKey }),
    });
    if (res.ok) {
      const data = await res.json();
      setQuizChoice(idx);
      setQuizFeedback({ isCorrect: Boolean(data.isCorrect), scriptureRef: data.scriptureRef || '' });
    }
  };

  const currentBook = books.find((b) => b.code === bookCode);
  const focusedVerse = verses.find((v) => v.verse === activeVerse) || verses[0] || null;
  const PrevIcon = isAr ? ChevronRight : ChevronLeft;
  const NextIcon = isAr ? ChevronLeft : ChevronRight;

  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-20">
      <header className="sticky top-0 z-20 bg-[var(--bg-surface)]/95 backdrop-blur border-b border-[var(--border-hairline)] px-4 py-3 flex items-center justify-between gap-3">
        <div>
          <h1 className="text-sm font-bold text-[var(--accent-ink)]">Churchly</h1>
          <p className="text-[11px] text-[var(--text-secondary)]">
            {isAr ? 'مشاركة الجماعة المباشرة' : 'Live Congregation Companion'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setLang(isAr ? 'en' : 'ar')}
          className="studio-btn-secondary px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
        >
          {isAr ? 'EN' : 'عربي'}
        </button>
      </header>

      <main className="max-w-lg mx-auto p-4 space-y-4">
        {qrTokenError && (
          <section
            data-testid="audience-qr-expired-banner"
            className="studio-surface rounded-2xl p-5 border border-[var(--semantic-danger)] space-y-3 text-center"
          >
            <p className="text-sm font-semibold text-[var(--semantic-danger)]">
              {isAr ? 'انتهت صلاحية رابط QR أو تم تجديده' : 'QR Access Link Expired or Rotated'}
            </p>
            <p className="text-xs text-[var(--text-secondary)]">{qrTokenError}</p>
            <button
              type="button"
              onClick={() => {
                window.location.href = '/audience';
              }}
              className="studio-btn-primary px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
            >
              {isAr ? 'إعادة الاتصال بالخدمة النشطة' : 'Reconnect to Active Service'}
            </button>
          </section>
        )}
        {tab === 'lyrics' && (
          <section className="studio-surface rounded-2xl p-6 space-y-4 text-center min-h-[55vh] flex flex-col justify-center">
            {state?.isPresenting && state.currentSlide ? (
              <>
                <div className="text-xs font-semibold text-[var(--accent-ink)]">
                  {state.currentSlide.title}
                </div>
                {state.currentSlide.subtitle && (
                  <div className="text-xs text-[var(--text-secondary)]">{state.currentSlide.subtitle}</div>
                )}
                <p
                  dir={state.currentSlide.direction}
                  className="text-xl leading-relaxed font-semibold whitespace-pre-line text-[var(--text-primary)]"
                >
                  {state.currentSlide.body}
                </p>
                {state.currentSlide.secondaryBody && (
                  <p className="text-sm leading-relaxed whitespace-pre-line text-[var(--text-secondary)] pt-2 border-t border-[var(--border-hairline)]">
                    {state.currentSlide.secondaryBody}
                  </p>
                )}
                {state.currentSlide.reference && (
                  <div className="text-xs text-[var(--accent-ink)] font-medium pt-2">
                    {state.currentSlide.reference}
                  </div>
                )}
              </>
            ) : (
              <div className="text-sm text-[var(--text-secondary)] space-y-2">
                <Sparkles className="w-6 h-6 mx-auto text-[var(--accent-ink)]" />
                <p>{isAr ? 'في انتظار الشريحة التالية...' : 'Waiting for the next live slide...'}</p>
              </div>
            )}
          </section>
        )}

        {tab === 'bible' && (
          <section className="space-y-3" data-testid="audience-bible-section">
            <div className="flex gap-2 items-center">
              <form onSubmit={handleBibleSearch} className="flex-1 flex gap-2">
                <input
                  value={bibleSearch}
                  onChange={(e) => setBibleSearch(e.target.value)}
                  placeholder={isAr ? 'ابحث في الكتاب المقدس...' : 'Search Scripture...'}
                  className="flex-1 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)]"
                />
                <button type="submit" className="studio-btn-primary px-3 py-2 rounded-xl text-xs cursor-pointer">
                  <Search className="w-4 h-4" />
                </button>
              </form>
              <button
                type="button"
                onClick={() => setTranslation((t) => (t === 'SVD' ? 'WEB' : 'SVD'))}
                className="studio-btn-secondary px-3 py-2 rounded-xl text-xs font-mono-tabular font-semibold cursor-pointer"
              >
                {translation}
              </button>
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
                  setSearchHits(null);
                }}
                onChangeChapter={(ch) => {
                  pendingLastVerseRef.current = false;
                  setChapter(ch);
                  setActiveVerse(1);
                  setSearchHits(null);
                }}
                onChangeVerse={(vs) => {
                  pendingLastVerseRef.current = false;
                  setActiveVerse(vs);
                  setSearchHits(null);
                }}
                readingMode={readingMode}
                onChangeReadingMode={(m) => {
                  setReadingMode(m);
                  setSearchHits(null);
                }}
                canPrevChapter={canPrevChapter}
                canNextChapter={canNextChapter}
                onPrevChapter={handlePrevChapter}
                onNextChapter={handleNextChapter}
                canPrevVerse={canPrevVerse}
                canNextVerse={canNextVerse}
                onPrevVerse={handlePrevVerse}
                onNextVerse={handleNextVerse}
                variant="compact"
                testIdPrefix="audience-nav"
              />
            )}

            <div className="studio-surface rounded-2xl p-4 space-y-2.5 max-h-[60vh] overflow-y-auto">
              {searchHits !== null ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchHits(null);
                      setBibleSearch('');
                    }}
                    className="text-xs text-[var(--accent-ink)] underline cursor-pointer"
                  >
                    {isAr ? 'العودة لقراءة الإصحاح' : 'Back to chapter reading'}
                  </button>
                  {searchHits.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => {
                        if (v.book_code) setBookCode(v.book_code);
                        setChapter(v.chapter);
                        setActiveVerse(v.verse);
                        setSearchHits(null);
                      }}
                      dir={translation === 'SVD' ? 'rtl' : 'ltr'}
                      className="w-full text-start p-2.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] hover:border-[var(--accent-primary)] text-sm leading-relaxed text-[var(--text-primary)] cursor-pointer"
                    >
                      <span className="text-[11px] font-bold text-[var(--accent-ink)] me-1.5">
                        {isAr ? v.book_name_ar : v.book_name_en} {v.chapter}:{v.verse}
                      </span>
                      {v.text}
                    </button>
                  ))}
                  {searchHits.length === 0 && (
                    <p className="text-xs text-[var(--text-secondary)] text-center py-6">
                      {isAr ? 'لا توجد نتائج.' : 'No verses found.'}
                    </p>
                  )}
                </>
              ) : readingMode === 'single' && focusedVerse ? (
                <div data-testid="audience-single-verse-card" className="space-y-4 py-2">
                  <div className="text-xs font-bold text-[var(--accent-ink)] tabular-nums">
                    {currentBook ? (translation === 'SVD' ? currentBook.name_ar : currentBook.name_en) : bookCode}{' '}
                    {chapter}:{focusedVerse.verse} ({focusedVerse.verse}/{verses.length})
                  </div>
                  <p
                    dir={translation === 'SVD' ? 'rtl' : 'ltr'}
                    className={`leading-relaxed text-[var(--text-primary)] ${
                      translation === 'SVD' ? 'font-scripture-ar text-xl' : 'text-lg'
                    }`}
                  >
                    {focusedVerse.text}
                  </p>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]">
                    <button
                      type="button"
                      disabled={!canPrevVerse}
                      onClick={handlePrevVerse}
                      className="studio-btn-secondary inline-flex items-center gap-1 px-3 min-h-[38px] rounded-xl text-xs font-semibold disabled:opacity-40 cursor-pointer"
                    >
                      <PrevIcon className="w-4 h-4" />
                      <span>{isAr ? 'الآية السابقة' : 'Prev Verse'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={!canNextVerse}
                      onClick={handleNextVerse}
                      className="studio-btn-primary inline-flex items-center gap-1 px-3 min-h-[38px] rounded-xl text-xs font-semibold disabled:opacity-40 cursor-pointer"
                    >
                      <span>{isAr ? 'الآية التالية' : 'Next Verse'}</span>
                      <NextIcon className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ) : readingMode === 'verseByVerse' ? (
                <div className="space-y-2">
                  {verses.map((v) => {
                    const isFocused = v.verse === activeVerse;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        ref={(el) => {
                          verseRowRefs.current[v.verse] = el;
                        }}
                        onClick={() => setActiveVerse(v.verse)}
                        dir={translation === 'SVD' ? 'rtl' : 'ltr'}
                        className={`w-full text-start p-3 rounded-xl border transition-colors cursor-pointer ${
                          isFocused
                            ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)]'
                            : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)]'
                        }`}
                      >
                        <span className="text-[11px] font-mono-tabular font-bold text-[var(--accent-ink)] me-1.5">
                          {chapter}:{v.verse}
                        </span>
                        <span className="text-sm leading-relaxed text-[var(--text-primary)]">{v.text}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <>
                  {verses.map((v) => (
                    <p
                      key={v.id}
                      ref={(el) => {
                        verseRowRefs.current[v.verse] = el;
                      }}
                      onClick={() => setActiveVerse(v.verse)}
                      dir={translation === 'SVD' ? 'rtl' : 'ltr'}
                      className={`text-sm leading-relaxed text-[var(--text-primary)] rounded-lg px-2 py-1 cursor-pointer ${
                        v.verse === activeVerse ? 'bg-[var(--accent-tint)]' : ''
                      }`}
                    >
                      <span className="text-[11px] font-bold text-[var(--accent-ink)] me-1.5">{v.verse}</span>
                      {v.text}
                    </p>
                  ))}
                  {verses.length === 0 && (
                    <p className="text-xs text-[var(--text-secondary)] text-center py-6">
                      {isAr ? 'لا توجد نتائج.' : 'No verses found.'}
                    </p>
                  )}
                </>
              )}
            </div>
          </section>
        )}

        {tab === 'interact' && (
          <section className="space-y-4">
            <div className="studio-surface rounded-2xl p-4 space-y-3">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <Vote className="w-4 h-4 text-[var(--accent-ink)]" />
                <span>{isAr ? 'الاستطلاع المباشر' : 'Live Poll'}</span>
              </h2>
              {state?.activePoll ? (
                <div className="space-y-2.5">
                  <p className="text-sm font-medium">{state.activePoll.question}</p>
                  {state.activePoll.options.map((opt, idx) => {
                    const total = Math.max(1, state.activePoll!.totalVotes);
                    const pct =
                      state.activePoll!.totalVotes === 0
                        ? 0
                        : Math.round((state.activePoll!.counts[idx] / total) * 100);
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleVote(state.activePoll!.id, idx)}
                        className={`w-full text-start p-3 rounded-xl border text-xs transition-colors cursor-pointer ${
                          votedOption === idx
                            ? 'border-[var(--accent-primary)] bg-[var(--accent-tint)]'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-surface-subtle)]'
                        }`}
                      >
                        <div className="flex justify-between gap-2">
                          <span className="font-medium">{opt}</span>
                          <span className="font-mono-tabular text-[var(--accent-ink)]">{pct}%</span>
                        </div>
                        <div className="mt-1.5 h-1.5 rounded-full bg-[var(--bg-surface)] overflow-hidden">
                          <div
                            className="h-full bg-[var(--accent-primary)] transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </button>
                    );
                  })}
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    {isAr ? `إجمالي الأصوات: ${state.activePoll.totalVotes}` : `Total votes: ${state.activePoll.totalVotes}`}
                  </p>
                </div>
              ) : (
                <p className="text-xs text-[var(--text-secondary)]">
                  {isAr ? 'لا يوجد استطلاع نشط حالياً.' : 'No active poll right now.'}
                </p>
              )}
            </div>

            <form onSubmit={handleSubmitQuestion} className="studio-surface rounded-2xl p-4 space-y-3">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-[var(--accent-ink)]" />
                <span>{isAr ? 'أرسل سؤالاً' : 'Ask a Question'}</span>
              </h2>
              <input
                value={qAuthor}
                onChange={(e) => setQAuthor(e.target.value)}
                placeholder={isAr ? 'الاسم (اختياري)' : 'Your name (optional)'}
                className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-xl px-3 py-2 text-xs"
              />
              <textarea
                value={qText}
                onChange={(e) => setQText(e.target.value)}
                rows={3}
                placeholder={isAr ? 'اكتب سؤالك للمحاضر أو القيادة...' : 'Write your question...'}
                className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-xl px-3 py-2 text-xs"
              />
              <button
                type="submit"
                className="studio-btn-primary w-full py-2.5 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{isAr ? 'إرسال السؤال' : 'Submit Question'}</span>
              </button>
              {qNotice && <p className="text-xs text-[var(--semantic-success)] text-center">{qNotice}</p>}
            </form>
          </section>
        )}

        {tab === 'quiz' && (
          <section className="studio-surface rounded-2xl p-4 space-y-3">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <HelpCircle className="w-4 h-4 text-[var(--accent-ink)]" />
              <span>{isAr ? 'مسابقة كتابية تفاعلية' : 'Interactive Scripture Quiz'}</span>
            </h2>
            {state?.activeQuiz ? (
              <div className="space-y-2.5">
                <p className="text-sm font-medium">{state.activeQuiz.prompt}</p>
                {state.activeQuiz.options.map((opt, idx) => (
                  <button
                    key={idx}
                    type="button"
                    disabled={state.activeQuiz!.status === 'revealed'}
                    onClick={() => handleQuizAnswer(state.activeQuiz!.id, idx)}
                    className={`w-full text-start p-3 rounded-xl border text-xs cursor-pointer ${
                      state.activeQuiz!.status === 'revealed' && idx === state.activeQuiz!.correctIndex
                        ? 'border-[var(--semantic-success)] bg-[var(--semantic-success)]/15'
                        : quizChoice === idx
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-tint)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-surface-subtle)]'
                    }`}
                  >
                    {opt}
                  </button>
                ))}
                {quizFeedback && (
                  <p className={`text-xs font-semibold ${quizFeedback.isCorrect ? 'text-[var(--semantic-success)]' : 'text-[var(--semantic-warning)]'}`}>
                    {quizFeedback.isCorrect
                      ? isAr ? 'إجابة صحيحة!' : 'Correct!'
                      : isAr ? 'محاولة رائعة!' : 'Good try!'}{' '}
                    {quizFeedback.scriptureRef}
                  </p>
                )}
                {state.activeQuiz.status === 'revealed' && state.activeQuiz.explanation && (
                  <p className="text-xs text-[var(--text-secondary)] pt-1">{state.activeQuiz.explanation}</p>
                )}
              </div>
            ) : (
              <p className="text-xs text-[var(--text-secondary)]">
                {isAr ? 'لا توجد مسابقة نشطة حالياً.' : 'No active Scripture quiz right now.'}
              </p>
            )}
          </section>
        )}
      </main>

      <nav className="fixed bottom-0 inset-x-0 z-30 bg-[var(--bg-surface)]/95 backdrop-blur border-t border-[var(--border-hairline)] px-2 py-2 flex justify-around">
        {(
          [
            ['lyrics', Music, isAr ? 'الكلمات' : 'Lyrics'],
            ['bible', BookOpen, isAr ? 'الكتاب' : 'Bible'],
            ['interact', Vote, isAr ? 'تفاعل' : 'Polls & Q&A'],
            ['quiz', HelpCircle, isAr ? 'مسابقة' : 'Quiz'],
          ] as Array<[AudienceTab, typeof Music, string]>
        ).map(([id, Icon, label]) => (
          <button
            key={id}
            type="button"
            data-testid={`audience-tab-${id}`}
            onClick={() => setTab(id)}
            className={`flex flex-col items-center gap-0.5 px-3 py-1 rounded-xl text-[10px] font-semibold cursor-pointer ${
              tab === id ? 'text-[var(--accent-ink)] bg-[var(--accent-tint)]' : 'text-[var(--text-secondary)]'
            }`}
          >
            <Icon className="w-4 h-4" />
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
};
