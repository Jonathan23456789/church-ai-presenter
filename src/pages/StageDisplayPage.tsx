import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Clock,
  EyeOff,
  FileText,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Save,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { SlideCanvas } from '../components/SlideCanvas';
import { usePresentationSync } from '../hooks/usePresentationSync';
import {
  computeLiveTimerDisplaySec,
  formatMinutesSeconds,
  getSectionTypeMeta,
} from '../shared/servicePlannerUtils';
import type { StageTimerState, UILanguage } from '../shared/types';

const DEFAULT_TIMER: StageTimerState = {
  running: false,
  mode: 'countdown',
  durationSec: 1800,
  elapsedSec: 0,
  startedAtMs: null,
  updatedAt: new Date().toISOString(),
};

export const StageDisplayPage: React.FC = () => {
  const { state, connected, sendWs, refresh } = usePresentationSync('stage');
  const [lang, setLang] = useState<UILanguage>('ar');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [notesDraft, setNotesDraft] = useState('');
  const [notesDirty, setNotesDirty] = useState(false);
  const [savingNotes, setSavingNotes] = useState(false);

  useEffect(() => {
    fetch('/api/settings')
      .then((r) => r.json())
      .then((s: Record<string, string>) => {
        if (s.ui_language === 'en' || s.ui_language === 'ar') {
          setLang(s.ui_language);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  useEffect(() => {
    if (!notesDirty && state?.stageDisplay) {
      setNotesDraft(state.stageDisplay.operatorNotes || '');
    }
  }, [state?.stageDisplay?.operatorNotes, notesDirty]);

  const timer = state?.stageDisplay?.timer || DEFAULT_TIMER;
  const timerMetrics = useMemo(() => computeLiveTimerDisplaySec(timer, nowMs), [timer, nowMs]);

  const currentSlide = state?.slides[state.currentSlideIndex];
  const nextSlide = state ? state.slides[state.currentSlideIndex + 1] : undefined;
  const sections = state?.stageDisplay?.sectionsSummary || [];
  const currentSectionIndex = state?.stageDisplay?.currentSectionIndex ?? 0;
  const currentSection = sections[currentSectionIndex];
  const upcomingSection = sections[currentSectionIndex + 1];

  const isAr = lang === 'ar';

  const sendTimerAction = async (
    action: 'start' | 'pause' | 'reset' | 'set_duration' | 'set_mode',
    extra?: { durationSec?: number; mode?: 'countdown' | 'countup' }
  ) => {
    sendWs('stage:timer', { action, ...extra });
    await fetch('/api/stage/timer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...extra }),
    });
    refresh();
  };

  const handleSaveNotes = async () => {
    setSavingNotes(true);
    try {
      await fetch('/api/stage/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operatorNotes: notesDraft }),
      });
      setNotesDirty(false);
      refresh();
    } finally {
      setSavingNotes(false);
    }
  };

  const handleSelectSection = async (idx: number) => {
    await fetch('/api/stage/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentSectionIndex: idx }),
    });
    refresh();
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      document.documentElement.requestFullscreen().catch(() => {});
    }
  };

  const clockStr = new Date(nowMs).toLocaleTimeString(isAr ? 'ar-EG' : 'en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  return (
    <div className="min-h-screen bg-[#101A38] text-[#F8F7F2] flex flex-col">
      {/* Stage Display Top Bar */}
      <header className="px-4 sm:px-6 py-3 border-b border-[rgba(214,181,109,0.18)] bg-[#141F3D] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <a
            href="/"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-xs text-[#F8F7F2] hover:border-[#D6B56D]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{isAr ? 'وحدة التحكم' : 'Console'}</span>
          </a>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-[#D6B56D]/20 text-[#D6B56D] border border-[#D6B56D]/40">
                {isAr ? 'شاشة المنصة' : 'STAGE DISPLAY'}
              </span>
              <span
                className={`text-[11px] font-medium px-2 py-0.5 rounded ${
                  connected ? 'bg-[#38B982]/20 text-[#38B982]' : 'bg-[#E36B70]/20 text-[#E36B70]'
                }`}
              >
                {connected ? (isAr ? 'متصل' : 'Synced') : isAr ? 'إعادة الاتصال...' : 'Reconnecting'}
              </span>
            </div>
            <h1 className="text-sm sm:text-base font-bold text-[#F8F7F2] truncate mt-0.5">
              {state?.stageDisplay?.activeServiceTitle || state?.activeTitle || (isAr ? 'تشيرشلي — وضع المنصة' : 'Churchly Stage View')}
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <div className="px-3 py-1.5 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] font-mono-tabular text-sm sm:text-base font-bold text-[#D6B56D] flex items-center gap-2">
            <Clock className="w-4 h-4" />
            <span>{clockStr}</span>
          </div>
          <button
            type="button"
            onClick={() => setLang((l) => (l === 'ar' ? 'en' : 'ar'))}
            className="px-2.5 py-1.5 rounded-lg bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-xs text-[#AAB4C9] hover:text-[#F8F7F2]"
          >
            {isAr ? 'EN' : 'AR'}
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D6B56D] text-slate-950 font-semibold text-xs hover:bg-[#B8954E]"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span>{isFullscreen ? (isAr ? 'إنهاء ملء الشاشة' : 'Exit Full') : isAr ? 'ملء الشاشة' : 'Fullscreen'}</span>
          </button>
        </div>
      </header>

      {/* Main Stage Layout */}
      <main className="flex-1 p-4 sm:p-6 grid grid-cols-1 xl:grid-cols-12 gap-5 max-w-[1600px] w-full mx-auto">
        {/* Left: Current Slide + Next Slide */}
        <section className="xl:col-span-7 flex flex-col gap-4 min-w-0">
          {/* Current Live Output Card */}
          <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={`px-2.5 py-1 rounded text-xs font-bold ${
                    state?.isBlackScreen || state?.isBlankScreen
                      ? 'bg-[#E36B70]/20 text-[#E36B70] border border-[#E36B70]/40'
                      : state?.isPresenting
                      ? 'bg-[#38B982]/20 text-[#38B982] border border-[#38B982]/40'
                      : 'bg-[#1C2B50] text-[#AAB4C9]'
                  }`}
                >
                  {state?.isBlackScreen
                    ? isAr
                      ? 'شاشة سوداء'
                      : 'BLACK SCREEN'
                    : state?.isBlankScreen
                    ? isAr
                      ? 'شاشة فارغة'
                      : 'BLANK SCREEN'
                    : state?.isPresenting
                    ? isAr
                      ? 'معروض الآن للجمهور'
                      : 'LIVE ON SCREEN'
                    : isAr
                    ? 'وضع الاستعداد'
                    : 'STANDBY'}
                </span>
                {state && state.slides.length > 0 && (
                  <span className="text-xs font-mono-tabular text-[#AAB4C9]">
                    {state.currentSlideIndex + 1} / {state.slides.length}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="stage-prev-slide"
                  onClick={() => sendWs('slide:prev')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-xs text-[#F8F7F2] hover:border-[#D6B56D]"
                >
                  <SkipBack className="w-3.5 h-3.5" />
                  <span>{isAr ? 'السابق' : 'Prev'}</span>
                </button>
                <button
                  type="button"
                  data-testid="stage-next-slide"
                  onClick={() => sendWs('slide:next')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#D6B56D] text-slate-950 font-semibold text-xs hover:bg-[#B8954E]"
                >
                  <span>{isAr ? 'التالي' : 'Next'}</span>
                  <SkipForward className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-stretch">
              <div className="md:col-span-6">
                {state ? (
                  <SlideCanvas
                    slide={currentSlide}
                    slideIndex={state.currentSlideIndex}
                    theme={state.theme}
                    isPresenting={state.isPresenting}
                    isBlackScreen={state.isBlackScreen}
                    isBlankScreen={state.isBlankScreen}
                    isFrozen={state.isFrozen}
                    compact
                  />
                ) : (
                  <div className="aspect-video rounded-xl bg-[#101A38] border border-[rgba(214,181,109,0.18)] flex items-center justify-center text-xs text-[#8994AA]">
                    {isAr ? 'جاري التحميل...' : 'Loading...'}
                  </div>
                )}
              </div>

              <div className="md:col-span-6 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-xl p-4 flex flex-col justify-between">
                {currentSlide ? (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-[#D6B56D]">
                      {currentSlide.reference || currentSlide.subtitle || currentSlide.title}
                    </div>
                    <div
                      dir={currentSlide.direction === 'auto' ? undefined : currentSlide.direction}
                      className="text-base sm:text-lg font-medium text-[#F8F7F2] whitespace-pre-wrap leading-relaxed"
                    >
                      {currentSlide.body || currentSlide.title}
                    </div>
                    {currentSlide.secondaryBody && (
                      <div
                        dir="ltr"
                        className="text-sm text-[#AAB4C9] pt-2 border-t border-[rgba(214,181,109,0.18)] whitespace-pre-wrap"
                      >
                        {currentSlide.secondaryBody}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-sm text-[#8994AA] m-auto text-center">
                    {isAr ? 'لا توجد شريحة معروضة حالياً' : 'No active slide on live output'}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Next Slide Preview Card */}
          <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#D6B56D]">
                {isAr ? 'الشريحة التالية' : 'NEXT SLIDE'}
              </span>
              {upcomingSection && (
                <span className="text-xs text-[#AAB4C9]">
                  {isAr ? 'الفقرة القادمة:' : 'Next Section:'}{' '}
                  <strong className="text-[#F8F7F2]">{upcomingSection.title}</strong>
                </span>
              )}
            </div>

            {nextSlide ? (
              <div className="bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-xl p-4 space-y-1.5">
                <div className="text-xs font-semibold text-[#D6B56D]">
                  {nextSlide.reference || nextSlide.label || nextSlide.title}
                </div>
                <div
                  dir={nextSlide.direction === 'auto' ? undefined : nextSlide.direction}
                  className="text-sm sm:text-base text-[#F8F7F2] whitespace-pre-wrap line-clamp-4"
                >
                  {nextSlide.body || nextSlide.title}
                </div>
              </div>
            ) : (
              <div className="bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-xl p-4 text-xs text-[#8994AA]">
                {isAr ? 'أنت في آخر شريحة من العرض الحالي' : 'End of current slide deck'}
              </div>
            )}
          </div>
        </section>

        {/* Right: Service Timer + Private Speaker Notes + Sections */}
        <section className="xl:col-span-5 flex flex-col gap-4 min-w-0">
          {/* Countdown / Countup Timer */}
          <div
            data-testid="stage-timer-card"
            className={`rounded-2xl p-5 border space-y-4 ${
              timerMetrics.isOvertime
                ? 'bg-[#E36B70]/10 border-[#E36B70]'
                : 'bg-[#141F3D] border-[rgba(214,181,109,0.18)]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clock className={`w-4 h-4 ${timerMetrics.isOvertime ? 'text-[#E36B70]' : 'text-[#D6B56D]'}`} />
                <span className="text-xs font-bold uppercase tracking-wider text-[#F8F7F2]">
                  {isAr ? 'مؤقت الخدمة' : 'SERVICE TIMER'}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {timerMetrics.isOvertime && (
                  <span className="px-2 py-0.5 rounded bg-[#E36B70] text-white text-[11px] font-bold">
                    {isAr ? 'تجاوز الوقت' : 'OVERTIME'}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() =>
                    sendTimerAction('set_mode', {
                      mode: timer.mode === 'countdown' ? 'countup' : 'countdown',
                    })
                  }
                  className="px-2.5 py-1 rounded-lg bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-[11px] text-[#AAB4C9] hover:text-[#F8F7F2]"
                >
                  {timer.mode === 'countdown'
                    ? isAr
                      ? 'عد تنازلي'
                      : 'Countdown'
                    : isAr
                    ? 'عد تصاعدي'
                    : 'Count-up'}
                </button>
              </div>
            </div>

            <div
              data-testid="stage-timer-readout"
              className={`text-5xl sm:text-6xl font-bold font-mono-tabular text-center py-2 ${
                timerMetrics.isOvertime ? 'text-[#E36B70]' : 'text-[#F8F7F2]'
              }`}
            >
              {timerMetrics.isOvertime && timer.mode === 'countdown' ? '+' : ''}
              {formatMinutesSeconds(
                timerMetrics.isOvertime && timer.mode === 'countdown'
                  ? timerMetrics.elapsedSec - timer.durationSec
                  : timerMetrics.displaySec
              )}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2">
              {!timer.running ? (
                <button
                  type="button"
                  data-testid="stage-timer-start"
                  onClick={() => sendTimerAction('start')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#38B982] text-slate-950 font-semibold text-xs hover:opacity-90"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{isAr ? 'بدء' : 'Start'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="stage-timer-pause"
                  onClick={() => sendTimerAction('pause')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D6B56D] text-slate-950 font-semibold text-xs hover:bg-[#B8954E]"
                >
                  <Pause className="w-3.5 h-3.5" />
                  <span>{isAr ? 'إيقاف مؤقت' : 'Pause'}</span>
                </button>
              )}

              <button
                type="button"
                data-testid="stage-timer-reset"
                onClick={() => sendTimerAction('reset')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-xs text-[#F8F7F2] hover:border-[#D6B56D]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{isAr ? 'إعادة ضبط' : 'Reset'}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-1.5 pt-2 border-t border-[rgba(214,181,109,0.18)]">
              {[5, 10, 15, 30, 45].map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => sendTimerAction('set_duration', { durationSec: mins * 60 })}
                  className={`px-2.5 py-1 rounded text-[11px] font-mono-tabular border ${
                    timer.durationSec === mins * 60
                      ? 'bg-[#D6B56D]/20 border-[#D6B56D] text-[#D6B56D]'
                      : 'bg-[#101A38] border-[rgba(214,181,109,0.18)] text-[#AAB4C9] hover:text-[#F8F7F2]'
                  }`}
                >
                  {mins}m
                </button>
              ))}
            </div>
          </div>

          {/* Private Operator / Speaker Notes (NEVER sent to Audience SHOWSCREEN) */}
          <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#D6B56D]" />
                <span className="text-xs font-bold text-[#F8F7F2]">
                  {isAr ? 'ملاحظات المتكلم والمنصة الخاصة' : 'Private Speaker & Stage Notes'}
                </span>
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] text-[#8994AA]">
                <EyeOff className="w-3 h-3" />
                <span>{isAr ? 'مخفية عن الجمهور' : 'Hidden from Audience'}</span>
              </span>
            </div>

            <textarea
              data-testid="stage-private-notes-input"
              value={notesDraft}
              onChange={(e) => {
                setNotesDraft(e.target.value);
                setNotesDirty(true);
              }}
              rows={4}
              placeholder={
                isAr
                  ? 'اكتب ملاحظات خاصة للمتكلم أو فريق الترنيم...'
                  : 'Write private notes for speaker or worship leader...'
              }
              className="w-full rounded-xl bg-[#101A38] border border-[rgba(214,181,109,0.18)] p-3 text-sm text-[#F8F7F2] placeholder-[#8994AA] focus:outline-none focus:border-[#D6B56D]"
            />

            <div className="flex justify-end">
              <button
                type="button"
                data-testid="stage-save-notes"
                disabled={savingNotes || !notesDirty}
                onClick={handleSaveNotes}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D6B56D] text-slate-950 font-semibold text-xs disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingNotes ? (isAr ? 'جاري الحفظ...' : 'Saving...') : isAr ? 'حفظ الملاحظات' : 'Save Notes'}</span>
              </button>
            </div>
          </div>

          {/* Service Sections Agenda */}
          <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#D6B56D]">
                {isAr ? 'فقرات الخدمة' : 'SERVICE SECTIONS'}
              </span>
              {currentSection && (
                <span className="text-xs text-[#38B982] font-medium">
                  {isAr ? 'الحالية:' : 'Current:'} {currentSection.title}
                </span>
              )}
            </div>

            {sections.length === 0 ? (
              <p className="text-xs text-[#8994AA]">
                {isAr
                  ? 'لم يتم إطلاق خطة خدمة بفقرات بعد. يمكنك إطلاقها من مخطط الخدمة.'
                  : 'No structured service sections active. Launch a plan from Service Planner.'}
              </p>
            ) : (
              <div className="space-y-1.5 max-h-64 overflow-y-auto pe-1">
                {sections.map((sec, idx) => {
                  const active = idx === currentSectionIndex;
                  return (
                    <button
                      key={`${sec.id}-${idx}`}
                      type="button"
                      onClick={() => handleSelectSection(idx)}
                      className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl border text-start transition-colors ${
                        active
                          ? 'bg-[#D6B56D]/15 border-[#D6B56D] text-[#F8F7F2]'
                          : 'bg-[#101A38] border-[rgba(214,181,109,0.18)] text-[#AAB4C9] hover:border-[#D6B56D]/50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">{sec.title}</div>
                        <div className="text-[11px] text-[#8994AA]">
                          {getSectionTypeMeta(sec.sectionType, lang)}
                        </div>
                      </div>
                      <span className="text-xs font-mono-tabular text-[#D6B56D] shrink-0">
                        {formatMinutesSeconds(sec.durationSec)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
};
