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
import { studioFetch } from '../utils/studioApi';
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
  const [stageQrToken] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('qr') || '';
  });
  const { state, connected, authError, sendWs, refresh } = usePresentationSync(
    'stage',
    undefined,
    undefined,
    undefined,
    stageQrToken || undefined
  );
  const [stageMode, setStageMode] = useState<'speaker' | 'musician'>(() => {
    if (typeof window === 'undefined') return 'speaker';
    return new URLSearchParams(window.location.search).get('mode') === 'musician'
      ? 'musician'
      : 'speaker';
  });
  const [lang, setLang] = useState<UILanguage>('ar');
  const isAr = lang === 'ar';
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [notesDraft, setNotesDraft] = useState('');
  const [notesDirty, setNotesDirty] = useState(false);
  const [savingNotes, setSavingNotes] = useState(false);
  const [stageAnnouncements, setStageAnnouncements] = useState<
    Array<{ id: number; message: string; priority: 'normal' | 'urgent' }>
  >([]);
  const [qrAuthError, setQrAuthError] = useState<string | null>(null);
  const [stagePublications, setStagePublications] = useState<
    Array<{ id: number; title: string; body: string; target_role: string; speaker_name: string; updated_at: string }>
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
    if (stageQrToken) return;
    let active = true;
    const loadStageAlerts = async () => {
      try {
        const rows = await studioFetch<
          Array<{ id: number; message: string; priority: 'normal' | 'urgent' }>
        >('/api/stage/announcements');
        if (Array.isArray(rows) && active) {
          setStageAnnouncements(rows);
        }
      } catch {
        // transient offline or non-studio session
      }
    };
    loadStageAlerts();
    const id = window.setInterval(loadStageAlerts, 4000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [stageQrToken]);

  // Validate scoped Stage QR token when present & load private Stage publications
  useEffect(() => {
    let active = true;
    const checkAndLoad = async () => {
      if (stageQrToken) {
        try {
          const valRes = await fetch(
            `/api/phase2/qr/validate?token=${encodeURIComponent(stageQrToken)}&scope=stage`
          );
          if (!valRes.ok && active) {
            const errBody = await valRes.json().catch(() => ({}));
            setQrAuthError(
              errBody.reason === 'scope_mismatch'
                ? isAr
                  ? 'هذا الرابط مخصص للجمهور فقط ولا يمنح صلاحية دخول المنصة.'
                  : 'This link is scoped for Churchly Connect (audience) and cannot access private Stage.'
                : errBody.reason === 'expired'
                ? isAr
                  ? 'انتهت صلاحية رابط المنصة. اطلب رمز QR جديداً من الاستوديو.'
                  : 'This Stage QR link has expired. Ask the Studio operator for a fresh QR code.'
                : isAr
                ? 'تم إلغاء رابط المنصة أو أنه غير صالح.'
                : 'This Stage QR link has been revoked or is invalid.'
            );
            return;
          }
        } catch {
          // ignore transient offline
        }
      }
      try {
        const headers: Record<string, string> = {};
        if (stageQrToken) headers['x-stage-qr-token'] = stageQrToken;
        const pubRes = await fetch('/api/phase2/stage/publications', {
          credentials: 'same-origin',
          headers,
        });
        if (pubRes.ok && active) {
          const json = await pubRes.json();
          if (Array.isArray(json.publications)) {
            setStagePublications(json.publications);
          }
        }
      } catch {
        // ignore transient offline
      }
    };
    checkAndLoad();
    const timer = window.setInterval(checkAndLoad, 6000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [stageQrToken, isAr]);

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

  const stageMutate = async (url: string, body?: unknown) => {
    if (stageQrToken) {
      const res = await fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'x-stage-qr-token': stageQrToken,
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Stage request failed (${res.status})`);
      }
      return res.json().catch(() => ({}));
    }
    return studioFetch(url, {
      method: 'POST',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  };

  const sendTimerAction = async (
    action: 'start' | 'pause' | 'reset' | 'set_duration' | 'set_mode',
    extra?: { durationSec?: number; mode?: 'countdown' | 'countup' }
  ) => {
    sendWs('stage:timer', { action, ...extra });
    await stageMutate('/api/stage/timer', { action, ...extra }).catch(() => {});
    refresh();
  };

  const handleSaveNotes = async () => {
    setSavingNotes(true);
    try {
      await stageMutate('/api/stage/update', { operatorNotes: notesDraft });
      setNotesDirty(false);
      refresh();
    } catch {
      // ignore unauthorized role mutation
    } finally {
      setSavingNotes(false);
    }
  };

  const handleSelectSection = async (idx: number) => {
    await stageMutate('/api/stage/update', { currentSectionIndex: idx }).catch(() => {});
    refresh();
  };

  const handleAcknowledgeHandoff = async () => {
    sendWs('stage:handoff_ack');
    await stageMutate('/api/stage/handoff/ack').catch(() => {});
    refresh();
  };

  const handleCuePreviewModeChange = async (cuePreviewMode: 'next3words' | 'nextSection') => {
    sendWs('stage:musician_cue_mode', { cuePreviewMode });
    await stageMutate('/api/stage/musician/mode', { cuePreviewMode }).catch(() => {});
    refresh();
  };

  const handleStepWorshipSet = async (opts: { delta?: number; index?: number }) => {
    sendWs('stage:musician_step', opts);
    await stageMutate('/api/stage/musician/step', { ...opts, present: true }).catch(() => {});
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

  const effectiveAuthError =
    qrAuthError || (stageQrToken && authError ? authError : !state && authError ? authError : null);

  if (effectiveAuthError) {
    return (
      <div
        data-testid="stage-qr-denied"
        className="min-h-screen bg-[#202D3A] text-[#F2F7FB] flex items-center justify-center p-6"
      >
        <div className="max-w-md w-full rounded-2xl bg-[#263646] border border-[#65D5CB]/25 p-6 text-center space-y-4 shadow-xl">
          <EyeOff className="w-10 h-10 text-[#65D5CB] mx-auto" />
          <h1 className="text-lg font-bold">
            {isAr ? 'الوصول للمنصة غير مصرح' : 'Stage Access Denied'}
          </h1>
          <p className="text-sm text-[#BDD0DF] leading-relaxed">{effectiveAuthError}</p>
          <a
            href="/connect"
            className="inline-flex items-center justify-center px-4 min-h-[42px] rounded-xl bg-[#176B87] hover:bg-[#12536C] text-white text-xs font-semibold transition-colors"
          >
            {isAr ? 'الانتقال إلى Churchly Connect' : 'Go to Churchly Connect'}
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#202D3A] text-[#F2F7FB] flex flex-col">
      {/* Stage Display Top Bar */}
      <header className="px-4 sm:px-6 py-3 border-b border-[rgba(101,213,203,0.18)] bg-[#263646] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <a
            href="/"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2E4154] border border-[rgba(101,213,203,0.22)] text-xs text-[#F2F7FB] hover:border-[#20B8B0] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{isAr ? 'وحدة التحكم' : 'Console'}</span>
          </a>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-[#20B8B0]/18 text-[#65D5CB] border border-[#20B8B0]/40">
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
                  connected ? 'bg-[#20B8B0]/20 text-[#65D5CB]' : 'bg-[#FF7066]/20 text-[#FF7066]'
                }`}
              >
                {connected ? (isAr ? 'متصل' : 'Synced') : isAr ? 'إعادة الاتصال...' : 'Reconnecting'}
              </span>
            </div>
            <h1 className="text-sm sm:text-base font-bold text-[#F2F7FB] truncate mt-0.5">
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
          <div className="inline-flex items-center p-0.5 rounded-lg bg-[#18232E] border border-[rgba(101,213,203,0.22)]">
            <button
              type="button"
              data-testid="stage-mode-speaker"
              onClick={() => switchStageMode('speaker')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                stageMode === 'speaker'
                  ? 'bg-[#20B8B0] text-[#122330]'
                  : 'text-[#BDD0DF] hover:text-[#F2F7FB]'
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
                  ? 'bg-[#20B8B0] text-[#122330]'
                  : 'text-[#BDD0DF] hover:text-[#F2F7FB]'
              }`}
            >
              <Music2 className="w-3 h-3" />
              <span>{isAr ? 'الموسيقيين' : 'Musician'}</span>
            </button>
          </div>

          <div className="px-3 py-1.5 rounded-lg bg-[#18232E] border border-[rgba(101,213,203,0.22)] font-mono-tabular text-sm sm:text-base font-bold text-[#65D5CB] flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#F2A65A]" />
            <span>{clockStr}</span>
          </div>
          <button
            type="button"
            onClick={() => setLang((l) => (l === 'ar' ? 'en' : 'ar'))}
            className="px-2.5 py-1.5 rounded-lg bg-[#2E4154] border border-[rgba(101,213,203,0.22)] text-xs text-[#BDD0DF] hover:text-[#F2F7FB] cursor-pointer"
          >
            {isAr ? 'EN' : 'AR'}
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#176B87] text-white font-semibold text-xs hover:bg-[#1D82A4] cursor-pointer"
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
          className="px-4 sm:px-6 py-2 border-b border-[rgba(242,166,90,0.32)] bg-[#192836] flex flex-wrap items-center gap-3 text-xs"
        >
          <BellRing className="w-4 h-4 text-[#F2A65A] shrink-0" />
          <div className="flex flex-wrap items-center gap-3 flex-1 min-w-0">
            {stageAnnouncements.map((a) => (
              <span
                key={a.id}
                className={
                  a.priority === 'urgent'
                    ? 'font-bold text-[#FF8A80]'
                    : 'font-medium text-[#F2F7FB]'
                }
              >
                {a.priority === 'urgent' ? (isAr ? 'عاجل: ' : 'URGENT: ') : ''}
                {a.message}
              </span>
            ))}
          </div>
          <span className="text-[10px] text-[#8CA4B8] inline-flex items-center gap-1 shrink-0">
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
              ? 'bg-[#F2A65A]/15 border-[#F2A65A]'
              : 'bg-[#263646]/90 border-[rgba(101,213,203,0.18)]'
          }`}
        >
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <Users className="w-4 h-4 text-[#F2A65A] shrink-0" />
            {speakerHandoff?.currentSpeaker && (
              <span>
                <span className="text-[#BDD0DF]">{isAr ? 'المتكلم الحالي:' : 'On Stage:'}</span>{' '}
                <strong className="text-[#F2F7FB]">{speakerHandoff.currentSpeaker}</strong>
              </span>
            )}
            {speakerHandoff?.nextSpeaker && (
              <span>
                <span className="text-[#BDD0DF]">{isAr ? 'المتكلم القادم:' : 'Up Next:'}</span>{' '}
                <strong className="text-[#65D5CB]">{speakerHandoff.nextSpeaker}</strong>
                {speakerHandoff.nextSegmentTitle ? ` (${speakerHandoff.nextSegmentTitle})` : ''}
              </span>
            )}
            {speakerHandoff?.activeHandoff && (
              <span className="font-semibold text-[#F2F7FB]">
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
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#20B8B0] text-[#122330] font-bold text-xs hover:brightness-105 cursor-pointer"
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
          <section className="bg-[#263646] border border-[rgba(101,213,203,0.18)] rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-[#20B8B0]/18 text-[#65D5CB] font-bold">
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
                  <span className="px-2 py-0.5 rounded bg-[#18232E] text-[#BDD0DF] font-mono-tabular">
                    {isAr
                      ? `الترنيمة ${musicianStage.currentItemIndex + 1} من ${musicianStage.items.length}`
                      : `Song ${musicianStage.currentItemIndex + 1} of ${musicianStage.items.length}`}
                  </span>
                )}
                {musicianStage?.nextHymnTitle && (
                  <span className="text-[#BDD0DF]">
                    {isAr ? 'التالية:' : 'Up Next:'}{' '}
                    <strong className="text-[#F2A65A]">{musicianStage.nextHymnTitle}</strong>
                  </span>
                )}
              </div>
              <h2 className="text-lg sm:text-2xl font-bold text-[#F2F7FB] truncate">
                {musicianStage?.currentHymnTitle ||
                  (state?.activeItemType === 'hymn' ? state.activeTitle : '') ||
                  (isAr ? 'في انتظار اختيار ترنيمة أو قائمة تسبيح' : 'Waiting for hymn or worship set')}
              </h2>
              {musicianStage?.chordSheet?.arrangement_notes && (
                <p className="text-xs text-[#65D5CB]">
                  {musicianStage.chordSheet.arrangement_notes}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div
                data-testid="musician-bpm-badge"
                className="px-3.5 py-2 rounded-xl bg-[#18232E] border border-[rgba(101,213,203,0.20)] text-center"
              >
                <div className="text-[10px] uppercase tracking-wider text-[#8CA4B8]">BPM</div>
                <div className="text-lg font-bold font-mono-tabular text-[#F2A65A]">
                  {musicianStage?.bpm && musicianStage.bpm > 0 ? musicianStage.bpm : '--'}
                </div>
              </div>
              <div className="px-3.5 py-2 rounded-xl bg-[#18232E] border border-[rgba(101,213,203,0.20)] text-center">
                <div className="text-[10px] uppercase tracking-wider text-[#8CA4B8]">
                  {isAr ? 'الميزان' : 'TIME'}
                </div>
                <div className="text-lg font-bold font-mono-tabular text-[#F2F7FB]">
                  {musicianStage?.timeSignature || '4/4'}
                </div>
              </div>
              <div
                data-testid="stage-timer-readout"
                className={`px-3.5 py-2 rounded-xl border text-center ${
                  timerMetrics.isOvertime
                    ? 'bg-[#FF7066]/15 border-[#FF7066]'
                    : 'bg-[#18232E] border-[rgba(101,213,203,0.20)]'
                }`}
              >
                <div className="text-[10px] uppercase tracking-wider text-[#8CA4B8]">
                  {isAr ? 'المؤقت' : 'TIMER'}
                </div>
                <div
                  className={`text-lg font-bold font-mono-tabular ${
                    timerMetrics.isOvertime ? 'text-[#FF7066]' : 'text-[#65D5CB]'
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
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[#2E4154] border border-[rgba(101,213,203,0.2)] text-xs text-[#F2F7FB] disabled:opacity-40 cursor-pointer"
                  >
                    <SkipBack className="w-3.5 h-3.5" />
                    <span>{isAr ? 'الترنيمة السابقة' : 'Prev Song'}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="musician-set-next-btn"
                    disabled={musicianStage.currentItemIndex >= musicianStage.items.length - 1}
                    onClick={() => handleStepWorshipSet({ delta: 1 })}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[#20B8B0] text-[#122330] font-semibold text-xs disabled:opacity-40 cursor-pointer"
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
              <div className="bg-[#263646] border border-[rgba(101,213,203,0.18)] rounded-2xl p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#65D5CB]">
                      {isAr ? 'الشريحة المعروضة حالياً' : 'LIVE LYRICS'}
                    </span>
                    {state && state.slides.length > 0 && (
                      <span className="text-xs font-mono-tabular text-[#BDD0DF]">
                        {state.currentSlideIndex + 1} / {state.slides.length}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="stage-prev-slide"
                      onClick={() => sendWs('slide:prev')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#2E4154] border border-[rgba(101,213,203,0.22)] text-xs text-[#F2F7FB] hover:border-[#20B8B0] cursor-pointer"
                    >
                      <SkipBack className="w-3.5 h-3.5" />
                      <span>{isAr ? 'شريحة سابقة' : 'Prev Slide'}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="stage-next-slide"
                      onClick={() => sendWs('slide:next')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#20B8B0] text-[#122330] font-semibold text-xs hover:brightness-105 cursor-pointer"
                    >
                      <span>{isAr ? 'شريحة تالية' : 'Next Slide'}</span>
                      <SkipForward className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {currentSlide ? (
                  <div className="bg-[#18232E] border border-[rgba(101,213,203,0.20)] rounded-xl p-5 space-y-2">
                    {(currentSlide.label || currentSlide.subtitle) && (
                      <div className="text-xs font-semibold text-[#65D5CB]">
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
                      className="text-xl sm:text-2xl font-bold text-[#F2F7FB] whitespace-pre-wrap leading-relaxed"
                    >
                      {currentSlide.body || currentSlide.title}
                    </div>
                    {currentSlide.secondaryBody && (
                      <div
                        dir="ltr"
                        className="text-sm sm:text-base text-[#BDD0DF] pt-2 border-t border-[rgba(101,213,203,0.16)] whitespace-pre-wrap"
                      >
                        {currentSlide.secondaryBody}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="bg-[#18232E] border border-[rgba(101,213,203,0.20)] rounded-xl p-6 text-center text-sm text-[#8CA4B8]">
                    {isAr ? 'لا توجد شريحة معروضة حالياً' : 'No active slide on live output'}
                  </div>
                )}
              </div>

              {/* ChordPro Sheet Card (Musician Only — NEVER sent to /present) */}
              <div
                data-testid="musician-stage-chord-sheet"
                className="bg-[#263646] border border-[rgba(101,213,203,0.18)] rounded-2xl p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Music2 className="w-4 h-4 text-[#65D5CB]" />
                    <span className="text-xs font-bold uppercase tracking-wider text-[#F2F7FB]">
                      {isAr ? 'نوتة الكوردات والكلمات (للموسيقيين فقط)' : 'CHORDPRO SHEET (MUSICIAN ONLY)'}
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] text-[#8CA4B8]">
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
                className="bg-[#263646] border border-[rgba(101,213,203,0.22)] rounded-2xl p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#65D5CB]">
                    {isAr ? 'معاينة التلميح التالي' : 'UPCOMING CUE PREVIEW'}
                  </span>
                  <div className="inline-flex p-0.5 rounded-lg bg-[#18232E] border border-[rgba(101,213,203,0.2)]">
                    <button
                      type="button"
                      data-testid="cue-mode-3words"
                      onClick={() => handleCuePreviewModeChange('next3words')}
                      className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                        (musicianStage?.cuePreviewMode || 'next3words') === 'next3words'
                          ? 'bg-[#20B8B0] text-[#122330]'
                          : 'text-[#BDD0DF] hover:text-[#F2F7FB]'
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
                          ? 'bg-[#20B8B0] text-[#122330]'
                          : 'text-[#BDD0DF] hover:text-[#F2F7FB]'
                      }`}
                    >
                      {isAr ? 'المقطع التالي' : 'Next Section'}
                    </button>
                  </div>
                </div>

                {(musicianStage?.cuePreviewMode || 'next3words') === 'next3words' ? (
                  <div className="bg-[#18232E] border border-[rgba(101,213,203,0.18)] rounded-xl p-4 space-y-1">
                    <div className="text-[11px] text-[#8CA4B8]">
                      {musicianStage?.nextSectionLabel || (isAr ? 'الكلمات الأولى القادمة' : 'Opening words of next slide')}
                    </div>
                    <div
                      dir={/[\u0600-\u06FF]/.test(musicianStage?.nextWordsPreview || '') ? 'rtl' : 'ltr'}
                      data-testid="musician-next-cue-content"
                      className="text-xl font-bold text-[#F2A65A]"
                    >
                      {musicianStage?.nextWordsPreview
                        ? musicianStage.nextWordsPreview
                        : isAr
                        ? 'نهاية مقاطع الترنيمة الحالية'
                        : 'End of current hymn slides'}
                    </div>
                  </div>
                ) : (
                  <div className="bg-[#18232E] border border-[rgba(101,213,203,0.18)] rounded-xl p-4 space-y-1.5">
                    <div className="text-xs font-bold text-[#F2A65A]">
                      {musicianStage?.nextSectionLabel || (isAr ? 'المقطع التالي' : 'Next Section')}
                    </div>
                    <div
                      dir={/[\u0600-\u06FF]/.test(musicianStage?.nextSectionPreview || '') ? 'rtl' : 'ltr'}
                      data-testid="musician-next-cue-content"
                      className="text-sm sm:text-base text-[#F2F7FB] whitespace-pre-wrap leading-relaxed"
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
                className="bg-[#263646] border border-[rgba(101,213,203,0.18)] rounded-2xl p-5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#65D5CB]">
                    {isAr ? 'قائمة ترانيم الفقرة' : 'WORSHIP SET ORDER'}
                  </span>
                  {musicianStage && musicianStage.items.length > 0 && (
                    <span className="text-xs font-mono-tabular text-[#BDD0DF]">
                      {musicianStage.items.length} {isAr ? 'ترنيمة' : 'songs'}
                    </span>
                  )}
                </div>

                {!musicianStage || musicianStage.items.length === 0 ? (
                  <p className="text-xs text-[#8CA4B8]">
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
                              ? 'bg-[#20B8B0]/18 border-[#20B8B0] text-[#F2F7FB]'
                              : isNext
                              ? 'bg-[#2E4154] border-[#F2A65A]/50 text-[#F2F7FB]'
                              : 'bg-[#18232E] border-[rgba(101,213,203,0.16)] text-[#BDD0DF] hover:border-[#20B8B0]/50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-xs font-mono-tabular text-[#65D5CB] font-bold">
                                #{idx + 1}
                              </span>
                              <span className="text-xs font-bold truncate">{item.title}</span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {item.targetBpm > 0 && (
                                <span className="text-[10px] font-mono-tabular px-1.5 py-0.5 rounded bg-[#18232E] text-[#65D5CB]">
                                  {item.targetBpm} BPM
                                </span>
                              )}
                              {isCur && (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#20B8B0]/22 text-[#65D5CB]">
                                  {isAr ? 'الآن' : 'NOW'}
                                </span>
                              )}
                              {isNext && (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#F2A65A]/20 text-[#F2A65A]">
                                  {isAr ? 'التالي' : 'NEXT'}
                                </span>
                              )}
                            </div>
                          </div>
                          {item.notes && (
                            <div className="text-[11px] text-[#8CA4B8] mt-0.5 truncate">{item.notes}</div>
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
          <div className="bg-[#263646] border border-[rgba(101,213,203,0.18)] rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={`px-2.5 py-1 rounded text-xs font-bold ${
                    state?.isBlackScreen || state?.isBlankScreen
                      ? 'bg-[#FF7066]/20 text-[#FF7066] border border-[#FF7066]/40'
                      : state?.isPresenting
                      ? 'bg-[#20B8B0]/20 text-[#65D5CB] border border-[#20B8B0]/40'
                      : 'bg-[#2E4154] text-[#BDD0DF]'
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
                  <span className="text-xs font-mono-tabular text-[#BDD0DF]">
                    {state.currentSlideIndex + 1} / {state.slides.length}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="stage-prev-slide"
                  onClick={() => sendWs('slide:prev')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#2E4154] border border-[rgba(101,213,203,0.22)] text-xs text-[#F2F7FB] hover:border-[#20B8B0]"
                >
                  <SkipBack className="w-3.5 h-3.5" />
                  <span>{isAr ? 'السابق' : 'Prev'}</span>
                </button>
                <button
                  type="button"
                  data-testid="stage-next-slide"
                  onClick={() => sendWs('slide:next')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#20B8B0] text-[#122330] font-semibold text-xs hover:brightness-105"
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
                  <div className="aspect-video rounded-xl bg-[#18232E] border border-[rgba(101,213,203,0.20)] flex items-center justify-center text-xs text-[#8CA4B8]">
                    {isAr ? 'جاري التحميل...' : 'Loading...'}
                  </div>
                )}
              </div>

              <div className="md:col-span-6 bg-[#18232E] border border-[rgba(101,213,203,0.20)] rounded-xl p-4 flex flex-col justify-between">
                {currentSlide ? (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-[#65D5CB]">
                      {currentSlide.reference || currentSlide.subtitle || currentSlide.title}
                    </div>
                    <div
                      dir={currentSlide.direction === 'auto' ? undefined : currentSlide.direction}
                      className="text-base sm:text-lg font-medium text-[#F2F7FB] whitespace-pre-wrap leading-relaxed"
                    >
                      {currentSlide.body || currentSlide.title}
                    </div>
                    {currentSlide.secondaryBody && (
                      <div
                        dir="ltr"
                        className="text-sm text-[#BDD0DF] pt-2 border-t border-[rgba(101,213,203,0.18)] whitespace-pre-wrap"
                      >
                        {currentSlide.secondaryBody}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-sm text-[#8CA4B8] m-auto text-center">
                    {isAr ? 'لا توجد شريحة معروضة حالياً' : 'No active slide on live output'}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Next Slide Preview Card */}
          <div className="bg-[#263646] border border-[rgba(101,213,203,0.18)] rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#65D5CB]">
                {isAr ? 'الشريحة التالية' : 'NEXT SLIDE'}
              </span>
              {upcomingSection && (
                <span className="text-xs text-[#BDD0DF]">
                  {isAr ? 'الفقرة القادمة:' : 'Next Section:'}{' '}
                  <strong className="text-[#F2F7FB]">{upcomingSection.title}</strong>
                </span>
              )}
            </div>

            {nextSlide ? (
              <div className="bg-[#18232E] border border-[rgba(101,213,203,0.18)] rounded-xl p-4 space-y-1.5">
                <div className="text-xs font-semibold text-[#F2A65A]">
                  {nextSlide.reference || nextSlide.label || nextSlide.title}
                </div>
                <div
                  dir={nextSlide.direction === 'auto' ? undefined : nextSlide.direction}
                  className="text-sm sm:text-base text-[#F2F7FB] whitespace-pre-wrap line-clamp-4"
                >
                  {nextSlide.body || nextSlide.title}
                </div>
              </div>
            ) : (
              <div className="bg-[#18232E] border border-[rgba(101,213,203,0.18)] rounded-xl p-4 text-xs text-[#8CA4B8]">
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
                ? 'bg-[#FF7066]/10 border-[#FF7066]'
                : 'bg-[#263646] border-[rgba(101,213,203,0.18)]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clock className={`w-4 h-4 ${timerMetrics.isOvertime ? 'text-[#FF7066]' : 'text-[#F2A65A]'}`} />
                <span className="text-xs font-bold uppercase tracking-wider text-[#F2F7FB]">
                  {isAr ? 'مؤقت الخدمة' : 'SERVICE TIMER'}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {timerMetrics.isOvertime && (
                  <span className="px-2 py-0.5 rounded bg-[#FF7066] text-white text-[11px] font-bold">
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
                  className="px-2.5 py-1 rounded-lg bg-[#2E4154] border border-[rgba(101,213,203,0.22)] text-[11px] text-[#BDD0DF] hover:text-[#F2F7FB]"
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
                timerMetrics.isOvertime ? 'text-[#FF7066]' : 'text-[#F2F7FB]'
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
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#20B8B0] text-[#122330] font-semibold text-xs hover:brightness-105"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{isAr ? 'بدء' : 'Start'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="stage-timer-pause"
                  onClick={() => sendTimerAction('pause')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#F2A65A] text-[#122330] font-semibold text-xs hover:brightness-105"
                >
                  <Pause className="w-3.5 h-3.5" />
                  <span>{isAr ? 'إيقاف مؤقت' : 'Pause'}</span>
                </button>
              )}

              <button
                type="button"
                data-testid="stage-timer-reset"
                onClick={() => sendTimerAction('reset')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#2E4154] border border-[rgba(101,213,203,0.22)] text-xs text-[#F2F7FB] hover:border-[#20B8B0]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{isAr ? 'إعادة ضبط' : 'Reset'}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-1.5 pt-2 border-t border-[rgba(101,213,203,0.18)]">
              {[5, 10, 15, 30, 45].map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => sendTimerAction('set_duration', { durationSec: mins * 60 })}
                  className={`px-2.5 py-1 rounded text-[11px] font-mono-tabular border ${
                    timer.durationSec === mins * 60
                      ? 'bg-[#20B8B0]/20 border-[#20B8B0] text-[#65D5CB]'
                      : 'bg-[#18232E] border-[rgba(101,213,203,0.18)] text-[#BDD0DF] hover:text-[#F2F7FB]'
                  }`}
                >
                  {mins}m
                </button>
              ))}
            </div>
          </div>

          {/* Private Operator / Speaker Notes (NEVER sent to Audience SHOWSCREEN) */}
          <div className="bg-[#263646] border border-[rgba(101,213,203,0.18)] rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#65D5CB]" />
                <span className="text-xs font-bold text-[#F2F7FB]">
                  {isAr ? 'ملاحظات المتكلم والمنصة الخاصة' : 'Private Speaker & Stage Notes'}
                </span>
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] text-[#8CA4B8]">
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
              className="w-full rounded-xl bg-[#18232E] border border-[rgba(101,213,203,0.20)] p-3 text-sm text-[#F2F7FB] placeholder-[#8CA4B8] focus:outline-none focus:border-[#20B8B0]"
            />

            <div className="flex justify-end">
              <button
                type="button"
                data-testid="stage-save-notes"
                disabled={savingNotes || !notesDirty}
                onClick={handleSaveNotes}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#176B87] text-white font-semibold text-xs hover:bg-[#1D82A4] disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingNotes ? (isAr ? 'جاري الحفظ...' : 'Saving...') : isAr ? 'حفظ الملاحظات' : 'Save Notes'}</span>
              </button>
            </div>
          </div>

          {stagePublications.length > 0 && (
            <div
              data-testid="stage-private-publications"
              className="bg-[#263646] border border-[rgba(101,213,203,0.18)] rounded-2xl p-5 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-[#65D5CB]">
                  {isAr ? 'رسائل المنصة المنشورة (خاص)' : 'PUBLISHED STAGE BRIEFINGS'}
                </span>
                <span className="text-[11px] text-[#8CA4B8]">
                  {isAr ? 'للفريق فقط' : 'Private Team'}
                </span>
              </div>
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {stagePublications.map((pub) => (
                  <div key={pub.id} className="p-3 rounded-xl bg-[#18232E] border border-[rgba(101,213,203,0.18)] space-y-1">
                    <div className="text-xs font-semibold text-[#F2F7FB]">{pub.title}</div>
                    {pub.body && <p className="text-xs text-[#BDD0DF] whitespace-pre-wrap">{pub.body}</p>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Service Sections Agenda */}
          <div className="bg-[#263646] border border-[rgba(101,213,203,0.18)] rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#65D5CB]">
                {isAr ? 'فقرات الخدمة' : 'SERVICE SECTIONS'}
              </span>
              {currentSection && (
                <span className="text-xs text-[#20B8B0] font-medium">
                  {isAr ? 'الحالية:' : 'Current:'} {currentSection.title}
                </span>
              )}
            </div>

            {sections.length === 0 ? (
              <p className="text-xs text-[#8CA4B8]">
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
                          ? 'bg-[#20B8B0]/18 border-[#20B8B0] text-[#F2F7FB]'
                          : 'bg-[#18232E] border-[rgba(101,213,203,0.16)] text-[#BDD0DF] hover:border-[#20B8B0]/50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">
                          {sec.title}
                          {sec.skipped ? ` (${isAr ? 'متخطاة' : 'Skipped'})` : ''}
                        </div>
                        <div className="text-[11px] text-[#8CA4B8]">
                          {[getSectionTypeMeta(sec.sectionType, lang), sec.speakerName].filter(Boolean).join(' · ')}
                        </div>
                      </div>
                      <span className="text-xs font-mono-tabular text-[#65D5CB] shrink-0">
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
