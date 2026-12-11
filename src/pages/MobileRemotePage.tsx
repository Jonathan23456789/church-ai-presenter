import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  ListMusic,
  Mic,
  MicOff,
  OctagonAlert,
  Pause,
  Play,
  RotateCcw,
  Search,
  Send,
  Snowflake,
  Square,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { usePresentationSync } from '../hooks/usePresentationSync';
import { formatDurationClock } from '../shared/mediaUtils';
import type { BibleVerse, Hymn } from '../shared/types';

export const MobileRemotePage: React.FC = () => {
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

  const [searchTab, setSearchTab] = useState<'bible' | 'hymns' | 'playlist'>('bible');
  const [translation, setTranslation] = useState<'SVD' | 'WEB'>('SVD');
  const [query, setQuery] = useState('');
  const [bibleHits, setBibleHits] = useState<BibleVerse[]>([]);
  const [hymnHits, setHymnHits] = useState<Hymn[]>([]);

  useEffect(() => {
    if (pairedCode && connected) {
      localStorage.setItem('church_remote_code', pairedCode);
    }
  }, [pairedCode, connected]);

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
    if (!query.trim()) return;
    try {
      if (searchTab === 'bible') {
        const res = await fetch(
          `/api/bible/search?q=${encodeURIComponent(query)}&translation=${translation}&limit=12`
        );
        const data = res.ok ? await res.json() : {};
        setBibleHits(Array.isArray(data?.verses) ? data.verses : []);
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
      <div className="min-h-screen bg-[#101A38] text-slate-100 flex items-center justify-center p-5">
        <form
          onSubmit={handlePair}
          className="w-full max-w-sm bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-6 space-y-4"
        >
          <h1 className="text-lg font-bold text-center">Churchly — Remote</h1>
          <p className="text-xs text-slate-400 text-center leading-relaxed">
            أدخل رمز الربط المكون من ٦ أرقام الظاهر على شاشة الكمبيوتر على نفس شبكة الواي فاي.
            <br />
            Enter the 6-digit pairing code shown on the operator computer over local Wi-Fi.
          </p>
          <input
            type="text"
            inputMode="numeric"
            maxLength={6}
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value)}
            placeholder="000000"
            aria-label="Pairing Code"
            className="w-full text-center font-mono-tabular text-2xl tracking-[0.25em] bg-[#101A38] border border-white/15 rounded-lg py-3 text-[#D6B56D]"
          />
          {(pairError || authError) && (
            <p className="text-xs text-red-400 text-center">{pairError || authError}</p>
          )}
          <button
            type="submit"
            className="w-full min-h-[44px] bg-[#D6B56D] text-slate-950 font-semibold rounded-lg text-sm"
          >
            اتصال / Connect
          </button>
          <div className="text-center text-[10px] text-slate-500 pt-1 space-y-0.5">
            <p className="font-medium text-slate-400">Churchly</p>
            <p>© 2026 Jonathan. All Rights Reserved.</p>
          </div>
        </form>
      </div>
    );
  }

  const currentSlide = state?.slides[state.currentSlideIndex];
  const isMediaPlayback = state?.activeItemType === 'video' || state?.activeItemType === 'audio';
  const isBlackOrHidden = Boolean(state?.isBlackScreen || state?.isBlankScreen || !state?.isPresenting);

  return (
    <div dir="rtl" className="min-h-screen bg-[#101A38] text-slate-100 pb-10">
      {/* Compact Header */}
      <header className="sticky top-0 z-20 bg-[#141F3D]/95 backdrop-blur border-b border-[rgba(214,181,109,0.18)] px-4 py-3 flex items-center justify-between">
        <span className="text-sm font-bold text-slate-100">Churchly Remote</span>
        <div className="flex items-center gap-2 text-xs">
          {connected ? (
            <span className="inline-flex items-center gap-1 text-emerald-400">
              <Wifi className="w-3.5 h-3.5" />
              <span>متصل</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-amber-400">
              <WifiOff className="w-3.5 h-3.5" />
              <span>جاري الاتصال</span>
            </span>
          )}
        </div>
      </header>

      <main className="max-w-lg mx-auto p-4 space-y-4">
        {/* Current Live Slide Display */}
        <section className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-medium text-[#D6B56D] truncate">
              {currentSlide?.title || state?.activeTitle || 'Ready'}
            </span>
            <span className="font-mono-tabular shrink-0">
              {state ? `${state.currentSlideIndex + 1} / ${state.slides.length}` : '—'}
            </span>
          </div>
          <div
            dir={currentSlide?.direction === 'ltr' ? 'ltr' : 'rtl'}
            className="text-sm text-slate-100 whitespace-pre-line leading-relaxed min-h-[72px]"
          >
            {currentSlide?.body || '...'}
          </div>
          {state?.preview && state.preview.slides.length > 0 && (
            <button
              type="button"
              onClick={() => sendCommand('preview:go-live')}
              className="w-full min-h-[40px] flex items-center justify-center gap-2 bg-emerald-600/20 border border-emerald-500/40 text-emerald-200 rounded-lg text-xs font-semibold"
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
            className="min-h-[52px] flex items-center justify-center gap-2 bg-[#1C2B50] active:bg-slate-700 border border-[rgba(214,181,109,0.18)] rounded-xl text-sm font-semibold"
          >
            <ChevronRight className="w-5 h-5" />
            <span>السابق / Prev</span>
          </button>
          <button
            type="button"
            onClick={() => sendCommand('next')}
            className="min-h-[52px] flex items-center justify-center gap-2 bg-[#D6B56D] active:bg-amber-400 text-slate-950 rounded-xl text-sm font-semibold"
          >
            <span>التالي / Next</span>
            <ChevronLeft className="w-5 h-5" />
          </button>
        </div>

        {/* Live Video & Audio Remote Playback Control */}
        {isMediaPlayback && state && (
          <section className="bg-[#141F3D] border border-[#D6B56D]/30 rounded-xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#D6B56D]">
                {state.activeItemType === 'audio' ? 'التحكم في الصوت المعروض' : 'التحكم في الفيديو المعروض'}
              </span>
              <span className="font-mono-tabular text-slate-400">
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
                className="min-h-[44px] flex items-center justify-center gap-1.5 bg-[#D6B56D] text-slate-950 font-semibold rounded-lg text-xs"
              >
                {state.videoControl.playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                <span>{state.videoControl.playing ? 'إيقاف مؤقت' : 'تشغيل'}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  sendCommand('video:control', {
                    seekToSec: Math.max(0, state.videoControl.currentTimeSec - 10),
                  })
                }
                className="min-h-[44px] flex items-center justify-center gap-1 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg text-xs text-slate-200"
              >
                <span>-10s</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  sendCommand('video:control', { muted: !state.videoControl.muted })
                }
                className={`min-h-[44px] flex items-center justify-center gap-1.5 border rounded-lg text-xs ${
                  state.videoControl.muted
                    ? 'bg-red-500/20 border-red-400 text-red-200'
                    : 'bg-[#101A38] border-[rgba(214,181,109,0.18)] text-slate-200'
                }`}
              >
                {state.videoControl.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                <span>{state.videoControl.muted ? 'مكتوم' : 'صوت'}</span>
              </button>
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
              className="min-h-[44px] flex items-center justify-center gap-1.5 bg-emerald-600/20 border border-emerald-400 text-emerald-200 rounded-lg text-xs font-semibold"
            >
              <RotateCcw className="w-4 h-4" />
              <span>استعادة / Start</span>
            </button>
          ) : (
            <button
              type="button"
              data-testid="remote-stop-btn"
              onClick={() => sendCommand('stop')}
              className="min-h-[44px] flex items-center justify-center gap-1.5 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-lg text-xs font-medium"
            >
              <EyeOff className="w-4 h-4" />
              <span>إيقاف العرض / Stop</span>
            </button>
          )}
          <button
            type="button"
            data-testid="remote-blank-btn"
            onClick={() => sendCommand('blank')}
            className={`min-h-[44px] flex items-center justify-center gap-1.5 border rounded-lg text-xs font-medium ${
              state?.isBlankScreen
                ? 'bg-[#D6B56D]/20 border-[#D6B56D] text-[#D6B56D]'
                : 'bg-[#141F3D] border-[rgba(214,181,109,0.18)]'
            }`}
          >
            <Eye className="w-4 h-4" />
            <span>شاشة فارغة / Blank</span>
          </button>
          <button
            type="button"
            data-testid="remote-black-btn"
            onClick={() => sendCommand('black')}
            className={`min-h-[44px] flex items-center justify-center gap-1.5 border rounded-lg text-xs font-medium ${
              state?.isBlackScreen
                ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                : 'bg-[#141F3D] border-[rgba(214,181,109,0.18)]'
            }`}
          >
            <Square className="w-4 h-4" />
            <span>شاشة سوداء / Black</span>
          </button>
          <button
            type="button"
            onClick={() => sendCommand('controls', { isFrozen: !state?.isFrozen })}
            className={`min-h-[44px] flex items-center justify-center gap-1.5 border rounded-lg text-xs font-medium ${
              state?.isFrozen
                ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                : 'bg-[#141F3D] border-[rgba(214,181,109,0.18)]'
            }`}
          >
            <Snowflake className="w-4 h-4" />
            <span>{state?.isFrozen ? 'إلغاء التجميد' : 'تجميد الشاشة'}</span>
          </button>
          <button
            type="button"
            onClick={() => sendCommand('controls', { isMicListening: !state?.isMicListening })}
            className={`min-h-[44px] flex items-center justify-center gap-1.5 border rounded-lg text-xs font-medium ${
              state?.isMicListening
                ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                : 'bg-[#141F3D] border-[rgba(214,181,109,0.18)]'
            }`}
          >
            {state?.isMicListening ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
            <span>{state?.isMicListening ? 'كتم الميكروفون' : 'تفعيل الميكروفون'}</span>
          </button>
          <button
            type="button"
            onClick={() => sendCommand('controls', { emergencyStop: true })}
            className="col-span-2 min-h-[44px] flex items-center justify-center gap-1.5 bg-red-600/20 border border-red-500/50 text-red-200 rounded-lg text-xs font-semibold"
          >
            <OctagonAlert className="w-4 h-4" />
            <span>إيقاف طارئ للعرض / Emergency Stop</span>
          </button>
        </div>

        {/* Interactive Slide Selector (Jump to Slide) */}
        {state && state.slides.length > 0 && (
          <section className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#D6B56D]">اختيار شريحة / Slide Selector</span>
              <span className="font-mono-tabular text-slate-400">{state.slides.length}</span>
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {state.slides.map((sl, idx) => (
                <button
                  key={`${sl.id}-${idx}`}
                  type="button"
                  data-testid={`remote-goto-${idx}`}
                  onClick={() => sendCommand('goto', idx)}
                  className={`min-w-[110px] max-w-[140px] p-2 rounded-lg border text-start shrink-0 transition-colors ${
                    idx === state.currentSlideIndex
                      ? 'bg-[#D6B56D]/20 border-[#D6B56D] text-[#F8F7F2]'
                      : 'bg-[#101A38] border-[rgba(214,181,109,0.18)] text-[#AAB4C9]'
                  }`}
                >
                  <div className="text-[10px] font-mono-tabular text-[#D6B56D]">#{idx + 1}</div>
                  <div className="text-[11px] font-medium truncate mt-0.5">{sl.label || sl.title}</div>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Remote Bible, Hymns & Service Playlist */}
        <section className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex gap-1 p-1 bg-[#101A38] rounded-lg border border-[rgba(214,181,109,0.18)] flex-1">
              <button
                type="button"
                onClick={() => setSearchTab('bible')}
                className={`flex-1 py-2 text-xs font-medium rounded-md ${
                  searchTab === 'bible' ? 'bg-[#D6B56D] text-slate-950' : 'text-slate-300'
                }`}
              >
                الكتاب المقدس
              </button>
              <button
                type="button"
                onClick={() => setSearchTab('hymns')}
                className={`flex-1 py-2 text-xs font-medium rounded-md ${
                  searchTab === 'hymns' ? 'bg-[#D6B56D] text-slate-950' : 'text-slate-300'
                }`}
              >
                الترانيم
              </button>
              <button
                type="button"
                onClick={() => setSearchTab('playlist')}
                className={`flex-1 py-2 text-xs font-medium rounded-md inline-flex items-center justify-center gap-1 ${
                  searchTab === 'playlist' ? 'bg-[#D6B56D] text-slate-950' : 'text-slate-300'
                }`}
              >
                <ListMusic className="w-3.5 h-3.5" />
                <span>البرنامج</span>
              </button>
            </div>
            {searchTab === 'bible' && (
              <button
                type="button"
                onClick={() => setTranslation((t) => (t === 'SVD' ? 'WEB' : 'SVD'))}
                className="px-3 py-2 text-xs font-mono-tabular bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg"
              >
                {translation}
              </button>
            )}
          </div>

          {searchTab === 'playlist' ? (
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {(state?.servicePlaylist || []).length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-6">
                  لا توجد فقرات في برنامج الاجتماع حالياً.
                </p>
              ) : (
                state?.servicePlaylist.map((cue, idx) => (
                  <button
                    key={cue.id}
                    type="button"
                    onClick={() => sendCommand('playlist:activate', { cueId: cue.id })}
                    className="w-full text-start p-3 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg hover:border-[#D6B56D] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-100 truncate">
                        {idx + 1}. {cue.title}
                      </div>
                      {cue.subtitle && (
                        <div className="text-[11px] text-slate-400 truncate mt-0.5">{cue.subtitle}</div>
                      )}
                    </div>
                    <span className="text-[11px] font-semibold text-[#D6B56D] shrink-0">عرض</span>
                  </button>
                ))
              )}
            </div>
          ) : (
            <>
              <form onSubmit={handleSearch} className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={searchTab === 'bible' ? 'يوحنا 3:16 أو كلمة...' : 'اسم الترنيمة...'}
                    aria-label="Mobile Remote Search"
                    className="w-full min-h-[44px] bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg ps-9 pe-3 text-sm text-slate-100"
                  />
                </div>
                <button
                  type="submit"
                  className="min-h-[44px] px-4 bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] rounded-lg text-xs font-medium"
                >
                  بحث
                </button>
              </form>

              <div className="space-y-2 max-h-72 overflow-y-auto">
                {searchTab === 'bible'
                  ? bibleHits.map((v) => (
                      <button
                        key={`${v.book_code}-${v.chapter}-${v.verse}`}
                        type="button"
                        onClick={() =>
                          sendCommand('present-bible', {
                            translation: v.translation_code,
                            bookCode: v.book_code,
                            chapter: v.chapter,
                            verseStart: v.verse,
                            verseEnd: v.verse,
                          })
                        }
                        className="w-full text-start p-3 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg hover:border-[#D6B56D]"
                      >
                        <div className="text-xs font-semibold text-[#D6B56D]">
                          {v.translation_code === 'SVD' ? v.book_name_ar : v.book_name_en} {v.chapter}:{v.verse}
                        </div>
                        <div className="text-xs text-slate-300 line-clamp-2 mt-0.5">{v.text}</div>
                      </button>
                    ))
                  : hymnHits.map((h) => (
                      <button
                        key={h.id}
                        type="button"
                        onClick={() => sendCommand('present-hymn', { hymnId: h.id, slideIndex: 0 })}
                        className="w-full text-start p-3 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg hover:border-[#D6B56D]"
                      >
                        <div className="text-sm font-medium text-slate-100">{h.title}</div>
                        <div className="text-xs text-slate-400">
                          {h.language.toUpperCase()} · {h.slides?.length || 0} شرائح
                        </div>
                      </button>
                    ))}
              </div>
            </>
          )}
        </section>
      </main>
      <footer className="mt-8 text-center text-[11px] text-slate-500 space-y-0.5">
        <p className="font-medium text-slate-400">Churchly</p>
        <p>Created and developed by Jonathan.</p>
        <p className="text-[#D6B56D]">© 2026 Jonathan. All Rights Reserved.</p>
      </footer>
    </div>
  );
};
