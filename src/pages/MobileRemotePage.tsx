import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  ListMusic,
  Mic,
  MicOff,
  MonitorPlay,
  Moon,
  OctagonAlert,
  Pause,
  Play,
  RotateCcw,
  Search,
  Send,
  Snowflake,
  Square,
  Sun,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { usePresentationSync } from '../hooks/usePresentationSync';
import { useUITheme } from '../context/ThemeContext';
import { AnimatedTabBar } from '../components/ui/MotionPrimitives';
import { UnifiedDeviceBar } from '../components/UnifiedDeviceBar';
import { ChurchlyAppIcon } from '../components/ui/ChurchlyAppIcon';
import { BibleReferenceNavigator } from '../components/bible/BibleReferenceNavigator';
import { useBibleBooks } from '../hooks/useBibleBooks';
import {
  canStepBibleChapter,
  canStepBibleVerse,
  getStepBibleChapterTarget,
  getStepBibleVerseTarget,
  type BibleReadingDisplayMode,
} from '../shared/bibleNavigation';
import { formatDurationClock } from '../shared/mediaUtils';
import type { BibleVerse, Hymn } from '../shared/types';

export const MobileRemotePage: React.FC = () => {
  const { isDark, toggleTheme } = useUITheme();
  const urlParams = new URLSearchParams(window.location.search);
  const initialCode = urlParams.get('code') || localStorage.getItem('church_remote_code') || '';

  const [codeInput, setCodeInput] = useState(initialCode);
  const [pairedCode, setPairedCode] = useState(initialCode);
  const [pairError, setPairError] = useState<string | null>(null);

  const { state, connected, authError } = usePresentationSync(
    'remote',
    pairedCode || undefined,
    'Mobile Controller'
  );

  const books = useBibleBooks();
  const [searchTab, setSearchTab] = useState<'bible' | 'hymns' | 'playlist'>('bible');
  const [translation, setTranslation] = useState<'SVD' | 'WEB'>('SVD');
  const [bookCode, setBookCode] = useState('JHN');
  const [chapter, setChapter] = useState(3);
  const [activeVerse, setActiveVerse] = useState(16);
  const [readingMode, setReadingMode] = useState<BibleReadingDisplayMode>('chapter');
  const [chapterVerses, setChapterVerses] = useState<BibleVerse[]>([]);
  const [query, setQuery] = useState('');
  const [bibleHits, setBibleHits] = useState<BibleVerse[] | null>(null);
  const [hymnHits, setHymnHits] = useState<Hymn[]>([]);
  const pendingLastVerseRef = useRef(false);
  const remoteVerseRefs = useRef<Record<number, HTMLButtonElement | null>>({});

  useEffect(() => {
    if (pairedCode && connected) {
      localStorage.setItem('church_remote_code', pairedCode);
    }
  }, [pairedCode, connected]);

  useEffect(() => {
    if (!pairedCode || searchTab !== 'bible') return;
    fetch(`/api/bible/chapter?translation=${translation}&book=${encodeURIComponent(bookCode)}&chapter=${chapter}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((rows) => {
        const list = Array.isArray(rows) ? (rows as BibleVerse[]) : [];
        setChapterVerses(list);
        if (pendingLastVerseRef.current) {
          pendingLastVerseRef.current = false;
          setActiveVerse(list[list.length - 1]?.verse || 1);
        }
      })
      .catch(() => setChapterVerses([]));
  }, [pairedCode, searchTab, translation, bookCode, chapter]);

  useEffect(() => {
    const el = remoteVerseRefs.current[activeVerse];
    if (el && searchTab === 'bible' && bibleHits === null) {
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [activeVerse, chapter, bookCode, readingMode, searchTab, bibleHits, chapterVerses.length]);

  const canPrevChapter = canStepBibleChapter(books, bookCode, chapter, -1);
  const canNextChapter = canStepBibleChapter(books, bookCode, chapter, 1);
  const canPrevVerse = canStepBibleVerse(books, bookCode, chapter, activeVerse, chapterVerses.length, -1);
  const canNextVerse = canStepBibleVerse(books, bookCode, chapter, activeVerse, chapterVerses.length, 1);

  const handlePrevChapter = useCallback(() => {
    const target = getStepBibleChapterTarget(books, bookCode, chapter, -1);
    if (!target) return;
    pendingLastVerseRef.current = false;
    setBookCode(target.bookCode);
    setChapter(target.chapter);
    setActiveVerse(1);
    setBibleHits(null);
  }, [books, bookCode, chapter]);

  const handleNextChapter = useCallback(() => {
    const target = getStepBibleChapterTarget(books, bookCode, chapter, 1);
    if (!target) return;
    pendingLastVerseRef.current = false;
    setBookCode(target.bookCode);
    setChapter(target.chapter);
    setActiveVerse(1);
    setBibleHits(null);
  }, [books, bookCode, chapter]);

  const handlePrevVerse = useCallback(() => {
    const target = getStepBibleVerseTarget(books, bookCode, chapter, activeVerse, chapterVerses.length, -1);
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
    setBibleHits(null);
  }, [activeVerse, books, bookCode, chapter, chapterVerses.length]);

  const handleNextVerse = useCallback(() => {
    const target = getStepBibleVerseTarget(books, bookCode, chapter, activeVerse, chapterVerses.length, 1);
    if (!target) return;
    pendingLastVerseRef.current = false;
    if (target.needsChapterLoad) {
      setBookCode(target.bookCode);
      setChapter(target.chapter);
      setActiveVerse(1);
    } else if (typeof target.verse === 'number') {
      setActiveVerse(target.verse);
    }
    setBibleHits(null);
  }, [activeVerse, books, bookCode, chapter, chapterVerses.length]);

  const handlePair = async (e: React.FormEvent) => {
    e.preventDefault();
    setPairError(null);
    try {
      const res = await fetch('/api/remote/pair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: codeInput.trim() }),
      });
      if (!res.ok) {
        setPairError('رمز الربط غير صحيح / Invalid pairing code');
        return;
      }
      setPairedCode(codeInput.trim());
    } catch {
      setPairError('تعذر الاتصال بالخادم / Unable to reach server');
    }
  };

  const sendCommand = async (action: string, payload?: unknown) => {
    try {
      await fetch('/api/remote/command', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-pairing-code': pairedCode,
        },
        body: JSON.stringify({ action, payload }),
      });
    } catch {
      // Connection badge indicates temporary offline state
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) {
      setBibleHits(null);
      return;
    }
    try {
      if (searchTab === 'bible') {
        const res = await fetch(
          `/api/bible/search?q=${encodeURIComponent(query)}&translation=${translation}&limit=12`
        );
        const data = res.ok ? await res.json() : {};
        if (data?.parsedRef?.book?.code) {
          pendingLastVerseRef.current = false;
          setBookCode(data.parsedRef.book.code);
          setChapter(data.parsedRef.chapter || 1);
          setActiveVerse(data.parsedRef.verseStart || 1);
          setBibleHits(null);
        } else {
          setBibleHits(Array.isArray(data?.verses) ? data.verses : []);
        }
      } else if (searchTab === 'hymns') {
        const res = await fetch(`/api/hymns?q=${encodeURIComponent(query)}`);
        const data = res.ok ? await res.json() : [];
        setHymnHits(Array.isArray(data) ? data : []);
      }
    } catch {
      setBibleHits([]);
      setHymnHits([]);
    }
  };

  if (!pairedCode || authError) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex items-center justify-center p-5">
        <form
          onSubmit={handlePair}
          className="w-full max-w-sm studio-surface rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <ChurchlyAppIcon size={32} />
              <h1 className="text-base font-bold tracking-tight">Churchly — Remote</h1>
            </div>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              className="studio-btn-secondary p-2 rounded-lg cursor-pointer"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
          <p className="text-xs text-[var(--text-secondary)] text-center leading-relaxed space-y-1">
            <span dir="rtl" className="block">
              أدخل رمز الربط المكون من ٦ أرقام الظاهر على شاشة الكمبيوتر على نفس شبكة الواي فاي.
            </span>
            <span dir="ltr" className="block text-[var(--text-muted)]">
              Enter the 6-digit pairing code shown on the operator computer over local Wi-Fi.
            </span>
          </p>
          <input
            type="text"
            inputMode="numeric"
            maxLength={6}
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value)}
            placeholder="000000"
            aria-label="Pairing Code"
            dir="ltr"
            className="w-full text-center font-mono-tabular text-2xl tracking-[0.25em] bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-xl py-3 text-[var(--accent-ink)] focus:outline-none focus:border-[var(--accent-primary)]"
          />
          {(pairError || authError) && (
            <p className="text-xs text-[var(--semantic-danger)] text-center font-medium">
              {pairError || authError}
            </p>
          )}
          <button
            type="submit"
            className="studio-btn-primary w-full min-h-[44px] font-semibold rounded-xl text-sm cursor-pointer"
          >
            اتصال / Connect
          </button>
          <div className="text-center text-[10px] text-[var(--text-muted)] pt-1 space-y-0.5">
            <p className="font-medium text-[var(--text-secondary)]">Churchly</p>
            <p dir="ltr">© 2026 Jonathan. All Rights Reserved.</p>
          </div>
        </form>
      </div>
    );
  }

  const currentSlide = state?.slides[state.currentSlideIndex];
  const isMediaPlayback = state?.activeItemType === 'video' || state?.activeItemType === 'audio';
  const isBlackOrHidden = Boolean(state?.isBlackScreen || state?.isBlankScreen || !state?.isPresenting);

  return (
    <div dir="rtl" className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-10">
      {/* Compact Header */}
      <header className="sticky top-0 z-20 bg-[var(--bg-surface)]/95 backdrop-blur border-b border-[var(--border-hairline)] px-4 py-2.5 space-y-2">
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm font-bold text-[var(--text-primary)] whitespace-nowrap">Churchly Remote</span>
          <div className="flex items-center gap-2 text-xs">
            {connected ? (
              <span className="inline-flex items-center gap-1 font-medium text-[var(--semantic-success)]">
                <Wifi className="w-3.5 h-3.5" />
                <span>متصل</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 font-medium text-[var(--semantic-warning)]">
                <WifiOff className="w-3.5 h-3.5" />
                <span>جاري الاتصال</span>
              </span>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              className="studio-btn-secondary p-1.5 rounded-lg cursor-pointer"
            >
              {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
        <UnifiedDeviceBar active="remote" lang="ar" />
      </header>

      <main className="max-w-lg mx-auto p-4 space-y-4">
        {/* Current Live Slide Display */}
        <section className="studio-surface rounded-2xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span className="font-semibold text-[var(--accent-ink)] truncate">
              {currentSlide?.title || state?.activeTitle || 'Ready'}
            </span>
            <span className="font-mono-tabular shrink-0">
              {state ? `${state.currentSlideIndex + 1} / ${state.slides.length}` : '—'}
            </span>
          </div>
          <div
            dir={currentSlide?.direction === 'ltr' ? 'ltr' : 'rtl'}
            className="text-sm text-[var(--text-primary)] whitespace-pre-line leading-relaxed min-h-[72px]"
          >
            {currentSlide?.body || '...'}
          </div>
          {state?.preview && state.preview.slides.length > 0 && (
            <button
              type="button"
              onClick={() => sendCommand('preview:go-live')}
              className="w-full min-h-[40px] flex items-center justify-center gap-2 bg-[var(--semantic-success)]/12 border border-[var(--semantic-success)]/40 text-[var(--semantic-success)] rounded-lg text-xs font-semibold cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>إرسال المعاينة للعرض المباشر: {state.preview.activeTitle}</span>
            </button>
          )}
        </section>

        {/* Primary Touch Navigation */}
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => sendCommand('prev')}
            className="studio-btn-secondary min-h-[52px] flex items-center justify-center gap-2 rounded-xl text-sm font-semibold cursor-pointer"
          >
            <ChevronRight className="w-5 h-5" />
            <span>السابق / Prev</span>
          </button>
          <button
            type="button"
            onClick={() => sendCommand('next')}
            className="studio-btn-primary min-h-[52px] flex items-center justify-center gap-2 rounded-xl text-sm font-semibold cursor-pointer"
          >
            <span>التالي / Next</span>
            <ChevronLeft className="w-5 h-5" />
          </button>
        </div>

        {/* Live Video & Audio Remote Playback Control */}
        {isMediaPlayback && state && (
          <section className="studio-surface !border-[var(--accent-primary)]/40 rounded-2xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[var(--accent-ink)]">
                {state.activeItemType === 'audio' ? 'التحكم في الصوت المعروض' : 'التحكم في الفيديو المعروض'}
              </span>
              <span className="font-mono-tabular text-[var(--text-secondary)]">
                {formatDurationClock(state.videoControl.currentTimeSec)} /{' '}
                {formatDurationClock(state.videoControl.durationSec)}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() =>
                  sendCommand('video:control', { playing: !state.videoControl.playing })
                }
                className="studio-btn-primary min-h-[44px] flex items-center justify-center gap-1.5 font-semibold rounded-lg text-xs cursor-pointer"
              >
                {state.videoControl.playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                <span>{state.videoControl.playing ? 'إيقاف مؤقت' : 'تشغيل'}</span>
              </button>
              <button
                type="button"
                onClick={() => sendCommand('video:control', { stop: true })}
                className="studio-btn-secondary min-h-[44px] flex items-center justify-center gap-1 rounded-lg text-xs font-medium cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
                <span>إيقاف</span>
              </button>
              <button
                type="button"
                onClick={() => sendCommand('video:control', { replay: true })}
                className="studio-btn-secondary min-h-[44px] flex items-center justify-center gap-1 rounded-lg text-xs font-medium cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>إعادة</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  sendCommand('video:control', {
                    seekDeltaSec: -10,
                  })
                }
                className="studio-btn-secondary min-h-[44px] flex items-center justify-center gap-1 rounded-lg text-xs font-mono-tabular cursor-pointer"
              >
                <span>-10s</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  sendCommand('video:control', {
                    seekDeltaSec: 10,
                  })
                }
                className="studio-btn-secondary min-h-[44px] flex items-center justify-center gap-1 rounded-lg text-xs font-mono-tabular cursor-pointer"
              >
                <span>+10s</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  sendCommand('video:control', { muted: !state.videoControl.muted })
                }
                className={`min-h-[44px] flex items-center justify-center gap-1.5 border rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                  state.videoControl.muted
                    ? 'bg-[var(--semantic-danger)]/15 border-[var(--semantic-danger)] text-[var(--semantic-danger)]'
                    : 'studio-btn-secondary'
                }`}
              >
                {state.videoControl.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                <span>{state.videoControl.muted ? 'مكتوم' : 'صوت'}</span>
              </button>
            </div>
            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-[var(--text-secondary)]">السرعة</span>
              <select
                value={state.videoControl.playbackRate ?? 1}
                onChange={(e) =>
                  sendCommand('video:control', { playbackRate: Number(e.target.value) })
                }
                className="studio-well min-h-[36px] px-2.5 rounded-lg text-xs font-mono-tabular cursor-pointer"
                aria-label="Playback speed"
              >
                {[0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((r) => (
                  <option key={r} value={r}>
                    {r}x
                  </option>
                ))}
              </select>
            </div>
          </section>
        )}

        {/* Screen, Blank/Black, Start/Stop, Restore, Freeze, Mic & Emergency Controls */}
        <div className="grid grid-cols-2 gap-2.5">
          {isBlackOrHidden ? (
            <button
              type="button"
              data-testid="remote-restore-btn"
              onClick={() => sendCommand('restore')}
              className="min-h-[44px] flex items-center justify-center gap-1.5 bg-[var(--semantic-success)]/15 border border-[var(--semantic-success)] text-[var(--semantic-success)] rounded-xl text-xs font-semibold cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>استعادة / Start</span>
            </button>
          ) : (
            <button
              type="button"
              data-testid="remote-stop-btn"
              onClick={() => sendCommand('stop')}
              className="studio-btn-secondary min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl text-xs font-medium cursor-pointer"
            >
              <EyeOff className="w-4 h-4" />
              <span>إيقاف العرض / Stop</span>
            </button>
          )}
          <button
            type="button"
            data-testid="remote-blank-btn"
            onClick={() => sendCommand('blank')}
            className={`min-h-[44px] flex items-center justify-center gap-1.5 border rounded-xl text-xs font-medium cursor-pointer transition-colors ${
              state?.isBlankScreen
                ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--accent-ink)] font-semibold'
                : 'studio-btn-secondary'
            }`}
          >
            <Eye className="w-4 h-4" />
            <span>شاشة فارغة / Blank</span>
          </button>
          <button
            type="button"
            data-testid="remote-black-btn"
            onClick={() => sendCommand('black')}
            className={`min-h-[44px] flex items-center justify-center gap-1.5 border rounded-xl text-xs font-medium cursor-pointer transition-colors ${
              state?.isBlackScreen
                ? 'bg-[var(--semantic-warning)]/15 border-[var(--semantic-warning)] text-[var(--semantic-warning)] font-semibold'
                : 'studio-btn-secondary'
            }`}
          >
            <Square className="w-4 h-4" />
            <span>شاشة سوداء / Black</span>
          </button>
          <button
            type="button"
            onClick={() => sendCommand('controls', { isFrozen: !state?.isFrozen })}
            className={`min-h-[44px] flex items-center justify-center gap-1.5 border rounded-xl text-xs font-medium cursor-pointer transition-colors ${
              state?.isFrozen
                ? 'bg-[color-mix(in_srgb,var(--accent-secondary)_16%,transparent)] border-[var(--accent-secondary)] text-[var(--accent-secondary)] font-semibold'
                : 'studio-btn-secondary'
            }`}
          >
            <Snowflake className="w-4 h-4" />
            <span>{state?.isFrozen ? 'إلغاء التجميد' : 'تجميد الشاشة'}</span>
          </button>
          <button
            type="button"
            onClick={() => sendCommand('controls', { isMicListening: !state?.isMicListening })}
            className={`min-h-[44px] flex items-center justify-center gap-1.5 border rounded-xl text-xs font-medium cursor-pointer transition-colors ${
              state?.isMicListening
                ? 'bg-[var(--semantic-success)]/15 border-[var(--semantic-success)] text-[var(--semantic-success)] font-semibold'
                : 'studio-btn-secondary'
            }`}
          >
            {state?.isMicListening ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
            <span>{state?.isMicListening ? 'كتم الميكروفون' : 'تفعيل الميكروفون'}</span>
          </button>
          <button
            type="button"
            onClick={() => sendCommand('controls', { emergencyStop: true })}
            className="col-span-2 min-h-[44px] flex items-center justify-center gap-1.5 bg-[var(--semantic-danger)]/15 border border-[var(--semantic-danger)]/50 text-[var(--semantic-danger)] rounded-xl text-xs font-semibold cursor-pointer hover:bg-[var(--semantic-danger)]/22 transition-colors"
          >
            <OctagonAlert className="w-4 h-4" />
            <span>إيقاف طارئ للعرض / Emergency Stop</span>
          </button>
        </div>

        {/* Interactive Slide Selector (Jump to Slide) */}
        {state && state.slides.length > 0 && (
          <section className="studio-surface rounded-2xl p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[var(--accent-ink)]">اختيار شريحة / Slide Selector</span>
              <span className="font-mono-tabular text-[var(--text-secondary)]">{state.slides.length}</span>
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {state.slides.map((sl, idx) => (
                <button
                  key={`${sl.id}-${idx}`}
                  type="button"
                  data-testid={`remote-goto-${idx}`}
                  onClick={() => sendCommand('goto', idx)}
                  className={`min-w-[110px] max-w-[140px] p-2 rounded-lg border text-start shrink-0 transition-colors cursor-pointer ${
                    idx === state.currentSlideIndex
                      ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--text-primary)]'
                      : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                  }`}
                >
                  <div className="text-[10px] font-mono-tabular font-semibold text-[var(--accent-ink)]">
                    #{idx + 1}
                  </div>
                  <div className="text-[11px] font-medium truncate mt-0.5">{sl.label || sl.title}</div>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Remote Bible, Hymns & Service Playlist */}
        <section className="studio-surface rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <AnimatedTabBar
              layoutId="churchly-remote-search-tabs"
              activeId={searchTab}
              onChange={setSearchTab}
              className="flex-1"
              tabs={[
                { id: 'bible', label: 'الكتاب المقدس' },
                { id: 'hymns', label: 'الترانيم' },
                { id: 'playlist', label: 'البرنامج', icon: ListMusic },
              ]}
            />
            {searchTab === 'bible' && (
              <button
                type="button"
                onClick={() => setTranslation((t) => (t === 'SVD' ? 'WEB' : 'SVD'))}
                className="studio-btn-secondary px-3 py-2 text-xs font-mono-tabular font-semibold rounded-lg cursor-pointer"
              >
                {translation}
              </button>
            )}
          </div>

          {searchTab === 'playlist' ? (
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {(state?.servicePlaylist || []).length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] text-center py-6">
                  لا توجد فقرات في برنامج الاجتماع حالياً.
                </p>
              ) : (
                state?.servicePlaylist.map((cue, idx) => (
                  <button
                    key={cue.id}
                    type="button"
                    onClick={() => sendCommand('playlist:activate', { cueId: cue.id })}
                    className="studio-well w-full text-start p-3 rounded-xl hover:border-[var(--accent-primary)] flex items-center justify-between gap-2 cursor-pointer transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                        {idx + 1}. {cue.title}
                      </div>
                      {cue.subtitle && (
                        <div className="text-[11px] text-[var(--text-secondary)] truncate mt-0.5">
                          {cue.subtitle}
                        </div>
                      )}
                    </div>
                    <span className="text-[11px] font-semibold text-[var(--accent-ink)] shrink-0">عرض</span>
                  </button>
                ))
              )}
            </div>
          ) : (
            <>
              <form onSubmit={handleSearch} className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-[var(--text-muted)] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={searchTab === 'bible' ? 'يوحنا 3:16 أو كلمة...' : 'اسم الترنيمة...'}
                    aria-label="Mobile Remote Search"
                    className="w-full min-h-[44px] bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-xl ps-9 pe-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
                  />
                </div>
                <button
                  type="submit"
                  className="studio-btn-secondary min-h-[44px] px-4 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  بحث
                </button>
              </form>

              <div className="space-y-3">
                {searchTab === 'bible' && books.length > 0 && (
                  <BibleReferenceNavigator
                    lang="ar"
                    translation={translation}
                    books={books}
                    bookCode={bookCode}
                    chapter={chapter}
                    verse={activeVerse}
                    verseCount={chapterVerses.length}
                    onChangeBook={(bk) => {
                      pendingLastVerseRef.current = false;
                      setBookCode(bk);
                      setChapter(1);
                      setActiveVerse(1);
                      setBibleHits(null);
                    }}
                    onChangeChapter={(ch) => {
                      pendingLastVerseRef.current = false;
                      setChapter(ch);
                      setActiveVerse(1);
                      setBibleHits(null);
                    }}
                    onChangeVerse={(vs) => {
                      pendingLastVerseRef.current = false;
                      setActiveVerse(vs);
                      setBibleHits(null);
                    }}
                    readingMode={readingMode}
                    onChangeReadingMode={(m) => {
                      setReadingMode(m);
                      setBibleHits(null);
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
                    testIdPrefix="remote-nav"
                  />
                )}

                {searchTab === 'bible' ? (
                  bibleHits !== null ? (
                    <div className="space-y-2 max-h-72 overflow-y-auto">
                      <button
                        type="button"
                        onClick={() => {
                          setBibleHits(null);
                          setQuery('');
                        }}
                        className="text-xs font-semibold text-[var(--accent-ink)] underline cursor-pointer"
                      >
                        العودة إلى القارئ
                      </button>
                      {bibleHits.map((v) => (
                        <button
                          key={`${v.book_code}-${v.chapter}-${v.verse}`}
                          type="button"
                          onClick={() => {
                            setBookCode(v.book_code);
                            setChapter(v.chapter);
                            setActiveVerse(v.verse);
                            setBibleHits(null);
                            void sendCommand('present-bible', {
                              translation: v.translation_code,
                              bookCode: v.book_code,
                              chapter: v.chapter,
                              verseStart: v.verse,
                              verseEnd: v.verse,
                            });
                          }}
                          className="studio-well w-full text-start p-3 rounded-xl hover:border-[var(--accent-primary)] cursor-pointer transition-colors"
                        >
                          <div className="text-xs font-semibold text-[var(--accent-ink)]">
                            {v.translation_code === 'SVD' ? v.book_name_ar : v.book_name_en} {v.chapter}:{v.verse}
                          </div>
                          <div className="text-xs text-[var(--text-secondary)] line-clamp-2 mt-0.5">{v.text}</div>
                        </button>
                      ))}
                    </div>
                  ) : readingMode === 'single' ? (
                    (() => {
                      const focusedVerse =
                        chapterVerses.find((v) => v.verse === activeVerse) || chapterVerses[0];
                      if (!focusedVerse) return null;
                      return (
                        <div
                          data-testid="remote-single-verse-card"
                          className="studio-well rounded-xl p-3.5 space-y-3 border border-[var(--accent-primary)]/40"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[var(--accent-ink)] tabular-nums">
                              {focusedVerse.translation_code === 'SVD'
                                ? focusedVerse.book_name_ar
                                : focusedVerse.book_name_en}{' '}
                              {focusedVerse.chapter}:{focusedVerse.verse}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                sendCommand('present-bible', {
                                  translation: focusedVerse.translation_code,
                                  bookCode: focusedVerse.book_code,
                                  chapter: focusedVerse.chapter,
                                  verseStart: focusedVerse.verse,
                                  verseEnd: focusedVerse.verse,
                                })
                              }
                              className="studio-btn-primary inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                            >
                              <MonitorPlay className="w-3.5 h-3.5" />
                              <span>عرض</span>
                            </button>
                          </div>
                          <p
                            dir={translation === 'SVD' ? 'rtl' : 'ltr'}
                            className="text-sm leading-relaxed text-[var(--text-primary)]"
                          >
                            {focusedVerse.text}
                          </p>
                        </div>
                      );
                    })()
                  ) : (
                    <div className="space-y-2 max-h-72 overflow-y-auto">
                      {chapterVerses.map((v) => {
                        const selected = v.verse === activeVerse;
                        return (
                          <button
                            key={`${v.book_code}-${v.chapter}-${v.verse}`}
                            ref={(el) => {
                              remoteVerseRefs.current[v.verse] = el;
                            }}
                            type="button"
                            onClick={() => {
                              setActiveVerse(v.verse);
                              void sendCommand('present-bible', {
                                translation: v.translation_code,
                                bookCode: v.book_code,
                                chapter: v.chapter,
                                verseStart: v.verse,
                                verseEnd: v.verse,
                              });
                            }}
                            className={`w-full text-start p-3 rounded-xl border transition-colors cursor-pointer ${
                              selected
                                ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)]'
                                : 'studio-well hover:border-[var(--accent-primary)]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-[var(--accent-ink)] tabular-nums">
                                {v.translation_code === 'SVD' ? v.book_name_ar : v.book_name_en} {v.chapter}:{v.verse}
                              </span>
                              <span className="text-[11px] font-semibold text-[var(--accent-ink)]">عرض</span>
                            </div>
                            <div className="text-xs text-[var(--text-secondary)] line-clamp-2 mt-0.5">{v.text}</div>
                          </button>
                        );
                      })}
                    </div>
                  )
                ) : (
                  <div className="space-y-2 max-h-72 overflow-y-auto">
                    {hymnHits.map((h) => (
                      <button
                        key={h.id}
                        type="button"
                        onClick={() => sendCommand('present-hymn', { hymnId: h.id, slideIndex: 0 })}
                        className="studio-well w-full text-start p-3 rounded-xl hover:border-[var(--accent-primary)] cursor-pointer transition-colors"
                      >
                        <div className="text-sm font-medium text-[var(--text-primary)]">{h.title}</div>
                        <div className="text-xs text-[var(--text-muted)]">
                          {h.language.toUpperCase()} · {h.slides?.length || 0} شرائح
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </main>
      <footer className="mt-8 text-center text-[11px] text-[var(--text-muted)] space-y-0.5">
        <p className="font-medium text-[var(--text-secondary)]">Churchly</p>
        <p dir="ltr">Created and developed by Jonathan.</p>
        <p dir="ltr">© 2026 Jonathan. All Rights Reserved.</p>
      </footer>
    </div>
  );
};
