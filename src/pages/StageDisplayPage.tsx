import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BellRing,
  Clock,
  EyeOff,
  FileText,
  ListMusic,
  Maximize2,
  Minimize2,
  Music2,
  Pause,
  Play,
  RotateCcw,
  Save,
  SkipBack,
  SkipForward,
  UserCheck,
  Users,
} from 'lucide-react';
import { ChordProRenderer } from '../components/hymns/ChordSheetPanel';
import { SlideCanvas } from '../components/SlideCanvas';
import { UnifiedDeviceBar } from '../components/UnifiedDeviceBar';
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
  const [stageMode, setStageMode] = useState<'speaker' | 'musician'>(() => {
    if (typeof window === 'undefined') return 'speaker';
    return new URLSearchParams(window.location.search).get('mode') === 'musician'
      ? 'musician'
      : 'speaker';
  });
  const [lang, setLang] = useState<UILanguage>('ar');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [notesDraft, setNotesDraft] = useState('');
  const [notesDirty, setNotesDirty] = useState(false);
  const [savingNotes, setSavingNotes] = useState(false);
  const [stageAnnouncements, setStageAnnouncements] = useState<
    Array<{ id: number; message: string; priority: 'normal' | 'urgent' }>
  >([]);

  const switchStageMode = (nextMode: 'speaker' | 'musician') => {
    setStageMode(nextMode);
    try {
      const url = new URL(window.location.href);
      if (nextMode === 'musician') {
        url.searchParams.set('mode', 'musician');
      } else {
        url.searchParams.delete('mode');
      }
      window.history.replaceState({}, '', url.toString());
    } catch {
      // ignore history errors
    }
  };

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
    let active = true;
    const loadStageAlerts = async () => {
      try {
        const res = await fetch('/api/stage/announcements', { credentials: 'same-origin' });
        if (res.status === 401) {
          await fetch('/api/studio/session', { credentials: 'same-origin' });
          const retry = await fetch('/api/stage/announcements', { credentials: 'same-origin' });
          if (retry.ok && active) {
            const rows = await retry.json();
            if (Array.isArray(rows)) setStageAnnouncements(rows);
          }
          return;
        }
        if (res.ok && active) {
          const rows = await res.json();
          if (Array.isArray(rows)) setStageAnnouncements(rows);
        }
      } catch {
        // transient offline
      }
    };
    loadStageAlerts();
    const id = window.setInterval(loadStageAlerts, 4000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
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

  const handleAcknowledgeHandoff = async () => {
    sendWs('stage:handoff_ack');
    await fetch('/api/stage/handoff/ack', { method: 'POST' });
    refresh();
  };

  const handleCuePreviewModeChange = async (cuePreviewMode: 'next3words' | 'nextSection') => {
    sendWs('stage:musician_cue_mode', { cuePreviewMode });
    await fetch('/api/stage/musician/mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cuePreviewMode }),
    });
    refresh();
  };

  const handleStepWorshipSet = async (opts: { delta?: number; index?: number }) => {
    sendWs('stage:musician_step', opts);
    await fetch('/api/stage/musician/step', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...opts, present: true }),
    });
    refresh();
  };

  const speakerHandoff = state?.stageDisplay?.speakerHandoff || state?.speakerHandoff;
  const musicianStage = state?.musicianStage;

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
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-[#D6B56D]/20 text-[#D6B56D] border border-[#D6B56D]/40">
                {stageMode === 'musician'
                  ? isAr
                    ? 'شاشة الموسيقيين'
                    : 'MUSICIAN STAGE'
                  : isAr
                  ? 'شاشة المنصة'
                  : 'STAGE DISPLAY'}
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
              {stageMode === 'musician'
                ? musicianStage?.currentHymnTitle ||
                  musicianStage?.activeWorshipSetTitle ||
                  state?.activeTitle ||
                  (isAr ? 'تشيرشلي — شاشة الموسيقيين' : 'Churchly Musician Stage')
                : state?.stageDisplay?.activeServiceTitle ||
                  state?.activeTitle ||
                  (isAr ? 'تشيرشلي — وضع المنصة' : 'Churchly Stage View')}
            </h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <UnifiedDeviceBar active={stageMode} lang={lang} />
          {/* Speaker | Musician Switcher */}
          <div className="inline-flex items-center p-0.5 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.22)]">
            <button
              type="button"
              data-testid="stage-mode-speaker"
              onClick={() => switchStageMode('speaker')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                stageMode === 'speaker'
                  ? 'bg-[#D6B56D] text-slate-950'
                  : 'text-[#AAB4C9] hover:text-[#F8F7F2]'
              }`}
            >
              {isAr ? 'المتكلم' : 'Speaker'}
            </button>
            <button
              type="button"
              data-testid="stage-mode-musician"
              onClick={() => switchStageMode('musician')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                stageMode === 'musician'
                  ? 'bg-[#D6B56D] text-slate-950'
                  : 'text-[#AAB4C9] hover:text-[#F8F7F2]'
              }`}
            >
              <Music2 className="w-3 h-3" />
              <span>{isAr ? 'الموسيقيين' : 'Musician'}</span>
            </button>
          </div>

          <div className="px-3 py-1.5 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] font-mono-tabular text-sm sm:text-base font-bold text-[#D6B56D] flex items-center gap-2">
            <Clock className="w-4 h-4" />
            <span>{clockStr}</span>
          </div>
          <button
            type="button"
            onClick={() => setLang((l) => (l === 'ar' ? 'en' : 'ar'))}
            className="px-2.5 py-1.5 rounded-lg bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-xs text-[#AAB4C9] hover:text-[#F8F7F2] cursor-pointer"
          >
            {isAr ? 'EN' : 'AR'}
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D6B56D] text-slate-950 font-semibold text-xs hover:bg-[#B8954E] cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span>{isFullscreen ? (isAr ? 'إنهاء ملء الشاشة' : 'Exit Full') : isAr ? 'ملء الشاشة' : 'Fullscreen'}</span>
          </button>
        </div>
      </header>

      {/* Stage-Only Announcements Banner (STRICTLY hidden from /present) */}
      {stageAnnouncements.length > 0 && (
        <div
          data-testid="stage-announcements-banner"
          className="px-4 sm:px-6 py-2 border-b border-[rgba(214,181,109,0.28)] bg-[#1C2B50]/90 flex flex-wrap items-center gap-3 text-xs"
        >
          <BellRing className="w-4 h-4 text-[#D6B56D] shrink-0" />
          <div className="flex flex-wrap items-center gap-3 flex-1 min-w-0">
            {stageAnnouncements.map((a) => (
              <span
                key={a.id}
                className={
                  a.priority === 'urgent'
                    ? 'font-bold text-[#FCA5A5]'
                    : 'font-medium text-[#F8F7F2]'
                }
              >
                {a.priority === 'urgent' ? (isAr ? 'عاجل: ' : 'URGENT: ') : ''}
                {a.message}
              </span>
            ))}
          </div>
          <span className="text-[10px] text-[#8994AA] inline-flex items-center gap-1 shrink-0">
            <EyeOff className="w-3 h-3" />
            <span>{isAr ? 'مخفي عن الجمهور' : 'Stage Only'}</span>
          </span>
        </div>
      )}

      {/* Speaker Handoff Banner (Synced Stage-Only) */}
      {(speakerHandoff?.activeHandoff || speakerHandoff?.nextSpeaker || speakerHandoff?.currentSpeaker) && (
        <div
          data-testid="stage-speaker-handoff-banner"
          className={`px-4 sm:px-6 py-2.5 border-b flex flex-wrap items-center justify-between gap-3 ${
            speakerHandoff?.activeHandoff && !speakerHandoff.activeHandoff.acknowledged
              ? 'bg-[#D6B56D]/20 border-[#D6B56D]'
              : 'bg-[#141F3D]/80 border-[rgba(214,181,109,0.18)]'
          }`}
        >
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <Users className="w-4 h-4 text-[#D6B56D] shrink-0" />
            {speakerHandoff?.currentSpeaker && (
              <span>
                <span className="text-[#AAB4C9]">{isAr ? 'المتكلم الحالي:' : 'On Stage:'}</span>{' '}
                <strong className="text-[#F8F7F2]">{speakerHandoff.currentSpeaker}</strong>
              </span>
            )}
            {speakerHandoff?.nextSpeaker && (
              <span>
                <span className="text-[#AAB4C9]">{isAr ? 'المتكلم القادم:' : 'Up Next:'}</span>{' '}
                <strong className="text-[#D6B56D]">{speakerHandoff.nextSpeaker}</strong>
                {speakerHandoff.nextSegmentTitle ? ` (${speakerHandoff.nextSegmentTitle})` : ''}
              </span>
            )}
            {speakerHandoff?.activeHandoff && (
              <span className="font-semibold text-[#F8F7F2]">
                {speakerHandoff.activeHandoff.acknowledged
                  ? isAr
                    ? '✓ تم تأكيد استلام الدور'
                    : '✓ Handoff Acknowledged'
                  : isAr
                  ? `تنبيه تسليم: ${speakerHandoff.activeHandoff.toSpeaker}`
                  : `Handoff Requested: ${speakerHandoff.activeHandoff.toSpeaker}`}
              </span>
            )}
          </div>

          {speakerHandoff?.activeHandoff && !speakerHandoff.activeHandoff.acknowledged && (
            <button
              type="button"
              data-testid="stage-ack-handoff-btn"
              onClick={handleAcknowledgeHandoff}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#38B982] text-slate-950 font-bold text-xs hover:opacity-90 cursor-pointer"
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>{isAr ? 'تأكيد استلام الدور' : 'Acknowledge Handoff'}</span>
            </button>
          )}
        </div>
      )}

      {/* Main Stage Layout: Musician Mode vs Speaker Mode */}
      {stageMode === 'musician' ? (
        <main
          data-testid="musician-stage-view"
          className="flex-1 p-4 sm:p-6 space-y-5 max-w-[1600px] w-full mx-auto"
        >
          {/* Musician Top Summary Strip: Set Progress, BPM, Time Signature, Service Timer */}
          <section className="bg-[#141F3D] border border-[rgba(214,181,109,0.22)] rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-[#D6B56D]/20 text-[#D6B56D] font-bold">
                  <ListMusic className="w-3.5 h-3.5" />
                  <span>
                    {musicianStage?.activeWorshipSetTitle
                      ? musicianStage.activeWorshipSetTitle
                      : isAr
                      ? 'ترنيمة مباشرة'
                      : 'Live Worship Hymn'}
                  </span>
                </span>
                {musicianStage && musicianStage.items.length > 0 && (
                  <span className="px-2 py-0.5 rounded bg-[#101A38] text-[#AAB4C9] font-mono-tabular">
                    {isAr
                      ? `الترنيمة ${musicianStage.currentItemIndex + 1} من ${musicianStage.items.length}`
                      : `Song ${musicianStage.currentItemIndex + 1} of ${musicianStage.items.length}`}
                  </span>
                )}
                {musicianStage?.nextHymnTitle && (
                  <span className="text-[#AAB4C9]">
                    {isAr ? 'التالية:' : 'Up Next:'}{' '}
                    <strong className="text-[#D6B56D]">{musicianStage.nextHymnTitle}</strong>
                  </span>
                )}
              </div>
              <h2 className="text-lg sm:text-2xl font-bold text-[#F8F7F2] truncate">
                {musicianStage?.currentHymnTitle ||
                  (state?.activeItemType === 'hymn' ? state.activeTitle : '') ||
                  (isAr ? 'في انتظار اختيار ترنيمة أو قائمة تسبيح' : 'Waiting for hymn or worship set')}
              </h2>
              {musicianStage?.chordSheet?.arrangement_notes && (
                <p className="text-xs text-[#D6B56D]">
                  {musicianStage.chordSheet.arrangement_notes}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div
                data-testid="musician-bpm-badge"
                className="px-3.5 py-2 rounded-xl bg-[#101A38] border border-[rgba(214,181,109,0.22)] text-center"
              >
                <div className="text-[10px] uppercase tracking-wider text-[#8994AA]">BPM</div>
                <div className="text-lg font-bold font-mono-tabular text-[#D6B56D]">
                  {musicianStage?.bpm && musicianStage.bpm > 0 ? musicianStage.bpm : '--'}
                </div>
              </div>
              <div className="px-3.5 py-2 rounded-xl bg-[#101A38] border border-[rgba(214,181,109,0.22)] text-center">
                <div className="text-[10px] uppercase tracking-wider text-[#8994AA]">
                  {isAr ? 'الميزان' : 'TIME'}
                </div>
                <div className="text-lg font-bold font-mono-tabular text-[#F8F7F2]">
                  {musicianStage?.timeSignature || '4/4'}
                </div>
              </div>
              <div
                data-testid="stage-timer-readout"
                className={`px-3.5 py-2 rounded-xl border text-center ${
                  timerMetrics.isOvertime
                    ? 'bg-[#E36B70]/15 border-[#E36B70]'
                    : 'bg-[#101A38] border-[rgba(214,181,109,0.22)]'
                }`}
              >
                <div className="text-[10px] uppercase tracking-wider text-[#8994AA]">
                  {isAr ? 'المؤقت' : 'TIMER'}
                </div>
                <div
                  className={`text-lg font-bold font-mono-tabular ${
                    timerMetrics.isOvertime ? 'text-[#E36B70]' : 'text-[#38B982]'
                  }`}
                >
                  {formatMinutesSeconds(
                    timerMetrics.isOvertime && timer.mode === 'countdown'
                      ? timerMetrics.elapsedSec - timer.durationSec
                      : timerMetrics.displaySec
                  )}
                </div>
              </div>

              {musicianStage && musicianStage.items.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="musician-set-prev-btn"
                    disabled={musicianStage.currentItemIndex <= 0}
                    onClick={() => handleStepWorshipSet({ delta: -1 })}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[#1C2B50] border border-[rgba(214,181,109,0.2)] text-xs text-[#F8F7F2] disabled:opacity-40 cursor-pointer"
                  >
                    <SkipBack className="w-3.5 h-3.5" />
                    <span>{isAr ? 'الترنيمة السابقة' : 'Prev Song'}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="musician-set-next-btn"
                    disabled={musicianStage.currentItemIndex >= musicianStage.items.length - 1}
                    onClick={() => handleStepWorshipSet({ delta: 1 })}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[#D6B56D] text-slate-950 font-semibold text-xs disabled:opacity-40 cursor-pointer"
                  >
                    <span>{isAr ? 'الترنيمة التالية' : 'Next Song'}</span>
                    <SkipForward className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          </section>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            {/* Left: Live Slide Lyrics & Full Private ChordPro Sheet */}
            <section className="xl:col-span-8 flex flex-col gap-5 min-w-0">
              {/* Live Slide Lyrics Card */}
              <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.2)] rounded-2xl p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#D6B56D]">
                      {isAr ? 'الشريحة المعروضة حالياً' : 'LIVE LYRICS'}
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
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-xs text-[#F8F7F2] hover:border-[#D6B56D] cursor-pointer"
                    >
                      <SkipBack className="w-3.5 h-3.5" />
                      <span>{isAr ? 'شريحة سابقة' : 'Prev Slide'}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="stage-next-slide"
                      onClick={() => sendWs('slide:next')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#D6B56D] text-slate-950 font-semibold text-xs hover:bg-[#B8954E] cursor-pointer"
                    >
                      <span>{isAr ? 'شريحة تالية' : 'Next Slide'}</span>
                      <SkipForward className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {currentSlide ? (
                  <div className="bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-xl p-5 space-y-2">
                    {(currentSlide.label || currentSlide.subtitle) && (
                      <div className="text-xs font-semibold text-[#D6B56D]">
                        {currentSlide.label || currentSlide.subtitle}
                      </div>
                    )}
                    <div
                      dir={
                        currentSlide.direction === 'auto'
                          ? /[\u0600-\u06FF]/.test(currentSlide.body || '')
                            ? 'rtl'
                            : 'ltr'
                          : currentSlide.direction
                      }
                      className="text-xl sm:text-2xl font-bold text-[#F8F7F2] whitespace-pre-wrap leading-relaxed"
                    >
                      {currentSlide.body || currentSlide.title}
                    </div>
                    {currentSlide.secondaryBody && (
                      <div
                        dir="ltr"
                        className="text-sm sm:text-base text-[#AAB4C9] pt-2 border-t border-[rgba(214,181,109,0.16)] whitespace-pre-wrap"
                      >
                        {currentSlide.secondaryBody}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-xl p-6 text-center text-sm text-[#8994AA]">
                    {isAr ? 'لا توجد شريحة معروضة حالياً' : 'No active slide on live output'}
                  </div>
                )}
              </div>

              {/* ChordPro Sheet Card (Musician Only — NEVER sent to /present) */}
              <div
                data-testid="musician-stage-chord-sheet"
                className="bg-[#141F3D] border border-[rgba(214,181,109,0.2)] rounded-2xl p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Music2 className="w-4 h-4 text-[#D6B56D]" />
                    <span className="text-xs font-bold uppercase tracking-wider text-[#F8F7F2]">
                      {isAr ? 'نوتة الكوردات والكلمات (للموسيقيين فقط)' : 'CHORDPRO SHEET (MUSICIAN ONLY)'}
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] text-[#8994AA]">
                    <EyeOff className="w-3 h-3" />
                    <span>{isAr ? 'مخفية عن شاشة الجمهور' : 'Hidden from Projector'}</span>
                  </span>
                </div>

                <div className="max-h-[520px] overflow-y-auto pe-1">
                  <ChordProRenderer
                    content={musicianStage?.chordSheet?.content_chordpro || ''}
                    darkSurface
                    emptyLabel={
                      isAr
                        ? 'لم تُضف نوتة كوردات لهذه الترنيمة بعد. يمكنك إضافتها من مكتبة الترانيم.'
                        : 'No chord sheet linked to this hymn yet. Add ChordPro chords in Hymn Library.'
                    }
                  />
                </div>
              </div>
            </section>

            {/* Right: Configurable Next Cue Preview + Worship Set List */}
            <section className="xl:col-span-4 flex flex-col gap-5 min-w-0">
              {/* Configurable Cue Preview Card ("Next 3 Words" / "Next Section") */}
              <div
                data-testid="musician-cue-preview-card"
                className="bg-[#141F3D] border border-[rgba(214,181,109,0.24)] rounded-2xl p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#D6B56D]">
                    {isAr ? 'معاينة التلميح التالي' : 'UPCOMING CUE PREVIEW'}
                  </span>
                  <div className="inline-flex p-0.5 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.2)]">
                    <button
                      type="button"
                      data-testid="cue-mode-3words"
                      onClick={() => handleCuePreviewModeChange('next3words')}
                      className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                        (musicianStage?.cuePreviewMode || 'next3words') === 'next3words'
                          ? 'bg-[#D6B56D] text-slate-950'
                          : 'text-[#AAB4C9] hover:text-[#F8F7F2]'
                      }`}
                    >
                      {isAr ? 'أول ٣ كلمات' : 'Next 3 Words'}
                    </button>
                    <button
                      type="button"
                      data-testid="cue-mode-section"
                      onClick={() => handleCuePreviewModeChange('nextSection')}
                      className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                        musicianStage?.cuePreviewMode === 'nextSection'
                          ? 'bg-[#D6B56D] text-slate-950'
                          : 'text-[#AAB4C9] hover:text-[#F8F7F2]'
                      }`}
                    >
                      {isAr ? 'المقطع التالي' : 'Next Section'}
                    </button>
                  </div>
                </div>

                {(musicianStage?.cuePreviewMode || 'next3words') === 'next3words' ? (
                  <div className="bg-[#101A38] border border-[rgba(214,181,109,0.2)] rounded-xl p-4 space-y-1">
                    <div className="text-[11px] text-[#8994AA]">
                      {musicianStage?.nextSectionLabel || (isAr ? 'الكلمات الأولى القادمة' : 'Opening words of next slide')}
                    </div>
                    <div
                      dir={/[\u0600-\u06FF]/.test(musicianStage?.nextWordsPreview || '') ? 'rtl' : 'ltr'}
                      data-testid="musician-next-cue-content"
                      className="text-xl font-bold text-[#D6B56D]"
                    >
                      {musicianStage?.nextWordsPreview
                        ? musicianStage.nextWordsPreview
                        : isAr
                        ? 'نهاية مقاطع الترنيمة الحالية'
                        : 'End of current hymn slides'}
                    </div>
                  </div>
                ) : (
                  <div className="bg-[#101A38] border border-[rgba(214,181,109,0.2)] rounded-xl p-4 space-y-1.5">
                    <div className="text-xs font-bold text-[#D6B56D]">
                      {musicianStage?.nextSectionLabel || (isAr ? 'المقطع التالي' : 'Next Section')}
                    </div>
                    <div
                      dir={/[\u0600-\u06FF]/.test(musicianStage?.nextSectionPreview || '') ? 'rtl' : 'ltr'}
                      data-testid="musician-next-cue-content"
                      className="text-sm sm:text-base text-[#F8F7F2] whitespace-pre-wrap leading-relaxed"
                    >
                      {musicianStage?.nextSectionPreview ||
                        (isAr ? 'نهاية مقاطع الترنيمة الحالية' : 'End of current hymn slides')}
                    </div>
                  </div>
                )}
              </div>

              {/* Active Worship Set Song List */}
              <div
                data-testid="musician-worship-set-list"
                className="bg-[#141F3D] border border-[rgba(214,181,109,0.2)] rounded-2xl p-5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#D6B56D]">
                    {isAr ? 'قائمة ترانيم الفقرة' : 'WORSHIP SET ORDER'}
                  </span>
                  {musicianStage && musicianStage.items.length > 0 && (
                    <span className="text-xs font-mono-tabular text-[#AAB4C9]">
                      {musicianStage.items.length} {isAr ? 'ترنيمة' : 'songs'}
                    </span>
                  )}
                </div>

                {!musicianStage || musicianStage.items.length === 0 ? (
                  <p className="text-xs text-[#8994AA]">
                    {isAr
                      ? 'لم يتم تفعيل قائمة تسبيح بعد. يمكنك تفعيل قائمة من "مكتبة الترانيم ← قوائم التسبيح".'
                      : 'No worship set active yet. Activate a set from Hymn Library → Worship Sets.'}
                  </p>
                ) : (
                  <div className="space-y-2 max-h-[380px] overflow-y-auto pe-1">
                    {musicianStage.items.map((item, idx) => {
                      const isCur = idx === musicianStage.currentItemIndex;
                      const isNext = idx === musicianStage.currentItemIndex + 1;
                      return (
                        <button
                          key={`${item.id}-${idx}`}
                          type="button"
                          onClick={() => handleStepWorshipSet({ index: idx })}
                          className={`w-full text-start px-3.5 py-2.5 rounded-xl border transition-colors cursor-pointer ${
                            isCur
                              ? 'bg-[#D6B56D]/20 border-[#D6B56D] text-[#F8F7F2]'
                              : isNext
                              ? 'bg-[#1C2B50] border-[#D6B56D]/45 text-[#F8F7F2]'
                              : 'bg-[#101A38] border-[rgba(214,181,109,0.16)] text-[#AAB4C9] hover:border-[#D6B56D]/50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-xs font-mono-tabular text-[#D6B56D] font-bold">
                                #{idx + 1}
                              </span>
                              <span className="text-xs font-bold truncate">{item.title}</span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {item.targetBpm > 0 && (
                                <span className="text-[10px] font-mono-tabular px-1.5 py-0.5 rounded bg-[#101A38] text-[#D6B56D]">
                                  {item.targetBpm} BPM
                                </span>
                              )}
                              {isCur && (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#38B982]/20 text-[#38B982]">
                                  {isAr ? 'الآن' : 'NOW'}
                                </span>
                              )}
                              {isNext && (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#D6B56D]/20 text-[#D6B56D]">
                                  {isAr ? 'التالي' : 'NEXT'}
                                </span>
                              )}
                            </div>
                          </div>
                          {item.notes && (
                            <div className="text-[11px] text-[#8994AA] mt-0.5 truncate">{item.notes}</div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          </div>
        </main>
      ) : (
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
                        <div className="text-xs font-semibold truncate">
                          {sec.title}
                          {sec.skipped ? ` (${isAr ? 'متخطاة' : 'Skipped'})` : ''}
                        </div>
                        <div className="text-[11px] text-[#8994AA]">
                          {[getSectionTypeMeta(sec.sectionType, lang), sec.speakerName].filter(Boolean).join(' · ')}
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
      )}
    </div>
  );
};
